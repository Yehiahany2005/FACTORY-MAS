// Line versions (step 2), the whole way on Mock: the toy car line is copied into folders of the
// test's own, changed, tested, kept, made the default and gone back from. The real lines are only read.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import toyCarClarifier from './test-data/recordings/clarifier/toy-car-line.json';

const folders = vi.hoisted(() => {
  // Beside src/station/generated/, at the same depth: the lines import the kit from there.
  const root = `${process.cwd()}/src/station`;
  const made = { generated: `${root}/drafts-test-${process.pid}-kept`, drafts: `${root}/drafts-test-${process.pid}-edited` };
  process.env.TWINGEN_GENERATED = made.generated;
  process.env.TWINGEN_DRAFTS = made.drafts;
  return made;
});

const { hasLocalPython } = await import('../sim/python.mjs');
const { loadLine } = await import('../sim/params.mjs');
const { rerunTrial } = await import('../sim/trials.mjs');
const { extendProduct } = await import('../line-builder/version-files.mjs');
const { activeVersion } = await import('./active-version.mjs');
const { defaultCrew } = await import('./crew.mjs');
const { GATES } = await import('./graph.mjs');
const { Pipeline, stageOf, view } = await import('./pipeline.mjs');
const { REPO } = await import('./sandbox.mjs');
const { SavedEdits, baseOf } = await import('./saved-edits.mjs');
const { Hub, Store, newBuild } = await import('./store.mjs');
const { remapSettings } = await import('./versions.mjs');

const TOY = 'toy-car-line-sonnet';
const V = (n) => `${TOY}-v${n}`;
const SLOW = 120_000;

let root;
beforeAll(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'versions-'));
  mkdirSync(folders.drafts, { recursive: true });
  cpSync(path.join(REPO, 'src/station/generated', TOY), path.join(folders.generated, TOY), { recursive: true });
});
afterAll(() => [root, folders.generated, folders.drafts].forEach((folder) => rmSync(folder, { recursive: true, force: true })));

/** A finished build of the toy car line on Mock, in a store of its own. */
function setup(name) {
  const store = new Store({ dir: path.join(root, name) });
  const crew = defaultCrew();
  Object.values(crew.roles).forEach((role) => { role.runsOn = 'mock'; });
  const pipeline = new Pipeline({ store, hub: new Hub(), pool: null, crew: () => crew });
  const build = newBuild('Wooden toy car line');
  Object.assign(build.clarifier, { done: true, state: { brief: structuredClone(toyCarClarifier.log.at(-1).turn.brief) } });
  const { lineSpec, stationSpecs } = kept(TOY);
  build.spec = { kind: 'line', runsOn: 'mock', model: 'sonnet', mock: null, costUsd: 0, current: lineSpec, problems: [], warnings: [], lineProblems: [], lineWarnings: [], stations: lineSpec.stations.map(({ id, code }) => ({ id, code, current: stationSpecs[id], problems: [], warnings: [] })), history: [], proposal: null, thread: [] };
  build.build = { kind: 'line', line: TOY, status: 'passed', steps: [], finishedAt: '2026-12-16T10:00:00.000Z', sim: { status: 'accepted', runsOn: 'mock', folder: `sim/models/${TOY}`, finishedAt: '2026-12-16T10:00:00.000Z' } };
  store.add(build);
  return { store, crew, pipeline, build, versions: () => pipeline.version(build), shown: () => view(build).versions };
}

const kept = (line) => loadLine(path.join(folders.generated, line));

const [DRILL, CHECK] = ['toy-car-line-drill', 'toy-car-line-check'];
const buffer = (to) => ({ target: `belt:${DRILL}`, field: 'capacity', to });

