import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { linePlan } from './line-plan.js';

const FOLDER = new URL('../../../station/generated/toy-car-line-sonnet/line/', import.meta.url);
const read = (file) => JSON.parse(readFileSync(new URL(file, FOLDER), 'utf8'));
const line = read('line-spec.json');
const built = read('line.json');
const specs = Object.fromEntries(line.stations.map(({ id, code }) => [id, read(`stations/${code.toLowerCase()}.json`)]));

describe('the sketch of a whole line', () => {
  const plan = linePlan(line, specs);

  it('puts every station and belt where the built line has them', () => {
    expect(plan.stations.map(({ code }) => code)).toEqual(['ST1', 'ST2', 'ST3']);
    expect(plan.belts.map(({ from, to, length, places }) => [from, to, length, places])).toEqual(built.belts.map((belt, i) => [`ST${i + 1}`, `ST${i + 2}`, belt.length, belt.capacity]));
    expect(plan).toMatchObject({ waiting: [], problems: [], fits: true });
    // A belt begins where the one station lets go and ends where the next one takes over.
    const [from, to] = [plan.belts[0].points[0], plan.belts[0].points.at(-1)];
    expect(to[0]).toBeGreaterThan(from[0]);
    expect(plan.stations.flatMap(({ equipment }) => equipment).length).toBeGreaterThan(3);
  });

  it('turns the line for an L and keeps every corner inside its bounds', () => {
    const turned = linePlan({ ...line, layout: { ...line.layout, template: 'L' } }, specs);
    expect(turned.size[1]).toBeGreaterThan(plan.size[1]);
    const { minX, maxX, minZ, maxZ } = turned.bounds;
    turned.stations.flatMap(({ corners }) => corners).forEach(([x, z]) => {
      expect(x).toBeGreaterThanOrEqual(minX - 1e-6);
      expect(x).toBeLessThanOrEqual(maxX + 1e-6);
      expect(z).toBeGreaterThanOrEqual(minZ - 1e-6);
      expect(z).toBeLessThanOrEqual(maxZ + 1e-6);
    });
  });

  it('says which stations are not written yet, and marks a floor that is too small and an overlap', () => {
    const { [line.stations[1].id]: _, ...some } = specs;
    expect(linePlan(line, some)).toEqual({ waiting: ['ST2'] });
    expect(linePlan({ ...line, layout: { ...line.layout, floor: [3, 2] } }, specs).fits).toBe(false);
    const wide = structuredClone(specs);
    const { footprint } = wide[line.stations[0].id].layout;
    footprint.size = [footprint.size[0] + 9, footprint.size[1]];
    const clash = linePlan(line, wide);
    expect(clash.problems.length).toBeGreaterThan(0);
    expect(clash.stations[0].overlaps).toBe(true);
  });
});
