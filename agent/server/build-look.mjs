/*
 * Looking at a line while it is being built, and editing it (docs/planning/Scene and Review Plan.md,
 * parts 2 and 3): the product and every finished station, alone or joined to the ones before.
 *
 *   src/station/drafts/<line>-look-<key>/   what the page and the checks load: the product, every
 *                                           finished station, the specs, and the line of the stations
 *                                           finished so far. Named by its content, so the same line
 *                                           is never written twice and a browser never shows an old one
 *   agent/builds/<id>/look.json             the edits made here, each with the files it changed
 *
 * BuildVersions is to a build what LineVersions (agent/editor/versions.mjs) is to a finished line; the
 * Editor Agent works on both (agent/editor/editor.mjs). Where a kept edit goes:
 *   a live build    into the line being built and its approved specs, so the stations still to come
 *                   are built with it. Undo puts the files back, unless a builder or a fixer has
 *                   changed them since
 *   a saved run     stays beside the saved line, which is never written; when the run is over, the line
 *                   with the edits is saved as one of its own (<line>-edited…), a new version, and the
 *                   saved run plays from it from then on (saved-edits.mjs)
 * Once the line itself is being joined, its edits are new versions of a finished line, as before.
 *
 *   lookView(build, editing, n)  what GET /builds/:id/look answers; `n`: a version of the finished line
 *   lookKey(build, n)            whom the Editor Agent asks: 'build:<id>', or the finished line's name
 */
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { readLine } from '../editor/context.mjs';
import { EDITABLE_FILE, LINE_SPEC, editedName, renameLine } from '../editor/versions.mjs';
import { stationFolder, writeLineFiles } from '../line-builder/line-files.mjs';
import { activeVersion, versionOf } from './active-version.mjs';
import { REPO } from './sandbox.mjs';

const STATION = path.join(REPO, 'src/station');
const DRAFTS = process.env.TWINGEN_DRAFTS ?? path.join(STATION, 'drafts');
const KEPT_FOLDERS = 12;
const asText = (value) => `${JSON.stringify(value, null, 2)}\n`;
const read = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : null);

const lineStep = (record) => record.steps.at(-1);
/**
 * The line's document for its first `count` stations: what is said about the later ones left out, and
 * a corner that comes after the last of them not turned yet. The others stand where they will stand.
 */
export function soFar(lineSpec, count) {
  const stations = lineSpec.stations.slice(0, count);
  if (count === lineSpec.stations.length) return lineSpec;
  const here = new Set(stations.map(({ id }) => id));
  const { layout } = lineSpec;
  const turnAfter = layout.turnAfter ?? Math.ceil(lineSpec.stations.length / 2) - 1; // LineLayout.js
  const { turnAfter: _, ...straight } = layout;
  return {
    ...lineSpec, stations,
    ...(lineSpec.buffers ? { buffers: lineSpec.buffers.filter(({ from, to }) => [from, to].every((id) => id == null || here.has(id))) } : {}),
    layout: layout.template === 'straight' ? layout : turnAfter > count - 2 ? { ...straight, template: 'straight' } : { ...layout, turnAfter },
  };
}

/** The line itself is there, or being joined: from here on edits are versions of a finished line. */
export const isJoined = (record) => ['running', 'passed'].includes(lineStep(record).status);
/** A finished step nobody is working on. */
const isReady = (step) => step.status === 'passed' && Boolean(step.look) && step.review?.status !== 'running';
const reviewed = (record) => record.steps.find((step) => step.review?.status === 'running') ?? null;

export class BuildVersions {
  constructor(build, { builds, station = STATION, tell = null }) {
    this.building = true;
    this.build = build;
    this.record = build.build;
    if (this.record?.kind !== 'line') throw new Error('Only a line that is being built can be looked at here.');
    // A saved run that was edited before plays from the line with those edits.
    this.line = this.record.edited ?? this.record.line;
    this.live = this.record.runsOn !== 'mock';
    this.tell = tell;
    this.generated = path.join(station, 'generated');
    this.drafts = path.join(station, 'drafts');
    this.base = path.join(this.generated, this.line);
    this.file = path.join(builds, build.id, 'look.json');
    const kept = existsSync(this.file) ? JSON.parse(readFileSync(this.file, 'utf8')) : null;
    // A new build of this record starts with no edits.
    this.state = kept?.startedAt === this.record.startedAt ? kept : { startedAt: this.record.startedAt, current: null, next: 1, versions: [] };
  }

  write() {
    mkdirSync(path.dirname(this.file), { recursive: true });
    writeFileSync(this.file, asText(this.state));
  }

  entry(n) {
    const found = this.state.versions.find((version) => version.n === n);
    if (!found) throw new Error(`There is no edit ${n} of this build.`);
    return found;
  }