describe('editing a line', () => {
  it('starts a draft with the first change, undoes step by step, and leaves nothing behind', async () => {
    const { build, versions, shown } = setup('edit');
    expect(shown()).toMatchObject({ default: 1, line: TOY, draft: null, list: [{ n: 1, name: 'Original' }] });
    expect(shown().options.map((row) => row.kind)).toContain('station');

    await versions().edit({ changes: [buffer(4)] });
    expect(shown().draft).toMatchObject({ n: 2, parent: 1, line: V(2), status: 'editing', affects: { label: 'scene' }, waiting: [], problems: [] });
    expect(shown().draft.steps.map((step) => step.text)).toEqual([expect.stringContaining('23 → 4')]);
    await versions().edit({ changes: [{ target: CHECK, field: 'scrapRate', to: 0.02 }] });
    expect(build.versions.draft.steps).toHaveLength(2);
    expect(build.versions.draft.spec.stations[2].current.meta.status).toBe('draft');

    versions().undo();
    expect(build.versions.draft.steps).toHaveLength(1);
    const { current, stations } = build.versions.draft.spec;
    expect(stations[2].current.process.outcomes.map((outcome) => outcome.share)).toEqual([0.95, 0.05]);
    expect(current.belt.buffers ?? current.layout).toBeTruthy();
    versions().undo();
    expect(shown().draft).toBeNull();
    expect(() => versions().undo()).toThrow();
    // The line itself was only read.
    expect(kept(TOY)).toEqual(loadLine(path.join(REPO, 'src/station/generated', TOY)));
  });

  it('refuses in words, and a refused first change leaves no empty draft', async () => {
    const { build, versions } = setup('refused');
    expect(() => versions().edit({ changes: [{ target: CHECK, field: 'scrapRate', to: 5 }] })).toThrow('between 0 % and 50 %');
    expect(() => versions().edit({ changes: [] })).toThrow('Say what to change');
    expect(() => versions().request('make the drill blue')).toThrow('Line Edits');
    expect(build.versions.draft).toBeNull();
    expect(build.versions.next).toBe(2);
    expect(() => versions().test()).toThrow('Change something first');
    expect(build.versions.draft).toBeNull();
    expect(() => versions().keep()).toThrow('no version to keep');
  });

  it('reads a change from words, and turns a what-if into a version', async () => {
    const { build, versions } = setup('words');
    await versions().request('Set the scrap of ST3 to 2 %');
    expect(build.versions.draft.steps[0].text).toBe('ST3 scrap: 5 % → 2 %');
    const folder = path.join(folders.drafts, build.versions.draft.line);
    expect(existsSync(folder)).toBe(true); // the number is taken
    versions().discard();
    expect(build.versions.draft).toBeNull();
    expect(existsSync(folder)).toBe(false);
    await versions().edit({ set: { '/belts/0/capacity': 6 } });
    expect(build.versions.draft.steps[0]).toMatchObject({ source: 'whatif', text: expect.stringContaining('23 → 6') });
    versions().discard();

    // An upgrade tried in the simulation, as its changes: the camera's check only, and only once.
    const camera = [{ target: CHECK, field: 'step:camera-check', from: 3, to: 1.5, source: 'upgrade' }];
    await versions().edit({ changes: [...camera, { target: CHECK, field: 'scrapRate', to: 0.05, source: 'whatif' }] });
    expect(build.versions.draft.steps[0]).toMatchObject({ source: 'upgrade', text: 'ST3 Camera checking four wheels: 3 → 1.5 s' }); // the scrap was 5 % already
    expect(() => versions().edit({ changes: camera })).toThrow('Ask again');

    // Two machines and a bin: the program writes both into the line.
    await versions().edit({ changes: [{ target: CHECK, field: 'machines', to: 2, source: 'upgrade' }, { target: DRILL, field: 'scrapRate', to: 0.02, source: 'whatif' }] });
    expect(build.versions.draft.steps.map(({ text }) => text)).toContain('ST3 machines: 1 → 2; ST1 scrap: 0 % → 2 %');
  });

  it('settles a draft the server stopped in the middle of', async () => {
    const { store, build, versions } = setup('restart');
    await versions().edit({ changes: [buffer(4)] });
    Object.assign(build.versions.draft, { status: 'testing', test: { status: 'running', phase: 'model', checks: [] } });
    store.save(build);
    const again = new Store({ dir: store.dir }).get(build.id);
    expect(again.versions.draft).toMatchObject({ status: 'editing', error: expect.stringContaining('stopped'), test: { status: 'failed' }, steps: [{}] });
  });

  it('is offered once the line is built', () => {
    const { build } = setup('gate');
    expect(stageOf(build)).toBe('done');
    expect(GATES.done).toEqual(expect.arrayContaining(['version/edit', 'version/request', 'version/default']));
    build.build.status = 'needsAttention';
    expect(view(build).versions).toBeNull();
  });
});

