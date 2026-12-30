import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { lineData, lineManifestSource, stationPace } from '../line-builder/line-files.mjs';
import { affects, applyChanges, changeOptions, changesFromSet, docProblems, overridesOf } from './changes.mjs';
import { applyOverrides, buildParams, GENERATED, loadLine } from './params.mjs';

const docsOf = (line) => {
  const { lineSpec, stationSpecs } = loadLine(path.join(GENERATED, line));
  return { lineSpec, stationSpecs };
};
const toy = docsOf('toy-car-line-sonnet');
const [DRILL, AXLE, CHECK] = toy.lineSpec.stations.map((station) => station.id);
const one = (docs, change) => {
  const { docs: after, results: [result] } = applyChanges(docs, [change]);
  return { after, result, needs: affects(docs, after) };
};
const paramsOf = (docs) => buildParams({ lineJson: lineData(docs.lineSpec, docs.stationSpecs), ...docs });

describe('changes to numbers', () => {
  it('makes several at once, in the document and in the simulation, and never touches what it was given', () => {
    const kept = structuredClone(toy);
    const { docs, results } = applyChanges(toy, [
      { target: CHECK, field: 'scrapRate', from: 0.05, to: 0.02, source: 'you' },
      { target: DRILL, field: 'mttr:0', to: 60, source: 'you' },
      { target: 'line', field: 'targetPerShift', to: 1500, source: 'you' },
    ]);
    expect(toy).toEqual(kept);
    expect(results.map((result) => result.label)).toEqual(['ready', 'ready', 'ready']);
    expect(results[0].text).toBe('ST3 scrap: 5 % → 2 %');
    const params = paramsOf(docs);
    expect(params.stations[2].scrapRate).toBe(0.02);
    expect(params.stations[0].breakdowns[0].mttr).toBe(60);
    expect(params.operations.target).toMatchObject({ perShift: 1500, assumed: false });
    expect(affects(toy, docs)).toMatchObject({ label: 'ready', build: [], added: [], removed: [] });
    expect(docProblems(docs)).toEqual([]);
  });

  it('keeps the same number the same wherever the document says it again', () => {
    const { after } = one(toy, { target: CHECK, field: 'scrapRate', to: 0.1 });
    const spec = after.stationSpecs[CHECK];
    expect(spec.process.outcomes.map((outcome) => outcome.share)).toEqual([0.9, 0.1]);
    expect(spec.kpis.find((kpi) => kpi.id === 'passRate').target).toBe(0.9);
    expect(spec.kpis.find((kpi) => kpi.id === 'rejects').target).toBe(24);
    expect(spec.meta.notes.at(-1)).toContain('ST3 scrap: 5 % → 10 %');
  });

  it('refuses a target no shift reaches when it is asked for, not one that a slower station leaves behind', () => {
    expect(one(toy, { target: 'line', field: 'targetPerShift', to: 5000 }).result).toMatchObject({ refused: true, why: expect.stringMatching(/more than this line could ever make.*To fix it: lower the target to 1710 or less/) });
    const { docs } = applyChanges(toy, [{ target: 'line', field: 'targetPerShift', to: 1700 }]);
    expect(docProblems(docs)).toEqual([]);
    docs.lineSpec.production.targetPerShift = 1900;
    expect(docProblems(docs)).toEqual([]);
    expect(docProblems(docs, { asked: true })).toEqual([expect.stringContaining('/production/targetPerShift')]);
  });

  it('refuses in words: the same value, a stale one, one out of range, an unknown station, scrap with nowhere to go', () => {
    const why = (change) => one(toy, change).result;
    expect(why({ target: CHECK, field: 'scrapRate', to: 0.05 })).toMatchObject({ refused: true, label: 'no', why: 'That is what it is already.' });
    expect(why({ target: CHECK, field: 'scrapRate', from: 0.2, to: 0.1 }).why).toContain('Ask again');
    expect(why({ target: CHECK, field: 'scrapRate', to: 5 }).why).toContain('between 0 % and 50 %');
    expect(why({ target: 'gone', field: 'scrapRate', to: 0.1 }).why).toContain('no such station');
    expect(why({ target: DRILL, field: 'scrapRate', to: 0.1 })).toMatchObject({ refused: true, label: 'build', simulate: true });
    expect(why({ target: DRILL, field: 'machines', to: 2 })).toMatchObject({ refused: true, label: 'no', simulate: true });
  });
});