  /** The kept edits up to `n`, oldest first. */
  chain(n = this.state.current) {
    const found = [];
    for (let at = n; at != null; at = this.entry(at).parent) found.unshift(this.entry(at));
    return found;
  }

  /** What stands beside the files on disk: a saved run's kept edits. A live build has them in its files. */
  overlay() {
    return this.live ? {} : Object.assign({}, ...this.chain().map(({ files }) => Object.fromEntries(Object.entries(files).map(([name, { after }]) => [name, after]))));
  }

  /** The steps to look at: the product and the stations nobody is working on. */
  get ready() {
    return this.record.steps.slice(0, -1).filter(isReady);
  }

  /** The stations joined so far: from the first one on, without a gap. */
  joined(stations) {
    const folders = new Set(this.ready.slice(1).map((step) => step.folder));
    const all = this.record.steps.slice(1, -1).map((step) => step.folder);
    const gap = all.findIndex((folder) => !folders.has(folder));
    const first = new Set(gap < 0 ? all : all.slice(0, gap));
    return stations.filter((station) => first.has(station.folder));
  }

  /** The line as it stands, with `more` files changed, in a folder of its own. */
  snapshot(more = {}) {
    if (!isReady(this.record.steps[0])) throw new Error('The product isn\'t finished yet: there is nothing to look at.');
    const files = new Map();
    const take = (folder) => {
      const from = path.join(this.base, folder);
      if (!existsSync(from)) return;
      readdirSync(from, { recursive: true }).map(String).filter((name) => /\.(js|json|md)$/.test(name) && !/\.test\.js$/.test(name)).sort()
        .forEach((name) => files.set(`${folder}/${name.split(path.sep).join('/')}`, read(path.join(from, name))));
    };
    take('product');
    this.ready.slice(1).forEach((step) => take(step.folder));
    take('line/stations');
    files.set('line/line-spec.json', read(path.join(this.base, 'line/line-spec.json')));
    Object.entries({ ...this.overlay(), ...more }).forEach(([name, text]) => {
      // An edit of a station that is being worked on again waits with it.
      if (name.startsWith('line/') || files.has(name)) files.set(name, text);
    });
    ['line/manifest.js', 'line/line.json'].forEach((name) => files.delete(name)); // written below, for the stations there are
    const lineSpec = JSON.parse(files.get('line/line-spec.json'));
    const joined = this.joined(lineSpec.stations.map((entry) => ({ ...entry, folder: stationFolder(entry.code) })));
    const hash = createHash('sha1').update('2').update(joined.map(({ folder }) => folder).join());
    [...files].sort(([a], [b]) => (a < b ? -1 : 1)).forEach(([name, text]) => hash.update(name).update('\0').update(text));
    const folder = path.join(this.drafts, `${this.line}-look-${hash.digest('hex').slice(0, 12)}`);
    if (existsSync(folder)) return folder;
    const fresh = `${folder}-writing-${process.pid}`;
    rmSync(fresh, { recursive: true, force: true });
    files.forEach((text, name) => {
      mkdirSync(path.dirname(path.join(fresh, name)), { recursive: true });
      writeFileSync(path.join(fresh, name), text);
    });
    if (joined.length) {
      const stationSpecs = Object.fromEntries(joined.map((entry) => [entry.id, JSON.parse(files.get(`line/stations/${entry.folder}.json`))]));
      writeLineFiles(fresh, { slug: this.line, lineSpec: soFar(lineSpec, joined.length), stationSpecs });
    }
    renameSync(fresh, folder);
    this.prune(folder);
    return folder;
  }

  /** The newest few folders of this line stay. */
  prune(...keep) {
    const mine = readdirSync(this.drafts).filter((name) => name.startsWith(`${this.line}-look-`)).map((name) => path.join(this.drafts, name))
      .map((full) => ({ full, at: statSync(full).mtimeMs })).sort((a, b) => b.at - a.at).slice(KEPT_FOLDERS);
    mine.filter(({ full }) => !keep.includes(full)).forEach(({ full }) => rmSync(full, { recursive: true, force: true }));
  }

  folder(n = this.state.current) {
    const entry = n === this.state.current ? null : this.entry(n);
    // A candidate stays the folder it was checked in, whatever the build does meanwhile.
    const folder = entry && !entry.kept ? path.join(this.drafts, entry.folder) : this.snapshot();
    if (existsSync(folder)) utimesSync(folder, new Date(), new Date());
    return folder;
  }

