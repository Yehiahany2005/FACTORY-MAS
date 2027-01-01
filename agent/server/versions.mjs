/*
 * Line versions (docs/planning, step 2): every change to a built line becomes a new version of it.
 * The line it was made from is never written; only "Make default" moves what the page works on.
 *
 *   1. edit      changes from the form, from words or from a what-if are made on a draft's documents
 *                (agent/sim/changes.mjs); the document writer writes what needs words, and the user
 *                accepts or rejects it. Any step can be undone.
 *   2. build     only the stations the change needs built: the builder in its sandbox, or on Mock
 *                the team's inspection station (agent/line-builder/inspection-station.mjs)
 *   3. test      the program writes the draft's line, compares documents, params, SimPy run and 3D
 *                (scripts/layout-diff.mjs), checks its model with the Sim validator and runs it
 *                beside its parent, 30 runs of the shift each, on the same seeds
 *   4. keep      the draft becomes a line of its own (src/station/generated/<line>-v<n>/), or discard
 *      The one kept last is the one in use
 *   5. default   another version in use, with a reason; going back is the same step
 *   6. remove    a version nobody needs leaves the page; its files stay, so others made from it still
 *                work and it can come back
 *
 * build.versions: { default, next, list [{ n, name, kind ('edit' or 'looks'), parent, line, sim,
 *   runsIn, stamp, at, reason, changes [text], label, test, revision, twinLine }], history [{ at, from, to,
 *   reason, dropped }], draft }. One that was deleted has `removed: true` and `removedAt`. draft: { n, parent, line, at, status ('editing', 'writing',
 *   'building', 'testing'), spec (a LineSpecWriter record with its thread), steps [{ text, label,
 *   why, source, before, after, at }], full (a change of the product and several stations together, made by
 *   the Editor Agent instead of the builder: full-change.mjs), waiting (the step its proposal becomes), built { station id:
 *   { spec, by, run, at } }, test { status, phase, revision, checks, diff, compare, lostLooks },
 *   error }. build.versionBuild: the builder's run for a draft (lines, events, run), like build.build.
 *
 *   new Versions(pipeline, build)    edit, request, decide, undo, build, test, keep, discard,
 *                                    makeDefault, remove, bringBack, addLooks
 *   versionsView(build)              what the page gets
 *   settleVersions(build, why)       marks what still ran as ended (an error, a server restart)
 *   remapSettings(record, from, to)  a page's own numbers, moved to another version's stations
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { inspectionEntry, inspectionSpec, isInspection, writeInspection } from '../line-builder/inspection-station.mjs';
import { stationFolder } from '../line-builder/line-files.mjs';
import { plainLine } from '../editor/versions.mjs';
import { modelFor, moveVersion, versionSlug, writeVersion } from '../line-builder/version-files.mjs';
import { affects, applyChanges, changeOptions, changesFromSet, docProblems, needsBuild } from '../sim/changes.mjs';
import { buildParams, GENERATED, loadLine } from '../sim/params.mjs';
import { layoutDiff } from '../sim/layout-diff.mjs';
import { runExperiment, runModel, runPython } from '../sim/python.mjs';
import { notAsAsked } from '../spec-writer/as-asked.mjs';
import { readChange } from '../sim/read-change.mjs';
import { sourceOf } from '../sim/source.mjs';
import { validateModel } from '../sim/validator.mjs';
import { activeVersion, versionOf } from './active-version.mjs';
import { FullChange, TEAM, fullDocuments, lookAgain, openStations, readLimit } from './full-change.mjs';
import { readSummary } from './records.mjs';
import { REPO } from './sandbox.mjs';
import { addLook } from './saved-edits.mjs';
import { applySettings } from './simulation.mjs';

const DRAFTS = process.env.TWINGEN_DRAFTS ?? path.join(REPO, 'src/station/drafts');
const EDITED_LINE = /-edited(-\d+)?$/;
const RUNS = 30;
/** The numbers a version is compared with its parent by. */
export const COMPARED = [
  ['output', 'Good units a shift', 'units'], ['throughputPerHour', 'Units an hour', '1/h'], ['oee', 'OEE', '%'], ['scrap', 'Scrapped units', 'units'],
  ['wipMean', 'Units in the line', 'units'], ['leadTimeMean', 'Time through the line', 's'], ['contribution', 'Contribution a shift', 'money'],
];
const now = () => new Date().toISOString();
const rel = (file) => path.relative(REPO, file);
const readJson = (file) => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; } };
const readText = (file) => { try { return readFileSync(file, 'utf8'); } catch { return null; } };
const folderOf = (line) => path.join(GENERATED, line);

/** The draft's documents as they stand. */
const docsOf = (draft) => ({ lineSpec: draft.spec.current, stationSpecs: Object.fromEntries(draft.spec.stations.map((station) => [station.id, station.current])) });
const documentsAt = (line) => { const { lineSpec, stationSpecs } = loadLine(folderOf(line)); return { lineSpec, stationSpecs }; };

/** The documents with one status, as the program writes them into a line's folder. */
function withStatus(docs, status) {
  const copy = structuredClone(docs);
  [copy.lineSpec, ...Object.values(copy.stationSpecs)].forEach((spec) => { spec.meta.status = status; });
  return copy;
}

/** The stations whose code doesn't do what their document says yet. */
function toBuild(draft, parentDocs) {
  const docs = docsOf(draft);
  if (draft.full) {
    const made = draft.full.made && draft.spec.history.find(({ revision }) => revision === draft.full.made.revision);
    if (made) return affects({ lineSpec: made.line, stationSpecs: made.stations }, docs).build;
    // Its product alone may be all there is to change.
    const open = openStations(draft.full.plan, parentDocs, docs);
    return open.length ? open : ['product'];
  }
  return affects(parentDocs, docs).build.filter((id) => {
    const made = draft.built[id];
    return !made || needsBuild(made.spec, docs.stationSpecs[id]);
  });
}

// ---- What the page gets ------------------------------------------------------------------------------

const viewCache = new Map();
/** What going from one set of documents to the other takes, for this draft: a full change may change the product too. */
function needsOf(draft, before, after) {
  const needs = affects(before, after);
  if (!draft.full) return needs;
  const items = needs.items.map(({ why, ...item }) => (item.label === 'no' ? { ...item, label: 'build' } : { ...item, ...(why ? { why } : {}) }));
  return { ...needs, items, label: 'build' };
}

