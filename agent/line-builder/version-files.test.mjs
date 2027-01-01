// A changed line, written as a copy and checked against itself three ways (step 2): the documents,
// what SimPy is told and the 3D scene must say the same, and SimPy must do what the 3D does.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { applyChanges } from '../sim/changes.mjs';
import { layoutDiff } from '../sim/layout-diff.mjs';
import { GENERATED, REPO, buildParams, loadLine } from '../sim/params.mjs';
import { hasLocalPython, runPython } from '../sim/python.mjs';
import { validateModel } from '../sim/validator.mjs';
import { modelFor, versionSlug, writeVersion } from './version-files.mjs';

const TOY = 'toy-car-line-sonnet';
const parent = path.join(GENERATED, TOY);
const parentModel = path.join(REPO, 'sim/models', TOY, 'model.py');
const { lineSpec, stationSpecs } = loadLine(parent);
const docs = { lineSpec, stationSpecs };
const [drill, axle, check] = lineSpec.stations.map(({ id }) => id);
// The stations' imports are relative, so a copy only runs two folders below src/station/.
const DRAFTS = path.join(REPO, 'src/station/drafts');
const made = [];
const work = mkdtempSync(path.join(tmpdir(), 'version-'));
afterAll(() => { [...made, work].forEach((folder) => rmSync(folder, { recursive: true, force: true })); });

function version(name, changes) {
  const changed = applyChanges(docs, changes);
  expect(changed.problems).toEqual([]);
  const to = path.join(DRAFTS, `test-${process.pid}-${name}`);
  made.push(to);
  const written = writeVersion({ from: parent, to, docs: changed.docs, n: 2 });
  return { to, docs: changed.docs, ...written };
}

/** The comparison and the 3D run in a process of their own, as the server does it. */
function look(folder, name) {
  const [json, twin] = [path.join(work, `${name}.json`), path.join(work, `${name}.twin.json`)];
  execFileSync('node', ['--no-warnings', '--import', './agent/spec-writer/register-json.mjs', 'scripts/layout-diff.mjs', folder, '--no-sim', '--json', json, '--twin-out', twin], { cwd: REPO, stdio: 'pipe' });
  return { diff: JSON.parse(readFileSync(json, 'utf8')), twin };
}

describe('a version of the toy car line', () => {
  it('names its folder by the line and the number', () => {
    expect(versionSlug(TOY, 2)).toBe('toy-car-line-sonnet-v2');
  });

  const CASES = [
    ['places', 'fewer places on a belt', [{ target: `belt:${drill}`, field: 'capacity', to: 2 }]],
    ['longer', 'more places than fit, so a longer belt', [{ target: `belt:${axle}`, field: 'capacity', to: 9 }]],
    ['no-last', 'the last station taken out', [{ target: check, field: 'remove', to: null }]],
    ['no-first', 'the first station taken out', [{ target: drill, field: 'remove', to: null }]],
    ['only', 'only the middle station left', [{ target: drill, field: 'remove', to: null }, { target: check, field: 'remove', to: null }]],
    ['faster', 'a faster step', [{ target: check, field: `step:${stationSpecs[check].process.steps.find((step) => step.duration > 0 && !['conveyorTravel', 'pickPlace', 'driveScrews'].includes(step.action)).id}`, to: 0.6 }]],
    ['twice', 'a second machine in the middle', [{ target: axle, field: 'machines', to: 2 }]],
    ['bin', 'a bin for bad units behind a station that never rejects', [{ target: axle, field: 'scrapRate', to: 0.05 }]],
    ['together', 'three machines at the start with a bin each, a longer belt and quicker repairs', [{ target: drill, field: 'machines', to: 3 }, { target: drill, field: 'scrapRate', to: 0.05 }, { target: `belt:${axle}`, field: 'capacity', to: 9 }, { target: drill, field: 'mttr:0', to: 20 }]],
  ];

  it.skipIf(!hasLocalPython()).each(CASES)('%s: %s is the same in the document, SimPy and 3D', async (name, _about, changes) => {
    const { to, docs: after, missing } = version(name, changes);
    expect(missing).toEqual([]);
    const { diff, twin } = look(to, name);
    expect(diff.rows.filter((row) => !row.ok)).toEqual([]);
    expect(diff).toMatchObject({ mismatches: 0, checked: 'documents, params and 3D' });
    expect((await runPython('summarize.py', [twin])).code).toBe(0);
    const model = path.join(work, `${name}.py`);
    writeFileSync(model, modelFor({ parentModel, before: lineSpec, after: after.lineSpec }).text);
    const checked = await validateModel({ modelPath: model, params: buildParams(loadLine(to)), twinLog: JSON.parse(readFileSync(twin, 'utf8')) });
    expect(checked.problems).toEqual([]);
    expect(checked.ok).toBe(true);
  }, 90_000);

  it('leaves the line it came from alone, takes the removed station\'s files out and has ids of its own', () => {
    const before = readdirSync(parent, { recursive: true }).map(String).sort();
    const { to } = version('files', [{ target: check, field: 'remove', to: null }]);
    expect(readdirSync(parent, { recursive: true }).map(String).sort()).toEqual(before);
    expect(existsSync(path.join(to, 'st3'))).toBe(false);
    expect(readdirSync(path.join(to, 'line/stations')).sort()).toEqual(['st1.json', 'st2.json']);
    const manifest = readFileSync(path.join(to, 'line/manifest.js'), 'utf8');
    expect(manifest).toContain(`id: "${path.basename(to)}"`);
    expect(manifest).toContain('(version 2)"');
    expect(readFileSync(path.join(to, 'st1/manifest.js'), 'utf8')).toContain(`id: '${path.basename(to)}-st1'`);
  });

  it('moves a station to its new code, and leaves the names in its code alone', () => {
    const { to, missing } = version('renamed', [{ target: check, field: 'code', to: 'ST0' }, { target: axle, field: 'code', to: 'ST3' }]);
    expect(missing).toEqual([]);
    expect(readdirSync(to).filter((name) => name.startsWith('st')).sort()).toEqual(['st0', 'st1', 'st3']);
    const manifest = (folder) => readFileSync(path.join(to, folder, 'manifest.js'), 'utf8');
    expect(manifest('st0')).toContain(`id: '${path.basename(to)}-st0'`);
    expect(manifest('st3')).toContain(`id: '${path.basename(to)}-st3'`);
    const { diff } = look(to, 'renamed');
    expect(diff.rows.filter((row) => !row.ok)).toEqual([]);
  });

  it('says which stations still have to be built, and keeps the ones that were', () => {
    const { to } = version('new', []);
    const added = structuredClone(docs);
    added.lineSpec.stations.push({ ...added.lineSpec.stations[2], id: 'toy-car-line-look', code: 'ST4', name: 'Look', takes: added.lineSpec.stations[2].gives });
    added.stationSpecs['toy-car-line-look'] = stationSpecs[check];
    expect(writeVersion({ from: parent, to, docs: added, n: 2 }).missing).toEqual(['ST4']);
    expect(existsSync(path.join(to, 'line/manifest.js'))).toBe(false);
    execFileSync('cp', ['-R', path.join(to, 'st3'), path.join(to, 'st4')]);
    writeFileSync(path.join(to, 'st4/NOTES.md'), 'built for this version');
    expect(writeVersion({ from: parent, to, docs: added, n: 2, keep: ['st4'] }).missing).toEqual([]);
    expect(readFileSync(path.join(to, 'st4/NOTES.md'), 'utf8')).toBe('built for this version');
  });
});

