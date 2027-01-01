/*
 * What the user saved on a saved run, kept with that saved run: the next time it plays, on this or
 * another build, also after "Start over", it plays with the version saved or chosen last. The
 * recordings, the recorded line and the versions before are never written, so each can be gone back to.
 *
 * agent/mock/edits.json: { <saved run id>: { at, folder, line, versions, simulation } }
 *   folder      the build it was saved in (repo path): its paths are moved to the build that plays it
 *   line        the recorded line
 *   versions    { default, next, list, history } as in versions.mjs. Each version is a line of its own
 *               in src/station/generated/; one with other numbers or stations brings its model
 *   simulation  { settings, saved, n }: the numbers and scenarios saved on the Simulation page,
 *               and the version they were saved on
 * Older files also have `look` (the line with the changed looks) and `off` (play the original): read
 * as a version of that look, and as the original being the one chosen.
 *
 *   new SavedEdits(file)           get(id), put(id, entry), choose(id, n)
 *   addLook(versions, look)        a saved look as the newest version, and the one in use
 *   baseOf(entry)                  { line, n }: the line a run of it is played from
 *   snapshot(build, folder)        what a finished build has to keep
 *   restore(build, entry, folder)  puts it into a build that has just played
 *   merge(build, entry, folder)    the versions another build of this saved run has saved meanwhile
 *   summaryOf(entry)               what the page says about it
 */
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { plainLine } from '../editor/versions.mjs';
import { GENERATED } from '../sim/params.mjs';
import { currentSimulation, currentVersions } from './old-records.mjs';
import { REPO } from './sandbox.mjs';

export const SAVED_EDITS = process.env.TWINGEN_SAVED_EDITS ?? path.join(REPO, 'agent/mock/edits.json');
const rel = (file) => path.relative(REPO, file);
const now = () => new Date().toISOString();

/** A line that can still be opened. */
export const canOpen = (line) => Boolean(line) && existsSync(path.join(GENERATED, line, 'line/manifest.js'));

export const noVersions = () => ({ default: 1, next: 2, list: [], history: [] });

/** A look that was saved: the documents and numbers of its parent in other clothes. */
export function addLook(versions, { line, parent = versions.default, changes = [], documents = [], at = now(), reason = 'Saved last' }) {
  const n = versions.next;
  const entry = { n, name: `Version ${n}`, kind: 'looks', parent, line, at, reason: null, changes: changes.length ? changes : ['Looks changed'], documents, label: 'scene', test: null };
  versions.next = n + 1;
  versions.list.push(entry);
  versions.history.push({ at, from: versions.default, to: n, reason, dropped: [] });
  versions.default = n;
  return entry;
}

/** An entry as it is written now, from any older file. */
function current({ look = null, off = false, versions, simulation = null, ...entry }) {
  const kept = { ...noVersions(), ...(currentVersions(versions) ?? {}) };
  if (look && !kept.list.some((version) => version.line === look)) {
    const used = kept.default;
    addLook(kept, { line: look, parent: 1, at: entry.at });
    // The look stood under the version in use, unless that was the original itself.
    if (used !== 1) kept.default = used;
  } else if (look && kept.default === 1 && !off) kept.default = kept.list.find((version) => version.line === look).n;
  if (off) kept.default = 1;
  return { ...entry, versions: kept, simulation: currentSimulation(simulation) };
}

export class SavedEdits {
  constructor(file = SAVED_EDITS) {
    this.file = file;
  }

  read() {
    return existsSync(this.file) ? JSON.parse(readFileSync(this.file, 'utf8')) : {};
  }

  write(all) {
    mkdirSync(path.dirname(this.file), { recursive: true });
    writeFileSync(`${this.file}.tmp`, `${JSON.stringify(all, null, 2)}\n`);
    renameSync(`${this.file}.tmp`, this.file);
  }

  ids() {
    return Object.keys(this.read());
  }

  /** What is saved on this run, without the versions whose folder is gone. */
  get(id) {
    const found = this.read()[id];
    if (!found) return null;
    const entry = current(found);
    entry.versions.list = openable(entry.versions.list);
    if (!entry.versions.list.some(({ n }) => n === entry.versions.default)) entry.versions.default = 1;
    return entry;
  }

  put(id, entry) {
    const saved = { ...entry, at: now() };
    this.write({ ...this.read(), [id]: saved });
    return saved;
  }

  /** The version the next runs play with; 1 is the original. */
  choose(id, n) {
    const entry = this.get(id);
    if (!entry || (n !== 1 && !entry.versions.list.some((version) => version.n === n && !version.removed))) throw new Error(`This saved run has no version ${n}.`);
    const { versions } = entry;
    if (versions.default === n) return entry;
    versions.history.push({ at: now(), from: versions.default, to: n, reason: 'Chosen in Your changes', dropped: [] });
    versions.default = n;
    return this.put(id, entry);
  }
}

