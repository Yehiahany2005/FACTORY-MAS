/*
 * The workbench of a full change (docs/planning/Scene and Review Plan.md, part 5c): the bench of a replaced
 * part (bench.mjs), grown to the product and all stations of an approved plan. The documents are approved
 * already, so here they are read-only: the code is made to say what they say.
 *
 *   const bench = new LineBench({ from, base, docs, open, removed, about, check, pictures, onDoing, onStart });
 *     from   the line before the change; base: the version's own folder, with the new documents in it
 *     open   the folders whose code may change: ['product', 'st3']
 *     fresh  those of them that the line before didn't have; added: the parts that come, as `removed`
 *     productOnly   the new stations aren't built yet: the product is changed and tested by itself
 *   bench.tools · bench.use(name, input) · bench.verdict() → { problems, facts }     as in bench.mjs
 *   bench.files → Map(name → text)       what the agent changed, for the version to keep
 *   bench.clear()                        its folders on disk go
 *   lookOnly(bench)                      the same bench for a reviewer: it can look and measure, no more
 *
 * A test or a look writes what lies on the bench into a fresh folder beside `base`: a module that was
 * loaded once is never loaded again under the same name.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { layoutDiff } from '../sim/layout-diff.mjs';
import { buildParams, loadLine } from '../sim/params.mjs';
import { worse } from './accidents.mjs';
import { codeProblems, editText } from './apply.mjs';
import { Bench, MAX_SHOTS, TOOLS, object, say, text } from './bench.mjs';
import { productNames, readLine } from './context.mjs';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src/station/kit');
const MAX_LINES = 900;
const MAX_FOUND = 160;
const SIDE_BY_SIDE = 2; // stations played beside the line's own check
const readText = (...parts) => readFileSync(path.join(...parts), 'utf8').replace(/\r\n/g, '\n');
const tool = (name, more) => ({ ...TOOLS.find((one) => one.name === name), ...more });
const station = { ...text, description: 'The station\'s folder, e.g. "st3".' };
const schemaOf = (name) => TOOLS.find((one) => one.name === name).inputSchema.properties;

const LINE_TOOLS = [
  tool('read', {
    description: 'A file as it is on the bench now: product/index.js, st3/<file>.js, a kit file (kit/PickPlace.js…), kit/HANDBOOK.md, or a document: line/line-spec.json, st3/spec.json. Without a file: the list of files. At most 900 lines at a time. find gives only the lines around a text; find without a file searches the whole line, code and documents.',
    inputSchema: object({ file: text, from: { type: 'integer', description: 'First line, from 1.' }, find: text }),
    doing: 'Reading the line',
  }),
  tool('measure', { description: `${TOOLS.find((one) => one.name === 'measure').description} Names of the product's parts work too.`, inputSchema: object({ station, ...schemaOf('measure') }, ['station']) }),
  tool('look', { inputSchema: object({ shots: { type: 'array', minItems: 1, maxItems: MAX_SHOTS, items: object({ station, ...schemaOf('look').shots.items.properties }, ['station', 'focus', 'view']) } }, ['shots']) }),
  tool('change', {
    description: 'Changes the files on the bench, on top of your earlier changes. Each edit replaces "old" (copied exactly from the file as it is now, occurring once in it) by "new"; edits apply in order, in any of your files. All of it applies, or nothing does and you get the reasons.',
    inputSchema: object({ edits: { type: 'array', minItems: 1, items: object({ file: text, old: text, new: text }, ['file', 'old', 'new']) } }, ['edits']),
    doing: 'Changing the line',
  }),
  tool('test', {
    description: 'The full check, the same one that decides in the end: the product at every stage, each changed station alone, and the whole line, against the documents and the line before. Takes about a minute.',
    doing: 'Testing the whole line',
  }),
];

export class LineBench extends Bench {
  constructor({ from, base, docs, open, removed = [], added = [], fresh = [], about = [], productOnly = false, check, pictures = null, onDoing = () => {}, onStart = () => {} }) {
    const [before, now] = [readLine(from), readLine(base)];
    const own = open.flatMap((folder) => readdirSync(path.join(base, folder)).filter((name) => /\.js$/.test(name) || name === 'PRODUCT.md').map((name) => ({ name: `${folder}/${name}`, text: readText(base, folder, name) })));
    super({ versions: null, folder: from, read: before, target: { station: null }, context: { files: own }, request: null, check, pictures, onDoing, onStart });
    Object.assign(this, { base, docs, open, removed, added, fresh, about, productOnly, now, writes: 0, folders: [], accidentsBefore: new Map() });
  }

  get tools() {
    return LINE_TOOLS.filter((one) => (one.name !== 'look' || this.pictures) && !(this.productOnly && ['look', 'measure'].includes(one.name))).map(({ name, description, inputSchema }) => ({ name, description, inputSchema }));
  }

  // ---- The tools -----------------------------------------------------------------------------

  /** Every file of the line, and the kit's. */
  names() {
    const folders = ['product', ...this.now.stations.map((one) => one.folder)];
    const line = folders.filter((folder) => existsSync(path.join(this.base, folder))).flatMap((folder) => readdirSync(path.join(this.base, folder)).filter((name) => /\.(js|md)$/.test(name) || name === 'spec.json').map((name) => `${folder}/${name}`));
    const kit = readdirSync(KIT).filter((name) => /\.(js|md)$/.test(name) && !name.endsWith('.test.js')).map((name) => `kit/${name}`);
    return { line: ['line/line-spec.json', ...line], kit };
  }

  sourceOf(name) {
    if (this.files.has(name)) return this.files.get(name);
    const { line, kit } = this.names();
    if (kit.includes(name)) return readText(KIT, name.slice('kit/'.length));
    if (!line.includes(name)) return null;
    // A station keeps the document it was built from; what it must do now is the approved one.
    const folder = name.match(/^(.+)\/spec\.json$/)?.[1];
    const entry = folder && this.now.stations.find((one) => one.folder === folder);
    if (entry) return JSON.stringify(this.docs.stationSpecs[this.docs.lineSpec.stations.find((one) => one.code === entry.code).id], null, 1);
    return readText(this.base, name);
  }

  read({ file, from = 1, find }) {
    const { line, kit } = this.names();
    if (!file && find) {
      const found = line.flatMap((name) => this.sourceOf(name).split('\n').flatMap((one, i) => (one.toLowerCase().includes(find.toLowerCase()) ? [`${name}:${i + 1}: ${one.trim().slice(0, 200)}`] : [])));
      return say(found.length ? `${found.slice(0, MAX_FOUND).join('\n')}${found.length > MAX_FOUND ? `\n[${found.length - MAX_FOUND} more]` : ''}` : `"${find}" is nowhere in the line.`);
    }
    if (!file) return say({ yours: [...this.files.keys()], readOnly: [...line.filter((name) => !this.files.has(name)), ...kit] });
    const source = this.sourceOf(file.replace(/^(\.\.\/)+/, ''));
    if (source == null) return say(`There is no file "${file}" here. Ask without a file for the list.`);
    const lines = source.split('\n');
    if (find) {
      const near = new Set(lines.flatMap((one, i) => (one.includes(find) ? [-3, -2, -1, 0, 1, 2, 3, 4, 5, 6].map((step) => i + step) : [])));
      const found = lines.map((one, i) => (near.has(i) ? `${i + 1}: ${one}` : null)).filter((one) => one != null);
      return say(found.length ? found.slice(0, 200).join('\n') : `"${find}" doesn't occur in ${file}.`);
    }
    const start = Math.max(0, from - 1);
    const part = lines.slice(start, start + MAX_LINES).join('\n');
    return say(start + MAX_LINES < lines.length ? `${part}\n[lines ${start + 1}–${start + MAX_LINES} of ${lines.length}]` : part);
  }

  change({ edits = [] }) {
    const problems = [];
    const files = new Map(this.files);
    edits.forEach((edit) => {
      if (!files.has(edit.file)) problems.push(`${edit.file} is not on the approved plan, so it stays as it is. Yours are: ${[...files.keys()].join(', ')}. If the change can't be made without it, end with kind "needs"`);
      else {
        const edited = editText(edit.file, files.get(edit.file), edit, problems);
        if (edited != null) files.set(edit.file, edited);
      }
    });
    files.forEach((source, name) => {
      if (name.endsWith('.js') && source !== this.original.get(name)) problems.push(...codeProblems(name, this.original.get(name), source));
    });
    if (problems.length) return say(`Nothing was changed:\n${problems.map((problem) => `- ${problem}`).join('\n')}`);
    this.files = files;
    this.drop();
    return say(`Changed: ${[...new Set(edits.map((edit) => edit.file))].join(', ')}.`);
  }

  async measure({ station: folder, version = 'new', objects = [], pairs = [], ...when }) {
    this.mustBe(folder, version);
    const found = await this.check({ mode: 'measure', folder: this.folderOf(version), target: { station: folder }, moment: when, objects, pairs }, { onStart: this.onStart });
    return say(found.problems ? found.problems.join('\n') : found);
  }

  async look({ shots }) {
    const result = [];
    for (const { version = 'new', station: folder, ...shot } of shots.slice(0, MAX_SHOTS)) {
      try {
        this.mustBe(folder, version);
        const { jpeg, at } = await this.pictures.shoot({ folder: this.folderOf(version), station: folder, ...shot });
        result.push(...say(`${version === 'old' ? 'Before the change' : 'Now'}, ${folder}, ${at.step ? `"${at.step}", ` : ''}${at.time} s, ${shot.view}, ${shot.focus.join(' + ')}:`), { type: 'image', data: jpeg, mimeType: 'image/jpeg' });
      } catch (error) {
        result.push(...say(`No picture of ${shot.focus.join(' + ')} in ${folder}: ${error.message}`));
      }
    }
    return result;
  }

  mustBe(folder, version) {
    if (version === 'old' && this.fresh.includes(folder)) throw new Error(`${folder} is new: there is no "old" of it`);
    if (!this.now.stations.some((one) => one.folder === folder)) throw new Error(`there is no station "${folder}" (${this.now.stations.map((one) => one.folder).join(', ')})`);
  }

  // ---- On disk ---------------------------------------------------------------------------------

  get changed() {
    return [...this.files].filter(([name, source]) => source !== this.original.get(name));
  }

  drop() {
    this.at = null;
    this.result = null;
  }

  folderOf(version) {
    if (version === 'old') return this.folder;
    if (this.at) return this.at;
    this.writes += 1;
    const folder = `${this.base}-bench-${this.writes}`;
    rmSync(folder, { recursive: true, force: true });
    mkdirSync(path.dirname(folder), { recursive: true });
    cpSync(this.base, folder, { recursive: true });
    this.changed.forEach(([name, source]) => writeFileSync(path.join(folder, name), source));
    this.folders.push(folder);
    // The last two are enough: an earlier one is never looked at again.
    this.folders.splice(0, Math.max(0, this.folders.length - 2)).forEach((old) => rmSync(old, { recursive: true, force: true }));
    this.at = folder;
    return folder;
  }

  async verdict() {
    if (this.result) return this.result;
    if (!this.changed.length) return { problems: ['Nothing has been changed yet'], facts: null };
    const folder = this.folderOf('new');
    const stagesOf = ({ line }) => line.product.stages.map(({ stage }) => stage);
    const line = this.check({
      mode: 'line',
      before: this.folder,
      after: folder,
      stations: this.now.stations.map((one) => ({ folder: one.folder, code: one.code, open: this.open.includes(one.folder), fresh: this.fresh.includes(one.folder) })),
      products: [...new Set([...productNames(this.line), ...productNames(this.now)])],
      product: { id: this.now.line.product.id, stages: stagesOf(this.now), was: stagesOf(this.line) },
      removed: this.removed,
      added: this.added,
      productOnly: this.productOnly,
      about: this.about,
      known: this.seen,
    }, { onStart: this.onStart });
    const [{ known, scene, problems, facts, ...rest }, found] = await Promise.all([line, this.productOnly ? null : this.accidents(folder)]);
    this.seen = known ?? this.seen;
    const result = {
      ...rest,
      facts: facts && { ...facts, notes: [...(facts.notes ?? []), ...(found?.notes ?? [])] },
      problems: [...problems, ...(scene ? [...documentProblems(folder, scene), ...(found?.problems ?? [])] : [])],
    };
    if (!this.closed) this.result = result;
    return result;
  }

  /** What the changed stations do that no machine can, and didn't before. The old line is played once. */
  async accidents(folder) {
    const waiting = this.now.stations.filter((one) => this.open.includes(one.folder));
    const result = { problems: [], notes: [] };
    const play = async (from, station) => {
      const found = await this.check({ mode: 'accidents', folder: from, station }, { onStart: this.onStart });
      return Array.isArray(found) ? found : []; // it stops with an error: the line's check says so
    };
    const worker = async () => {
      for (let one = waiting.shift(); one && !this.closed; one = waiting.shift()) {
        const fresh = this.fresh.includes(one.folder);
        if (!fresh && !this.accidentsBefore.has(one.folder)) this.accidentsBefore.set(one.folder, await play(this.folder, one.folder));
        const { problems, notes } = worse(this.accidentsBefore.get(one.folder) ?? [], await play(folder, one.folder).catch(() => []), { code: one.code, fresh });
        result.problems.push(...problems);
        result.notes.push(...notes);
      }
    };
    await Promise.all(Array.from({ length: SIDE_BY_SIDE }, worker));
    return result;
  }

  clear() {
    this.closed = true;
    this.folders.splice(0).forEach((folder) => rmSync(folder, { recursive: true, force: true }));
    this.at = null;
  }
}

/** What the 3D line shows that its documents don't say. */
function documentProblems(folder, scene) {
  const loaded = loadLine(folder);
  const wrong = layoutDiff({ ...loaded, params: buildParams(loaded), scene }).rows.filter((row) => !row.ok);
  return wrong.slice(0, 6).map((row) => `The 3D line is not what its documents say: ${row.group}, ${row.what}: ${JSON.stringify(row.document)} in the document, ${JSON.stringify(row.scene ?? row.params)} in the 3D`);
}

/** The bench as the Visual reviewer has it: nothing on it can be changed. */
export function lookOnly(bench) {
  const allowed = new Set(['look', 'measure']);
  return {
    get tools() { return bench.tools.filter(({ name }) => allowed.has(name)); },
    use: (name, input) => (allowed.has(name) ? bench.use(name, input) : Promise.resolve(say('You can only look and measure.'))),
  };
}
