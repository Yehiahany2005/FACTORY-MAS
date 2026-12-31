// Trial records (agent/sim/trials.mjs): kept whole, never over another, and rerun to the same numbers.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { GENERATED, REPO, lineParams, loadLine } from './params.mjs';
import { hasLocalPython, runExperiment } from './python.mjs';
import { gitState, makeTrial, rerunTrial, specHash, writeTrial } from './trials.mjs';

const LINE = 'toy-car-line-sonnet';
const modelPath = path.join(REPO, 'sim/models', LINE, 'model.py');
const modelText = readFileSync(modelPath, 'utf8');

describe('what a trial is made of', () => {
  it('hashes the documents by what they say, not by the order of their keys', () => {
    const documents = loadLine(path.join(GENERATED, LINE));
    const turned = { ...documents, lineSpec: Object.fromEntries(Object.entries(documents.lineSpec).reverse()) };
    expect(specHash(turned)).toBe(specHash(documents));
    expect(specHash({ ...documents, lineSpec: { ...documents.lineSpec, meta: {} } })).not.toBe(specHash(documents));
    expect(specHash(null)).toBeNull();
  });

  it('says which commit it ran on, and nothing outside a git folder', () => {
    expect(gitState()).toEqual({ commit: expect.stringMatching(/^[0-9a-f]{40}$/), changed: expect.any(Boolean) });
    expect(gitState(os.tmpdir())).toEqual({ commit: null, changed: null });
  });
});

describe.skipIf(!hasLocalPython())('a trial, for real', () => {
  const params = lineParams(LINE);
  const experiment = { compare: ['second-st3'], scenarios: [{ id: 'what-if-1', name: 'Quick repairs', kind: 'custom', set: { '/stations/1/breakdowns/0/mttr': 15 } }] };
  let dir;
  let results;
  beforeAll(async () => {
    dir = mkdtempSync(path.join(os.tmpdir(), 'trials-'));
    ({ results } = await runExperiment({ modelPath, params, ...experiment, runs: 3 }));
  }, 60_000);
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const make = (more = {}) => makeTrial({ name: 'Toy car, as built!', line: { id: LINE, name: params.name, version: 'original' }, params, modelText, experiment, results, at: new Date('2026-12-27T09:00:00Z'), ...more });

  it('holds the seeds, the shift, the hashes, the results and what came out', () => {
    expect(make()).toMatchObject({
      format: 'twinsim-trial', formatVersion: 1, date: '2026-12-27T09:00:00.000Z', seeds: [1, 2, 3], source: 'generated',
      shift: { perWeek: 10, target: { perShift: 1530 } }, hashes: { model: results.modelHash, params: results.paramsHash }, outcome: expect.stringMatching(/^16\d\d(\.\d+)? good units a shift, target 1530 reached in 100 % of the runs$/),
    });
    expect(() => make({ name: ' ' })).toThrow(/Name the trial/);
    expect(() => make({ source: 'magic' })).toThrow(/source is one of/);
    expect(() => make({ modelText: `${modelText}\n` })).toThrow(/model changed/);
  });

  it('is a file of its own, never written over another', () => {
    const files = [writeTrial(make(), { dir }), writeTrial(make(), { dir })];
    expect(files.map((file) => path.basename(file))).toEqual(['2026-12-27-toy-car-as-built.json', '2026-12-27-toy-car-as-built-2.json']);
    expect(JSON.parse(readFileSync(files[0], 'utf8'))).toEqual(JSON.parse(JSON.stringify(make())));
  });

  it('runs again to the same numbers, and says where they differ when they don\'t', async () => {
    const trial = JSON.parse(readFileSync(writeTrial(make({ name: 'again' }), { dir }), 'utf8'));
    const again = await rerunTrial(trial, { mode: 'local' });
    expect(again).toMatchObject({ same: true, differences: [] });
    const other = structuredClone(trial);
    other.results.week.output = { ...other.results.week.output, mean: 1 };
    expect(await rerunTrial(other, { mode: 'local' })).toMatchObject({ same: false, differences: [expect.stringMatching(/^\/week\/output\/mean: 1 → /)] });
    await expect(rerunTrial({ ...trial, model: `${trial.model}#` }, { mode: 'local' })).rejects.toThrow(/file was changed/);
    await expect(rerunTrial({}, { mode: 'local' })).rejects.toThrow(/not a trial/);
  }, 60_000);
});