describe('the matching report', () => {
  it('finds a belt SimPy was told wrong and a scene that was built otherwise', () => {
    const loaded = loadLine(parent);
    const params = buildParams(loaded);
    params.belts[0].capacity += 1;
    const { rows, mismatches } = layoutDiff({ ...loaded, params });
    expect(mismatches).toBe(1);
    expect(rows.find((row) => !row.ok).what).toBe('ST1 → ST2: places');
  });

  it('counts a station that is missing in SimPy', () => {
    const loaded = loadLine(parent);
    const params = buildParams(loaded);
    params.stations.pop();
    params.belts.pop();
    expect(layoutDiff({ ...loaded, params }).rows.filter((row) => !row.ok).map((row) => row.what)).toEqual(expect.arrayContaining(['Stations, in order', 'Belts, in order', 'Stations', 'Belts']));
  });
});

describe('the matching report on a line with its model', () => {
  const loaded = loadLine(parent);
  const params = buildParams(loaded);
  const nominal = JSON.parse(readFileSync(path.join(REPO, 'sim/models/toy-car-line-sonnet/nominal.log.json'), 'utf8'));
  const twin = JSON.parse(readFileSync(path.join(REPO, 'sim/models/toy-car-line-sonnet/twin-nominal.log.json'), 'utf8'));
  const wrong = (change) => {
    const given = structuredClone({ params, log: nominal, twin });
    change(given);
    return layoutDiff({ ...loaded, ...given }).rows.filter((row) => !row.ok).map((row) => `${row.group}: ${row.what}`);
  };

  it('agrees with itself in every picture', () => {
    const { rows, mismatches } = layoutDiff({ ...loaded, params, log: nominal, twin });
    expect(mismatches).toBe(0);
    expect([...new Set(rows.map((row) => row.group))]).toEqual(['IDs', 'Links', 'Capacities', 'Units', 'Counts']);
  });

  it.each([
    ['an id', ({ params: p }) => { p.stations[1].id = 'someone-else'; }, 'IDs: Station ids'],
    ['a link', ({ params: p }) => { p.belts[1].from = drill; }, 'Links: Belts, in order'],
    ['a capacity', ({ params: p }) => { p.belts[1].capacity = 4; }, 'Capacities: ST2 → ST3: places'],
    ['minutes for seconds', ({ params: p }) => { p.stations[0].phases.work.typical /= 60; }, 'Units: ST1: work (s)'],
    ['a run in milliseconds', ({ log }) => { log.events.forEach((event) => { event.t *= 1000; }); }, 'Units: ST1: work (s)'],
    ['a count', ({ log }) => { log.events = log.events.filter((event) => event.unit !== 20); }, 'Counts: Units in a run'],
    ['a run that takes another way', ({ log }) => { log.events = log.events.filter((event) => event.station !== axle); }, 'IDs: Station ids'],
  ])('finds %s that differs', (_name, change, row) => {
    expect(wrong(change)).toContain(row);
  });
});

describe('the chain model', () => {
  it.skipIf(!hasLocalPython())('does exactly what each line\'s own model does', async () => {
    const { runModel } = await import('../sim/python.mjs');
    const chain = path.join(REPO, 'agent/sim/chain-model.py');
    const lines = [[parent, parentModel], ...['dining-table-line-sonnet', 'bluetooth-speaker-line-opus'].map((line) => [path.join(GENERATED, line), path.join(GENERATED, line, 'sim/model.py')])];
    for (const [folder, modelPath] of lines) {
      const params = buildParams(loadLine(folder));
      const [own, ours] = await Promise.all([modelPath, chain].map((file) => runModel({ modelPath: file, params, seed: 7, options: { shift: true } })));
      expect(ours.log.events).toEqual(own.log.events);
    }
  }, 60_000);
});
