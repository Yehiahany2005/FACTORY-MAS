/*
 * What the user saved on a saved run, kept with that saved run: the next time it plays, on this or
 * another build, also after "Start over", it plays with those changes. The recordings and the
 * recorded line are never written, so the original can always be played again (`off`).
 *
 * agent/mock/edits.json: { <saved run id>: { at, off, folder, line, look, versions, simulation } }
 *   folder      the build it was saved in (repo path): its paths are moved to the build that plays it
 *   line, look  the recorded line, and the line with the changed looks (<line>-edited…) or null
 *   versions    { default, next, list, history } as in versions.mjs. Each kept version is a line of
 *               its own in src/station/generated/, with its model
 *   simulation  { mode, settings, saved }: the numbers and scenarios saved on the Simulation page
 * The last save counts. A line whose folder is gone is left out.
 *
 *   new SavedEdits(file)           get(id), put(id, entry), off(id, off)
 *   snapshot(build, folder)        what a finished build has to keep
 *   restore(build, entry, folder)  puts it into a build that has just played; the default version is
 *                                  returned, not set
 *   summaryOf(entry)               what the page says about it
 */
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { GENERATED } from '../sim/params.mjs';
import { REPO } from './sandbox.mjs';

export const SAVED_EDITS = process.env.TWINGEN_SAVED_EDITS ?? path.join(REPO, 'agent/mock/edits.json');
const rel = (file) => path.relative(REPO, file);

/** A line that can still be opened. */
export const canOpen = (line) => Boolean(line) && existsSync(path.join(GENERATED, line, 'line/manifest.js'));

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

  /** The changes saved on this run, also when they are switched off. */
  get(id) {
    return this.read()[id] ?? null;
  }

  put(id, entry) {
    const saved = { at: new Date().toISOString(), off: false, ...entry };
    this.write({ ...this.read(), [id]: saved });
    return saved;
  }

  off(id, off) {
    const all = this.read();
    if (!all[id]) throw new Error('Nothing was saved on this saved run.');
    all[id].off = off;
    this.write(all);
    return all[id];
  }
}

export function snapshot(build, folder) {
  const { versions, simulation, build: record } = build;
  return structuredClone({
    folder: rel(folder), line: record.line, look: record.twinLine ?? null,
    versions: versions ? { default: versions.default, next: versions.next, list: versions.list, history: versions.history } : null,
    simulation: simulation ? { mode: simulation.mode, settings: simulation.settings, saved: simulation.saved ?? [] } : null,
  });
}

export function restore(build, entry, folder) {
  const moved = JSON.parse(JSON.stringify(entry).replaceAll(`${entry.folder}/`, `${rel(folder)}/`));
  build.build.twinLine = canOpen(moved.look) ? moved.look : null;
  if (moved.simulation) {
    // No model yet: the page starts its results afresh and keeps these (simulation.mjs, ready).
    build.simulation = { forModel: null, rev: 0, overview: null, whatIfs: [], analyst: null, trials: [], ...moved.simulation };
  }
  if (!moved.versions) return 1;
  const list = moved.versions.list.filter((version) => canOpen(version.line));
  list.filter(({ kind }) => kind === 'edit').forEach((version) => {
    // Its model and runs stood in the build it was made in; a copy stands beside its line.
    const kept = path.join(GENERATED, version.line, 'sim');
    if (existsSync(kept)) cpSync(kept, path.join(REPO, version.sim), { recursive: true });
  });
  build.versions = { ...moved.versions, default: 1, list, draft: null };
  return list.some(({ n }) => n === moved.versions.default) ? moved.versions.default : 1;
}

export function summaryOf(entry) {
  if (!entry) return null;
  const { list = [], default: used = 1 } = entry.versions ?? {};
  const changes = [
    entry.look && 'the looks you changed',
    list.some(({ kind }) => kind === 'edit') && `${list.filter(({ kind }) => kind === 'edit').length} kept version${list.filter(({ kind }) => kind === 'edit').length === 1 ? '' : 's'}${used > 1 ? ` (version ${used} is the default)` : ''}`,
    entry.simulation?.saved?.length && `${entry.simulation.saved.length} saved scenario${entry.simulation.saved.length === 1 ? '' : 's'}`,
    Object.values(entry.simulation?.settings ?? {}).some(Boolean) && 'your simulation numbers',
  ].filter(Boolean);
  return changes.length ? { at: entry.at, off: Boolean(entry.off), look: entry.look, changes } : null;
}