/** What a draft's documents mean, worked out once per revision. */
function about(build, draft) {
  const key = `${build.id}:${draft.n}`;
  const at = `${draft.spec.current.meta.revision}:${Object.values(draft.built).map((item) => item.at).join()}:${draft.full?.made?.at ?? ''}`;
  const cached = viewCache.get(key);
  if (cached?.at === at) return cached.value;
  const docs = docsOf(draft);
  const parentDocs = documentsAt(draft.parentLine);
  const known = new Set(docProblems(parentDocs));
  const needs = needsOf(draft, parentDocs, docs);
  const waiting = toBuild(draft, parentDocs);
  const value = {
    affects: { label: needs.label, items: needs.items }, options: optionsOf(docs), waiting,
    problems: docProblems(docs).filter((problem) => !known.has(problem)),
  };
  viewCache.set(key, { at, value });
  return value;
}

/** The form's rows, each station with what taking it out would mean. */
function optionsOf(docs) {
  return changeOptions(docs).map((row) => {
    if (row.kind !== 'station') return row;
    const [out] = applyChanges(docs, [{ target: row.target, field: 'remove', to: null }]).results;
    return { ...row, remove: { label: out.label, why: out.why, refused: Boolean(out.refused), rebuild: Boolean(out.rebuild) } };
  });
}

const baseCache = new Map();
/** The form's rows for a line nobody is editing yet. */
function optionsAt(line, stamp) {
  const cached = baseCache.get(line);
  if (cached?.stamp === stamp) return cached.options;
  let options = [];
  try { options = optionsOf(documentsAt(line)); } catch { /* the folder is gone: nothing to offer */ }
  baseCache.set(line, { stamp, options });
  return options;
}

const docsCache = new Map();
/** The documents of a version that isn't the original, as the Documents page lists them. */
function documentsView(line, lineDocuments) {
  if (docsCache.has(line)) return docsCache.get(line);
  let documents;
  try {
    const { lineSpec, stationSpecs } = documentsAt(line);
    documents = lineDocuments({ current: lineSpec, stations: lineSpec.stations.map(({ id, code }) => ({ id, code, current: stationSpecs[id] })) });
  } catch { return null; }
  docsCache.set(line, documents);
  return documents;
}

export function versionsView(build, lineDocuments = null) {
  const record = build.build;
  if (record?.kind !== 'line' || record.status !== 'passed') return null;
  const active = activeVersion(build);
  const versions = build.versions ?? { default: 1, list: [], history: [], draft: null };
  const { draft } = versions;
  let shown = null;
  if (draft) {
    const { spec, built, ...rest } = draft;
    shown = {
      ...rest, ...(rest.full ? { full: { ...rest.full, documentsUsd: spec.costUsd ?? 0 } } : {}), revision: spec.current.meta.revision, runsOn: spec.runsOn, thread: spec.thread, stations: spec.current.stations.map(({ id, code, name }) => ({ id, code, name })),
      proposal: spec.proposal && { request: spec.proposal.request, message: spec.proposal.message, lines: spec.proposal.lines, problems: spec.proposal.problems, warnings: spec.proposal.warnings, affects: proposalAffects(draft), differs: proposalDiffers(draft) },
      built: Object.fromEntries(Object.entries(built).map(([id, { by, run, at }]) => [id, { by, run, at }])),
      ...about(build, draft),
    };
  }
  return {
    default: active.n,
    line: active.line,
    list: [{ n: 1, name: 'Original', kind: 'built', parent: null, line: record.line, at: record.finishedAt, reason: null, changes: [], label: null, test: null }, ...versions.list.filter((item) => !item.removed)],
    deleted: versions.list.filter((item) => item.removed).map(({ n, name, removedAt, changes }) => ({ n, name, removedAt, changes })),
    history: versions.history,
    // Kept versions never change, so their documents are read once.
    documents: active.n > 1 && lineDocuments ? documentsView(active.line, lineDocuments) : null,
    options: draft ? null : optionsAt(active.line, active.stamp),
    draft: shown,
    run: build.versionBuild ?? null,
  };
}

function proposalAffects(draft) {
  const { proposal } = draft.spec;
  const { label, items } = needsOf(draft, docsOf(draft), { lineSpec: proposal.line, stationSpecs: proposal.stations });
  return { label, items };
}

/** Where the document of a new station is not the station that was asked for, in sentences: read before a build is paid. */
function proposalDiffers(draft) {
  const { proposal, current } = draft.spec;
  const fresh = proposal.line.stations.filter(({ id }) => !current.stations.some((station) => station.id === id));
  const asked = draft.full?.plan?.stations?.map(({ request }) => request) ?? [proposal.request];
  return fresh.flatMap((entry, i) => (asked[i] ? notAsAsked(asked[i], { entry, spec: proposal.stations[entry.id] }) : []));
}

export function settleVersions(build, why) {
  const draft = build.versions?.draft;
  if (draft && draft.status !== 'editing') Object.assign(draft, { status: 'editing', error: why });
  if (draft?.full) Object.assign(draft.full, { phase: null, doing: null });
  if (draft?.full && draft.spec.proposal) lookAgain(draft.spec.proposal, docsOf(draft), draft.full.plan);
  if (draft?.test?.status === 'running') Object.assign(draft.test, { status: 'failed', phase: null, why });
  if (build.versionBuild?.status === 'running') Object.assign(build.versionBuild, { status: 'failed', finishedAt: now() });
}

// ---- A page's own numbers, on another version ----------------------------------------------------------

/**
 * What the user set on the page (settings.line, saved scenarios) is kept by the place of a station in
 * params.json. On another version a station may stand elsewhere, be gone, or have the number in its
 * document already. → { settings, saved, dropped: [words] }
 */
export function remapSettings({ settings = null, saved = [] }, from, to) {
  const dropped = [];
  const move = (pointer) => {
    const [, list, index, ...rest] = pointer.split('/');
    const item = from[list]?.[index];
    if (list !== 'stations' && list !== 'belts') return pointer;
    const at = (to[list] ?? []).findIndex((other) => (list === 'stations' ? other.id === item?.id : other.from === item?.from && other.to === item?.to));
    if (at < 0) return null;
    // A stop is known by its name: the same number may be another stop now.
    if (rest[0] === 'breakdowns' && from.stations[index].breakdowns[rest[1]]?.name !== to.stations[at].breakdowns[rest[1]]?.name) return null;
    return `/${list}/${at}/${rest.join('/')}`;
  };
  const valueAt = (params, pointer) => pointer.slice(1).split('/').reduce((node, key) => node?.[key], params);
  const moved = (set, name) => {
    const next = {};
    Object.entries(set ?? {}).forEach(([pointer, value]) => {
      const goes = move(pointer);
      if (goes === null) dropped.push(`${name}: a number of something this version doesn't have`);
      else if (JSON.stringify(valueAt(to, goes)) === JSON.stringify(value)) dropped.push(`${name}: a number its document now says itself`);
      else next[goes] = value;
    });
    return next;
  };
  const line = moved(settings?.line, 'Your numbers');
  return {
    settings: settings && { ...settings, line: Object.keys(line).length ? line : null },
    saved: saved.flatMap((item) => {
      const set = moved(item.set, `Saved scenario "${item.name}"`);
      // A scenario that lost a part would be another scenario under the same name.
      return Object.keys(set).length === Object.keys(item.set).length ? [{ ...item, set }] : [];
    }),
    dropped: [...new Set(dropped)],
  };
}