/** The versions that can be opened, each under a parent that can. A look of a version that is gone has no model any more. */
function openable(list) {
  const by = new Map(list.map((version) => [version.n, version]));
  const here = ({ n, line }) => n === 1 || canOpen(line);
  return list.filter(here).flatMap((version) => {
    let parent = by.get(version.parent) ?? { n: 1 };
    while (!here(parent)) {
      if (version.kind === 'looks' && parent.kind !== 'looks') return [];
      parent = by.get(parent.parent) ?? { n: 1 };
    }
    return [{ ...version, parent: parent.n }];
  });
}

/**
 * A run plays the recorded stations, so from the version in use it takes the newest look those
 * stations have: the version itself, or the one its other stations and numbers were changed on.
 */
export function baseOf(entry) {
  const list = entry?.versions.list ?? [];
  for (let n = entry?.versions.default ?? 1; n !== 1;) {
    const version = list.find((item) => item.n === n);
    if (!version) break;
    if (version.kind === 'looks' && plainLine(version.line) === entry.line) return { line: version.line, n };
    n = version.parent ?? 1;
  }
  return { line: null, n: 1 };
}

export function snapshot(build, folder) {
  const { versions, simulation, build: record } = build;
  const kept = versions ?? noVersions();
  return structuredClone({
    folder: rel(folder), line: record.line,
    versions: { default: kept.default, next: kept.next, list: kept.list, history: kept.history },
    simulation: simulation ? { settings: simulation.settings, saved: simulation.saved ?? [], hidden: simulation.hidden ?? [], n: kept.default } : null,
  });
}

/** Paths of the build something was saved in, in the build that has it now. */
const moved = (value, from, to) => (from && from !== to ? JSON.parse(JSON.stringify(value).replaceAll(`${from}/`, `${to}/`)) : structuredClone(value));

/** A version's model and runs stand in its build; a copy stands beside its line. */
function placeModel(version) {
  if (version.kind !== 'edit') return;
  const kept = path.join(GENERATED, version.line, 'sim');
  const to = path.join(REPO, version.sim);
  if (existsSync(kept) && !existsSync(path.join(to, 'model.py'))) cpSync(kept, to, { recursive: true });
}

/** The versions and numbers of `entry`, in the build. The numbers are of version `simulation.n`, which is the one in use then. */
export function restore(build, entry, folder) {
  const { versions, simulation } = moved({ versions: entry.versions, simulation: entry.simulation }, entry.folder, rel(folder));
  versions.list.forEach(placeModel);
  build.versions = { ...versions, draft: null };
  if (simulation) {
    const { n = versions.default, ...own } = simulation;
    build.versions.default = versions.list.some((version) => version.n === n) ? n : 1;
    // No model yet: the page starts its results afresh and keeps these (simulation.mjs, ready).
    build.simulation = { forModel: null, rev: 0, overview: null, whatIfs: [], analyst: null, trials: [], ...own };
  }
  return versions.default;
}

/** Two builds of one saved run can both save: what the other one saved joins this build's list, and the numbers go on from both. */
export function merge(build, entry, folder) {
  if (!entry) return;
  build.versions ??= { ...noVersions(), draft: null };
  const { versions } = build;
  // One that was deleted or brought back since, in the other build, is so here too, unless it is in use here.
  versions.list.forEach((version) => {
    const other = entry.versions.list.find(({ line }) => line === version.line);
    if ((other?.removedAt ?? '') > (version.removedAt ?? '') && version.n !== versions.default) Object.assign(version, { removed: other.removed, removedAt: other.removedAt });
  });
  const missing = moved(entry.versions.list.filter(({ line }) => !versions.list.some((version) => version.line === line)), entry.folder, rel(folder));
  versions.next = Math.max(versions.next, entry.versions.next);
  // A number both have given: the other build's version gets the next one.
  const renamed = new Map();
  const more = missing.map((version) => {
    const parent = renamed.get(version.parent) ?? version.parent;
    if (version.n !== versions.draft?.n && !versions.list.some(({ n }) => n === version.n)) return { ...version, parent };
    const n = versions.next;
    versions.next = n + 1;
    renamed.set(version.n, n);
    return { ...version, n, name: `Version ${n}`, parent };
  });
  more.forEach(placeModel);
  versions.list = [...versions.list, ...more].sort((a, b) => a.n - b.n);
}

/** For the page: the versions there are to choose from, the original first, and the one that plays. */
export function summaryOf(entry) {
  if (!entry) return null;
  const { list, default: used } = entry.versions;
  return {
    at: entry.at, current: used,
    versions: [{ n: 1, name: 'Original', kind: 'built', at: null, line: entry.line, changes: [] }, ...list.filter((version) => !version.removed).map(({ n, name, kind, at, line, changes }) => ({ n, name, kind, at, line, changes }))],
  };
}
