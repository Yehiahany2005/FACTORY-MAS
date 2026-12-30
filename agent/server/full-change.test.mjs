// A full change (part 5c), free: stand-in agents make the table's legs stand on the holes, on a copy of the
// line in a folder of the test's own. The bench, the check, the documents, the test and the version are real.
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { inspectionEntry, inspectionSpec } from '../line-builder/inspection-station.mjs';
import tableClarifier from '../mock/clarifier/dining-table-line.json';

const folders = vi.hoisted(() => {
  const root = `${process.cwd()}/src/station`;
  const made = { generated: `${root}/drafts-test-${process.pid}-fc-kept`, drafts: `${root}/drafts-test-${process.pid}-fc-edited` };
  process.env.TWINGEN_GENERATED = made.generated;
  process.env.TWINGEN_DRAFTS = made.drafts;
  return made;
});

const { runSceneCheck } = await import('../editor/check-run.mjs');
const { hasLocalPython } = await import('../sim/python.mjs');
const { loadLine } = await import('../sim/params.mjs');
const { defaultCrew } = await import('./crew.mjs');
const { addedParts, fullDocuments, partWords, readLimit, removedParts } = await import('./full-change.mjs');
const { LineEdits } = await import('./line-edits.mjs');
const { Pipeline, view } = await import('./pipeline.mjs');
const { REPO } = await import('./sandbox.mjs');
const { Hub, Store, newBuild } = await import('./store.mjs');

const TABLE = 'dining-table-line-sonnet';
const REAL = path.join(REPO, 'src/station/generated');
let root;
beforeAll(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'full-change-'));
  mkdirSync(folders.drafts, { recursive: true });
  cpSync(path.join(REAL, TABLE), path.join(folders.generated, TABLE), { recursive: true });
});
afterAll(() => [root, folders.generated, folders.drafts].forEach((folder) => rmSync(folder, { recursive: true, force: true })));

// ---- The stand-ins --------------------------------------------------------------------------------------