// ---- The steps -----------------------------------------------------------------------------------------

export class Versions {
  constructor(pipeline, build, { drafts = DRAFTS, team = TEAM } = {}) {
    this.team = team;
    this.pipeline = pipeline;
    this.build = build;
    this.drafts = drafts;
  }

  get draft() {
    return this.build.versions?.draft ?? null;
  }

  ready() {
    const record = this.build.build;
    if (record?.kind !== 'line' || record.status !== 'passed') throw new Error('Versions are of a line that was built and passed its check.');
    this.build.versions ??= { default: 1, next: 2, list: [], history: [], draft: null };
    return this.build.versions;
  }

  /** The draft being edited; the first change starts one from the default version. */
  open() {
    const versions = this.ready();
    if (versions.draft) return versions.draft;
    const parent = activeVersion(this.build);
    // Looks saved by the Part editor go along: the copy is made of the line the 3D shows.
    const from = existsSync(path.join(folderOf(parent.twinLine), 'line/manifest.js')) ? parent.twinLine : parent.line;
    const docs = withStatus(documentsAt(from), 'draft');
    const { revision } = docs.lineSpec.meta;
    // On Mock two builds can be of one line: a number whose folder is taken is another build's.
    let { next } = versions;
    const taken = (n) => [GENERATED, this.drafts].some((folder) => existsSync(path.join(folder, versionSlug(this.build.build.line, n))));
    while (taken(next)) next += 1;
    const config = this.pipeline.changeConfig(this.build, 'specWriter');
    versions.next = next + 1;
    // Its folder is taken now, empty: no other build of the line gets this number meanwhile.
    mkdirSync(path.join(this.drafts, versionSlug(this.build.build.line, next)), { recursive: true });
    versions.draft = {
      n: next, parent: parent.n, parentLine: from, line: versionSlug(this.build.build.line, next), at: now(), status: 'editing', steps: [], waiting: null, built: {}, test: null, error: null,
      spec: {
        ...config, kind: 'line', current: docs.lineSpec, lineProblems: [], lineWarnings: [], requests: {},
        stations: docs.lineSpec.stations.map(({ id, code }) => ({ id, code, current: docs.stationSpecs[id], problems: [], warnings: [] })),
        history: [{ revision, line: structuredClone(docs.lineSpec), stations: structuredClone(docs.stationSpecs), request: null, lines: [] }],
        proposal: null, thread: [], costUsd: 0,
      },
    };
    return versions.draft;
  }

  folder(draft = this.draft) {
    return path.join(this.drafts, draft.line);
  }

  /** The draft's own files that aren't the line: its model, its checks, its runs. */
  work(draft = this.draft) {
    return path.join(this.pipeline.store.folder(this.build.id), 'versions', `v${draft.n}`);
  }

  /**
   * The document writer, going on from the draft. Behind a saved run the team's inspection station is
   * added without a model, for free; on Mock (the tests) it is the only thing the writer can do.
   */
  writer(draft, request = null) {
    const free = draft.spec.runsOn === 'mock' || (this.replayed && request && isInspection(request) && /\badd\b/i.test(request));
    return this.pipeline.lineWriter(this.build, draft.spec, free ? mockCalls(docsOf(draft).stationSpecs) : null);
  }

  /** The line comes from a saved run. */
  get replayed() {
    return this.build.build.runsOn === 'mock';
  }

  save(draft, writer) {
    Object.assign(draft.spec, writer.toRecord());
  }

  /** The draft as it may be changed now. `start`: a first change starts one. */
  editable(start = false) {
    const draft = start ? this.open() : this.draft;
    if (!draft) throw new Error('Change something first.');
    if (draft.spec.proposal) throw new Error('Accept or reject the change shown first.');
    return draft;
  }

  /** The next free station code. A code that was ever used in the line or this draft is not given again. */
  nextCode(draft) {
    const lines = [draft.parentLine, this.build.build.line, ...(this.build.versions.list.map((item) => item.line))];
    const codes = lines.flatMap((line) => { try { return documentsAt(line).lineSpec.stations.map((station) => station.code); } catch { return []; } });
    draft.spec.history.forEach((entry) => codes.push(...entry.line.stations.map((station) => station.code)));
    return `ST${Math.max(0, ...codes.map((code) => Number(code.match(/\d+/)?.[0] ?? 0))) + 1}`;
  }

  /** The documents of the version being made. */
  documents() {
    return docsOf(this.draft);
  }

  /** Its stations that must be built before it can be tested. */
  waiting() {
    return toBuild(this.draft, documentsAt(this.draft.parentLine));
  }

  // ---- 1. Edit -------------------------------------------------------------------------------------------

  /** Puts a step's documents in the draft. `before`: the revision to go back to. */
  step(draft, { text, label, why = null, source = 'you', before }) {
    const after = draft.spec.current.meta.revision;
    draft.steps.push({ text, label, why, source, before, after, at: now() });
    Object.assign(draft, { test: null, error: null });
  }

  /**
   * Changes from the form (or a what-if's). One that a writer must finish becomes a proposal, in a
   * job; the others are made at once, all or none.
   */
  edit({ changes, set } = {}) {
    let list = changes;
    if (set) {
      const params = this.parentParams(activeVersion(this.build));
      const read = changesFromSet(params, set);
      if (read.left.length) throw new Error('This what-if changes something no version can have. Make its changes one by one.');
      list = read.changes;
    }
    if (!Array.isArray(list) || !list.length) throw new Error('Say what to change.');
    if (list.length > 30) throw new Error('That is too many changes at once (30 at most).');
    const fresh = !this.build.versions?.draft;
    const draft = this.editable(true);
    try {
      if (list.some(({ target, field }) => field === 'code' && draft.built[target])) throw new Error('This station was built for the version you are making. Keep the version first, then give the station another code.');
      const { docs, results } = applyChanges(docsOf(draft), list);
      // What a what-if changes may be in the documents already (it ran on your own settings too).
      const said = results.filter((result) => result.same && result.change.source !== 'you');
      if (said.length === results.length) throw Object.assign(new Error('This version says all of that already.'), { already: true });
      const refused = results.filter((result) => result.refused && !said.includes(result));
      if (refused.length) throw new Error(refused.map((result) => (result.why.includes(result.text) ? result.why : `${result.text}: ${result.why}`)).join(' '));
      const hard = results.filter((result) => result.writer);
      const made = results.filter((result) => !result.refused);
      if (hard.length && results.length > 1) throw new Error('Do the change that needs the document writer on its own.');
      if (hard.length) return this.write(draft, hard[0], docs);
      return this.commit(draft, docs, made, list[0].source);
    } catch (error) {
      // A first change that is refused leaves no empty draft behind.
      if (fresh && !draft.steps.length) this.drop();
      throw error;
    }
  }