// Side by side: each has a build of its own, and a version number nobody else gets.
describe.skipIf(!hasLocalPython()).concurrent('a version, all the way', () => {
  it('a smaller buffer: tested, kept, made the default, and back', async () => {
    const { build, versions, shown, pipeline } = setup('buffer');
    await versions().edit({ changes: [buffer(4)] });
    expect(() => versions().keep()).toThrow('Test the version first');
    await versions().test();
    expect(build.error).toBeNull();
    const { test, line, n } = build.versions.draft;
    expect(test.checks.filter((check) => !check.ok)).toEqual([]);
    expect(test).toMatchObject({ status: 'passed', diff: { mismatches: 0 }, model: 'parent' });
    expect(test.compare.rows.find((row) => row.key === 'output').after).toMatchObject({ n: 30 });

    versions().keep({ reason: 'less space' });
    expect(existsSync(path.join(folders.drafts, line))).toBe(false);
    expect(kept(line).lineSpec.meta.status).toBe('approved');
    expect(shown()).toMatchObject({ default: n, draft: null, list: [{ n: 1 }, { n, reason: 'less space', documents: expect.arrayContaining([expect.any(String)]), test: { mismatches: 0, matching: { mismatches: 0, checked: 'documents, params, SimPy run and 3D' } } }] });
    const { source } = shown().list[1].test.compare;
    expect(source).toMatchObject({ line, version: { n }, seeds: { first: 1, last: 30, count: 30 } });
    expect(source.units.good + source.units.scrapped + source.units.inLine).toBe(source.units.started);
    expect(existsSync(path.join(REPO, source.file))).toBe(true);
    expect(view(build).simulation).toMatchObject({ line, version: { n } });

    // The one kept last is in use; going back removes nothing.
    versions().makeDefault({ n: 1, reason: 'as it was' });
    expect(shown().list).toHaveLength(2);

    // What the user set stays with its station; what the version's document now says is dropped, in words.
    const simulation = pipeline.simulation(build);
    simulation.ready();
    build.simulation.settings = { operations: null, economics: null, line: { '/belts/0/capacity': 4, '/stations/2/scrapRate': 0.1 } };
    expect(() => versions().makeDefault({ n })).toThrow('Say why');
    versions().makeDefault({ n, reason: 'it makes the same with less space' });
    expect(activeVersion(build)).toMatchObject({ n, line: line, runsIn: 'local' });
    expect(view(build).simulation).toMatchObject({ line: line, builtLine: line, version: { n }, overview: null, settings: { line: { '/stations/2/scrapRate': 0.1 } } });
    expect(shown().history.slice(-1)).toEqual([expect.objectContaining({ from: 1, to: n, reason: 'it makes the same with less space', dropped: [expect.stringContaining('document now says')] })]);

    // A run, its log and a trial are of the version now.
    await pipeline.simExperiment(build);
    expect(build.error).toBeNull();
    expect((await pipeline.lineSimLog(line))?.build).toBe(build.id);
    expect((await pipeline.lineSimLog(TOY))?.build).not.toBe(build.id);
    expect(view(build).simulation.overview.status).toBe('done');

    // Its number followed back to its run: run again it is the same, and one report covers every stage.
    const from = () => view(build).simulation.overview.source;
    expect(from()).toMatchObject({ line, version: { n }, configuration: { set: {} }, shift: { plannedMinutes: 450 }, units: { started: expect.any(Number) } });
    expect(readFileSync(path.join(REPO, from().file), 'utf8')).toContain('"results"');
    await pipeline.simRecheck(build, { result: 'overview' });
    expect(build.error).toBeNull();
    expect(view(build).simulation.checked[from().run]).toMatchObject({ same: true, differences: [] });
    await pipeline.simMatch(build);
    expect(view(build).simulation.matching).toMatchObject({ version: { n }, mismatches: 0, error: null, checked: 'documents, params, SimPy run and 3D' });
    await pipeline.simRecheck(build, { result: 'gone' });
    expect(build.error?.message ?? build.error).toContain('run it again first');
    build.error = null;
    pipeline.trialsDir = path.join(root, 'trials');
    pipeline.simTrial(build, { name: 'On the version' });
    const [trial] = readdirSync(pipeline.trialsDir);
    expect(JSON.parse(readFileSync(path.join(pipeline.trialsDir, trial), 'utf8')).line).toMatchObject({ id: line, version: `v${n}` });

    // The next one is made from it.
    await versions().edit({ changes: [{ target: CHECK, field: 'scrapRate', to: 0.02 }] });
    expect(build.versions.draft).toMatchObject({ parent: n, parentLine: line });
    expect(build.versions.draft.spec.current.meta.revision).toBeGreaterThan(kept(line).lineSpec.meta.revision);
    versions().discard();

    versions().makeDefault({ n: 1, reason: 'back to the original' });
    expect(view(build).simulation).toMatchObject({ line: TOY, version: { n: 1 }, settings: { line: { '/stations/2/scrapRate': 0.1 } } });
    expect(() => versions().makeDefault({ n: 1, reason: 'again' })).toThrow('already');
    expect(() => versions().makeDefault({ n: 9, reason: 'none' })).toThrow('no version 9');
  }, SLOW);

  it('the Optimizer: found, explained, saved as a trial, built as a version, made the default', async () => {
    const { build, versions, pipeline } = setup('optimizer');
    pipeline.simPace = 0;
    pipeline.trialsDir = path.join(root, 'optimizer-trials');
    const shownSim = () => view(build).simulation;
    const { starts } = shownSim().optimizer;
    expect(starts).toMatchObject([{ n: 1, default: true, goals: expect.any(Array) }]);
    // Small on purpose: one belt.
    const settings = { goal: 'leadTime', levers: Object.fromEntries(starts[0].levers.map(({ id }) => [id, id === `buffer:${DRILL}` ? { on: true, min: 5, max: 23 } : { on: false }])) };
    expect(() => pipeline.simOptimize(build, { settings: { ...settings, goal: 'co2' } })).toThrow('best');
    expect(() => pipeline.simOptimizeStop(build)).toThrow('No search');

    // Stopped, it leaves nothing running and nothing found.
    const search = pipeline.simOptimize(build, { settings });
    await vi.waitFor(() => { if (!pipeline.searches.size) throw new Error('not yet'); });
    pipeline.simOptimizeStop(build);
    await search;
    expect(shownSim().optimizer.last).toMatchObject({ status: 'stopped', result: null });

    await pipeline.simOptimize(build, { settings });
    expect(build.error).toBeNull();
    const { last } = shownSim().optimizer;
    expect(last).toMatchObject({ status: 'done', version: { n: 1 }, result: { goal: 'leadTime', search: { every: true, seeds: [401, 405] }, check: { seeds: [1, 30] }, fresh: { seeds: [101, 130] }, verdict: { id: 'confirmed', ok: true } } });
    const { winner, verdict } = last.result;
    expect(winner.changes.every((change) => change.source === 'optimizer')).toBe(true);
    expect(verdict.gain.high).toBeLessThan(0);

    // A trial of its fresh shifts runs again to the same numbers.
    pipeline.simTrial(build, { name: 'Optimized', optimizer: true });
    const [file] = readdirSync(pipeline.trialsDir);
    const trial = JSON.parse(readFileSync(path.join(pipeline.trialsDir, file), 'utf8'));
    expect(trial).toMatchObject({ source: 'optimized', seeds: expect.arrayContaining([101, 130]), tried: { by: 'optimizer', search: { goal: 'leadTime', cost: winner.cost } }, experiment: { firstSeed: 101 } });
    expect(await rerunTrial(trial, { mode: 'local' })).toMatchObject({ differences: [], same: true });

    // The Analyst takes it apart, on Mock.
    await pipeline.simAnalystMessage(build, { text: 'Explain the Optimizer\'s result.' });
    await pipeline.simAnalystRun(build);
    expect(build.simulation.analyst).toMatchObject({ status: 'reported', unknown: [], report: { answer: expect.stringContaining('lead time') } });

    // Beside an upgrade: what tuning gains and what the machine gains, on the same shifts.
    await pipeline.simOptimizeUpgrade(build, { id: 'repair-st1' });
    expect(build.error).toMatch(/tunes repairs and belts already/);
    await pipeline.simOptimizeUpgrade(build, { id: 'second-st3' });
    expect(build.error).toBeNull();
    const { four } = shownSim().optimizer.last;
    expect(four).toMatchObject({ status: 'done', upgrade: { id: 'second-st3', kind: 'machine' }, seeds: [101, 130], rows: [{ id: 'current' }, { id: 'optimized' }, { id: 'upgraded', price: expect.any(Number) }, { id: 'both' }] });
    expect(four.split.tuning.leadTimeMean.mean + four.split.machine.leadTimeMean.mean).toBeCloseTo(four.rows[3].vsBase.leadTimeMean.mean, 2);
    expect(four.split.machine.output.low).toBeGreaterThan(100);
    expect(four.rows[1].kpis.leadTimeMean.mean).toBeCloseTo(last.result.fresh.winner.leadTimeMean.mean, 6);

    // Built and made the default, like any other change; then it can be tuned again, from either.
    await versions().edit({ changes: winner.changes });
    await versions().test();
    expect(build.versions.draft.test).toMatchObject({ status: 'passed', diff: { mismatches: 0 } });
    const { n } = build.versions.draft;
    versions().keep({ reason: 'optimized' });
    expect(shownSim()).toMatchObject({ version: { n }, optimizer: { last: null, starts: [{ n: 1, default: false }, { n, default: true }] } });
    expect(shownSim().optimizer.starts[1].levers.find((lever) => lever.id === `buffer:${DRILL}`).now).toBeLessThan(23);
  }, 2 * SLOW);

  it('the Optimizer with two goals: a curve, and another point of it taken', async () => {
    const { build, pipeline } = setup('optimizer-two');
    const last = () => view(build).simulation.optimizer.last;
    const { starts } = view(build).simulation.optimizer;
    const settings = { goal: 'leadTime', secondGoal: 'cost', levers: Object.fromEntries(starts[0].levers.map(({ id, kind }) => [id, { on: id === `buffer:${DRILL}` || kind === 'repair', ...(id === `buffer:${DRILL}` ? { min: 5, max: 23 } : {}) }])) };
    const seen = [];
    const publish = pipeline.publish.bind(pipeline);
    pipeline.publish = (about) => { const run = about.simulation?.optimizer; if (run?.points) seen.push([run.points.length, run.track.length]); return publish(about); };
    await pipeline.simOptimize(build, { settings });
    expect(build.error).toBeNull();
    expect(seen.length).toBeGreaterThan(1);
    expect(last()).not.toHaveProperty('points');
    const { front, winner } = last().result;
    expect(front.length).toBeGreaterThan(1);
    expect(winner.id).toBe(front.find((point) => point.suggested).id);
    const other = front.find((point) => !point.suggested);
    await pipeline.simOptimizePick(build, { id: other.id });
    expect(build.error).toBeNull();
    expect(last().result).toMatchObject({ winner: { id: other.id, cost: other.cost }, verdict: other.verdict });
    expect(last().result.fresh.winner.leadTimeMean.mean).toBeCloseTo(other.kpis.leadTimeMean.mean, 6);
    expect(last().source.run).toBeTruthy();
    await pipeline.simOptimizePick(build, { id: 'c99' });
    expect(build.error).toMatch(/not on the curve/);
  }, 2 * SLOW);

  it('the Optimizer\'s settings from a sentence: nothing changes before you say yes', async () => {
    const { build, pipeline } = setup('optimizer-words');
    const sim = () => view(build).simulation.optimizer;
    await pipeline.simOptimizeWords(build, { text: 'Shortest lead time, only the belts' });
    expect(sim()).toMatchObject({ settings: { goal: 'throughput' }, words: { problem: null, says: expect.arrayContaining(['Goal: shortest lead time']) } });
    await pipeline.simOptimizeWords(build, { accept: true });
    expect(sim()).toMatchObject({ settings: { goal: 'leadTime' }, words: null });
    expect(sim().starts[0].levers.filter((lever) => lever.on).map((lever) => lever.kind)).toEqual(['buffer', 'buffer']);
    // The settings form leaves them alone.
    pipeline.simSettingsSave(build, { operations: null, economics: null, line: null });
    expect(sim().settings.goal).toBe('leadTime');
    await pipeline.simOptimizeWords(build, { text: 'something else' });
    expect(sim().words).toMatchObject({ settings: null, problem: expect.stringContaining('plain sentences') });
  });

  it('a station less: gone from the document, SimPy and the 3D', async () => {
    const { build, versions } = setup('remove');
    await versions().edit({ changes: [{ target: CHECK, field: 'remove', to: null }] });
    expect(build.versions.draft.spec.current.stations.map((station) => station.code)).toEqual(['ST1', 'ST2']);
    await versions().test();
    expect(build.error).toBeNull();
    const { test, line } = build.versions.draft;
    expect(test.checks.filter((check) => !check.ok)).toEqual([]);
    expect(test).toMatchObject({ status: 'passed', diff: { mismatches: 0 }, model: 'program' });
    versions().keep({});
    expect(kept(line).lineSpec.stations.map((station) => station.code)).toEqual(['ST1', 'ST2']);
    expect(JSON.parse(readFileSync(path.join(folders.generated, line, 'sim/params.json'), 'utf8')).stations.map((station) => station.code)).toEqual(['ST1', 'ST2']);
  }, SLOW);

  it('an inspection station more: asked in words, accepted, built from the team\'s, tested, kept', async () => {
    const { build, versions, shown } = setup('add');
    await versions().request('Add a camera station after ST3 that inspects the finished car');
    expect(build.error).toBeNull();
    expect(shown().draft.proposal).toMatchObject({ affects: { label: 'build' }, problems: [] });
    expect(() => versions().edit({ changes: [buffer(4)] })).toThrow('Accept or reject');
    versions().decide(false);
    expect(build.versions.draft).toBeNull();

    await versions().request('Add a camera station after ST3 that inspects the finished car');
    versions().decide(true);
    const { draft } = build.versions;
    expect(draft.spec.current.stations.map((station) => station.code)).toEqual(['ST1', 'ST2', 'ST3', 'ST4']);
    expect(shown().draft.waiting).toHaveLength(1);
    expect(() => versions().test()).toThrow('Build ST4 first');
    await versions().buildStations();
    expect(build.error).toBeNull();
    expect(shown().draft.waiting).toEqual([]);
    await versions().test();
    expect(build.error).toBeNull();
    expect(draft.test.checks.filter((check) => !check.ok)).toEqual([]);
    expect(draft.test).toMatchObject({ status: 'passed', diff: { mismatches: 0 }, model: 'program' });
    versions().keep({});
    expect(existsSync(path.join(folders.generated, draft.line, 'st4/index.js')) || existsSync(path.join(folders.generated, draft.line, 'st4'))).toBe(true);
    expect(view(build).simulation.stations.map((station) => station.code)).toEqual(['ST1', 'ST2', 'ST3', 'ST4']);
  }, SLOW);

  it('on Mock, says what it can\'t build', async () => {
    const { build, versions } = setup('mock-limits');
    await versions().request('Add a station after ST1 that paints the car red');
    expect(build.versions.draft?.spec.proposal ?? null).toBeNull();
    expect(build.versions.draft?.spec.thread.at(-1).message ?? build.error).toContain('camera inspection');
  });
});

