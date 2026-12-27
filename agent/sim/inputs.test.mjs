// The editable table of a line's numbers (agent/sim/inputs.mjs).
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkInputs, completeParams, inputSet, lineInputs } from './inputs.mjs';
import { GENERATED, applyOverrides, lineParams, loadLine } from './params.mjs';

const LINE = 'bluetooth-speaker-line-opus';
const params = completeParams(lineParams(LINE));
const documents = loadLine(path.join(GENERATED, LINE));
const rowsBy = (groups) => new Map(groups.flatMap((group) => group.rows.map((row) => [row.key, row])));

describe('the table of a line\'s numbers', () => {
  it('has a group for each station and belt, each row with its number and where it came from', () => {
    const groups = lineInputs(params, { documents });
    expect(groups.map((group) => [group.kind, group.code])).toEqual([['station', 'ST1'], ['station', 'ST2'], ['station', 'ST3'], ['belt', 'Belt 1'], ['belt', 'Belt 2']]);
    const rows = rowsBy(groups);
    expect(rows.get('/stations/2/scrapRate')).toMatchObject({ value: 0.03, source: 'document', why: 'ST3\'s document' });
    expect(rows.get('/stations/1/breakdowns/0/mttr')).toMatchObject({ value: 240, source: 'assumed', why: expect.stringMatching(/feeder jams/) });
    expect(rows.get('/stations/0/powerKw')).toMatchObject({ value: null, source: 'missing' });
    expect(rows.get('/belts/0/capacity')).toMatchObject({ value: 46 });
    groups.forEach((group) => group.rows.forEach((row) => expect(row).not.toHaveProperty('spec')));
  });

  it('marks what you set, keeping the line\'s own number beside it', () => {
    const rows = rowsBy(lineInputs(params, { documents, values: { '/stations/1/breakdowns/0/mttr': 60 } }));
    expect(rows.get('/stations/1/breakdowns/0/mttr')).toMatchObject({ value: 60, was: 240, source: 'you' });
  });

  it('keeps only what differs, and refuses what can\'t be', () => {
    expect(checkInputs(params, { '/stations/1/breakdowns/0/mttr': 240, '/stations/0/powerKw': 2.5, '/stations/1/powerKw': null, '/stations/1/breakdowns/0/timing': 'break' }))
      .toEqual({ values: { '/stations/0/powerKw': 2.5, '/stations/1/breakdowns/0/timing': 'break' }, problems: [] });
    expect(checkInputs(params, {
      '/stations/9/scrapRate': 0.1, '/stations/2/scrapRate': 0.9, '/belts/0/capacity': 2.5, '/stations/1/breakdowns/0/timing': 'never', '/stations/0/phases/work/typical': null, '/stations/0/breakdowns/0/mtbf': 0,
    }).problems).toEqual([
      '/stations/9/scrapRate is not a number of this line you can set.',
      'ST3 scrap: from 0 to 50 %.',
      'Belt 1 places on the belt: a whole number.',
      'ST2 screw feeder jam: when: choose one of the options.',
      'ST1 work time: it needs a number.',
      'ST1 missed pick or empty tray swap: every: at least 1 s of work.',
    ]);
  });

  it('turns the rows into changes the simulation takes: a time moves its whole spread', () => {
    const { min, typical, max } = params.stations[1].phases.work;
    const set = inputSet(params, { '/stations/1/phases/work/typical': typical / 2, '/stations/1/breakdowns/0/timing': 'break', '/belts/0/capacity': 3 });
    const work = applyOverrides(params, set).stations[1].phases.work;
    expect(work.min).toBeCloseTo(min / 2, 3);
    expect(work.max).toBeCloseTo(max / 2, 3);
    expect(set).toMatchObject({ '/stations/1/breakdowns/0/planned': true, '/stations/1/breakdowns/0/inBreak': true, '/belts/0/capacity': 3 });
  });

  it('suggests that a bit change is planned, and leaves a jam unplanned', () => {
    const toy = completeParams(lineParams('toy-car-line-sonnet'));
    expect(toy.stations.map((station) => station.breakdowns.map((stop) => [stop.name, stop.planned]))).toEqual([[['Bit change', true]], [['Jammed insertion', false]], expect.any(Array)]);
    expect(rowsBy(lineInputs(toy)).get('/stations/0/breakdowns/0/timing')).toMatchObject({ value: 'due', source: 'assumed' });
  });
});
