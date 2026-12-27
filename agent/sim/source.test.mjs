import { readFileSync } from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { REPO } from './params.mjs';
import { hasLocalPython, runExperiment } from './python.mjs';
import { recheck, runId, sourceOf } from './source.mjs';

const MODEL = path.join(REPO, 'sim/models/toy-car-line-sonnet');
const params = JSON.parse(readFileSync(path.join(MODEL, 'params.json'), 'utf8'));
const modelPath = path.join(MODEL, 'model.py');
const experiment = { scenarios: [{ id: 'a', name: 'Fewer rejects', kind: 'custom', set: { '/stations/2/scrapRate': 0.02 } }] };

describe.skipIf(!hasLocalPython())('where a number comes from', () => {
  let results;
  beforeAll(async () => { ({ results } = await runExperiment({ modelPath, params, ...experiment, runs: 2 })); }, 60_000);

  it('names the version, the change, the mode, the seeds, the shift, the model and the commit', () => {
    const source = sourceOf({ results, version: { n: 2, name: 'Version 2', line: 'x' }, scenario: 'a', git: { commit: 'abcdef1234567', changed: false }, documentRevision: 3, file: 'here.json' });
    expect(source).toMatchObject({
      version: { n: 2, name: 'Version 2' }, documentRevision: 3, configuration: { name: 'Fewer rejects', set: { '/stations/2/scrapRate': 0.02 } },
      mode: 'seeds', seeds: { first: 1, last: 2, count: 2 }, shift: { lengthHours: 8, plannedMinutes: 450 }, commit: 'abcdef1234', changed: false, file: 'here.json',
    });
    const { started, good, scrapped, inLine } = source.units;
    expect(started).toBeGreaterThan(3000);
    expect(good + scrapped + inLine).toBe(started);
    expect(source.model).toHaveLength(10);
  });

  it('gives a run a name of its own: the same for the same run, another for any difference', () => {
    expect(runId(structuredClone(results))).toBe(runId(results));
    const other = (change) => { const copy = structuredClone(results); change(copy); return runId(copy); };
    expect(new Set([runId(results), other((r) => { r.mode = 'deterministic'; }), other((r) => { r.seeds = [1, 3]; }), other((r) => { r.paramsHash = 'x'; }), other((r) => { r.scenarios.find(({ id }) => id === 'a').set = {}; })]).size).toBe(5);
  });

  it('runs a kept result again to the same numbers, and says which number differs', async () => {
    const kept = { params, experiment, results };
    expect(await recheck(kept, { modelPath })).toEqual({ same: true, differences: [], run: runId(results) });
    const wrong = structuredClone(kept);
    wrong.results.scenarios[0].kpis.output.mean += 1;
    expect(await recheck(wrong, { modelPath })).toMatchObject({ same: false, differences: [expect.anything()] });
  }, 60_000);
});