describe('a look the Part editor saved', () => {
  it('is a new version each time, the newest in use, and keeps the results of the one it was made from', () => {
    const { build, versions, shown, pipeline } = setup('looks');
    const [line, next] = [`${TOY}-edited`, `${TOY}-edited-2`];
    [line, next].forEach((name) => cpSync(path.join(folders.generated, TOY), path.join(folders.generated, name), { recursive: true }));
    const { stamp } = activeVersion(build);
    pipeline.savedLooks(build, line, { from: TOY, changes: ['paint it blue'], documents: ['Looks: blue'] });
    pipeline.savedLooks(build, line);
    expect(shown().list).toMatchObject([{ n: 1 }, { n: 2, kind: 'looks', parent: 1, line, changes: ['paint it blue'], documents: ['Looks: blue'] }]);
    expect(activeVersion(build)).toMatchObject({ n: 2, line, stamp, sim: `sim/models/${TOY}` });
    pipeline.savedLooks(build, next, { from: line });
    expect(shown()).toMatchObject({ default: 3, list: [{ n: 1 }, { n: 2 }, { n: 3, parent: 2, line: next }] });
    expect(shown().history.map(({ from, to }) => [from, to])).toEqual([[1, 2], [2, 3]]);
    expect(view(build).simulation).toMatchObject({ line: next, builtLine: next });
    expect(versions().addLooks('another-line-edited')).toBeNull();
    // An edit of the numbers keeps the look.
    return versions().edit({ changes: [buffer(4)] }).then(() => {
      expect(build.versions.draft).toMatchObject({ parent: 3, parentLine: next });
      versions().discard();
    });
  });

  it('of two builds of one saved run, both stay', () => {
    const file = path.join(root, 'two.json');
    const [one, two] = ['two-a', 'two-b'].map((name) => {
      const made = setup(name);
      Object.assign(made.build.build, { mock: 'toy', runsOn: 'mock' });
      made.pipeline.savedEdits = new SavedEdits(file);
      return made;
    });
    const names = [11, 12].map((n) => `${TOY}-edited-${n}`);
    names.forEach((name) => cpSync(path.join(folders.generated, TOY), path.join(folders.generated, name), { recursive: true }));
    one.pipeline.savedLooks(one.build, names[0]);
    two.pipeline.savedLooks(two.build, names[1]);
    one.pipeline.rememberEdits(one.build);
    expect(new SavedEdits(file).get('toy').versions.list.map(({ n, line }) => [n, line])).toEqual([[2, names[0]], [3, names[1]]]);
  });

  it('reads the older files: a look beside the versions, and "play the original"', () => {
    const file = path.join(root, 'older.json');
    const look = `${TOY}-edited`;
    const older = { at: 'a', folder: 'x', line: TOY, look, versions: null, simulation: null };
    writeFileSync(file, JSON.stringify({ on: { ...older, off: false }, off: { ...older, off: true } }));
    const edits = new SavedEdits(file);
    expect(edits.get('on').versions).toMatchObject({ default: 2, next: 3, list: [{ n: 2, line: look }] });
    expect(baseOf(edits.get('on'))).toEqual({ line: look, n: 2 });
    expect(edits.get('off').versions).toMatchObject({ default: 1, list: [{ n: 2 }] });
  });

  it('is changed further by live agents, whatever the crew replays', () => {
    const { build, pipeline } = setup('live');
    build.build.runsOn = 'mock';
    expect(pipeline.changeConfig(build, 'specWriter').runsOn).toBe('mock');
    pipeline.liveChanges = true;
    expect(pipeline.changeConfig(build, 'specWriter')).toMatchObject({ runsOn: 'subscription', model: 'sonnet', mock: null });
  });
});

