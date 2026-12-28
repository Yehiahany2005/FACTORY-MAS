import { describe, expect, it } from 'vitest';
import { runToEnd } from './lineRun.js';

/** A line that runs for `frames` updates; `at(frame, line)` may set jumps or throw. */
function fakeLine(frames, at = () => {}) {
  return {
    state: 'IDLE', count: 0, jumps: {},
    specs: [{ id: 'ST1' }, { id: 'ST2' }],
    stations: [{ cycle: { status: { step: 'Pressing' } } }, { cycle: { status: { step: 'Waiting' } } }],
    reset() { this.count = 0; this.jumps = {}; this.state = 'IDLE'; },
    start() { this.state = 'RUNNING'; },
    update() { this.count += 1; at(this.count, this); if (this.count >= frames) this.state = 'FINISHED'; },
  };
}

describe('one run of a line without drawing', () => {
  it('passes a line that finishes and hands every product on where it stands', () => {
    expect(runToEnd(fakeLine(40, (_, line) => { line.jumps['ST1 to ST2, taken'] = 0.01; }))).toEqual({ finished: true, seconds: 2, jumps: { 'ST1 to ST2, taken': 0.01 }, problems: [] });
  });

  it('names a product that jumps, and how far', () => {
    const { problems } = runToEnd(fakeLine(40, (_, line) => { line.jumps['ST1 to ST2, taken'] = 1.229; }));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatchObject({ check: 'handover', message: expect.stringMatching(/jumps 1\.229 m \(ST1 to ST2, taken\)/) });
  });

  it('says what each station was doing when the run breaks', () => {
    const run = runToEnd(fakeLine(40, (frame) => { if (frame === 20) throw new Error('product is null'); }));
    expect(run.finished).toBe(false);
    expect(run.problems[0]).toMatchObject({ check: 'lineRun', message: expect.stringMatching(/^the line stopped with an error after \d\.\d s: product is null \(ST1: Pressing; ST2: Waiting\)$/) });
  });

  it('stops at its limit, and after two minutes of the clock', () => {
    expect(runToEnd(fakeLine(1e9), { limit: 5 })).toMatchObject({ finished: false, seconds: 5, problems: [] });
    let clock = 0;
    expect(runToEnd(fakeLine(1e9), { now: () => { clock += 100_000; return clock; } }).finished).toBe(false);
  });
});
