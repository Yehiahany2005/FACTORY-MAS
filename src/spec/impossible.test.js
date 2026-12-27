// Every kind of input that can't be built is refused with a reason and a way out (step 5): rates that
// contradict each other, stations that overlap, a target no shift reaches, a link that is missing.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { idealMaximum } from '../../agent/sim/params.mjs';
import { mostPerShift, USUAL_SHIFT } from './rates.js';
import { validateLineSpec } from './validateLineSpec.js';
import { validateSpec } from './validateSpec.js';

const FOLDER = new URL('../station/generated/toy-car-line-sonnet/line/', import.meta.url);
const read = (file) => JSON.parse(readFileSync(new URL(file, FOLDER), 'utf8'));
const LINE = read('line-spec.json');
const SPECS = Object.fromEntries(LINE.stations.map(({ id, code }) => [id, read(`stations/${code.toLowerCase()}.json`)]));
const [ST1, ST2, ST3] = LINE.stations.map(({ id }) => id);

/** The errors of the line and its stations after a change to a copy of them. */
function errorsOf(change) {
  const [line, specs] = structuredClone([LINE, SPECS]);
  change(line, specs);
  return [...validateLineSpec(line, { stations: specs }).errors, ...Object.values(specs).flatMap((spec) => validateSpec(spec).errors)];
}
const refusal = (change, words) => {
  const found = errorsOf(change).find(({ message }) => words.test(message));
  expect(found, `no error like ${words}`).toBeTruthy();
  expect(found.fix, 'it says no way out').toBeTruthy();
  expect(found.message).toContain(`To fix it: ${found.fix}`);
  return found;
};

describe('impossible inputs', () => {
  it('has nothing against the line as it was built', () => {
    expect(errorsOf(() => {})).toEqual([]);
  });

  it('refuses two rates for one station', () => {
    refusal((_, specs) => { specs[ST3].acceptance.find(({ check }) => check?.kind === 'unitInterval').check.target = 5; }, /two rates for one station/);
    refusal((_, specs) => { Object.assign(specs[ST1].simulation.phases[1], { min: 60, typical: 60, max: 60 }); }, /two rates for one station/);
  });

  it('refuses a promise of more an hour than its own pace, not one of less', () => {
    const promise = (target) => (_, specs) => { specs[ST3].kpis.find(({ unit }) => unit === '1/h').target = target; };
    expect(refusal(promise(720), /promises 720 an hour/).fix).toContain('lower it to 240');
    expect(errorsOf(promise(200))).toEqual([]);
    // Three units a cycle, and it says so.
    expect(errorsOf((_, specs) => { Object.assign(specs[ST3].kpis.find(({ unit }) => unit === '1/h'), { target: 720, how: '3 × 3600 ÷ the time between two batches.' }); })).toEqual([]);
  });

  it('refuses breaks that leave no shift', () => {
    refusal((line) => { line.production = { lengthHours: 2, breakMinutes: 119 }; }, /leave 1 of the shift's 120 minutes/);
    expect(errorsOf((line) => { line.production = { lengthHours: 2, breakMinutes: 60 }; })).toEqual([]);
  });

  it('refuses times out of order, a phase faster than the machine, and a station stopped more than it works', () => {
    refusal((_, specs) => { Object.assign(specs[ST1].simulation.phases[1], { distribution: 'triangular', min: 9, typical: 6, max: 7 }); }, /min ≤ typical ≤ max/);
    refusal((_, specs) => { Object.assign(specs[ST1].simulation.phases[1], { distribution: 'fixed', min: 1, typical: 1, max: 1 }); }, /faster than the 3D cycle/);
    refusal((_, specs) => { Object.assign(specs[ST2].simulation.breakdowns[0], { mtbf: 60, mttr: 600 }); }, /stopped more than it works/);
    refusal((_, specs) => { specs[ST3].simulation.scrapRate = 1; }, /never make a good one/);
  });

  it('refuses outcomes that add up to more than every unit, and a product that can\'t ride on the belt', () => {
    refusal((_, specs) => { specs[ST3].process.outcomes[1].share = 0.2; }, /shares add up to 1.15/);
    refusal((line) => { line.product.size = [0.1, 0.045, 1.1]; }, /more than twice the belt's 0.1 m/);
  });

  it('refuses stations that overlap, and the gap it suggests really clears them', () => {
    const wide = (line, specs) => { const { footprint } = specs[ST1].layout; footprint.size = [footprint.size[0] + 4, footprint.size[1]]; };
    const { fix } = refusal(wide, /overlap/);
    const gap = Number(fix.match(/at least ([\d.]+) m/)[1]);
    expect(errorsOf((line, specs) => { wide(line, specs); line.layout.gap = gap; delete line.layout.floor; }).filter(({ message }) => /overlap/.test(message))).toEqual([]);
    expect(errorsOf((line, specs) => { wide(line, specs); line.layout.gap = Math.round((gap - 0.1) * 10) / 10; }).some(({ message }) => /overlap/.test(message))).toBe(true);
  });

  it('refuses a target no shift reaches, and accepts the most it names', () => {
    const { fix, message } = refusal((line) => { line.production = { targetPerShift: 5000 }; }, /more than this line could ever make/);
    expect(message).toContain('ST3 Check wheels takes 15 s a unit, so 450 working minutes, with 5 % scrapped, give at most 1710');
    expect(fix).toContain('lower the target to 1710 or less');
    expect(errorsOf((line) => { line.production = { targetPerShift: 1710 }; })).toEqual([]);
    expect(errorsOf((line) => { line.production = { targetPerShift: 2400, lengthHours: 12, breakMinutes: 0 }; })).toEqual([]);
  });

  it('refuses a missing link, a loop and a stage that does not fit', () => {
    refusal((_, specs) => { specs[ST2].connections.upstream = null; }, /must have connections\.upstream/);
    refusal((_, specs) => { specs[ST3].connections.downstream = { ...specs[ST2].connections.downstream, station: ST1 }; }, /is a loop/);
    refusal((line) => { line.stations[1].takes = 'checked'; line.stations[1].gives = 'checked'; }, /before it gives/);
  });

  it('works the most out as the simulation does', () => {
    const params = JSON.parse(readFileSync(new URL('../../sim/models/toy-car-line-sonnet/params.json', import.meta.url), 'utf8'));
    const most = idealMaximum(params.stations, { lengthHours: USUAL_SHIFT.lengthHours, breaks: [{ minutes: USUAL_SHIFT.breakMinutes }] });
    expect(mostPerShift(LINE, SPECS)).toMatchObject({ code: most.station.code, seconds: most.cycle, units: most.units });
    // Scrap before the slowest station costs it nothing; scrap after it does.
    const early = structuredClone(SPECS);
    early[ST1].simulation.scrapRate = 0.2;
    expect(mostPerShift(LINE, early).units).toBe(1710);
    const half = structuredClone(SPECS);
    half[ST3].simulation.resources[0].capacity = 2;
    expect(mostPerShift(LINE, half)).toMatchObject({ code: 'ST1', seconds: 12 });
  });
});