  /** Why these parts can't be edited now, or null. */
  closed(targets = []) {
    const { record } = this;
    if (isJoined(record)) return 'The line is being joined: its looks are edited on the finished line.';
    const busy = reviewed(record);
    for (const target of targets) {
      if (target.product && busy) return `The fixer is working on ${busy.code}, which is made for the product as it is now. Wait for it to finish.`;
      const step = target.station && record.steps.find((item) => item.folder === target.station);
      if (step && !isReady(step)) return `${step.code} is being worked on now. Wait for it to finish.`;
      if (target.belt && this.ready.length < 3) return 'The belts come with the second station.';
    }
    return null;
  }

  /** More than looks: one sentence, and where it can be asked for. */
  forLine({ message = '' } = {}) {
    return { status: 'refused', bigger: true, message: `${message || 'That changes what the line does, not how it looks.'} It belongs in Line Edits, in the simulation after the build.`, advice: null };
  }

  /** A request about movement or another kind of part: a look edit can't do it, the station's fixer can. */
  forFixer(reply, targets, request) {
    const step = this.record.steps.find((item) => item.folder && item.folder === targets[0].station);
    if (!step) return this.forLine();
    if (!this.live) return this.forLine();
    this.tell({ step: step.key, do: 'add', text: `${targets.map(({ name }) => name).slice(0, 3).join(', ')}: ${request}` });
    return { status: 'refused', passedOn: step.code, message: `That is about what ${step.code} does, not how it looks, so it is now on ${step.code}'s list of problems. The fixer works on it before the line is joined, or at once with "Fix what is open".`, advice: null };
  }

  propose({ files, request, lines = [], specs = {} }) {
    const all = { ...files, ...specs };
    if (!Object.keys(all).length) throw new Error('The edit changes no file.');
    const wrong = [...Object.keys(files).filter((name) => !EDITABLE_FILE.test(name)), ...Object.keys(specs).filter((name) => !LINE_SPEC.test(name))];
    if (wrong.length) throw new Error(`An edit can't write ${wrong.join(', ')}.`);
    const from = this.folder();
    const changed = Object.entries(all).filter(([name]) => !['line/manifest.js', 'line/line.json'].includes(name));
    const missing = changed.filter(([name]) => !existsSync(path.join(from, name))).map(([name]) => name);
    if (missing.length) throw new Error(`This line has no ${missing.join(', ')}.`);
    const entry = {
      n: this.state.next, parent: this.state.current, at: new Date().toISOString(), request, lines, kept: false,
      folder: path.basename(this.snapshot(Object.fromEntries(changed))),
      files: Object.fromEntries(changed.map(([name, after]) => [name, { before: read(path.join(from, name)), after }])),
    };
    this.state.versions.push(entry);
    this.state.next += 1;
    this.write();
    return entry;
  }

  describe(n, more) {
    Object.assign(this.entry(n), more);
    this.write();
  }

  /** Writes one side of an edit into the line being built, if the other side is what stands there. */
  put({ files }, from, to, why) {
    const names = Object.keys(files);
    if (names.some((name) => read(path.join(this.base, name)) !== files[name][from])) throw new Error(why);
    names.forEach((name) => {
      writeFileSync(path.join(this.base, name), files[name][to]);
      this.putSpec(name, files[name][to]);
    });
  }

  /** The approved documents follow: the stations still to come are built from them. */
  putSpec(name, text) {
    const { spec } = this.build;
    if (name === 'line/line-spec.json') { spec.current = JSON.parse(text); return; }
    const folder = name.match(/^line\/stations\/([a-z0-9-]+)\.json$/)?.[1];
    if (!folder) return;
    const entry = spec.current.stations.find((station) => stationFolder(station.code) === folder);
    const station = spec.stations.find((item) => item.id === entry?.id);
    if (!station) return;
    station.current = JSON.parse(text);
    const approved = path.join(path.dirname(this.file), `spec.${entry.id}.approved.json`);
    if (existsSync(approved)) writeFileSync(approved, text);
  }

  keep(n) {
    const entry = this.entry(n);
    if (entry.kept) throw new Error('That edit is already kept.');
    if (entry.parent !== this.state.current) throw new Error('That edit was made on an older version. Ask for it again.');
    const closed = this.closed([{ product: entry.product }, ...Object.keys(entry.files).map((name) => ({ station: name.split('/')[0] }))]);
    if (closed) throw new Error(closed);
    if (this.live) this.put(entry, 'before', 'after', 'The builder or the fixer has changed this since. Ask for the edit again.');
    entry.kept = true;
    this.state.current = n;
    this.write();
    return entry;
  }

  discard(n) {
    if (this.entry(n).kept) throw new Error('That edit is kept: undo it instead.');
    this.state.versions = this.state.versions.filter((version) => version.n !== n);
    this.write();
  }

