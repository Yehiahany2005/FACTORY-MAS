/*
 * The files of a line version (docs/planning, step 2): a whole copy of the line it comes from, with
 * the changed documents written into it by the program. The line it comes from is only ever read.
 *
 *   src/station/drafts/<line>-v<n>/       while it is edited and tested (git-ignored)
 *   src/station/generated/<line>-v<n>/    once it is kept: a line like any other
 *
 *   versionSlug(line, n)                  → 'toy-car-line-sonnet-v2'
 *   writeVersion({ from, to, docs, n, keep, own })  copies the line in folder `from` to `to` and writes
 *                                         the documents and the line's own files; returns { missing,
 *                                         data }. missing: the codes of the stations that still have
 *                                         no code, whose builder must run first (line/manifest.js
 *                                         and line.json are then not written). keep: station folders
 *                                         already built in `to` that stay as they are. own: the code a
 *                                         full change made (agent/server/full-change.mjs), or null:
 *                                         { files: { name: text }, stations: [folders it is the code of],
 *                                         specs (the documents it was made to, when they changed since),
 *                                         product (false: it leaves the product alone) }
 *   extendProduct(folder, before, after)  gives the product the stages it doesn't know yet: a new
 *                                         one looks like the stage before it, so no station that is
 *                                         already built sees a difference
 *   renameStations(folder, codes)         stations under another code: folders, ids and the texts that name them
 *   moveVersion(from, to)                 a kept version leaves the drafts
 *   sameStations(before, after)           whether two line specs have the same stations in order
 *   modelFor({ parentModel, before, after })  → { text, by }: which SimPy model a version runs: its
 *                                         parent's while the stations are the same, else the team's
 *                                         chain model (agent/sim/chain-model.py)
 */
import { appendFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { recode, renamedCodes } from '../sim/changes.mjs';
import { renameLine } from '../editor/versions.mjs';
import { findStationClass, stationFolder, writeLineFiles, writeLineSpec } from './line-files.mjs';

const CHAIN_MODEL = path.join(path.dirname(fileURLToPath(import.meta.url)), '../sim/chain-model.py');

export const versionSlug = (line, n) => `${line}-v${n}`;

/** Everything of a line but its simulation, which the version gets its own of. */
const copied = (root) => (file) => {
  const [top] = path.relative(root, file).split(path.sep);
  return top !== 'sim' && path.basename(file) !== '__pycache__';
};

const SHARED = new Set(['line', 'product', 'sim']);
const isStation = (folder) => !SHARED.has(path.basename(folder)) && existsSync(path.join(folder, 'spec.json'));

export function writeVersion({ from, to, docs, n, keep = [], own = null }) {
  if (!existsSync(path.join(from, 'line/line-spec.json'))) throw new Error(`There is no line in ${path.basename(from)}/ to copy.`);
  const { lineSpec, stationSpecs } = docs;
  // What a builder already made for this version is put aside, and back over the fresh copy.
  const aside = `${to}-keeping`;
  rmSync(aside, { recursive: true, force: true });
  keep.filter((name) => existsSync(path.join(to, name))).forEach((name) => {
    mkdirSync(aside, { recursive: true });
    renameSync(path.join(to, name), path.join(aside, name));
  });
  rmSync(to, { recursive: true, force: true });
  cpSync(from, to, { recursive: true, filter: copied(from) });
  renameLine(to, path.basename(from), path.basename(to), `version ${n}`);
  if (existsSync(aside)) {
    readdirSync(aside).forEach((name) => {
      rmSync(path.join(to, name), { recursive: true, force: true });
      renameSync(path.join(aside, name), path.join(to, name));
    });
    rmSync(aside, { recursive: true, force: true });
  }
  renameStations(to, renamedCodes(JSON.parse(readFileSync(path.join(from, 'line/line-spec.json'), 'utf8')), lineSpec));
  // The stations that were taken out, and their documents, go; the documents are written again.
  const wanted = new Set(lineSpec.stations.map(({ code }) => stationFolder(code)));
  readdirSync(to).filter((name) => !wanted.has(name) && isStation(path.join(to, name))).forEach((name) => rmSync(path.join(to, name), { recursive: true, force: true }));
  rmSync(path.join(to, 'line/stations'), { recursive: true, force: true });
  rmSync(path.join(to, 'line/review'), { recursive: true, force: true });
  // A full change draws its new stages itself.
  if (!own || own.product === false) extendProduct(path.join(to, 'product'), JSON.parse(readFileSync(path.join(from, 'line/line-spec.json'), 'utf8')), lineSpec);
  writeLineSpec(to, lineSpec, stationSpecs);
  if (own) {
    // These stations are built to the new documents, so they keep those as what they were built from.
    lineSpec.stations.filter(({ code }) => own.stations.includes(stationFolder(code))).forEach(({ id, code }) => {
      const file = path.join(to, stationFolder(code), 'spec.json');
      const { meta } = JSON.parse(readFileSync(file, 'utf8'));
      writeFileSync(file, `${JSON.stringify({ ...(own.specs ?? stationSpecs)[id], meta: { ...(own.specs ?? stationSpecs)[id].meta, id: meta.id, notes: meta.notes } }, null, 2)}\n`);
    });
    Object.entries(own.files).forEach(([name, text]) => writeFileSync(path.join(to, name), text));
  }
  const missing = lineSpec.stations.filter(({ code }) => !findStationClass(path.join(to, stationFolder(code)))).map(({ code }) => code);
  if (missing.length) {
    // The files of the line it was copied from describe other stations: none is better than those.
    ['manifest.js', 'line.json'].forEach((name) => rmSync(path.join(to, 'line', name), { force: true }));
    return { missing, data: null };
  }
  const { data } = writeLineFiles(to, { slug: path.basename(to), lineSpec, stationSpecs, label: `version ${n}` });
  return { missing, data };
}

/**
 * Stations with another code (codes: Map(old → new)): their folders, their manifest ids, and the texts of the
 * line's files that name them. In code only comments and what stands in quotes change, so names such as ST3_STATES stay.
 */
export function renameStations(folder, codes) {
  if (!codes.size) return;
  const moves = [...codes].filter(([from]) => existsSync(path.join(folder, stationFolder(from))));
  moves.forEach(([from]) => renameSync(path.join(folder, stationFolder(from)), path.join(folder, `${stationFolder(from)}-moving`)));
  moves.forEach(([from, to]) => renameSync(path.join(folder, `${stationFolder(from)}-moving`), path.join(folder, stationFolder(to))));
  const folders = new Map([...codes].map(([from, to]) => [stationFolder(from), stationFolder(to)]));
  const id = new RegExp(`(?<![a-z0-9-])(${path.basename(folder)}-)(${[...folders.keys()].join('|')})(?![a-z0-9-])`, 'g');
  const say = (text) => recode(text, codes);
  const quoted = (source) => source.replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\/|'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`/g, (text) => (text[0] === '`' ? text.split(/(\$\{[^}]*\})/).map((part, i) => (i % 2 ? part : say(part))).join('') : say(text)));
  readdirSync(folder, { recursive: true }).map(String).filter((file) => /\.(js|json|md)$/.test(file)).forEach((file) => {
    const full = path.join(folder, file);
    const before = readFileSync(full, 'utf8');
    const after = (file.endsWith('.js') ? quoted(before) : say(before)).replace(id, (_, line, name) => `${line}${folders.get(name)}`);
    if (after !== before) writeFileSync(full, after);
  });
}

const LIKE = /^const LIKE = (\{.*\});$/m;

export function extendProduct(folder, before, after) {
  const index = path.join(folder, 'index.js');
  const own = readFileSync(index, 'utf8').match(LIKE);
  const like = own ? JSON.parse(own[1]) : {};
  const stages = after.product.stages.map(({ stage }) => stage);
  const known = before.product.stages.map(({ stage }) => stage).filter((stage) => !(stage in like));
  // `known` is what the product was built with; a stage an earlier version added is in `like`.
  stages.forEach((stage, i) => {
    if (known.includes(stage) || stage in like) return;
    const earlier = stages.slice(0, i).findLast((other) => known.includes(other) || other in like);
    like[stage] = earlier ? like[earlier] ?? earlier : known[0];
  });
  if (!Object.keys(like).length || (own && own[1] === JSON.stringify(like))) return false;
  if (!own) renameSync(index, path.join(folder, 'base.js'));
  writeFileSync(index, `// Written by the program for a version of the line (agent/line-builder/version-files.mjs). The product
// itself is base.js, as its builder wrote it; each stage below was added later and looks like the
// stage it is put beside.
import * as base from './base.js';

export * from './base.js';

const LIKE = ${JSON.stringify(like)};

export const STAGES = Object.freeze([...new Set([...${JSON.stringify(stages)}, ...base.STAGES])]);

export function setStage(product, stage) {
  base.setStage(product, LIKE[stage] ?? stage);
  product.stage = stage;
}

export function createProduct({ stage = base.STAGES[0], ...rest } = {}) {
  const product = base.createProduct({ stage: LIKE[stage] ?? stage, ...rest });
  product.stage = stage;
  return product;
}
`);
  if (existsSync(path.join(folder, 'PRODUCT.md'))) appendFileSync(path.join(folder, 'PRODUCT.md'), `\n## Stages added later\n\n${Object.entries(like).map(([stage, same]) => `- \`${stage}\`: looks like \`${same}\`.`).join('\n')}\n`);
  return true;
}

export function moveVersion(from, to) {
  if (existsSync(to)) throw new Error(`${path.basename(to)} is already there.`);
  mkdirSync(path.dirname(to), { recursive: true });
  renameSync(from, to);
}

export const sameStations = (before, after) => JSON.stringify(before.stations.map(({ id }) => id)) === JSON.stringify(after.stations.map(({ id }) => id));

export function modelFor({ parentModel, before, after }) {
  if (sameStations(before, after)) return { text: readFileSync(parentModel, 'utf8'), by: 'parent' };
  return { text: readFileSync(CHAIN_MODEL, 'utf8'), by: 'program' };
}