  /** Nobody waits for this one's answer, so what goes wrong is said on the build. */
  async commit(draft, docs, results, source) {
    try {
      await this.make(draft, docs, results, source);
    } catch (error) {
      this.build.error = error.message;
      if (!draft.steps.length) this.drop();
    }
    this.pipeline.publish(this.build);
  }

  async make(draft, docs, results, source) {
    const writer = this.writer(draft);
    const before = draft.spec.current.meta.revision;
    const text = results.map((result) => result.text).join('; ');
    const made = await writer.proposeDocs({ line: docs.lineSpec, stations: docs.stationSpecs, request: text });
    if (made.kind !== 'changes') throw new Error('That changes nothing.');
    writer.accept();
    this.save(draft, writer);
    const heavy = results.reduce((worst, result) => (['ready', 'scene', 'build'].indexOf(result.label) > ['ready', 'scene', 'build'].indexOf(worst) ? result.label : worst), 'ready');
    this.step(draft, { text, label: heavy, why: results.map((result) => result.why).filter(Boolean).join(' ') || null, source: source ?? 'you', before });
  }

  /** A change the document writer has a part in: its proposal waits for the user. */
  write(draft, { change, text, label, writer: parts }, docs = null) {
    const waiting = { text, label, source: change.source ?? 'you' };
    return this.propose(draft, text, waiting, (writer) => (change.field === 'add'
      ? writer.addStation({ after: change.to.after ?? null, request: change.to.request, code: this.nextCode(draft) })
      : writer.proposeDocs({ line: docs.lineSpec, stations: docs.stationSpecs, request: text, asked: parts })), change.field === 'add' ? `add ${change.to.request}` : null);
  }

  propose(draft, request, waiting, ask, asked = null) {
    const { build, pipeline } = this;
    return pipeline.job(build, 'specWriter', 'The document writer is working on your change', async () => {
      draft.status = 'writing';
      pipeline.publish(build);
      try {
        const writer = this.writer(draft, asked);
        const result = await ask(writer);
        this.save(draft, writer);
        pipeline.ledgerCalls(build, writer, 0, draft.spec);
        draft.spec.thread.push({ at: now(), request, kind: result.kind, message: result.message, outcome: result.kind === 'changes' ? 'pending' : 'none' });
        draft.waiting = result.kind === 'changes' ? waiting : null;
      } finally {
        draft.status = 'editing';
      }
    });
  }

  /** A change asked for in words, sent to whoever can make it. */
  request(text) {
    const words = String(text ?? '').trim();
    if (!words) throw new Error('Say what to change.');
    if (words.length > 4000) throw new Error('That request is too long (4,000 characters at most).');
    this.ready();
    const base = this.draft ? docsOf(this.draft) : documentsAt(activeVersion(this.build).line);
    const read = readChange(words, base);
    if (read.kind === 'looks') throw new Error('That is about how it looks: ask for it in Line Edits.');
    if (read.kind === 'change') return this.edit({ changes: [read.change] });
    if (read.kind === 'machines') throw new Error('Say at which station the machine should come, for example "a second machine at ST1".');
    if (read.kind === 'add') return this.edit({ changes: [{ target: 'line', field: 'add', to: { after: read.after, request: words }, source: 'you' }] });
    return this.words(words);
  }

  /** The same, always by the document writer. */
  words(words) {
    const draft = this.editable(true);
    return this.propose(draft, words, { text: words, label: null, source: 'you' }, (writer) => writer.propose(words));
  }

  /**
   * A change of the product and of stations together, by a plan the user said yes to (full-change.mjs):
   * the documents first. It starts from a line that is kept, never on top of a version being made.
   */
  fullChange(plan, { request, limitUsd }) {
    const limit = readLimit(limitUsd);
    if (this.ready().draft) throw new Error(`Keep version ${this.draft.n} or throw it away first: a change of this size starts from a line that is finished.`);
    const draft = this.open();
    draft.full = { plan, request, limitUsd: limit, costUsd: 0, phase: null, doing: null, open: [], made: null, message: null, review: null, why: null, product: false };
    if (!plan.onlyCode) return this.writeFull(draft);
    // Only how something moves is different: the documents stay, and the plan was approved already.
    this.step(draft, { text: plan.title, label: 'build', before: draft.spec.current.meta.revision });
    this.pipeline.publish(this.build);
    return undefined;
  }

  writeFull(draft, correction = null) {
    const { plan, request } = draft.full;
    return this.propose(draft, plan.title, { text: plan.title, label: null, source: 'you' }, (writer) => fullDocuments(writer, { request, plan, correction, code: plan.stations?.length ? this.nextCode(draft) : undefined }));
  }

  /** The documents shown are not what was meant: the document writer does them again, with the user's words. */
  correct(text) {
    const words = String(text ?? '').trim();
    const { draft } = this;
    if (!draft?.full || !draft.spec.proposal) throw new Error('There are no documents to correct.');
    if (!words) throw new Error('Say what should be different.');
    if (words.length > 2000) throw new Error('Keep it under 2,000 characters.');
    if (draft.spec.costUsd >= draft.full.limitUsd) throw new Error(`The limit of $${draft.full.limitUsd} is reached. Approve the documents or reject them.`);
    draft.spec.proposal = null;
    const last = draft.spec.thread.findLast((entry) => entry.outcome === 'pending');
    if (last) last.outcome = 'rejected';
    return this.writeFull(draft, words);
  }

  decide(accept) {
    const { draft } = this;
    if (!draft?.spec.proposal) throw new Error('There is no change waiting.');
    const before = draft.spec.current.meta.revision;
    const { label } = proposalAffects(draft);
    if (accept && label === 'no') throw new Error('This change makes another product of it, and every station is made for this one. Reject it, or build a new line.');
    const writer = this.writer(draft);
    if (accept) writer.accept();
    else writer.reject();
    this.save(draft, writer);
    const last = draft.spec.thread.findLast((entry) => entry.outcome === 'pending');
    if (last) last.outcome = accept ? 'accepted' : 'rejected';
    if (accept) this.step(draft, { ...draft.waiting, label, before });
    draft.waiting = null;
    if (!accept && !draft.steps.length) this.drop();
    this.pipeline.publish(this.build);
  }

  /** Takes the last step back, as a new revision of the documents. */
  undo() {
    const draft = this.editable();
    const last = draft.steps.at(-1);
    if (!last) throw new Error('There is nothing to undo.');
    const writer = this.writer(draft);
    writer.revert(last.before);
    this.save(draft, writer);
    draft.steps.pop();
    Object.assign(draft, { test: null, error: null });
    // The next undo goes back to the documents as they are now.
    if (draft.steps.length) draft.steps.at(-1).after = draft.spec.current.meta.revision;
    else this.drop();
    this.pipeline.publish(this.build);
  }