describe('belts', () => {
  it('says what happened to a belt in words', () => {
    const { result, needs } = one(toy, { target: `belt:${DRILL}`, field: 'capacity', to: 1 });
    expect(result.text).toBe('Belt ST1 → ST2: 23 → 1 place');
    expect(needs.items.map((item) => item.text)).toEqual(['The belt after ST1: 1 place (it was as many places as fit on it)']);
  });

  it('gives a belt fewer places without moving a station', () => {
    const { after, result, needs } = one(toy, { target: `belt:${DRILL}`, field: 'capacity', from: 23, to: 4 });
    expect(result).toMatchObject({ label: 'scene', text: 'Belt ST1 → ST2: 23 → 4 places' });
    const data = lineData(after.lineSpec, after.stationSpecs);
    expect(data.belts.map((belt) => belt.capacity)).toEqual([4, 22]);
    expect(data.belts[0].length).toBe(lineData(toy.lineSpec, toy.stationSpecs).belts[0].length);
    expect(needs).toMatchObject({ label: 'scene', build: [] });
    // Back to what fits: the document says nothing special again.
    expect(one(after, { target: `belt:${DRILL}`, field: 'capacity', to: 23 }).after.lineSpec).toEqual(toy.lineSpec);
  });

  it('makes a belt longer when more places are asked than fit, and only that belt', () => {
    const { after, result } = one(toy, { target: `belt:${AXLE}`, field: 'capacity', to: 30 });
    const [first, second] = lineData(after.lineSpec, after.stationSpecs).belts;
    expect(second.capacity).toBe(30);
    expect(second.length).toBeGreaterThanOrEqual(30 * 0.16);
    expect(first.capacity).toBe(23);
    expect(result.why).toContain('22 fit on it today');
  });

  it('makes an overhead rail long enough by its own spacing, not the belt\'s', () => {
    const bmx = docsOf('bmx-bike-line-sonnet');
    const painting = bmx.lineSpec.stations.findIndex(({ code }) => code === 'ST3');
    const { after, result } = one(bmx, { target: `belt:${bmx.lineSpec.stations[painting].id}`, field: 'capacity', to: 10 });
    expect(result.why).toContain('becomes 16 m long');
    expect(paramsOf(after).belts[painting]).toMatchObject({ capacity: 10, kind: 'overhead' });
  });

  it('refuses a belt the floor has no room for', () => {
    const tight = structuredClone(toy);
    tight.lineSpec.layout.floor = [16, 6];
    expect(docProblems(tight)).toEqual([]);
    const { result } = one(tight, { target: `belt:${AXLE}`, field: 'capacity', to: 100 });
    expect(result.refused).toBe(true);
    expect(result.why).toContain('of floor');
  });

  it('refuses a document that asks for more places than its belt holds', () => {
    const wrong = structuredClone(toy);
    wrong.lineSpec.buffers = [{ after: DRILL, capacity: 99 }];
    expect(docProblems(wrong).join()).toContain('holds at most 23, not 99');
    wrong.lineSpec.buffers = [{ after: CHECK, capacity: 2 }];
    expect(docProblems(wrong).join()).toContain('last station');
  });
});