describe('the page\'s own numbers on another version', () => {
  const params = (...ids) => ({ stations: ids.map((id) => ({ id, scrapRate: 0, breakdowns: [{ name: `${id} jam`, mttr: 60 }] })), belts: ids.slice(1).map((to, i) => ({ from: ids[i], to, capacity: 5 })) });

  it('follow their station, and are dropped, in words, when it is gone', () => {
    const record = {
      settings: { operations: { lengthHours: 8 }, economics: null, line: { '/stations/2/scrapRate': 0.1, '/stations/1/scrapRate': 0.2, '/belts/1/capacity': 3 } },
      saved: [{ name: 'good', set: { '/stations/2/breakdowns/0/mttr': 30 } }, { name: 'half', set: { '/stations/2/scrapRate': 0.3, '/stations/1/scrapRate': 0.3 } }],
    };
    const { settings, saved, dropped } = remapSettings(record, params('a', 'b', 'c'), params('a', 'c'));
    expect(settings).toEqual({ operations: { lengthHours: 8 }, economics: null, line: { '/stations/1/scrapRate': 0.1 } });
    expect(saved).toEqual([{ name: 'good', set: { '/stations/1/breakdowns/0/mttr': 30 } }]);
    expect(dropped).toEqual([expect.stringContaining('Your numbers'), expect.stringContaining('"half"')]);
  });
});

