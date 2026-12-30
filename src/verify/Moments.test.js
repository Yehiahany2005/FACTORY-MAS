import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { picturePlan, realTime } from './Moments.js';

const steps = (...list) => list.map(([id, duration, more]) => ({ id, name: id, duration, ...more }));
const plain = (...list) => ({ acceptance: [], process: { steps: steps(...list) } });
/** The steps one after the other, as the measurements saw them. */
const seen = (...list) => { let at = 0; return list.map(([id, seconds]) => ({ id, label: id, from: at, to: (at += seconds) })); };

describe('the real moment of a planned one', () => {
  const spec = plain(['in', 4], ['press', 2], ['out', 4]);

  it('follows a station that is late', () => {
    // Planned in the middle of the press (5 s); the station was 2 s slow to bring the part.
    expect(realTime(spec, seen(['in', 6], ['press', 2], ['out', 4]), 5)).toBe(7);
  });

  it('counts on in the second unit', () => {
    expect(realTime(spec, seen(['in', 6], ['press', 2], ['out', 4], ['in', 6], ['press', 2], ['out', 4]), 15)).toBe(19);
  });

  it('goes by the step before when the station shows this one under another name', () => {
    expect(realTime(spec, seen(['in', 6], [null, 2], ['out', 4]), 5)).toBe(7);
  });

  it('keeps the planned second when nothing was measured', () => {
    expect(realTime(spec, [], 5)).toBe(5);
    expect(realTime(spec, undefined, 5)).toBe(5);
  });
});

describe('the pictures of a review', () => {
  const printer = JSON.parse(readFileSync(new URL('../station/printer-line/st2-frame/spec.json', import.meta.url), 'utf8'));
  let at = 0;
  const timeline = printer.process.steps.map(({ id, name, duration }) => ({ id, label: name, from: at, to: (at += duration) }));

  it('shows a way the product goes before, during and after it, in the order of time', () => {
    const { small } = picturePlan(printer, { timeline, findings: [] });
    const parts = Object.values(Object.groupBy(small, ({ step }) => step)).map((ones) => ones.map(({ part }) => part).join(' '));
    expect(parts).toContain('before during after');
    expect(small.map(({ time }) => time)).toEqual(small.map(({ time }) => time).sort((a, b) => a - b));
    expect(small.length).toBeLessThanOrEqual(4 * 3 + 4);
    small.forEach(({ says, near }) => { expect(says).not.toBe(''); expect(near).toHaveLength(3); });
  });

  it('asks an eye only about what a measurement was not sure of', () => {
    const findings = [
      { kind: 'through', where: 'Arm › Tool', what: 'sure', time: 3, confirmed: true },
      { kind: 'through', where: 'Arm › Tool', what: 'close', time: 4, confirmed: false },
      { kind: 'time', where: 'press', what: 'late', time: 4, confirmed: false },
    ];
    expect(picturePlan(printer, { timeline, findings }).suspicions).toEqual([{ id: 'suspicion-1', time: 4, focus: 'Tool', what: 'close' }]);
  });

  it('works on an older document that does not say where the product goes', () => {
    const old = { ...plain(['in', 4]), acceptance: [{ id: 'AC-a', text: 'a', checkedBy: 'reviewer', times: [2], views: ['iso'] }] };
    const plan = picturePlan(old, null);
    expect(plan).toMatchObject({ small: [], suspicions: [], criteria: [{ id: 'AC-a', times: [2] }] });
  });
});