describe('the pace of a machine', () => {
  it('shortens the step in the document, the simulation and the 3D line alike', () => {
    const { after, result, needs } = one(toy, { target: CHECK, field: 'step:camera-check', from: 3, to: 1.5 });
    expect(result.label).toBe('scene');
    expect(needs).toMatchObject({ label: 'scene', build: [] });
    const spec = after.stationSpecs[CHECK];
    expect(spec.simulation.phases.find((phase) => phase.phase === 'work')).toMatchObject({ min: 3.5, typical: 3.5, max: 4 });
    expect(spec.kpis.find((kpi) => kpi.id === 'unitInterval').target).toBe(13.5);
    expect(stationPace(toy.stationSpecs[CHECK], spec)).toEqual([{ state: 'CHECKING', label: 'Camera checking four wheels', factor: 0.5 }]);
    expect(docProblems(after)).toEqual([]);
  });

  it('speeds a whole machine up, over a state when all of it changes alike', () => {
    const { after, result } = one(toy, { target: CHECK, field: 'pace:CameraHead', to: 2 });
    expect(result.text).toContain('2 times as fast (5 → 2.5 s a unit)');
    expect(stationPace(toy.stationSpecs[CHECK], after.stationSpecs[CHECK])).toEqual([{ state: 'CHECKING', factor: 0.5 }]);
  });

  it('refuses a belt ride, a shorter phase without a faster machine, and a pick among other steps', () => {
    expect(one(toy, { target: CHECK, field: 'step:car-in', to: 2 }).result.why).toContain('ride on a belt');
    expect(one(toy, { target: CHECK, field: 'phase:work', to: 3 }).result).toMatchObject({ refused: true, simulate: true });
    expect(one(toy, { target: CHECK, field: 'phase:work', to: 10 }).result.label).toBe('scene');
    const pick = toy.stationSpecs[AXLE].process.steps.find((step) => step.action === 'pickPlace');
    expect(one(toy, { target: AXLE, field: `step:${pick.id}`, to: 2 }).result).toMatchObject({ refused: true, label: 'build' });
  });
});

describe('taking a station out', () => {
  it.each(['toy-car-line-sonnet', 'dining-table-line-sonnet', 'bluetooth-speaker-line-opus'])('takes the last or the first one out of %s; the others keep their ids and codes', (name) => {
    const docs = docsOf(name);
    const ids = docs.lineSpec.stations.map((station) => station.id);
    for (const id of [ids[2], ids[0]]) {
      const { after, result, needs } = one(docs, { target: id, field: 'remove', to: null });
      expect(result).toMatchObject({ label: 'scene' });
      expect(docProblems(after)).toEqual([]);
      expect(needs).toMatchObject({ label: 'scene', build: [], removed: [id] });
      const left = docs.lineSpec.stations.filter((station) => station.id !== id);
      expect(after.lineSpec.stations.map(({ id: kept, code }) => [kept, code])).toEqual(left.map(({ id: kept, code }) => [kept, code]));
      expect(after.lineSpec.stations.map((station) => after.stationSpecs[station.id].meta.line.order)).toEqual([1, 2]);
      expect(paramsOf(after).belts).toMatchObject([{ from: left[0].id, to: left[1].id }]);
      expect(after.lineSpec.product.stages[0].stage).toBe(left[0].takes);
    }
  });

  it('refuses the one between two others when the next was made for its work, unless that is built again', () => {
    const { after, result } = one(toy, { target: AXLE, field: 'remove', to: null });
    expect(result).toMatchObject({ refused: true, label: 'build', rebuild: CHECK });
    expect(result.why).toContain('"axled"');
    expect(after).toEqual(toy);
    const again = one(toy, { target: AXLE, field: 'remove', to: { rebuild: true } });
    expect(again.result).toMatchObject({ label: 'build', writer: [{ id: CHECK }] });
    expect(again.after.lineSpec.stations.map((station) => [station.takes, station.gives])).toEqual([['body', 'drilled'], ['drilled', 'checked']]);
    expect(again.needs.build).toEqual([CHECK]);
  });

  it('takes one out from between two others when it only checked, with its belt settings', () => {
    const docs = structuredClone(toy);
    docs.lineSpec.stations[1].gives = 'drilled';
    docs.lineSpec.stations[2].takes = 'drilled';
    docs.lineSpec.buffers = [{ after: DRILL, capacity: 5 }, { after: AXLE, capacity: 3 }];
    const { after, result } = one(docs, { target: AXLE, field: 'remove', to: null });
    expect(result.label).toBe('scene');
    expect(after.lineSpec.buffers).toEqual([{ after: DRILL, capacity: 5 }]);
  });

  it('keeps one station, and turns an L of one into a straight line', () => {
    const dining = docsOf('dining-table-line-sonnet');
    const ids = dining.lineSpec.stations.map((station) => station.id);
    const { docs, results } = applyChanges(dining, [ids[2], ids[1], ids[0]].map((target) => ({ target, field: 'remove', to: null })));
    expect(results.map((result) => Boolean(result.refused))).toEqual([false, false, true]);
    expect(results[2].why).toContain('at least one');
    expect(docs.lineSpec.layout.template).toBe('straight');
    expect(docProblems(docs)).toEqual([]);
  });
});

