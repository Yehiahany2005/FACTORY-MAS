// Line Edits (part 5b), free: requests are sorted, a bigger one waits as a plan, nothing runs before the yes.
// The toy car line is copied into folders of the test's own; the real lines are only read.
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import toyCarClarifier from './test-data/recordings/clarifier/toy-car-line.json';

const folders = vi.hoisted(() => {
  const root = `${process.cwd()}/src/station`;
  const made = { generated: `${root}/drafts-test-${process.pid}-le-kept`, drafts: `${root}/drafts-test-${process.pid}-le-edited` };
  process.env.TWINGEN_GENERATED = made.generated;
  process.env.TWINGEN_DRAFTS = made.drafts;
  return made;
});

const { hasLocalPython } = await import('../sim/python.mjs');
const { loadLine } = await import('../sim/params.mjs');
const { readLine } = await import('../editor/context.mjs');
const { findParts, planMessage, readPlan, sortByRules } = await import('../editor/line-plan.mjs');
const { applyChanges } = await import('../sim/changes.mjs');
const { defaultCrew } = await import('./crew.mjs');
const { LineEdits, settleLineEdits } = await import('./line-edits.mjs');
const { Pipeline, view } = await import('./pipeline.mjs');
const { REPO } = await import('./sandbox.mjs');
const { Hub, Store, newBuild } = await import('./store.mjs');

const TOY = 'toy-car-line-sonnet';
const REAL = path.join(REPO, 'src/station/generated');
let root;
beforeAll(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'line-edits-'));
  mkdirSync(folders.drafts, { recursive: true });
  cpSync(path.join(REAL, TOY), path.join(folders.generated, TOY), { recursive: true });
});
afterAll(() => [root, folders.generated, folders.drafts].forEach((folder) => rmSync(folder, { recursive: true, force: true })));

function setup(name, { live = null } = {}) {
  const store = new Store({ dir: path.join(root, name) });
  const crew = defaultCrew();
  Object.values(crew.roles).forEach((role) => { role.runsOn = 'mock'; });
  const pipeline = new Pipeline({ store, hub: new Hub(), pool: null, crew: () => crew });
  const build = newBuild('Wooden toy car line');
  Object.assign(build.clarifier, { done: true, state: { brief: structuredClone(toyCarClarifier.log.at(-1).turn.brief) } });
  const { lineSpec, stationSpecs } = loadLine(path.join(folders.generated, TOY));
  build.spec = { kind: 'line', runsOn: 'mock', costUsd: 0, current: lineSpec, problems: [], warnings: [], stations: lineSpec.stations.map(({ id, code }) => ({ id, code, current: stationSpecs[id], problems: [], warnings: [] })), history: [], proposal: null, thread: [] };
  build.build = { kind: 'line', line: TOY, status: 'passed', steps: [], finishedAt: '2026-12-16T10:00:00.000Z', sim: { status: 'accepted', runsOn: 'mock', folder: `sim/models/${TOY}`, finishedAt: '2026-12-16T10:00:00.000Z' } };
  store.add(build);
  const heard = [];
  const engine = () => ({ send: async (text) => { heard.push(text); return { output: live.shift(), costUsd: 0.05 }; } });
  const edits = () => new LineEdits(pipeline, build, { choice: { runsOn: live ? 'subscription' : 'mock', model: 'sonnet' }, engine });
  return { build, edits, heard, turn: () => view(build).lineEdits.turn };
}
const nothingMade = (build) => { expect(build.versions?.draft ?? null).toBe(null); expect(readdirSync(folders.drafts)).toEqual([]); };
const at = (line) => { const folder = path.join(REAL, line); return { read: readLine(folder), docs: loadLine(folder), free: true }; };