const PLAN = {
  way: 'line', title: 'The legs stand on their holes', message: null, ready: true, why: null, changes: null, more: [], pace: [], cost: { low: 1, high: 2 }, minutes: [5, 9], who: [], request: null,
  where: [{ code: 'Product', items: ['The legs stand at the holes at every stage'] }, { code: 'ST2', items: ['The arm places each leg on its hole'] }, { code: 'ST3', items: ['The legs stand at the same places'] }],
  documents: [{ code: 'ST2', text: 'Where each leg goes' }, { code: 'ST3', text: 'Where the legs stand' }],
};
const at = (spec, x, y, z) => spec.products[0].parts.map((part) => (part.end?.at?.[1] === y || part.start?.at?.[1] === y ? part : null)).map((part) => part && [Math.sign((part.end ?? part.start).at[0]) * x, y, Math.sign((part.end ?? part.start).at[2]) * z]);
const patchOf = {
  ST2: (spec) => at(spec, 0.7, 0.395, 0.3).flatMap((to, i) => (to ? [{ op: 'replace', path: `/products/0/parts/${i}/end/at`, value: to }] : [])),
  ST3: (spec) => at(spec, 0.7, 0.355, 0.3).flatMap((to, i) => (to ? ['start', 'end'].map((when) => ({ op: 'replace', path: `/products/0/parts/${i}/${when}/at`, value: to })) : [])),
};
const reply = (value) => ({ output: JSON.stringify(value), costUsd: 0.1, ms: 1 });
const block = (text, name) => JSON.parse(text.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`))[1]);
const writerCalls = (heard, asked = {}) => ({
  callLine: async (text) => {
    heard.push(text);
    if (text.includes('<add_station>')) {
      const line = block(text, 'current_spec');
      const { index, code } = block(text, 'add_station');
      const entry = inspectionEntry({ line, index, code });
      Object.assign(asked, { index, line: { ...line, stations: [...line.stations.slice(0, index), entry, ...line.stations.slice(index)] } });
      return reply({ kind: 'changes', message: `${code} checks the legs.`, patch: [{ op: 'add', path: `/stations/${index}`, value: entry }], stations: [] });
    }
    return reply({ kind: 'changes', message: 'The legs go where the holes are.', patch: [], stations: [] });
  },
  call: async (text) => {
    heard.push(text);
    if (text.includes('<checker>')) return reply({ message: '', patch: [] });
    if (!text.includes('<current_spec>')) return reply({ message: 'A camera.', spec: inspectionSpec({ ...asked, like: loadLine(path.join(folders.generated, TABLE)).stationSpecs[asked.line.stations[asked.index - 1].id] }) });
    const spec = block(text, 'current_spec');
    return reply({ kind: 'changes', message: 'Its legs are at the holes.', patch: patchOf[spec.meta.code](spec) });
  },
});

const PRODUCT = [
  { file: 'product/index.js', old: '[[0.6, 0.395, -0.25], [-0.6, 0.395, -0.25], [0.6, 0.395, 0.25], [-0.6, 0.395, 0.25]]', new: '[[0.7, 0.395, -0.3], [-0.7, 0.395, -0.3], [0.7, 0.395, 0.3], [-0.7, 0.395, 0.3]]' },
  { file: 'product/index.js', old: '[[-0.74, 0.355, 0.34], [0.74, 0.355, 0.34], [-0.74, 0.355, -0.34], [0.74, 0.355, -0.34]]', new: '[[-0.7, 0.355, 0.3], [0.7, 0.355, 0.3], [-0.7, 0.355, -0.3], [0.7, 0.355, -0.3]]' },
];
// Leg 1 and Leg 3 also change places in the rack: from the outer place at the back, the gripper would go
// for its third leg right through the cradle's swing arm.
const ARM = [
  ['-0.85, 0.735, 0.98], end: [0.6, 0.395, -0.25]', '-1.15, 0.735, 0.98], end: [0.7, 0.395, -0.3]'],
  ['-1.0, 0.735, 0.98], end: [-0.6, 0.395, -0.25]', '-1.0, 0.735, 0.98], end: [-0.7, 0.395, -0.3]'],
  ['-1.15, 0.735, 0.98], end: [0.6, 0.395, 0.25]', '-0.85, 0.735, 0.98], end: [0.7, 0.395, 0.3]'],
  ['-1.3, 0.735, 0.98], end: [-0.6, 0.395, 0.25]', '-1.3, 0.735, 0.98], end: [-0.7, 0.395, 0.3]'],
].map(([old, now]) => ({ file: 'st2/LegAssemblyDefinition.js', old, new: now }));

/** An agent that calls the bench over its own address, as Claude Code does. */
function agent(rounds, said) {
  return () => ({
    stop() {},
    async send(text, { mcp, budgetUsd }) {
      said.push({ text, budgetUsd });
      const { url } = Object.values(mcp.config.mcpServers)[0];
      const use = async (name, input) => {
        const response = await fetch(url, { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: input } }) });
        return (await response.json()).result.content.map((item) => item.text ?? '').join('\n');
      };
      return rounds.shift()(use);
    },
  });
}

function setup(name, { plan = PLAN, rounds, reviews = [], check = runSceneCheck }) {
  const store = new Store({ dir: path.join(root, name) });
  const crew = defaultCrew();
  Object.values(crew.roles).forEach((role) => { role.runsOn = 'mock'; });
  const pipeline = new Pipeline({ store, hub: new Hub(), pool: null, crew: () => crew });
  const [wrote, said, looked] = [[], [], []];
  const real = pipeline.lineWriter.bind(pipeline);
  pipeline.lineWriter = (build, record) => real(build, record, writerCalls(wrote));
  const build = newBuild('Dining table line');
  Object.assign(build.clarifier, { done: true, state: { brief: structuredClone(tableClarifier.log.at(-1).turn.brief) } });
  const { lineSpec, stationSpecs } = loadLine(path.join(folders.generated, TABLE));
  build.spec = { kind: 'line', runsOn: 'mock', costUsd: 0, current: lineSpec, problems: [], warnings: [], stations: lineSpec.stations.map(({ id, code }) => ({ id, code, current: stationSpecs[id], problems: [], warnings: [] })), history: [], proposal: null, thread: [] };
  build.build = { kind: 'line', line: TABLE, status: 'passed', steps: [], finishedAt: '2026-12-16T10:00:00.000Z', sim: { status: 'accepted', runsOn: 'mock', folder: `src/station/generated/${TABLE}/sim`, finishedAt: '2026-12-16T10:00:00.000Z' } };
  store.add(build);
  const team = { editor: agent(rounds, said), reviewer: agent(reviews, looked), check, pictures: async () => ({ shoot: async () => ({ jpeg: '', at: { step: 'x', time: 1 } }) }) };
  const edits = () => new LineEdits(pipeline, build, { choice: { runsOn: 'subscription', model: 'sonnet' }, team });
  build.lineEdits = { turn: { request: 'each leg should stand over its hole', parts: [], status: 'plan', message: null, plan: structuredClone(plan), find: null, options: [], costUsd: 0 }, log: [] };
  return { build, edits, wrote, said, looked, turn: () => view(build).lineEdits.turn };
}
const done = (message = 'The legs stand on their holes.') => ({ output: { kind: 'done', message }, costUsd: 0.4, ms: 1 });
const content = () => ({ output: { message: 'The legs stand on their holes.', findings: [] }, costUsd: 0.2, ms: 1 });

// ---- The tests ------------------------------------------------------------------------------------------

describe('what a full change is about', () => {
  const docs = (line) => loadLine(path.join(REAL, line));

  it('knows a removed part by its words, but not by a word that other parts still have', () => {
    const miu = docs('miu-01-line-opus');
    expect(removedParts(miu, miu, [{ id: 'Spoiler', name: 'Spoiler' }])).toEqual([{ id: 'Spoiler', name: 'Spoiler', words: ['spoiler'] }]);
    expect(removedParts(miu, miu, [{ id: 'WheelFrontNear', name: 'Wheel front near' }])[0].words).toEqual(['wheel front near']);
    expect(partWords(PLAN, docs(TABLE))).toContain('leg');
    // Four legs become one: "Spare leg 1" in a tray is not the old "Leg 1".
    const has = (...parts) => ({ stationSpecs: { a: { products: [{ parts }] } } });
    const [four, one] = [has({ id: 'Leg_1', name: 'Leg 1' }, { id: 'LegFL', name: 'Leg front left' }), has({ id: 'Leg', name: 'Wide-base leg' })];
    expect(removedParts(four, one).map(({ id }) => id)).toEqual(['LegFL']);
    expect(removedParts(four, has({ id: 'Top', name: 'Top' }))[0].words).toContain('leg');
  });

  it('keeps the limit to what makes sense', () => {
    expect(readLimit()).toBe(3);
    expect(readLimit('4.5')).toBe(4.5);
    expect(() => readLimit(100)).toThrow('from $0.5 to $15');
  });

  it('sends a document back that still names a removed part, and says so when it stays', async () => {
    const line = { stations: [{ id: 'a', code: 'ST1' }] };
    const spec = (words) => ({ products: [{ parts: [] }], words });
    const asked = [];
    const writer = {
      line, specs: () => ({ a: spec('') }), proposal: null,
      async propose(text, { must }) { asked.push(must); this.proposal = { line, stations: { a: spec('The spoiler tray') }, problems: [] }; return { kind: 'changes' }; },
      async proposeDocs({ asked: more }) { asked.push(more); this.proposal = { line, stations: { a: spec('Still a spoiler') }, problems: [] }; return { kind: 'changes' }; },
    };
    await fullDocuments(writer, { request: 'x', plan: { title: 't', where: [{ code: 'ST1', items: ['Tray goes'] }], removed: [{ id: 'Spoiler', name: 'Spoiler' }] } });
    expect(asked).toMatchObject([[{ id: 'a' }], [{ id: 'a', request: expect.stringContaining('Spoiler is no longer') }]]);
    expect(writer.proposal.problems).toEqual(['ST1: it still names Spoiler, which is taken out.']);
  });
});

describe('a part that comes', () => {
  const spec = (parts) => ({ products: [{ parts }] });
  it('is asked for again when no document has it, and said when it stays away', async () => {
    const line = { stations: [{ id: 'a', code: 'ST1' }] };
    const plan = { title: 'A roof rack', where: [{ code: 'ST1', items: ['The arm puts the roof rack on'] }], added: ['Roof rack'] };
    const asked = [];
    const writer = (second) => ({
      line, specs: () => ({ a: spec([]) }), proposal: null,
      async propose() { this.proposal = { line, stations: { a: spec([]) }, problems: [] }; return { kind: 'changes' }; },
      async proposeDocs({ asked: more }) { asked.push(more); this.proposal = { line, stations: { a: spec(second) }, problems: [] }; return { kind: 'changes' }; },
    });
    const good = writer([{ id: 'RoofRack', name: 'Roof rack' }]);
    await fullDocuments(good, { request: 'x', plan });
    expect(asked).toMatchObject([[{ id: 'a', request: expect.stringContaining('Roof rack') }]]);
    expect(good.proposal.problems).toEqual([]);
    const bad = writer([]);
    await fullDocuments(bad, { request: 'x', plan });
    expect(bad.proposal.problems).toEqual(['The documents don\'t have Roof rack yet, which this change adds.']);
    expect(addedParts({ stationSpecs: { a: spec([]) } }, { stationSpecs: { a: spec([{ id: 'RoofRack', name: 'Roof rack' }]) } })).toEqual([{ id: 'RoofRack', name: 'Roof rack', words: ['roof rack'] }]);
  });
});

describe.runIf(hasLocalPython()).concurrent('a full change, all the way', () => {
  it('half made is sent back; whole it is looked at, tested, compared and kept', async () => {
    const seen = {};
    const { build, edits, wrote, said, looked, turn } = setup('whole', {
      rounds: [
        async (use) => {
          seen.other = await use('change', { edits: [{ file: 'st1/St1Definition.js', old: 'x', new: 'y' }] });
          seen.found = await use('read', { find: '0.395' });
          seen.changed = await use('change', { edits: PRODUCT });
          return done();
        },
        async (use) => { await use('change', { edits: ARM }); seen.test = await use('test', {}); return done(); },
      ],
      reviews: [async (use) => { seen.looks = await use('look', { shots: [{ station: 'st2', focus: ['DiningTable'], view: 'iso' }] }); seen.no = await use('change', { edits: [] }); return content(); }],
    });
    await edits().yes({ limitUsd: 3 });
    expect(turn()).toMatchObject({ status: 'approve', message: null });
    // ST2's and ST3's writers are asked though the line's writer passed nothing on: both are on the plan.
    expect(wrote.filter((text) => text.includes('Part of a change of the whole line') && !text.includes('<checker>'))).toHaveLength(2);
    const { costUsd: documents } = build.versions.draft.spec;
    const { proposal } = view(build).versions.draft;
    expect(proposal.problems).toEqual([]);
    expect(proposal.affects.items.map(({ code }) => code)).toEqual(expect.arrayContaining(['ST2', 'ST3']));
    expect(said).toHaveLength(0);

    await edits().approve(true);
    expect(turn()).toMatchObject({ status: 'made', message: null });
    expect(seen.other).toContain('not on the approved plan');
    expect(seen.found).toContain('st2/LegAssemblyDefinition.js:');
    expect(seen.changed).toBe('Changed: product/index.js.');
    expect(said[1].text).toMatch(/ST2: during .* Leg_\d body .* one and the same place/s);
    expect(seen.test).toContain('Everything passes');
    expect(said[0].budgetUsd).toBeCloseTo(3 - documents);
    expect(said[1].budgetUsd).toBeCloseTo(2.6 - documents);
    expect(seen.looks).toMatch(/^Now, st2, .*DiningTable:/);
    expect(seen.no).toBe('You can only look and measure.');
    expect(looked).toHaveLength(1);
    const { draft } = view(build).versions;
    expect(draft.full).toMatchObject({ message: 'The legs stand on their holes.', costUsd: 1, review: { seen: true, findings: [] } });
    expect(draft.test.checks.every(({ ok }) => ok)).toBe(true);
    expect(readdirSync(folders.drafts).filter((name) => name.includes('-bench-') && name.startsWith(draft.line))).toEqual([]);

    edits().keep();
    const kept = path.join(folders.generated, build.versions.list[0].line);
    expect(build.versions.list[0]).toMatchObject({ costUsd: expect.closeTo(1 + documents), label: 'build', full: { review: { seen: true } } });
    expect(readFileSync(path.join(kept, 'st2/LegAssemblyDefinition.js'), 'utf8')).toContain('end: [0.7, 0.395, -0.3]');
    expect(JSON.parse(readFileSync(path.join(kept, 'st2/spec.json'), 'utf8')).products[0].parts[1].end.at).toEqual([0.7, 0.395, -0.3]);
    ['st1/St1Cycle.js', 'st3/St3Cycle.js'].forEach((name) => expect(readFileSync(path.join(kept, name), 'utf8')).toBe(readFileSync(path.join(REAL, TABLE, name), 'utf8')));
  }, 400_000);

  it('brings a new station: the product first, then the station, then the rest, as one version', async () => {
    const plan = { ...PLAN, title: 'Legs on their holes, and a camera that checks them', stations: [{ after: null, request: 'A camera checks where the legs stand' }], where: [...PLAN.where, { code: 'New', items: ['A camera checks the legs'] }] };
    plan.stations[0].after = loadLine(path.join(folders.generated, TABLE)).lineSpec.stations[1].id;
    const seen = {};
    const { build, edits, wrote, said, turn } = setup('station', {
      plan,
      rounds: [
        async (use) => { seen.tools = await use('look', { shots: [] }); await use('change', { edits: PRODUCT }); seen.product = await use('test', {}); return done('The product is ready.'); },
        async (use) => { seen.files = await use('read', {}); seen.old = await use('measure', { station: 'st4', version: 'old' }); await use('change', { edits: ARM }); return done(); },
      ],
      reviews: [async () => content()],
    });
    await edits().yes({ limitUsd: 6 });
    expect(turn()).toMatchObject({ status: 'approve', message: null });
    const { proposal } = view(build).versions.draft;
    expect(proposal.problems).toEqual([]);
    expect(proposal.affects.items.map(({ code }) => code)).toEqual(expect.arrayContaining(['ST2', 'ST3', 'ST4']));
    expect(wrote.filter((text) => text.includes('<add_station>'))).toHaveLength(1);

    await edits().approve(true);
    expect(turn()).toMatchObject({ status: 'made', message: null });
    expect(seen.tools).not.toContain('Before');
    expect(seen.product).toContain('Everything passes');
    expect(said).toHaveLength(2);
    expect(said[0].text).toContain('only the product, at every stage');
    expect(said[1].text).toContain('st4 is new');
    expect(seen.files).toContain('st4/');
    expect(seen.old).toContain('st4 is new');
    const { draft } = build.versions;
    expect(draft.spec.current.stations.map(({ code }) => code)).toEqual(['ST1', 'ST2', 'ST4', 'ST3']);
    expect(draft.test).toMatchObject({ status: 'passed', model: 'program' });
    edits().keep();
    const kept = path.join(folders.generated, build.versions.list[0].line);
    expect(readFileSync(path.join(kept, 'st2/LegAssemblyDefinition.js'), 'utf8')).toContain('end: [0.7, 0.395, -0.3]');
    expect(existsSync(path.join(kept, 'st4/manifest.js'))).toBe(true);
  }, 400_000);

  it('gives a robot another way without touching a document, and refuses one through the table', async () => {
    const plan = { ...PLAN, way: 'steps', title: 'The arm lifts each leg higher', onlyCode: true, documents: [], where: [{ code: 'ST2', items: ['The arm carries each leg higher over the table'] }] };
    const lift = (from, to) => ({ edits: [{ file: 'st2/LegAssemblyDefinition.js', old: `clearY: ${from},`, new: `clearY: ${to},` }] });
    const { build, edits, wrote, said, turn } = setup('way', {
      plan,
      rounds: [
        async (use) => { await use('change', lift('1.0', '0.8')); return done('Lower.'); },
        async (use) => { await use('change', lift('0.8', '1.08')); return done('Higher.'); },
      ],
      reviews: [async () => content()],
    });
    await edits().yes({ limitUsd: 3 });
    expect(turn()).toMatchObject({ status: 'made', message: null });
    expect(wrote).toHaveLength(0);
    expect(said[0].text).toContain('Nothing changes in the documents');
    expect(said[1].text).toMatch(/ST2: .* passes \d+ mm into .*it didn't before the change/);
    edits().keep();
    expect(build.versions.list[0]).toMatchObject({ documents: [], label: 'build' });
  }, 400_000);

  it('stops at its limit with the line untouched, and goes on from there with more', async () => {
    const { build, edits, said, turn } = setup('limit', {
      rounds: [
        async (use) => { await use('change', { edits: PRODUCT }); throw Object.assign(new Error('claude: error_max_budget_usd'), { costUsd: 0.9, budget: true }); },
        async (use) => { await use('change', { edits: ARM }); return done(); },
      ],
      reviews: [async () => content()],
    });
    await edits().yes({ limitUsd: 1.2 });
    await edits().approve(true);
    expect(turn()).toMatchObject({ status: 'failed', message: expect.stringContaining('The limit of $1.20 is reached') });
    expect(build.versions.default).toBe(1);
    expect(build.ledger.some(({ role, costUsd }) => role === 'partEditor' && costUsd === 0.9)).toBe(true);
    await edits().again({ limitUsd: 4 });
    expect(turn()).toMatchObject({ status: 'made' });
    expect(said[1].text).toContain('An earlier try is on the bench already');
    const { line } = build.versions.draft;
    edits().discard();
    expect(existsSync(path.join(folders.drafts, line))).toBe(false);
  }, 400_000);

  it('changes nothing when the agent needs more than the plan, and says what', async () => {
    const { build, edits, turn } = setup('needs', { rounds: [async () => ({ output: { kind: 'needs', message: 'ST1 would have to move too.' }, costUsd: 0.2 })] });
    await edits().yes();
    await edits().correct('The legs may also be thicker');
    expect(turn()).toMatchObject({ status: 'approve' });
    await edits().approve(true);
    expect(turn()).toMatchObject({ status: 'failed', message: 'ST1 would have to move too. The line you have stays as it is.' });
    expect(build.versions.draft.full.made).toBe(null);
  }, 120_000);
});
