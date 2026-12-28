import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyOverrides, REPO } from './params.mjs';
import { hasLocalPython, runModel } from './python.mjs';
import { checkLog, throughputBound, validateModel } from './validator.mjs';

const MODEL_DIR = path.join(REPO, 'sim/models/toy-car-line-sonnet');
const PLANTED = path.join(REPO, 'agent/sim/fixtures/planted');
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
const params = readJson(path.join(MODEL_DIR, 'params.json'));
const sample = readJson(path.join(MODEL_DIR, 'sample.log.json'));
const nominal = readJson(path.join(MODEL_DIR, 'nominal.log.json'));
const twinLog = readJson(path.join(MODEL_DIR, 'twin-nominal.log.json'));
const checks = (problems) => [...new Set(problems.map((problem) => problem.check))].sort();

describe('the Sim validator\'s log checks (no Python needed)', () => {
  it('passes the reference model\'s runs', () => {
    expect(checkLog(sample, params)).toEqual([]);
    expect(checkLog(nominal, params)).toEqual([]);
  });

  it('works out the most the line could make: its slowest station, ST3 at 15 s a car', () => {
    expect(throughputBound(params)).toBe(240);
  });

  const broken = (change) => {
    const log = structuredClone(sample);
    change(log);
    return checkLog(log, params);
  };

  it('catches a unit that skips a station', () => {
    expect(checks(broken((log) => {
      const unit = 5;
      log.events = log.events.filter((event) => !(event.unit === unit && event.station === 'toy-car-line-axle'));
    }))).toContain('route');
  });

  it('catches a phase faster than its minimum', () => {
    expect(checks(broken((log) => {
      const finish = log.events.find((event) => event.kind === 'finish' && event.phase === 'work');
      finish.t -= 2;
    }))).toContain('times');
  });

  it('catches a breakdown that is never repaired, and one params doesn\'t have', () => {
    expect(checks(broken((log) => { log.events = log.events.filter((event) => event.kind !== 'up'); }))).toContain('breakdowns');
    expect(broken((log) => { log.events.find((event) => event.kind === 'down').name = 'Gremlins'; }).map((p) => p.message).join()).toMatch(/Gremlins/);
  });

  it('lets a shift end in the middle of a repair, but not wait hours for one', () => {
    const { mttr } = params.stations.flatMap((station) => station.breakdowns)[0];
    const openUntil = (after) => broken((log) => {
      const last = log.events.findLast((event) => event.kind === 'down');
      log.events = log.events.filter((event) => !(event.kind === 'up' && event.station === last.station && event.t > last.t));
      log.shift = { start: 0, end: last.t + after, plannedSeconds: last.t + after, breaks: [] };
    }).filter((problem) => problem.check === 'breakdowns');
    expect(openUntil(mttr / 2)).toEqual([]);
    expect(openUntil(mttr * 200)).toHaveLength(1);
  });

  it('catches events out of time order and a log that is not twinlog', () => {
    expect(checks(broken((log) => { log.events[10].t = 9999; }))).toContain('order');
    expect(checks(broken((log) => { log.format = 'other'; }))).toEqual(['log']);
  });

  it('catches units that don\'t add up', () => {
    // A car that leaves twice, and one that leaves without ever having started.
    expect(checks(broken((log) => { log.events.push({ ...log.events.findLast((event) => event.kind === 'exit') }); }))).toContain('balance');
    expect(broken((log) => { log.events.push({ ...log.events.findLast((event) => event.kind === 'exit'), unit: 999 }); }).find(({ check }) => check === 'balance').message).toMatch(/don't add up: \d+ started, but \d+ good/);
    expect(broken((log) => { const lost = log.events.findLast((event) => event.kind === 'exit').unit; log.events = log.events.filter((event) => event.unit !== lost || event.kind === 'release'); }).find(({ check }) => check === 'balance').message).toBe('the run says it finished, but 1 of 20 units never left the line');
  });

  it('catches a belt over its capacity', () => {
    const tight = applyOverrides(params, { '/belts/1/capacity': 1 });
    expect(checks(checkLog(sample, tight))).toContain('capacity');
  });

  it('catches a run that never finishes', () => {
    expect(checks(broken((log) => {
      log.events = log.events.filter((event) => !(event.kind === 'exit' && event.unit === 20));
      log.summary = { ...log.summary, finished: false };
    }))).toContain('finish');
  });
});

describe.skipIf(!hasLocalPython())('the Sim validator on real models (Python with SimPy)', () => {
  it('passes the reference model, agreeing with the 3D line', async () => {
    const result = await validateModel({ modelPath: path.join(MODEL_DIR, 'model.py'), params, twinLog });
    expect(result.problems).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(result.ok).toBe(true);
    expect(Object.keys(result.runs)).toEqual(['seed A', 'seed A again', 'seed B', 'nominal', 'shift', 'deterministic', 'deterministic, seed B']);
    // Without chance there is nothing for a seed to change: the two runs are one run.
    expect(result.runs['deterministic, seed B']).toEqual(result.runs.deterministic);
    expect(result.runs.shift).toMatchObject({ finished: true, makespan: 28800 });
    expect(result.conformance.every((row) => row.ok)).toBe(true);
  }, 60_000);

  it('warns when there is no 3D run to compare with', async () => {
    const result = await validateModel({ modelPath: path.join(MODEL_DIR, 'model.py'), params });
    expect(result.ok).toBe(true);
    expect(checks(result.warnings)).toEqual(['conformance']);
  }, 60_000);

  it.each([
    ['typed-in-time', params, ['numbers']],
    ['uses-random', params, ['imports']],
    ['skips-a-station', params, ['belts', 'conformance', 'route', 'stations']],
    ['ignores-belt-capacity', applyOverrides(params, { '/belts/1/capacity': 1 }), ['capacity']],
    ['too-fast', params, ['bound', 'conformance', 'times']],
    ['never-finishes', params, ['conformance', 'finish', 'route']],
    ['ignores-breaks', params, ['shift']],
  ])('catches the planted defect %s', async (name, withParams, expected) => {
    const result = await validateModel({ modelPath: path.join(PLANTED, `${name}.py`), params: withParams, twinLog });
    expect(result.ok).toBe(false);
    expect(checks(result.problems)).toEqual(expect.arrayContaining(expected));
  }, 60_000);
});

describe.skipIf(!hasLocalPython())('a line that packs 5 cars into one at its last station', () => {
  const packing = structuredClone(params);
  Object.assign(packing.stations.at(-1), { packs: 5, unitsEach: 5 });
  const modelPath = path.join(REPO, 'agent/sim/chain-model.py');

  it('passes, also when scrap leaves too few cars for the last pack', async () => {
    const result = await validateModel({ modelPath, params: packing });
    expect(result.problems).toEqual([]);
    expect(result.runs.nominal).toMatchObject({ finished: true, exited: 20, inProcess: 0 });
  }, 60_000);

  it('catches a pack handed on before it is full, and a car lost in the packing', async () => {
    const { log } = await runModel({ modelPath, params: packing, seed: 7, options: { variability: false, breakdowns: false, scrap: false } });
    expect(checkLog(log, packing)).toEqual([]);
    const early = structuredClone(log);
    early.events.splice(early.events.findIndex(({ kind }) => kind === 'pack'), 1);
    expect(checkLog(early, packing).length).toBeGreaterThan(0);
    // A model that packs where params says nothing of it.
    expect(checks(checkLog(log, params))).toContain('packs');
  }, 60_000);
});