  // ---- 2. Build ------------------------------------------------------------------------------------------

  /** Builds the stations the change needs, one after another. Live runs use the builder's sandbox. */
  buildStations() {
    const draft = this.editable();
    if (draft.full) return this.makeFull(draft);
    const { pipeline, build } = this;
    const parentDocs = documentsAt(draft.parentLine);
    const waiting = toBuild(draft, parentDocs);
    if (!waiting.length) throw new Error('No station of this version needs building.');
    const { problems } = about(build, draft);
    if (problems.length) throw new Error(`The documents still have a problem: ${problems[0]}`);
    const config = pipeline.changeConfig(build, 'builder');
    const { stations } = draft.spec.current;
    const template = (id) => isInspection(draft.spec.requests?.[id]) && !parentDocs.stationSpecs[id];
    // The team's own station costs nothing to build behind a saved run either.
    const free = (id) => config.runsOn === 'mock' || (this.replayed && template(id));
    if (config.runsOn === 'mock') {
      const cannot = waiting.filter((id) => !template(id)).map((id) => stations.find((station) => station.id === id).code);
      if (cannot.length) throw new Error(`A saved run can only add the team's camera inspection station. Put the Builder on a model in the crew settings to build ${cannot.join(' and ')}.`);
    } else if (waiting.some((id) => !free(id))) {
      const busy = pipeline.liveSandboxBusy();
      if (busy) throw new Error(busy);
    }
    return pipeline.job(build, 'builder', 'Building what the version needs', async () => {
      Object.assign(draft, { status: 'building', error: null });
      const docs = withStatus(docsOf(draft), 'approved');
      this.write3d(draft, docs);
      for (const id of waiting) {
        const { code } = stations.find((station) => station.id === id);
        pipeline.progress(build, `Building ${code} for version ${draft.n}.`);
        const made = free(id) ? this.fromTemplate(draft, docs, id, code) : await this.fromBuilder(draft, docs, id, code, config);
        if (!made) break;
        draft.built[id] = { spec: structuredClone(docs.stationSpecs[id]), code, at: now(), ...made };
        pipeline.publish(build);
      }
      Object.assign(draft, { status: 'editing', test: null });
    });
  }

  /** The code of a full change, by the Editor Agent. All of it or nothing. */
  makeFull(draft) {
    const { pipeline, build } = this;
    const { problems, waiting } = about(build, draft);
    if (!waiting.length) throw new Error('Nothing of this version needs making.');
    if (problems.length) throw new Error(`The documents still have a problem: ${problems[0]}`);
    return pipeline.job(build, 'partEditor', 'The Editor Agent is making the change', async () => {
      Object.assign(draft, { status: 'building', error: null, test: null });
      draft.full.made = null;
      try {
        const docs = withStatus(docsOf(draft), 'approved');
        const before = documentsAt(draft.parentLine);
        const stations = this.openFolders(draft, before, docs);
        const product = draft.full.plan.way === 'line';
        const builder = this.freshBuilder(draft, before, docs, { stations, product });
        // The line it comes from with the new documents in it: the agent's bench starts there.
        builder.write({});
        await new FullChange({ pipeline, build, draft, docs, before, folders: { from: folderOf(draft.parentLine), base: this.folder(draft), work: path.join(this.work(draft), 'full') }, team: this.team, builder }).run();
      } finally {
        draft.status = 'editing';
      }
    });
  }

  /** The new stations of a full change, and how each gets built (full-change.mjs says when). */
  freshBuilder(draft, before, docs, { stations, product }) {
    const { pipeline, build } = this;
    const codes = new Map(docs.lineSpec.stations.map(({ id, code }) => [id, code]));
    const added = [...codes.keys()].filter((id) => !before.stationSpecs[id]);
    // A station that was built for documents that changed since is built again.
    Object.keys(draft.built).filter((id) => !added.includes(id) || needsBuild(draft.built[id].spec, docs.stationSpecs[id])).forEach((id) => delete draft.built[id]);
    const fresh = added.filter((id) => !draft.built[id]);
    const config = pipeline.changeConfig(build, 'builder');
    // The team's own station looks at the product and leaves it as it is.
    const free = (id) => { const entry = docs.lineSpec.stations.find((station) => station.id === id); return entry.takes === entry.gives && isInspection(draft.spec.requests?.[id]); };
    if (fresh.some((id) => !free(id))) {
      if (config.runsOn === 'mock') throw new Error('The Builder is on saved answers. Put it on a model in the crew settings to build a new station.');
      const busy = pipeline.liveSandboxBusy();
      if (busy) throw new Error(busy);
    }
    return {
      fresh, free,
      write: (files) => writeVersion({ from: folderOf(draft.parentLine), to: this.folder(draft), docs, n: draft.n, keep: Object.values(draft.built).map(({ code }) => stationFolder(code)), own: { files, stations: stations.filter((folder) => !added.some((id) => stationFolder(codes.get(id)) === folder && !draft.built[id])), product } }),
      make: async (id, budgetUsd) => {
        const code = codes.get(id);
        // What was changed in an earlier build of it has nothing to do with this one.
        rmSync(path.join(this.work(draft), 'full', stationFolder(code)), { recursive: true, force: true });
        let made;
        try {
          made = free(id) ? this.fromTemplate(draft, docs, id, code) : await this.fromBuilder(draft, docs, id, code, { ...config, budgetUsd });
        } catch (error) {
          if (build.versionBuild?.events?.some(({ text }) => /error_max_budget/.test(text ?? ''))) return { ok: false, limit: true };
          throw error;
        } finally {
          if (!free(id)) draft.full.costUsd += build.versionBuild?.costUsd ?? 0;
        }
        if (made) draft.built[id] = { spec: structuredClone(docs.stationSpecs[id]), code, at: now(), ...made };
        pipeline.publish(build);
        return { ok: Boolean(made) };
      },
    };
  }

  openFolders(draft, before, docs) {
    const codes = new Map(docs.lineSpec.stations.map(({ id, code }) => [id, code]));
    return openStations(draft.full.plan, before, docs).map((id) => stationFolder(codes.get(id)));
  }

  fromTemplate(draft, docs, id, code) {
    writeInspection(path.join(this.folder(draft), stationFolder(code)), { slug: draft.line, spec: docs.stationSpecs[id] });
    this.pipeline.ledger(this.build, { role: 'builder', what: `build ${draft.line} ${code} (the team's inspection station)`, model: 'mock:inspection', effort: null, runsOn: 'mock', costUsd: 0 });
    return { by: 'template', run: null };
  }

