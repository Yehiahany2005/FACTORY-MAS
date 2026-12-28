import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { lineParams } from '../../agent/sim/params.mjs';
import { openLine, runLine } from './headless.js';
import { checkTwinlog } from './twinlog.js';

// The sports car line, run in 3D without drawing for one pallet of 64 cars: it is the line with two
// booths side by side, cartons that wait together, a shuttle, and two stations with nothing between.
const SLUG = 'miu-01-line-opus';
const recorded = JSON.parse(readFileSync(fileURLToPath(new URL(`../station/generated/${SLUG}/sim/twin-nominal.log.json`, import.meta.url)), 'utf8'));

describe('the sports car line', () => {
  let run;
  const seen = { both: 0, frames: 0, standing: 0, jumps: {} };
  beforeAll(async () => {
    const line = await openLine(SLUG);
    const update = line.update.bind(line);
    line.update = (delta) => {
      update(delta);
      seen.frames += 1;
      Object.assign(seen.jumps, line.jumps);
      if (line.stations[1].cycle.booths.every((booth) => booth.working)) seen.both += 1;
      seen.standing = Math.max(seen.standing, line.stations[5].cycle.ports.input.standing);
    };
    line.runSize = 64;
    run = runLine(line, { params: { ...lineParams(SLUG), runSize: 64 }, rejects: false });
  }, 60000);

  it('finishes its pallet, and the recording is a valid log', () => {
    expect(run.finished).toBe(true);
    expect(checkTwinlog({ ...run.log, summary: {} })).toEqual([]);
    expect(run.log.stations.map(({ machines }) => machines ?? 1)).toEqual([1, 2, 1, 1, 1, 1, 1, 1]);
  });

  it('paints in both booths at the same time', () => {
    expect(seen.both / seen.frames).toBeGreaterThan(0.3);
    const inBooths = run.log.events.filter(({ station }) => station === 'painting');
    let held = 0;
    let most = 0;
    inBooths.forEach(({ kind }) => { held += { arrive: 1, leave: -1 }[kind] ?? 0; most = Math.max(most, held); });
    expect(most).toBe(2);
  });

  it('shows all 16 cartons waiting, and no product jumps from one station to the next', () => {
    expect(seen.standing).toBe(16);
    expect(Object.keys(seen.jumps).length).toBeGreaterThan(0);
    Object.entries(seen.jumps).forEach(([where, metres]) => expect(metres, where).toBeLessThan(0.05));
  });

  it('starts as the recorded run kept beside the model does', () => {
    expect(run.log.events.slice(0, 500)).toEqual(recorded.events.slice(0, 500));
  });
});
