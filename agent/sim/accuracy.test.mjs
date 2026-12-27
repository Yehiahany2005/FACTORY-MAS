import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkReference, scoreAccuracy } from './accuracy.mjs';
import { REPO } from './params.mjs';

const read = (file) => JSON.parse(readFileSync(path.join(REPO, file), 'utf8'));
const params = read('sim/models/toy-car-line-sonnet/params.json');
const results = read('results/baseline/toy-car-line-sonnet.json');
const [base] = results.scenarios;
const names = ['Drilling', 'Axles', 'Camera'];
// Not a published line: the toy car line written as if it were one, to try the scorer.
const reference = () => ({
  format: 'factorymas-reference', name: 'Made up', source: { title: 'The scorer\'s own test', where: 'this file' },
  stations: params.stations.map((station, i) => ({ name: names[i], cycleSeconds: Object.values(station.phases).reduce((sum, { typical }) => sum + typical, 0), mtbfSeconds: station.breakdowns[0].mtbf, mttrSeconds: station.breakdowns[0].mttr, scrapRate: station.scrapRate, machines: 1 })),
  buffers: params.belts.map(({ capacity }) => capacity),
  published: { outputPerHour: base.kpis.output.mean / 7.5, wip: base.kpis.wipMean.mean, cycleMinutes: base.kpis.leadTimeMean.mean / 60, bottleneck: 'Camera', utilisation: params.stations.map(({ id }) => base.stations[id].utilisation.mean) },
});

describe('accuracy against a published line', () => {
  it('gives a line that is the published one full marks', () => {
    const { score, handBuilt } = scoreAccuracy({ reference: reference(), generated: { params, results }, handBuilt: { results } });
    expect(score.fields).toMatchObject({ share: 1, worst: [] });
    expect(score.results).toMatchObject({ share: 1, worst: [] });
    expect(handBuilt).toMatchObject({ ok: true });
  });

  it('marks what is off, by how much, and doesn\'t score what was not published', () => {
    const wrong = reference();
    wrong.stations[0].cycleSeconds *= 2;
    wrong.buffers[1] = 5;
    wrong.stations[2].scrapRate = null;
    Object.assign(wrong.published, { bottleneck: 'Axles', wip: null });
    const { fields, results: out, score } = scoreAccuracy({ reference: wrong, generated: { params, results } });
    expect(fields.filter(({ ok }) => ok === false).map(({ what }) => what)).toEqual(['1 Drilling: cycle', 'Places between 2 and 3']);
    expect(fields.find(({ what }) => what === '1 Drilling: cycle').off).toBeCloseTo(0.5, 3);
    expect(fields.find(({ what }) => what === '3 Camera: scrapped').ok).toBeNull();
    expect(out.find(({ what }) => what === 'Bottleneck')).toMatchObject({ published: 'Axles', generated: 'Camera', ok: false });
    expect(out.find(({ what }) => what === 'Units in the line').ok).toBeNull();
    expect(score.fields.fields).toBe(fields.length - 1);
  });

  it('counts a station that is missing against the line', () => {
    const more = reference();
    more.stations.push({ name: 'Packing', cycleSeconds: 9, machines: 1 });
    more.buffers.push(4);
    const { fields } = scoreAccuracy({ reference: more, generated: { params, results } });
    expect(fields.filter(({ ok }) => ok === false).map(({ what }) => what)).toEqual(['Number of stations', '4 Packing: cycle', '4 Packing: machines', 'Places between 3 and 4', '3 leads to 4']);
  });

  it('says what a reference file lacks', () => {
    expect(checkReference({})).toEqual(['This is not a reference file.']);
    const bare = reference();
    Object.assign(bare, { source: {}, buffers: [] });
    bare.published.bottleneck = 'Nobody';
    expect(checkReference(bare)).toHaveLength(3);
  });
});