  /** One run-pilot.sh run into the draft's folder. Null when it was stopped; throws when it failed. */
  async fromBuilder(draft, docs, id, code, config) {
    const { pipeline, build } = this;
    // The builder writes only into a folder that doesn't exist: what is there is the draft's copy.
    rmSync(path.join(this.folder(draft), stationFolder(code)), { recursive: true, force: true });
    const file = path.join(this.work(draft), `spec.${id}.approved.json`);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, `${JSON.stringify(docs.stationSpecs[id], null, 2)}\n`);
    const run = { ...config, status: 'running', station: code, startedAt: now(), finishedAt: null, events: [], lines: [], run: null, costUsd: 0 };
    build.versionBuild = run;
    pipeline.publish(build);
    let tail = null;
    const env = { ...process.env, PILOT_EFFORT: config.effort ?? '', PILOT_BUDGET: config.budgetUsd ? String(config.budgetUsd) : '', TWINGEN_LINES_DIR: this.drafts };
    await pipeline.spawnScript(build, 'versionBuild', ['agent/pilot/run-pilot.sh', config.model, '--line', draft.line, '--station', file], env, (line) => {
      const match = line.match(/Record: (.+)$/); // the path may hold spaces
      if (!match || run.run) return;
      run.run = rel(match[1]);
      tail = pipeline.tailTranscript(build, run, path.join(match[1], 'transcript.jsonl'));
    });
    tail?.stop();
    run.finishedAt = now();
    const folder = run.run ? path.join(REPO, run.run) : null;
    const summary = folder ? readSummary(readText(path.join(folder, 'summary.txt'))) : null;
    run.costUsd = summary?.costUsd ?? run.costUsd;
    pipeline.ledger(build, { role: 'builder', what: `build ${draft.line} ${code}`, model: config.model, effort: config.effort, runsOn: config.runsOn, costUsd: run.costUsd ?? 0, ms: (summary?.minutes ?? 0) * 60_000 });
    if (run.status === 'stopped') { draft.error = `The build of ${code} was stopped.`; return null; }
    const slug = `${draft.line}-${stationFolder(code)}`;
    const report = folder ? readJson(path.join(folder, 'verify-out', slug, 'report.json')) : null;
    const checks = report ? pipeline.compactReport(report) : null;
    const failed = checks?.criteria.filter((criterion) => criterion.result === 'fail') ?? [];
    run.status = summary?.exitStatus === 0 && report?.passed && !failed.length ? 'passed' : 'failed';
    run.report = checks;
    if (run.status === 'failed') throw new Error(`${code} was not built: ${failed[0]?.text ?? checks?.problems[0] ?? run.lines.at(-1) ?? 'the builder did not start'}`);
    return { by: config.model, run: run.run };
  }

  // ---- 3. Test -------------------------------------------------------------------------------------------

  /** Writes the draft's line, from its parent and what was built for it. */
  write3d(draft, docs) {
    const keep = Object.values(draft.built).map(({ code }) => stationFolder(code));
    const { made } = draft.full ?? {};
    // The stations a full change opened are built to the documents as they were then: a number changed since is the program's to apply.
    const files = Object.fromEntries((made?.files ?? []).map((name) => [name, readFileSync(path.join(this.work(draft), 'full', name), 'utf8')]));
    const then = made && draft.spec.history.find(({ revision }) => revision === made.revision);
    const own = made ? { files, stations: draft.full.open.filter((folder) => folder !== 'product'), specs: then.stations, product: draft.full.plan.way === 'line' } : null;
    return writeVersion({ from: folderOf(draft.parentLine), to: this.folder(draft), docs, n: draft.n, keep, own });
  }

  parentParams(parent) {
    return buildParams(loadLine(folderOf(parent.line)));
  }

  test() {
    const draft = this.editable();
    if (!draft.steps.length) throw new Error('Change something first.');
    const { problems, waiting } = about(this.build, draft);
    if (problems.length) throw new Error(`The documents still have a problem: ${problems[0]}`);
    if (waiting.length) {
      const codes = waiting.map((id) => draft.spec.current.stations.find((station) => station.id === id)?.code ?? 'the product');
      throw new Error(`Build ${codes.join(' and ')} first.`);
    }
    return this.pipeline.job(this.build, 'simulation', `Testing version ${draft.n}`, () => this.runTest(draft));
  }

  async runTest(draft) {
    const { pipeline, build } = this;
    const started = Date.now();
    const test = { status: 'running', phase: 'files', revision: draft.spec.current.meta.revision, checks: [], diff: null, compare: null, lostLooks: [], why: null, at: now(), ms: null };
    Object.assign(draft, { status: 'testing', test, error: null });
    const say = (phase, text) => { test.phase = phase; pipeline.progress(build, `Version ${draft.n}: ${text}`); pipeline.publish(build); };
    const check = (name, ok, text) => { test.checks.push({ name, ok, text }); return ok; };
    const end = (status, why = null) => { Object.assign(test, { status, phase: null, why, ms: Date.now() - started }); draft.status = 'editing'; };

    // 1. The line's files, from the documents.
    say('files', 'writing the line from its documents.');
    const docs = withStatus(docsOf(draft), 'approved');
    const { missing } = this.write3d(draft, docs);
    if (missing.length) return end('failed', `${missing.join(', ')} has no code yet: build it first.`);
    check('Documents', true, 'Every document passes its checks, and they fit together.');
    test.lostLooks = this.lostLooks(draft);

    // 2. The same line three times over, and a run of the 3D one.
    say('scene', 'comparing its documents, params and 3D scene, and running the 3D line once.');
    const work = this.work(draft);
    const sim = path.join(work, 'sim');
    mkdirSync(sim, { recursive: true });
    const [diffFile, twinFile] = [path.join(work, 'layout-diff.json'), path.join(sim, 'twin-nominal.log.json')];
    [diffFile, twinFile].forEach((file) => rmSync(file, { force: true }));
    build.versionBuild = { status: 'running', test: true, lines: [], events: [], startedAt: now() };
    await pipeline.spawnScript(build, 'versionBuild', ['-c', 'exec node --no-warnings --import ./agent/spec-writer/register-json.mjs scripts/layout-diff.mjs "$@"', 'diff', this.folder(draft), '--no-sim', '--json', diffFile, '--twin-out', twinFile], { ...process.env }, () => {});
    const { lines } = build.versionBuild;
    build.versionBuild = null;
    test.diff = readJson(diffFile);
    if (!test.diff) { check('3D scene', false, `The scene could not be built: ${lines.at(-1) ?? 'no answer'}`); return end('failed', 'The 3D scene could not be built.'); }
    const matches = () => check(`${test.diff.checked.charAt(0).toUpperCase()}${test.diff.checked.slice(1)}`, test.diff.mismatches === 0, `${test.diff.mismatches} mismatches in ${test.diff.rows.length} comparisons.`);
    if (test.diff.mismatches) { matches(); return end('failed', 'The pictures of the line don\'t match.'); }
    if (!existsSync(twinFile)) { check('3D run', false, lines.at(-1) ?? 'The 3D line did not finish its run.'); return end('failed', 'The 3D line did not finish its run.'); }
    await runPython('summarize.py', [twinFile]);

    // 3. Its SimPy model: the parent's, or the program's own chain of stations.
    say('model', 'checking its SimPy model against the 3D run.');
    const parent = versionOf(build, draft.parent);
    const parentSim = path.join(REPO, parent.sim);
    const model = modelFor({ parentModel: path.join(parentSim, 'model.py'), before: documentsAt(parent.line).lineSpec, after: docs.lineSpec });
    const runsIn = model.by === 'program' ? 'local' : parent.runsIn;
    writeFileSync(path.join(sim, 'model.py'), model.text);
    const params = buildParams(loadLine(this.folder(draft)));
    writeFileSync(path.join(sim, 'params.json'), `${JSON.stringify(params, null, 2)}\n`);
    const validation = await validateModel({ modelPath: path.join(sim, 'model.py'), params, twinLog: readJson(twinFile), mode: runsIn });
    writeFileSync(path.join(sim, 'validation.json'), `${JSON.stringify(validation, null, 2)}\n`);
    Object.assign(test, { runsIn, model: model.by });
    if (!check('Simulation model', validation.ok, validation.ok ? `${model.by === 'program' ? 'The program wrote it for the new list of stations' : 'The same model as before, on the new numbers'}; it does what the 3D line does.` : validation.problems[0].message)) return end('failed', 'Its simulation doesn\'t pass the Sim validator.');
    const run = await runModel({ modelPath: path.join(sim, 'model.py'), params, scenario: 'nominal', options: { variability: false, breakdowns: false, scrap: false }, mode: runsIn });
    if (run.error) { check('SimPy run', false, run.error); return end('failed', 'Its model did not run.'); }
    const { scene: built, ...diff } = layoutDiff({ ...docs, params, scene: test.diff.scene, log: run.log, twin: readJson(twinFile) });
    test.diff = diff;
    writeFileSync(diffFile, `${JSON.stringify({ ...diff, scene: built })}\n`);
    if (!matches()) return end('failed', 'The pictures of the line don\'t match.');

    // 4. Beside its parent.
    say('compare', 'running the shift of it and of the version it comes from.');
    const settings = build.simulation?.settings ?? null;
    const sides = [
      { modelPath: path.join(parentSim, 'model.py'), params: this.parentParams(parent), mode: parent.runsIn },
      { modelPath: path.join(sim, 'model.py'), params, mode: runsIn },
    ];
    const [before, after] = await Promise.all(sides.map(({ modelPath, params: own, mode }) => runExperiment({ modelPath, params: applySettings(own, { ...settings, line: null }), runs: RUNS, mode })));
    const failed = before.error ?? after.error;
    if (failed) { check('Comparison', false, failed); return end('failed', 'The comparison did not run.'); }
    const base = ({ results }) => results.scenarios.find((scenario) => scenario.kind === 'base').kpis;
    const [was, is] = [base(before), base(after)];
    test.compare = {
      source: sourceOf({ results: after.results, version: { n: draft.n, name: `Version ${draft.n}` }, documentRevision: docs.lineSpec.meta.revision, runsIn, file: rel(path.join(sim, 'params.json')) }),
      currency: after.results.economics?.currency ?? null, target: after.results.target ?? null, bottleneck: [before.results.bottleneck, after.results.bottleneck],
      rows: COMPARED.filter(([key]) => was[key] && is[key]).map(([key, name, unit]) => ({ key, name, unit, before: was[key], after: is[key] })),
    };
    check('Comparison', true, `Run beside ${draft.parent === 1 ? 'the original' : `version ${draft.parent}`}: the shift ${RUNS} times each, with the same seeds.`);
    return end('passed');
  }

  /** The stations built for this version that had a look of their own, saved in the Part editor. */
  lostLooks(draft) {
    let from = versionOf(this.build, draft.parent);
    while (from.own.kind === 'looks') from = versionOf(this.build, from.own.parent) ?? versionOf(this.build, 1);
    const plain = from.line;
    if (draft.parentLine === plain) return [];
    const texts = (line, folder) => { const at = path.join(folderOf(line), folder); return existsSync(at) ? readdirSync(at).filter((name) => name.endsWith('.js') && name !== 'manifest.js').sort().map((name) => readText(path.join(at, name))).join('') : null; };
    return Object.values(draft.built).filter(({ code }) => { const [one, two] = [texts(plain, stationFolder(code)), texts(draft.parentLine, stationFolder(code))]; return one !== null && two !== null && one !== two; }).map(({ code }) => code);
  }

  // ---- 4. Keep or discard ----------------------------------------------------------------------------------

  keep({ reason } = {}) {
    const versions = this.ready();
    const { draft } = versions;
    if (!draft) throw new Error('There is no version to keep.');
    if (draft.test?.status !== 'passed' || draft.test.revision !== draft.spec.current.meta.revision) throw new Error('Test the version first: only one that passed is kept.');
    const docs = docsOf(draft);
    const target = folderOf(draft.line);
    const sim = path.join(this.work(draft), 'sim');
    const from = this.folder(draft);
    mkdirSync(path.join(from, 'sim'), { recursive: true });
    ['model.py', 'params.json', 'twin-nominal.log.json', 'validation.json'].forEach((name) => copyFileSync(path.join(sim, name), path.join(from, 'sim', name)));
    moveVersion(from, target);
    const { diff, compare, checks, runsIn, model, lostLooks, ms } = draft.test;
    compare.source.file = rel(path.join(sim, 'params.json'));
    const needs = needsOf(draft, documentsAt(draft.parentLine), docs);
    versions.list.push({
      n: draft.n, name: `Version ${draft.n}`, kind: 'edit', parent: draft.parent, line: draft.line, sim: rel(sim), runsIn, stamp: draft.test.at, at: now(), reason: String(reason ?? '').trim().slice(0, 300) || null,
      changes: draft.steps.map(({ text }) => text), documents: needs.items.map(({ code, text }) => (code ? `${code}: ${text}` : text)), label: needs.label, revision: docs.lineSpec.meta.revision, costUsd: (draft.spec.costUsd ?? 0) + (draft.full?.costUsd ?? 0),
      ...(draft.full ? { full: { message: draft.full.message, review: draft.full.review } } : {}),
      test: { checks, model, lostLooks, ms, compare, mismatches: diff.mismatches, compared: diff.rows.length, matching: diff },
    });
    versions.draft = null;
    this.turnTo(draft.n, 'Saved last');
    this.pipeline.ledger(this.build, { role: 'you', what: `kept version ${draft.n}`, runsOn: 'local', costUsd: 0 });
    this.pipeline.rememberEdits(this.build);
    this.pipeline.publish(this.build);
  }

  /** Forgets the draft: its folder and its runs were made by this file. */
  drop() {
    const { draft } = this;
    [this.folder(draft), this.work(draft)].forEach((folder) => rmSync(folder, { recursive: true, force: true }));
    // Nothing was ever kept under this number: the next version has it, unless a look came after it.
    const { next } = this.build.versions;
    Object.assign(this.build.versions, { draft: null, next: next === draft.n + 1 ? draft.n : next });
    this.build.versionBuild = null;
    viewCache.delete(`${this.build.id}:${draft.n}`);
  }

  discard() {
    if (!this.draft) throw new Error('There is no version to discard.');
    this.drop();
    this.pipeline.publish(this.build);
  }

  // ---- 5. The default ----------------------------------------------------------------------------------------

  makeDefault({ n, reason } = {}) {
    this.ready();
    const to = versionOf(this.build, Number(n));
    if (!to || to.own.removed) throw new Error(`There is no version ${n} of this line.`);
    const from = activeVersion(this.build);
    if (to.n === from.n) throw new Error(`${to.name} is the default already.`);
    const why = String(reason ?? '').trim().slice(0, 300);
    if (!why) throw new Error('Say why: it is kept with the date.');
    if (!existsSync(path.join(folderOf(to.line), 'line/manifest.js')) || !existsSync(path.join(REPO, to.sim, 'model.py'))) throw new Error(`The files of ${to.name} are gone.`);
    this.turnTo(to.n, why);
    this.pipeline.ledger(this.build, { role: 'you', what: `made ${to.name.toLowerCase()} the default`, runsOn: 'local', costUsd: 0 });
    this.pipeline.rememberEdits(this.build);
    this.pipeline.publish(this.build);
  }

  // ---- 6. Deleting one ---------------------------------------------------------------------------------------

  remove({ n } = {}) {
    const versions = this.ready();
    if (Number(n) === 1) throw new Error('The original is the line as it was built: it stays.');
    const item = this.keptOne(n, false);
    if (item.n === versions.default) throw new Error(`${item.name} is in use. Make another version the default first.`);
    if (item.n === versions.draft?.parent) throw new Error(`Version ${versions.draft.n} is being made from ${item.name.toLowerCase()}. Finish it or throw it away first.`);
    this.mark(item, true, 'deleted');
  }

  bringBack({ n } = {}) {
    this.mark(this.keptOne(n, true), false, 'brought back');
  }

  /** A kept version that is deleted, or isn't. */
  keptOne(n, removed) {
    const item = this.ready().list.find((one) => one.n === Number(n) && Boolean(one.removed) === removed);
    if (!item) throw new Error(`There is no ${removed ? 'deleted ' : ''}version ${n} of this line.`);
    return item;
  }

  mark(item, removed, what) {
    Object.assign(item, { removed, removedAt: now() });
    this.pipeline.ledger(this.build, { role: 'you', what: `${what} ${item.name.toLowerCase()}`, runsOn: 'local', costUsd: 0 });
    this.pipeline.rememberEdits(this.build);
    this.pipeline.publish(this.build);
  }

  /** Version `n` is the one in use: the numbers set on the page follow their stations. `reason` null: no entry in the history. */
  turnTo(n, reason = null) {
    const versions = this.ready();
    const [from, to] = [activeVersion(this.build), versionOf(this.build, n)];
    if (from.n === to.n) return;
    let dropped = [];
    const { simulation } = this.build;
    if (simulation && from.stamp !== to.stamp) {
      const moved = remapSettings(simulation, this.parentParams(from), this.parentParams(to));
      ({ dropped } = moved);
      Object.assign(simulation, { settings: moved.settings, saved: moved.saved });
    }
    if (reason) versions.history.push({ at: now(), from: from.n, to: to.n, reason, dropped });
    versions.default = to.n;
  }

  /**
   * A look the Editor Agent saved (`<line>-edited`): the same documents and numbers in other clothes.
   * It joins the list and is the one in use. `from`: the line it was made of.
   */
  addLooks(line, { from = null, changes = [], documents = [] } = {}) {
    const versions = this.ready();
    const known = versions.list.find((item) => item.line === line);
    if (known) return known;
    const all = [1, ...versions.list.map((item) => item.n)].map((n) => versionOf(this.build, n));
    // One is made of another when only the end of the name differs: "-edited", "-edited-2".
    const kin = all.filter((version) => plainLine(version.line) === plainLine(line));
    if (!EDITED_LINE.test(line) || !kin.length) return null;
    const parent = kin.find((version) => version.line === from) ?? kin.find((version) => version.n === versions.default) ?? kin[0];
    const entry = addLook(versions, { line, parent: parent.n, changes, documents });
    // The numbers set on the page stay with the version they were set on, when that is another one.
    Object.assign(versions, { default: versions.history.pop().from });
    this.turnTo(entry.n, 'Saved last');
    return entry;
  }
}