describe('the product of a version', () => {
  it('shows a stage added later as the stage it follows, also after a second one', async () => {
    const folder = path.join(folders.drafts, 'product-test/product');
    cpSync(path.join(folders.generated, TOY, 'product'), folder, { recursive: true });
    const { lineSpec } = kept(TOY);
    const add = (spec, stage) => { const next = structuredClone(spec); next.product.stages.push({ ...next.product.stages.at(-1), stage }); return next; };
    const [first, last] = [lineSpec.product.stages[0].stage, lineSpec.product.stages.at(-1).stage];
    const once = add(lineSpec, 'inspected');
    expect(extendProduct(folder, lineSpec, once)).toBe(true);
    expect(extendProduct(folder, once, add(once, 'packed'))).toBe(true);
    const text = readFileSync(path.join(folder, 'index.js'), 'utf8');
    expect(JSON.parse(text.match(/const LIKE = (.*);/)[1])).toEqual({ inspected: last, packed: last });
    const product = await import(/* @vite-ignore */ path.join(folder, 'index.js'));
    expect(product.STAGES).toEqual(expect.arrayContaining([first, last, 'inspected', 'packed']));
    const unit = product.createProduct({ stage: first });
    product.setStage(unit, 'packed');
    expect(unit.stage).toBe('packed');
  });
});