describe('what a request is', () => {
  const miu = at('miu-01-line-opus');
  const sort = (request, more = {}) => sortByRules({ request, ...miu, ...more });
  const ids = ({ find }) => find.map(({ id }) => id);

  it('finds the parts of a look by their names, and asks when it could be several', () => {
    expect(sort('make the car blue')).toMatchObject({ kind: 'found', find: [{ product: true, id: 'MiuCar' }] });
    expect(ids(sort('make the wheels green'))).toEqual(['WheelFrontNear', 'WheelFrontFar', 'WheelRearNear', 'WheelRearFar']);
    expect(ids(sort('paint the wheel tray yellow'))).toEqual(['WheelTray']);
    expect(sort('make the robot in ST4 orange')).toMatchObject({ kind: 'found', find: [{ station: 'st4', id: 'BoxingRobot' }] });
    expect(sort('make the robot yellow')).toMatchObject({ kind: 'asks', options: [{ label: 'Assembly SCARA' }, {}, { label: 'Both' }] });
    expect(ids({ find: findParts('make the legs black', at('dining-table-line-sonnet').read).parts })).toContain('LegFL');
  });

  it('a second machine is the program\'s own change, never a station an agent writes', () => {
    const rim = at('rim-line-sonnet');
    [true, false].forEach((free) => expect(sortByRules({ request: 'add a second ST1 machine', ...rim, free })).toMatchObject({ kind: 'plan', plan: { way: 'numbers', title: 'ST1 machines: 1 → 2', ready: true, who: ['No agent is needed', expect.any(String)], cost: { high: 0 } } }));
    expect(sort('add a second machine')).toMatchObject({ kind: 'asks', options: expect.arrayContaining([expect.objectContaining({ request: 'Add a second machine at ST1' })]) });
    const reply = { kind: 'add', add: { after: rim.docs.lineSpec.stations[0].id, request: 'A second ST1 machining station side by side' } };
    expect(readPlan(reply, { ...rim, free: false, request: 'I want more machining' })).toMatchObject({ plan: { way: 'numbers', title: 'ST1 machines: 1 → 2' } });
  });

  it('a new code, and a place in the middle of the copies, are the program\'s own changes too', () => {
    const rim = at('rim-line-sonnet');
    const [machining, painting] = rim.docs.lineSpec.stations.map(({ id }) => id);
    const docs = applyChanges(rim.docs, [{ target: painting, field: 'machines', to: 2 }]).docs;
    const message = planMessage({ request: 'x', ...rim, docs });
    expect(message).toContain('"field":"feed"');
    expect(message).toContain('"choices":["first","middle"]');
    const reply = { kind: 'numbers', changes: [{ target: machining, field: 'code', to: 'ST0' }, { target: painting, field: 'feed', to: 'middle' }] };
    expect(readPlan(reply, { ...rim, docs, free: false, request: 'Call ST1 ST0 and put it in the middle of ST2A and ST2B' })).toMatchObject({ kind: 'plan', plan: { way: 'numbers', ready: true, cost: { high: 0 }, title: 'ST1 Machining is now called ST0; ST0 stands centred on the copies of ST2', who: ['No agent is needed', expect.any(String)] } });
  });

  it('takes every part that a sentence names, and never leaves one out silently', () => {
    const table = at('dining-table-line-sonnet');
    const ask = (request) => sortByRules({ request, ...table, free: true });
    expect(ids(ask('make the paint pot and the flip cradle black'))).toEqual(['PaintPot', 'FlipCradle']);
    expect(ask('make the stack light black').options[1].label).toBe('ST2 Stack light');
    expect(ids(sort('make the spoiler and the wheels black'))).toHaveLength(5);
    expect(ask('make the gantry and the robot green')).toMatchObject({ kind: 'asks', options: [{ find: [{ id: 'DrillGantry' }, { id: 'LegArm' }] }, {}, {}, {}] });
    expect(ask('make the gantry and the flurb green')).toMatchObject({ kind: 'asks', message: expect.stringContaining('the flurb'), options: [{ find: [{ id: 'DrillGantry' }] }] });
    expect(ask('make the gantry red and the paint pot green')).toMatchObject({ kind: 'asks', options: [] });
  });

  it('plans a part of the product less through its tray, its steps and every document that names it', () => {
    const { plan } = sort('remove the spoiler');
    expect(plan).toMatchObject({ way: 'line', ready: false, title: 'Take the spoiler off the product', pace: [{ code: 'ST3', before: 80, after: 73.8 }] });
    expect(plan.where[1]).toEqual({ code: 'ST3', items: ['Spoiler tray goes', 'Step goes: Install spoiler (3.2 s)', 'Step goes: Snapping spoiler on (3 s)'] });
    expect(plan.documents.map(({ code }) => code)).toEqual(['Line', 'ST3', 'ST4']);
    const chosen = [{ station: null, product: true, path: [{ name: 'MiuCar', index: 0 }, { name: 'Spoiler', index: 0 }], name: 'Spoiler' }];
    expect(sort('we don\'t want this any more, remove it', { parts: chosen }).plan.title).toBe(plan.title);
    expect(sort('make it green', { parts: chosen })).toEqual({ kind: 'visual' });
    const whole = [{ station: null, product: true, path: [{ name: 'MiuCar', index: 0 }], name: 'MIU 01 toy sports car' }];
    expect(sort('remove the spoiler', { parts: whole }).plan.title).toBe(plan.title);
  });

  it('never takes "one blue, the other red" for one look, and leaves what it can\'t read to the model', () => {
    expect(sort('one booth paints blue, the other red').kind).toBe('refused');
    expect(sort('one booth paints blue, the other red', { free: false })).toBe(null);
    expect(sort('each leg should stand over its hole', { free: false })).toBe(null);
    expect(sort('add a quality check after ST3')).toMatchObject({ kind: 'plan', plan: { way: 'station', ready: true, cost: { low: 0, high: 0 } } });
  });

  it('reads the model\'s plan, works out the pace itself, and drops what the line doesn\'t have', () => {
    const reply = { kind: 'line', message: '', title: 'One booth paints blue', find: [], changes: [], where: [{ code: 'ST2', items: ['Booth 2 sprays blue'] }, { code: 'ST99', items: ['x'] }], pace: [{ code: 'ST3', seconds: 70 }], documents: [{ code: 'ST2', text: 'The booth' }, { code: 'ST99', text: 'x' }], more: ['Car body'], options: [] };
    const { plan } = readPlan(reply, { ...miu, parts: [{}], free: false, request: 'one blue' });
    expect(plan).toMatchObject({ way: 'line', ready: true, where: [{ code: 'ST2' }], pace: [{ code: 'ST3', before: 80, after: 70 }], documents: [{ code: 'ST2' }], more: ['Car body'] });
    expect(readPlan({ ...reply, kind: 'steps' }, { ...miu, free: false, request: 'x' }).plan).toMatchObject({ way: 'steps', ready: true, request: 'x' });
    expect(readPlan({ kind: 'ask', message: 'Which?', options: ['Both'] }, { ...miu, request: 'paint it' })).toMatchObject({ kind: 'asks', options: [{ label: 'Both', request: 'paint it (Both)' }] });
    expect(() => readPlan({ ...reply, where: [] }, { ...miu, request: 'x' })).toThrow('no plan');
  });

  it('plans new stations with their builder, and a new way for a robot without documents', () => {
    const where = [{ code: 'ST3', items: ['The arm comes from the side'] }];
    const reply = { kind: 'line', message: '', title: 'A roof rack', where, pace: [], documents: [], more: [], added: ['Roof rack'], stations: [{ after: 'ST3', request: 'Fits the roof rack.' }] };
    const read = (more) => readPlan({ ...reply, ...more }, { ...miu, free: false, request: 'x' }).plan;
    const after = miu.docs.lineSpec.stations.find(({ code }) => code === 'ST3').id;
    const plan = read({});
    expect(plan).toMatchObject({ way: 'line', added: ['Roof rack'], stations: [{ after, request: 'Fits the roof rack.' }], onlyCode: false });
    expect(plan.where.at(-1)).toEqual({ code: 'New', items: ['Fits the roof rack.'] });
    expect(plan.who[1]).toBe('Builder: the new station');
    expect(plan.cost.high).toBeGreaterThan(read({ stations: [] }).cost.high + 3);
    expect(() => read({ stations: [{ after: 'ST99', request: 'x' }] })).toThrow('there is no station "ST99"');
    expect(read({ kind: 'steps', added: [], stations: [] })).toMatchObject({ onlyCode: true, who: ['No document changes', 'Editor Agent: ST3', 'Visual reviewer: the changed stations', 'The program checks it and runs a shift beside the line you have'] });
    expect(read({ kind: 'steps', added: [], stations: [], documents: [{ code: 'ST3', text: 'times' }] }).onlyCode).toBe(false);
  });

  it('leaves what the program can\'t read to the agent: a new part, another way, a station with more', () => {
    ['Add a roof rack to the car', 'Let the robot place the door from the side', 'Add a station that fits a roof rack to the car', 'The arm in ST3 should come from above'].forEach((request) => expect([request, sortByRules({ request, ...miu, parts: [], free: false })]).toEqual([request, null]));
  });
});