/** The document writer's calls on Mock: the team's inspection station, and nothing else. */
function mockCalls(stationSpecs) {
  const say = (value) => ({ output: JSON.stringify(value), costUsd: 0, ms: 0, usage: null });
  const block = (text, name) => JSON.parse(text.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`))[1]);
  let asked = null;
  return {
    async callLine(text) {
      if (!text.includes('<add_station>')) return say({ kind: 'noChange', message: 'On Saved Runs the document writer can only add a camera inspection station. Use the form for numbers, or put the Spec writer on a model in the crew settings.' });
      const request = text.match(/<user_message>([\s\S]*?)<\/user_message>/)[1];
      if (!isInspection(request)) return say({ kind: 'noChange', message: 'On Saved Runs only a camera inspection station can be added. Ask for one ("a camera that checks the parts"), or put the Spec writer on a model in the crew settings.' });
      const line = block(text, 'current_spec');
      const { index, code } = block(text, 'add_station');
      const entry = inspectionEntry({ line, index, code });
      const like = stationSpecs[(line.stations[index - 1] ?? line.stations[index]).id];
      asked = { like, line: { ...line, stations: [...line.stations.slice(0, index), entry, ...line.stations.slice(index)] }, index };
      return say({ kind: 'changes', message: `${code} ${entry.name}: ${entry.does}`, patch: [{ op: 'add', path: `/stations/${index}`, value: entry }], stations: [] });
    },
    async call() {
      if (!asked) return say({ kind: 'noChange', message: 'On Saved Runs a station\'s document can\'t be rewritten.' });
      return say({ message: 'The team\'s inspection station, sized for this belt and product.', spec: inspectionSpec(asked) });
    },
  };
}