  undo() {
    if (this.state.current == null) throw new Error('There is nothing to undo.');
    const entry = this.entry(this.state.current);
    const closed = this.closed([{ product: entry.product }]);
    if (closed) throw new Error(closed);
    if (this.live) this.put(entry, 'after', 'before', 'The builder or the fixer has worked on this part since, so this edit can\'t be taken back any more.');
    this.state.current = entry.parent;
    this.state.versions = this.state.versions.filter((version) => version !== entry);
    this.write();
    return entry;
  }

  save() {
    throw new Error('A line that is still being built keeps its edits by itself.');
  }

  /** Whether the kept edits fit another line as they are: a version with the same files where they change something. */
  fits(line) {
    const first = {};
    this.chain().forEach(({ files }) => Object.entries(files).forEach(([name, { before }]) => { first[name] ??= before; }));
    return Object.entries(first).every(([name, before]) => read(path.join(this.generated, line, name)) === before);
  }

  /**
   * A saved run that was edited: the line `on` with the edits, as a line of its own (never over one that
   * is there). → { line, from, changes (what was asked), documents (what changed in them) }, or null
   */
  saveEdited({ on = this.line } = {}) {
    const overlay = this.overlay();
    if (this.live || !Object.keys(overlay).length) return null;
    const base = path.join(this.generated, on);
    const name = editedName(on, (taken) => existsSync(path.join(this.generated, taken)));
    const fresh = path.join(this.drafts, `${name}-saving`);
    mkdirSync(this.drafts, { recursive: true });
    rmSync(fresh, { recursive: true, force: true });
    cpSync(base, fresh, { recursive: true });
    Object.entries(overlay).forEach(([file, text]) => writeFileSync(path.join(fresh, file), text));
    const lineSpec = JSON.parse(read(path.join(fresh, 'line/line-spec.json')));
    writeLineFiles(fresh, { slug: on, lineSpec, stationSpecs: Object.fromEntries(lineSpec.stations.map((entry) => [entry.id, JSON.parse(read(path.join(fresh, `line/stations/${stationFolder(entry.code)}.json`)))])) });
    renameLine(fresh, on, name);
    renameSync(fresh, path.join(this.generated, name));
    return { line: name, from: on, ...said(this.chain()) };
  }
}

/** Kept edits in words, for the version they become. */
export const said = (edits) => ({ changes: edits.filter(({ request }) => request).map(({ part, request }) => (part ? `${part}: ${request}` : request)), documents: [...new Set(edits.flatMap(({ lines }) => lines ?? []))] });

export function lookKey(build, n = null) {
  const record = build.build;
  if (record?.kind !== 'line') throw new Error('Only a line can be looked at here.');
  if (!isJoined(record) || lineStep(record).status !== 'passed') return `build:${build.id}`;
  const version = n === null ? activeVersion(build) : versionOf(build, n);
  if (!version) throw new Error(`This line has no version ${n}.`);
  return version.twinLine;
}

function draftView(build) {
  const { draft } = build.versions ?? {};
  const folder = draft && path.join(DRAFTS, draft.line);
  if (!folder || !draft.test?.diff || !existsSync(path.join(folder, 'line/manifest.js'))) return null;
  return { n: draft.n, folder: draft.line, at: draft.test.at, stations: readLine(folder).stations };
}

/** The line as it can be looked at now: where its files are, its parts, and what the Editor Agent knows. */
export function lookView(build, editing, n = null) {
  const key = lookKey(build, n);
  const record = build.build;
  const building = key.startsWith('build:');
  const view = editing.view(key);
  const versions = building ? editing.versions(key) : null;
  const joined = new Set(building ? versions.joined(view.stations).map((station) => station.folder) : view.stations.map((station) => station.folder));
  const step = (item, target) => {
    const ready = building ? isReady(item) : item.status === 'passed';
    return {
      key: item.key, code: item.code, name: item.name, folder: item.folder ?? null, status: item.status, ready,
      at: item.look?.at ?? item.finishedAt ?? null,
      joined: joined.has(item.folder), why: !ready ? null : building ? versions.closed([target]) : null,
    };
  };
  // A version may have stations the build never had, and not have others.
  const items = building ? record.steps.slice(0, -1) : [record.steps[0], ...view.stations.map((station) => record.steps.find((item) => item.folder === station.folder) ?? { key: station.id, code: station.code, name: station.name, folder: station.folder, status: 'passed' })];
  return {
    ...view,
    version: building ? null : n ?? activeVersion(build).n,
    // `folder` null: the finished line as it was built.
    line: building ? record.line : key,
    building,
    live: record.runsOn !== 'mock',
    parts: items.map((item) => step(item, item.key === 'product' ? { product: true } : { station: item.folder })),
    later: undefined,
    // The version being made in Line Edits, once its files are there: to look at beside the line in use.
    draft: building ? null : draftView(build),
  };
}