describe('a live build of a version\'s station', () => {
  it('writes into the draft and reads the line there (dry run, no agent)', () => {
    const line = 'dry-run-line';
    cpSync(path.join(folders.generated, TOY), path.join(folders.drafts, line), { recursive: true });
    const spec = path.join(folders.drafts, line, 'line/stations/st3.json');
    const said = execFileSync('bash', ['agent/pilot/run-pilot.sh', 'sonnet', '--line', line, '--station', spec], { cwd: REPO, encoding: 'utf8', env: { ...process.env, TWINGEN_LINES_DIR: folders.drafts, TWINGEN_PILOT_DRY_RUN: '1' } });
    expect(said).toContain(`writes ${path.join(folders.drafts, line, 'st3')}`);
    expect(said).toContain(`${path.join(folders.drafts, line, 'product')}:/work/src/station/generated/${line}/product:ro`);
  });
});

describe('what is saved on a saved run', () => {
  it('is there again in a new build of it, after the first one is deleted, until the original is chosen', () => {
    const first = setup('saved-first');
    const file = path.join(root, 'edits.json');
    const [look, version] = [`${TOY}-edited-7`, `${TOY}-v7`];
    [look, version].forEach((line) => cpSync(path.join(folders.generated, TOY), path.join(folders.generated, line), { recursive: true }));
    const on = ({ build, pipeline }) => { build.build.mock = 'toy-car-line'; build.build.startedAt = 'a'; build.build.runsOn = 'mock'; pipeline.savedEdits = new SavedEdits(file); };
    on(first);
    first.pipeline.savedLooks(first.build, look);
    const own = path.relative(REPO, first.store.folder(first.build.id));
    first.build.versions.list.push({ n: 7, name: 'Version 7', kind: 'edit', parent: 2, line: version, sim: `${own}/versions/v7/sim`, runsIn: 'local', stamp: 'a', at: 'a', changes: ['x'] });
    [path.join(folders.generated, version, 'sim'), path.join(REPO, own, 'versions/v7/sim')].forEach((to) => cpSync(path.join(REPO, 'sim/models', TOY), to, { recursive: true }));
    first.versions().makeDefault({ n: 7, reason: 'better' });
    first.build.simulation = { settings: { operations: null, economics: null, line: null }, saved: [{ id: 's1', name: 'Fast', set: {} }] };
    first.pipeline.rememberEdits(first.build);
    first.store.remove(first.build.id);

    const again = (name) => {
      const next = setup(name);
      on(next);
      next.pipeline.startEdits(next.build);
      return next;
    };
    const second = again('saved-second');
    expect(second.build.build).toMatchObject({ edited: look, savedEdits: { current: 7, versions: [{ n: 1 }, { n: 2, line: look }, { n: 7 }] } });
    // No edits were made while it played: it only gets back what was saved.
    second.pipeline.saveLook(second.build);
    expect(second.shown()).toMatchObject({ default: 7, line: version, list: [{ n: 1 }, { n: 2, kind: 'looks', line: look }, { n: 7, line: version }] });
    expect(second.build.simulation.saved).toMatchObject([{ name: 'Fast' }]);
    const { sim } = second.build.versions.list.at(-1);
    expect(sim).toContain(second.build.id);
    expect(existsSync(path.join(REPO, sim, 'model.py'))).toBe(true);

    // Going back removes nothing: the finished build shows the original at once, and so does the next run.
    second.pipeline.useVersion('toy-car-line', 1);
    expect(second.shown()).toMatchObject({ default: 1, line: TOY, list: [{ n: 1 }, { n: 2 }, { n: 7 }] });
    expect(() => second.pipeline.useVersion('toy-car-line', 3)).toThrow('no version 3');
    const third = again('saved-third');
    expect(third.build.build).toMatchObject({ edited: null, savedEdits: { current: 1 } });
    third.pipeline.saveLook(third.build);
    expect(third.shown()).toMatchObject({ default: 1, line: TOY, list: [{ n: 1 }, { n: 2 }, { n: 7 }] });
    third.pipeline.useVersion('toy-car-line', 7);
    expect(third.shown()).toMatchObject({ default: 7, line: version });

    // A line whose folder is gone is left out; the original plays.
    [look, version].forEach((line) => rmSync(path.join(folders.generated, line), { recursive: true }));
    const fourth = again('saved-fourth');
    expect(fourth.build.build.edited).toBeNull();
    fourth.pipeline.saveLook(fourth.build);
    expect(fourth.shown()).toMatchObject({ default: 1, list: [{ n: 1 }] });
  });
});