describe('what the page and the other steps read', () => {
  it('offers each station, each belt and the line, with values its own changes accept', () => {
    const options = changeOptions(toy);
    expect(options.map((row) => row.kind)).toEqual(['station', 'station', 'station', 'belt', 'belt', 'line']);
    const values = options.flatMap(({ target, fields }) => fields.filter((field) => typeof field.value === 'number').map((field) => ({ target, field: field.field, from: field.value, to: field.value })));
    applyChanges(toy, values).results.forEach((result) => expect(result.why).toBe('That is what it is already.'));
    // A machine's speed is offered where it leads a step whose time can change.
    expect(options[2].fields.map((field) => field.field)).toContain('pace:CameraHead');
    expect(options[1].fields.map((field) => field.field)).toContain('pace:AxleRobot');
    expect(options[2].fields.map((field) => field.label).join()).not.toContain('chute');
  });

  it('turns changes into a what-if\'s numbers and back', () => {
    const params = paramsOf(toy);
    const changes = [
      { target: CHECK, field: 'scrapRate', to: 0.02, source: 'whatif' },
      { target: AXLE, field: 'mtbf:0', to: 9000, source: 'whatif' },
      { target: AXLE, field: 'timing:0', to: 'break', source: 'whatif' },
      { target: DRILL, field: 'machines', to: 2, source: 'whatif' },
      { target: `belt:${DRILL}`, field: 'capacity', to: 5, source: 'whatif' },
      { target: 'line', field: 'targetPerShift', to: 1400, source: 'whatif' },
    ];
    const set = overridesOf(params, changes);
    expect(set).toMatchObject({ '/stations/2/scrapRate': 0.02, '/belts/0/capacity': 5, '/operations/target/perShift': 1400 });
    expect(changesFromSet(params, set)).toEqual({ changes, left: [] });
    params.stations.forEach((station) => station.breakdowns.forEach((stop) => { stop.planned ??= false; stop.inBreak ??= false; }));
    expect(applyOverrides(params, set).belts[0].capacity).toBe(5);
    expect(() => overridesOf(params, [{ target: DRILL, field: 'remove', to: null }])).toThrow('make it a version');
    expect(changesFromSet(params, { '/product/id': 'x' })).toEqual({ changes: [], left: ['/product/id'] });
  });

  it('says a new station, a new product and a changed belt height for what they need', () => {
    const next = structuredClone(toy);
    next.lineSpec.product.size = [1, 1, 1];
    expect(affects(toy, next).label).toBe('no');
    const high = structuredClone(toy);
    high.lineSpec.belt.height = 1;
    expect(affects(toy, high).build).toHaveLength(3);
    const { result } = one(toy, { target: 'line', field: 'add', to: { after: CHECK, request: 'pack the car in a box' } });
    expect(result).toMatchObject({ label: 'build', writer: [{ after: CHECK, request: 'pack the car in a box' }] });
  });

  it('writes the places, the links and the pace into the line\'s manifest', () => {
    const { docs } = applyChanges(toy, [{ target: `belt:${DRILL}`, field: 'capacity', to: 4 }, { target: CHECK, field: 'step:camera-check', to: 1.5 }]);
    const stations = docs.lineSpec.stations.map(({ id, code, name }) => ({ code, name, folder: code.toLowerCase(), file: 'X.js', className: 'X', spec: docs.stationSpecs[id], pace: stationPace(toy.stationSpecs[id], docs.stationSpecs[id]) }));
    const text = lineManifestSource({ slug: 'x', lineSpec: docs.lineSpec, stations });
    expect(text).toContain('capacities: [4,null]');
    expect(text).toContain('links: [{"from":"ST1","to":"ST2"},{"from":"ST2","to":"ST3"}]');
    expect(text.match(/pace: /g)).toHaveLength(1);
  });
});