describe('the conversation', () => {
  it('makes nothing before the yes, and nothing at all after a no', () => {
    const { build, edits, turn } = setup('no');
    edits().ask({ request: 'the belt after ST1 holds 4' });
    expect(turn()).toMatchObject({ status: 'plan', plan: { way: 'numbers', ready: true } });
    nothingMade(build);
    edits().no();
    expect(view(build).lineEdits).toMatchObject({ turn: null, log: [{ request: 'the belt after ST1 holds 4', kind: 'none' }] });
    nothingMade(build);
    expect(() => edits().yes()).toThrow('no plan');
    edits().ask({ request: 'make the car blue' });
    expect(turn()).toMatchObject({ status: 'visual', find: [{ product: true }] });
    nothingMade(build);
  });

  it('takes a change from the simulation: a plan that waits makes room for it', () => {
    const { edits, turn } = setup('given');
    edits().ask({ request: 'the belt after ST1 holds 4' });
    expect(turn()).toMatchObject({ status: 'plan' });
    // One that can't be taken leaves the plan where it is.
    expect(() => edits().given(() => { throw new Error('No.'); })).toThrow('No.');
    expect(turn()).toMatchObject({ status: 'plan' });
    expect(edits().given(() => 'edited')).toBe('edited');
    expect(turn()).toBeNull();
  });

  it('speaks of a new change after a version was made, and goes on when the same one comes twice', () => {
    const { build, edits, turn } = setup('twice');
    build.lineEdits = { turn: { request: 'x', parts: [], status: 'made', plan: null, message: null }, log: [] };
    edits().given(() => 'edited');
    expect(turn()).toBeNull();
    const again = () => { throw Object.assign(new Error('Already.'), { already: true }); };
    expect(() => edits().given(again)).toThrow('Already.');
    build.versions = { ...build.versions, draft: { steps: [{ text: 'the belt' }] } };
    expect(edits().given(again)).toBeUndefined();
  });

  it('asks the Editor Agent what rules can\'t tell, once more when its reply can\'t be used, and says what it cost', async () => {
    const empty = { message: '', title: '', find: [], changes: [], add: { after: '', request: '' }, where: [], pace: [], documents: [], more: [], options: [] };
    const { build, edits, heard, turn } = setup('live', { live: [{ ...empty, kind: 'line' }, { ...empty, kind: 'line', title: 'Two colours', where: [{ code: 'Product', items: ['Two paints'] }] }] });
    await edits().ask({ request: 'half of the cars should be blue, the others red' });
    expect(heard).toHaveLength(2);
    expect(heard[0]).toContain('<outline>');
    expect(turn()).toMatchObject({ status: 'plan', costUsd: 0.1, plan: { title: 'Two colours', ready: true } });
    expect(() => edits().yes({ limitUsd: 99 })).toThrow('Give a limit');
    expect(build.ledger.filter(({ role }) => role === 'partEditor')).toHaveLength(2);
    nothingMade(build);
  });

  it('says so when the server stopped in the middle', () => {
    const { build, turn } = setup('stop');
    build.lineEdits = { turn: { request: 'x', status: 'reading' }, log: [] };
    settleLineEdits(build, 'Stopped.');
    expect(turn()).toMatchObject({ status: 'failed', message: 'Stopped.' });
  });

  it.runIf(hasLocalPython())('goes all the way after one yes: made, tested, compared, kept', async () => {
    const { build, edits, turn } = setup('yes');
    edits().ask({ request: 'the belt after ST1 holds 4' });
    await edits().yes();
    expect(turn()).toMatchObject({ status: 'made', message: null });
    expect(build.versions.draft.test).toMatchObject({ status: 'passed' });
    expect(build.versions.draft.test.compare.rows.length).toBeGreaterThan(4);
    edits().keep();
    expect(build.versions).toMatchObject({ default: 2, draft: null, list: [{ n: 2, kind: 'edit' }] });
    expect(view(build).lineEdits).toMatchObject({ turn: null, log: [{ kind: 'kept', answer: 'Kept as version 2, in use now.' }] });
  }, 120_000);

  it.runIf(hasLocalPython())('stops for the documents of a new station, then builds and tests it', async () => {
    const { build, edits, turn } = setup('station');
    edits().ask({ request: 'add a quality check after ST1' });
    await edits().yes();
    expect(turn()).toMatchObject({ status: 'approve', message: null });
    expect(build.versions.draft.steps).toEqual([]);
    await edits().approve(true);
    expect(turn()).toMatchObject({ status: 'made', message: null });
    const { line } = build.versions.draft;
    edits().discard();
    expect(existsSync(path.join(folders.drafts, line))).toBe(false);
    expect(turn()).toBe(null);
  }, 120_000);
});
