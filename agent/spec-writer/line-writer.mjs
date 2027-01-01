/*
 * The line spec writer (D40, step 1.3 of the line builder; docs/architecture/STATION_BUILDER_AGENT.md section 26).
 * One brief describes a line of one or more stations; this writes the line's documents:
 *
 *   1. the line spec (src/spec/line-spec.schema.json), from the whole brief, with its own system
 *      prompt (LINE_SPEC_WRITER.md, through `callLine`), checked by checkLine() and repaired;
 *   2. one station spec per station, in line order, each by a SpecWriter (writer.mjs, through
 *      `call`) from that station's 17-topic brief (brief.mjs stationBrief) with the line spec as
 *      context. The program fills the fields the line decides (lineFields(), D43), and the line's
 *      cross-checks that concern a station are part of that station's checks;
 *   3. a last look at the layout: with every footprint known, validateLineSpec() lays the line out,
 *      and what doesn't fit goes back to the line spec.
 *
 *   const writer = new LineSpecWriter({ call, callLine, brief, stations });
 *   await writer.write();                 → { message, problems, warnings, repairs }
 *   await writer.propose('make ST2 10 s');  → { kind, message, lines, problems, warnings }
 *   writer.accept();  writer.reject();    every document moves to the next revision together
 *   writer.revert(2);                     back to revision 2, as a new revision
 *   writer.approve();                     every document approved at once (one approval, D41)
 *   writer.toRecord() / LineSpecWriter.fromRecord(record, options)   for the build record
 *
 * While it writes, onEvent tells the page where it is (the Documents step's writing screen):
 *   { type: 'doc', doc: 'line' | <station id> | 'layout', code, status: 'writing' | 'done', spec?, problems? }
 *   { type: 'station', index, code, name }          a station's spec is started
 *   { type: 'call', purpose ('line write', 'ST2 repair', …), costUsd, ms }   a model call came back
 *   { type: 'repair', doc, code?, problems, warnings }   the checks sent a document back
 *
 * Every document of the line shares one revision number: a change to one of them is a new revision
 * of the line. Problems are listed per document ("Line: …", "ST2: …"); while any document has one,
 * nothing can be approved.
 */
import { validateLineSpec } from '../../src/spec/validateLineSpec.js';
import { stationBrief, upgradeBrief } from '../clarifier/brief.mjs';
import { LINE_CHECKLIST } from '../clarifier/checklist.mjs';
import { briefFloor, inTopicFields } from './checks.mjs';
import { lineFields } from './line-fields.mjs';
import { applyPatch, describeChanges, diffSpecs } from './patch.mjs';
import { attemptOf } from './attempts.mjs';
import { MAX_REPAIRS, SpecWriter, checkerMessage, readReply, wrap } from './writer.mjs';

export { lineFields };

/** Fields of a line spec only the program sets. Station ids are fixed once written. */
export const LINE_OWNED_PATHS = ['/format', '/formatVersion', '/meta/status', '/meta/revision', '/meta/units', '/meta/id'];

/** A station's place in its line, as its writer reads it (<line_station>). */
export function lineStation(line, index) {
  const entry = line.stations[index];
  const neighbour = (other, stage) => (other ? { id: other.id, code: other.code, name: other.name, stage } : null);
  return {
    id: entry.id,
    code: entry.code,
    name: entry.name,
    does: entry.does,
    place: `Station ${index + 1} of ${line.stations.length} of the line '${line.meta.name}' (${line.meta.id})`,
    takes: entry.takes,
    gives: entry.gives,
    product: line.product.id,
    beltHeight: line.belt.height,
    upstream: neighbour(line.stations[index - 1], entry.takes),
    downstream: neighbour(line.stations[index + 1], entry.gives),
  };
}

// ---- Fields the program owns ----------------------------------------------------------------------

/**
 * Sets what only the program decides in a line spec: the format, the status, the revision, the
 * units, whether each assumption is confirmed, and the stations' codes (the brief's: the sign says
 * what the user said). In a change, the line's and the stations' ids stay what they were.
 */
export function lineOwnFields(line, { revision = 1, status = 'draft', before = null, brief = null } = {}) {
  if (!line || typeof line !== 'object') return line;
  line.format = 'twingen-line-spec';
  line.formatVersion = 1;
  if (line.meta && typeof line.meta === 'object') {
    line.meta.status = status;
    line.meta.revision = revision;
    line.meta.units = { length: 'm', time: 's' };
    if (before?.meta?.id) line.meta.id = before.meta.id;
  }
  if (Array.isArray(line.stations)) {
    // In a change a station is known by its id, never by its place: one before it may be gone or new.
    const codes = !before && brief?.stations?.length === line.stations.length ? brief.stations.map((station) => station.code) : null;
    const known = new Map((before?.stations ?? []).map((station) => [station.id, station]));
    const lost = (before?.stations ?? []).filter(({ id }) => !line.stations.some((station) => station?.id === id));
    line.stations.forEach((station, i) => {
      if (!station || typeof station !== 'object') return;
      if (codes) station.code = codes[i];
      // An id that was rewritten is put back: the station is the one that had this code.
      const renamed = known.has(station.id) ? null : lost.find((one) => one.code === station.code);
      if (renamed) station.id = renamed.id;
      if (known.has(station.id)) station.code = known.get(station.id).code;
    });
  }
  if (Array.isArray(line.assumptions)) {
    const confirmed = new Map((before?.assumptions ?? []).map((assumption) => [assumption.id, assumption.confirmed === true]));
    for (const assumption of line.assumptions) {
      if (assumption && typeof assumption === 'object') assumption.confirmed = confirmed.get(assumption.id) ?? false;
    }
  }
  return line;
}

/**
 * A line spec with the station codes of another. What a writer proposes has had its codes put back by now, so
 * any other code in a proposal is a rename the program made (changes.mjs), and stays.
 */
const withCodes = (line, { stations }) => ({ ...line, stations: line.stations.map((station) => ({ ...station, code: stations.find(({ id }) => id === station.id)?.code ?? station.code })) });

// ---- Checks on the line spec ----------------------------------------------------------------------

const pointerText = (error) => `${error.path || '/'}: ${error.message}`;

/** A whole number in the brief's words ('20 cars per run' → 20), or null. */
const firstInteger = (value) => {
  const match = String(value ?? '').match(/\b(\d{1,3})\b/);
  return match ? Number(match[1]) : null;
};

/** The one layout template the brief's words name, or null when they name none or several. */
export function briefTemplate(value) {
  const text = String(value ?? '');
  const found = new Set();
  if (/\bstraight\b|\bin a row\b|\bone after (the )?other\b/i.test(text)) found.add('straight');
  if (/\bL[- ]?shape|\ban L\b|\bL\b(?= line| layout)/.test(text)) found.add('L');
  if (/\bU[- ]?shape|\ba U\b|\bU\b(?= line| layout)/.test(text)) found.add('U');
  return found.size === 1 ? [...found][0] : null;
}

/**
 * The checks on a line spec on its own: its shape, ids and chain (validateLineSpec), one entry
 * per station of the brief (never merged, D42), ids that are new and never change, the brief's
 * numbers kept, and an assumption for every line topic the clarifier assumed.
 *   mode 'write': the brief must be kept; 'change': the user's change may override it.
 *   list: the stations this change must leave, [{ id }] in order with `null` for a new one; left
 *   out, the brief's (a line being written) or the ones it had.
 */
export function checkLine(line, { brief = null, mode = 'write', before = null, stations = null, list = null } = {}) {
  const validation = validateLineSpec(line);
  const problems = validation.errors.map(pointerText);
  const warnings = validation.warnings.map(pointerText);
  const shapeOk = validation.errors.every((error) => !/^missing '|must be (object|array)/.test(error.message));
  if (!shapeOk || !line?.stations || !line?.meta) return { problems, warnings, validation };

  const listed = before || list ? [] : brief?.stations ?? [];
  if (listed.length && listed.length !== line.stations.length) {
    problems.push(`/stations: the brief lists ${listed.length} station${listed.length === 1 ? '' : 's'} (${listed.map((station) => `${station.code} ${station.name}`).join(', ')}); the line spec has ${line.stations.length}. Write exactly one entry per station of the brief, in its order: never merge two stations, split one or drop one.`);
  }

  // Ids: new when written, never changed after.
  const taken = stations?.ids ?? new Set();
  if (mode === 'write' && taken.has(line.meta.id)) problems.push(`/meta/id: '${line.meta.id}' is taken; choose a new id for the line.`);
  line.stations.forEach((station, i) => {
    if (mode === 'write' && taken.has(station.id)) problems.push(`/stations/${i}/id: '${station.id}' is taken; choose a new id.`);
    if (station.id === line.meta.id) problems.push(`/stations/${i}/id: '${station.id}' is the line's own id; a station needs its own.`);
  });
  if (before) {
    if (line.meta.id !== before.meta.id) problems.push(`/meta/id: the line id is never changed (it was '${before.meta.id}').`);
    const wanted = list ?? before.stations;
    const had = new Set(before.stations.map((station) => station.id));
    const fits = line.stations.length === wanted.length && wanted.every((want, i) => (want ? line.stations[i].id === want.id : !had.has(line.stations[i].id)));
    if (!fits) problems.push(`/stations: this change must leave exactly these stations, in this order: ${wanted.map((want) => (want ? `'${want.id}'` : 'the new one')).join(', ')}. A station id is never changed.`);
    line.stations.forEach((station, i) => {
      if (!had.has(station.id) && taken.has(station.id)) problems.push(`/stations/${i}/id: '${station.id}' is taken; choose a new id.`);
    });
  }

  if (brief) {
    const refs = (line.assumptions ?? []).flatMap((assumption) => assumption.refs ?? []);
    const explained = (pointer) => refs.some((ref) => ref === pointer || ref.startsWith(`${pointer}/`) || pointer.startsWith(`${ref}/`));
    const topic = (id) => (brief.topics ?? []).find((item) => item.id === id && !item.station);
    const settled = (id) => (topic(id) && topic(id).source !== 'open' ? topic(id).value : '');

    // The brief kept (a new line spec only): numbers and words the brief settled.
    if (mode === 'write') {
      const runSize = firstInteger(settled('runSize'));
      if (runSize && line.runSize !== runSize && !explained('/runSize')) {
        problems.push(`/runSize: the brief says ${runSize} per run ("${settled('runSize').slice(0, 80)}"), the spec ${line.runSize}. Use the brief's number, or add an assumption pointing at /runSize that says why not.`);
      }
      const template = briefTemplate(settled('layout'));
      if (template && line.layout.template !== template && line.stations.length > 1 && !explained('/layout/template')) {
        problems.push(`/layout/template: the brief asks for ${template === 'straight' ? 'a straight line' : `an ${template}`} ("${settled('layout').slice(0, 80)}"), the spec has '${line.layout.template}'. Use it, or add an assumption pointing at /layout/template that says why not.`);
      }
      const floor = briefFloor(settled('floor'));
      if (floor && !explained('/layout/floor')) {
        const given = line.layout.floor;
        const same = given && [[0, 1], [1, 0]].some(([a, b]) => Math.abs(given[0] - floor[a]) <= floor[a] * 0.05 && Math.abs(given[1] - floor[b]) <= floor[b] * 0.05);
        if (!same) problems.push(`/layout/floor: the brief gives ${floor[0]} × ${floor[1]} m for the line, the spec ${given ? `${given[0]} × ${given[1]} m` : 'no limit'}. Use the brief's floor, or add an assumption pointing at /layout/floor that says why not.`);
      }
    }

    // Honest guesses: every line topic the clarifier assumed has an assumption in the line spec.
    for (const entry of LINE_CHECKLIST) {
      const item = topic(entry.id);
      if (item?.source !== 'assumed' || entry.id === 'stations') continue;
      if (!refs.some((ref) => inTopicFields(entry, ref))) {
        problems.push(`/assumptions: the brief's '${entry.id}' topic (${entry.title}) was assumed by the clarifier ("${String(item.value).slice(0, 120)}"), so an assumption must point into its fields (${entry.fills.join(', ')}).`);
      }
    }
  }
  return { problems, warnings, validation };
}

/**
 * What validateLineSpec finds once the station specs are given, beyond the line spec's own
 * problems, sorted by where it is fixed: a station's spec (its place, product, neighbours, belt
 * height) or the line spec (the layout, the floor and the target). Stations without a spec yet are
 * skipped. `before`: the line a change starts from. A target that was already asked for and that the
 * change puts out of reach is flagged, not refused: making a station slower can be right.
 */
export function crossProblems(line, specs, { before = null } = {}) {
  const own = new Set(validateLineSpec(line).errors.map(pointerText));
  const result = { line: [], stations: new Map(), warnings: [] };
  const sameWish = before && JSON.stringify(before.production ?? {}) === JSON.stringify(line.production ?? {});
  const full = validateLineSpec(line, { stations: specs });
  for (const error of full.errors) {
    if (own.has(pointerText(error)) || /has no station spec yet/.test(error.message)) continue;
    const at = error.path.match(/^\/stations\/(\d+)/);
    const entry = at ? line.stations[Number(at[1])] : null;
    if (entry) {
      if (!result.stations.has(entry.id)) result.stations.set(entry.id, []);
      result.stations.get(entry.id).push(`Line check: ${error.message}.`);
    } else {
      (sameWish && error.path.startsWith('/production/') ? result.warnings : result.line).push(pointerText(error));
    }
  }
  return result;
}

/** Each station spec in a few numbers, for the line writer (it sees no machines). */
export function stationSummaries(line, specs) {
  return line.stations.map((entry) => {
    const spec = specs[entry.id];
    if (!spec) return { id: entry.id, code: entry.code, written: false };
    return { id: entry.id, code: entry.code, name: spec.meta?.name, footprint: spec.layout?.footprint, ports: spec.layout?.ports, interfaceHeight: spec.connections?.interface?.height };
  });
}

/** The line's documents' changes as before/after lines, each starting with its document. */
function linesFor(label, before, after) {
  return describeChanges(diffSpecs(before, after), before, after).map((line) => `${label} › ${line}`);
}

/** A proposal saved before stations were kept by id: its lists were in line order. */
function byStation(proposal, line) {
  if (!Array.isArray(proposal?.stations)) return proposal;
  const keyed = (list) => Object.fromEntries(line.stations.map((station, i) => [station.id, list[i]]));
  return { ...proposal, stations: keyed(proposal.stations), results: keyed(proposal.results) };
}

// ---- The writer -----------------------------------------------------------------------------------

export class LineSpecWriter {
  constructor({ call, callLine = call, brief, stations = null, onEvent = () => {}, maxRepairs = MAX_REPAIRS, movement = true }) {
    this.call = call;
    this.callLine = callLine;
    this.brief = upgradeBrief(brief);
    this.stations = stations;
    this.onEvent = onEvent;
    this.maxRepairs = maxRepairs;
    /** Every new station document says how its product moves (SpecWriter); off for a saved run's old answers. */
    this.movement = movement;
    this.line = null;
    this.lineProblems = [];
    this.lineWarnings = [];
    /** One SpecWriter per station of the line, in order (made once the line spec has them all). */
    this.writers = [];
    /** Accepted versions of the whole line: { revision, line, stations: { id: spec }, request, lines }. */
    this.history = [];
    this.proposal = null;
    /** What the user asked of each station that was added after the brief: { station id: words }. */
    this.requests = {};
    /** Every model call of every document, in order: { purpose ('line write', 'ST2 repair'), costUsd, … }. */
    this.log = [];
    /** How each write and change of each document got through the checks (attempts.mjs). */
    this.attempts = [];
    /** Station specs under consideration (a change), read by the cross-checks instead of the current ones. */
    this.pending = null;
  }

  get costUsd() {
    return this.log.reduce((sum, entry) => sum + (entry.costUsd ?? 0), 0);
  }

  /** Every station's current spec by id (the pending ones during a change). */
  specs() {
    return Object.fromEntries(this.writers.map((writer) => [writer.id, this.pending?.get(writer.id) ?? writer.spec]).filter(([, spec]) => spec));
  }

  /** Every problem, named by its document. */
  get problems() {
    return [...this.lineProblems.map((problem) => `Line: ${problem}`), ...this.writers.flatMap((writer, i) => writer.problems.map((problem) => `${this.line.stations[i].code}: ${problem}`))];
  }

  get warnings() {
    return [...this.lineWarnings.map((warning) => `Line: ${warning}`), ...this.writers.flatMap((writer, i) => writer.warnings.map((warning) => `${this.line.stations[i].code}: ${warning}`))];
  }

  /** Every document is written, and none has a problem. */
  get approvable() {
    return Boolean(this.line) && this.writers.length === this.line.stations.length && this.writers.every((writer) => writer.spec) && this.problems.length === 0;
  }

  /** The line's documents for the page: the line first, then each station. */
  documents() {
    if (!this.line) return [];
    return [
      { doc: 'line', code: 'Line', name: this.line.meta.name, spec: this.line, problems: this.lineProblems, warnings: this.lineWarnings },
      ...this.writers.map((writer, i) => ({ doc: this.line.stations[i].id, code: this.line.stations[i].code, name: this.line.stations[i].name, spec: writer.spec, problems: writer.problems, warnings: writer.warnings })),
    ];
  }

  async sendLine(purpose, text) {
    const result = await this.callLine(text);
    const { value: reply, error } = readReply(result.output);
    this.lastParseError = error;
    this.log.push({ purpose: `line ${purpose}`, costUsd: result.costUsd ?? 0, ms: result.ms ?? 0, usage: result.usage ?? null, chars: String(result.output ?? '').length, reply, parseError: error, raw: reply ? null : String(result.output ?? '') });
    this.onEvent({ type: 'call', purpose: `line ${purpose}`, costUsd: result.costUsd ?? 0, ms: result.ms ?? 0 });
    return reply;
  }

  /** The data blocks of a message to the line writer: the brief, and the station specs once written. */
  lineHead() {
    const specs = this.line && this.writers.length ? this.specs() : null;
    return `${wrap('brief', this.brief)}${specs && Object.keys(specs).length ? `\n\n${wrap('station_specs', stationSummaries(this.line, specs))}` : ''}`;
  }

  /** The line spec's checks: on its own, and against the station specs once they are all there. */
  checkLineSpec(line, { mode, before = null, list = null }) {
    const checked = checkLine(line, { brief: this.brief, mode, before, stations: this.stations, list });
    const known = this.specs();
    const specs = line.stations.every((station) => known[station.id]) ? known : {};
    if (checked.problems.length || Object.keys(specs).length < line.stations.length) return checked;
    const cross = crossProblems(line, specs, { before });
    return { ...checked, problems: cross.line, warnings: [...checked.warnings, ...cross.warnings] };
  }

  attempted(stage, { repairs, problems }, retries = 0) {
    this.attempts.push(attemptOf({ doc: 'line', code: 'The line', stage, retries, repairs, problems }));
  }

  /** Like SpecWriter.repair, for the line spec. */
  async repairLine(line, { mode, before = null, doc = 'line', list = null }) {
    let current = line;
    let checked = this.checkLineSpec(current, { mode, before, list });
    const repairs = [];
    let warningsSent = false;
    while (repairs.length < this.maxRepairs && (checked.problems.length || (!warningsSent && checked.warnings.length))) {
      const warnings = warningsSent ? [] : checked.warnings;
      warningsSent = true;
      repairs.push({ problems: checked.problems, warnings });
      this.onEvent({ type: 'repair', doc, problems: checked.problems, warnings });
      const reply = await this.sendLine('repair', `${this.lineHead()}\n\n${wrap('current_spec', current)}\n\n${checkerMessage(checked.problems, warnings)}`);
      const patch = Array.isArray(reply?.patch) ? reply.patch : null;
      if (!patch) {
        checked = { ...checked, problems: [...checked.problems.filter((problem) => !problem.startsWith('reply:')), 'reply: your reply was not one JSON object with a "patch" list.'] };
        continue;
      }
      const applied = applyPatch(current, patch);
      if (applied.errors.length) {
        checked = { ...checked, problems: [...applied.errors.map((error) => `patch: ${error}; nothing in that patch was applied`), ...checked.problems.filter((problem) => !problem.startsWith('patch:'))] };
        continue;
      }
      current = lineOwnFields(applied.document, { revision: current.meta.revision, status: current.meta.status, before: before ?? current, brief: this.brief });
      checked = this.checkLineSpec(current, { mode, before, list });
    }
    return { spec: current, problems: checked.problems, warnings: checked.warnings, repairs };
  }

  /**
   * The brief as this line has it now: its stations by code. A station added later was never in the
   * conversation, so all it has is what the user asked for; the rest is open, for its writer to
   * decide and to list as a guess.
   */
  briefOf(line) {
    const named = (entry) => this.brief.stations.find((station) => station.code === entry.code);
    const added = line.stations.filter((entry) => !named(entry));
    return {
      ...this.brief,
      stations: line.stations.map((entry) => named(entry) ?? { id: entry.id, code: entry.code, name: entry.name }),
      topics: [...this.brief.topics, ...added.flatMap((entry) => [
        { id: 'operations', station: entry.id, source: 'user', value: this.requests[entry.id] ?? entry.does },
      ])],
    };
  }

  /** A SpecWriter for one station, by its id, joined to `line`. */
  stationWriter(id, line = this.line) {
    const place = () => writer.line.stations.findIndex((station) => station.id === id);
    const { code } = line.stations.find((station) => station.id === id);
    const brief = this.briefOf(line);
    const writer = new SpecWriter({
      call: this.call,
      brief: stationBrief(brief, brief.stations.find((station) => station.code === code).id),
      stations: this.stations,
      maxRepairs: this.maxRepairs,
      movement: this.movement,
      onEvent: (event) => this.onEvent({ ...event, doc: id, code }),
      line,
      context: () => `${wrap('line_spec', writer.line)}\n\n${wrap('line_station', lineStation(writer.line, place()))}`,
      fill: (spec) => lineFields(spec, writer.line, place()),
      extraChecks: (spec) => crossProblems(writer.line, { ...this.specs(), [id]: spec }).stations.get(id) ?? [],
    });
    writer.id = id;
    writer.log = this.log;
    writer.attempts = this.attempts;
    writer.label = code;
    return writer;
  }

  /** The line spec first, then each station's, then the layout with every footprint known. */
  async write() {
    let line = null;
    let message = '';
    let retries = -1;
    this.onEvent({ type: 'doc', doc: 'line', code: 'Line', status: 'writing' });
    for (let attempt = 0; attempt <= 1 && !line; attempt += 1) {
      retries += 1;
      const retry = attempt ? ` Your last reply was not one valid JSON object of the form {"message": "…", "spec": {…}} (${this.lastParseError ?? 'it had no "spec"'}): send it again in exactly that form, strict JSON.` : '';
      const reply = await this.sendLine('write', `${wrap('brief', this.brief)}\n\nWrite the line spec for this brief: one entry in "stations" for each of the brief's ${this.brief.stations.length} station${this.brief.stations.length === 1 ? '' : 's'}, in its order.${retry}`);
      if (reply?.spec && typeof reply.spec === 'object') {
        line = lineOwnFields(reply.spec, { brief: this.brief });
        message = String(reply.message ?? '');
      }
    }
    if (!line) throw new Error('the line spec writer returned no line spec');
    const repaired = await this.repairLine(line, { mode: 'write' });
    this.attempted('write', repaired, retries);
    let repairs = repaired.repairs.length;
    this.line = repaired.spec;
    this.lineProblems = repaired.problems;
    this.lineWarnings = repaired.warnings;
    this.onEvent({ type: 'doc', doc: 'line', code: 'Line', status: 'done', spec: this.line, problems: this.lineProblems.length });

    // The stations need a line spec with all of them, in order; without it there is nothing to join.
    const messages = [message];
    const joined = Array.isArray(this.line.stations) && this.line.stations.length === this.brief.stations.length && this.line.stations.every((station) => station?.id && station?.code);
    if (joined) {
      this.writers = [];
      for (let i = 0; i < this.brief.stations.length; i += 1) {
        this.onEvent({ type: 'station', index: i, code: this.line.stations[i].code, name: this.line.stations[i].name });
        const writer = this.stationWriter(this.line.stations[i].id);
        this.writers.push(writer);
        const written = await writer.write();
        repairs += written.repairs.length;
        if (written.message) messages.push(`${this.line.stations[i].code}: ${written.message}`);
        this.onEvent({ type: 'doc', doc: this.line.stations[i].id, code: this.line.stations[i].code, status: 'done', spec: writer.spec, problems: writer.problems.length });
      }
      // With every footprint known, the layout is checked; what doesn't fit is the line spec's to fix.
      this.onEvent({ type: 'doc', doc: 'layout', code: 'Layout', status: 'writing' });
      const laidOut = await this.repairLine(this.line, { mode: 'write', doc: 'layout' });
      if (laidOut.repairs.length || laidOut.problems.length) this.attempted('layout', laidOut);
      repairs += laidOut.repairs.length;
      const passed = new Set(this.writers.filter((writer) => !writer.problems.length));
      this.setLine(laidOut.spec);
      this.lineProblems = laidOut.problems;
      this.lineWarnings = laidOut.warnings;
      // A layout fix that moved something the stations take from the line (the belt height) can
      // leave a station with a problem: its writer gets one more round of repairs. So does a station
      // that passed when it was written, and doesn't now that the ones after it are there.
      for (const writer of this.writers.filter((item) => item.problems.length && (laidOut.repairs.length || passed.has(item)))) {
        const again = await writer.repair(writer.spec, { mode: 'write' });
        writer.attempted('layout', 0, again);
        Object.assign(writer, { spec: again.spec, problems: again.problems, warnings: again.warnings });
        repairs += again.repairs.length;
      }
      this.onEvent({ type: 'doc', doc: 'layout', code: 'Layout', status: 'done', spec: this.line, problems: this.problems.length });
    }
    this.history = [{ revision: 1, ...this.snapshot(), request: null, lines: [] }];
    return { message: messages.filter(Boolean).join('\n\n'), problems: this.problems, warnings: this.warnings, repairs };
  }

  /** A new line spec reaches every station: the fields it decides are filled again, and checked. */
  setLine(line, { mode = 'write', befores = {} } = {}) {
    this.line = line;
    this.writers.forEach((writer, i) => {
      writer.line = line;
      if (!writer.spec) return;
      writer.spec = lineFields(writer.spec, line, i);
      const checked = writer.check(writer.spec, { mode, before: befores[writer.id] ?? null });
      writer.problems = checked.problems;
      writer.warnings = checked.warnings;
    });
  }

  snapshot() {
    return { line: structuredClone(this.line), stations: Object.fromEntries(this.writers.map((writer, i) => [this.line.stations[i].id, structuredClone(writer.spec)])) };
  }

  /**
   * A change the user asks for (D12). The line writer reads it first: it patches the line spec and
   * passes what is about one station to that station's writer. Stations it doesn't name still get
   * the line's new values (lineFields). Nothing changes until accept(). `must`: [{ id, request }], what
   * stations are asked for certain, also when the line writer passes nothing on to them.
   */
  async propose(request, { must = [] } = {}) {
    if (!this.line) throw new Error('write the line spec first');
    const before = this.line;
    const reply = await this.sendLine('change', `${this.lineHead()}\n\n${wrap('current_spec', before)}\n\n${wrap('user_message', request)}`);
    if (!reply) {
      this.proposal = null;
      return { kind: 'noChange', message: 'Sorry, something went wrong on my side. Please ask again.', lines: [], problems: [], warnings: [] };
    }
    const message = reply.kind === 'noChange' && must.length ? '' : String(reply.message ?? '');
    const patch = (Array.isArray(reply.patch) ? reply.patch : []).filter((operation) => !LINE_OWNED_PATHS.some((field) => String(operation?.path ?? '') === field || String(operation?.path ?? '').startsWith(`${field}/`)));
    const asked = new Map((Array.isArray(reply.stations) ? reply.stations : []).filter((item) => item?.id && item?.request).map((item) => [item.id, String(item.request)]));
    // Stations that are asked for certain: the line's own document may have nothing to change for them.
    must.filter(({ id }) => !asked.has(id) && !asked.has(before.stations.find((station) => station.id === id)?.code)).forEach((item) => asked.set(item.id, item.request));
    if ((reply.kind === 'noChange' && !must.length) || (patch.length === 0 && asked.size === 0)) {
      this.proposal = null;
      return { kind: 'noChange', message, lines: [], problems: [], warnings: [] };
    }

    // The line spec, patched and repaired.
    let line = before;
    let lineChecked = { problems: [], warnings: [] };
    if (patch.length) {
      const applied = applyPatch(before, patch);
      const start = lineOwnFields(applied.errors.length ? structuredClone(before) : applied.document, { revision: before.meta.revision, status: before.meta.status, before, brief: this.brief });
      if (applied.errors.length) lineChecked.problems.push(`patch: ${applied.errors[0]}; the line spec was left as it was`);
      if (!applied.errors.length) {
        const repaired = await this.repairLine(start, { mode: 'change', before });
        this.attempted('change', repaired);
        line = repaired.spec;
        lineChecked = { problems: repaired.problems, warnings: repaired.warnings };
      }
    }

    return this.weigh({ request, message, line, lineChecked, asked });
  }

  /**
   * A new station, after station `after` (null: before the first). The line writer gives it its
   * place in the line spec; then its own document is written, and its neighbours get what the line
   * decides. Nothing changes until accept(). `code`: its sign, one no station of the line ever had.
   */
  async addStation({ after = null, request, code }) {
    if (!this.line) throw new Error('write the line spec first');
    const before = this.line;
    const index = before.stations.findIndex((station) => station.id === after) + 1;
    const list = [...before.stations.slice(0, index), null, ...before.stations.slice(index)];
    const place = { index, code, after: before.stations[index - 1]?.code ?? null, before: before.stations[index]?.code ?? null };
    let start = null;
    let message = '';
    let failed = 'your reply had no patch.';
    for (let attempt = 0; attempt <= 1 && !start; attempt += 1) {
      const reply = await this.sendLine('add', `${this.lineHead()}\n\n${wrap('current_spec', before)}\n\n${wrap('add_station', place)}\n\n${wrap('user_message', request)}${attempt ? `\n\n${checkerMessage([failed])}` : ''}`);
      const patch = Array.isArray(reply?.patch) ? reply.patch : [];
      // It says itself why it can't (or doesn't have to): the user reads that.
      if (reply?.kind === 'noChange' && reply.message) return { kind: 'noChange', message: String(reply.message), lines: [], problems: [], warnings: [] };
      if (!patch.length) continue;
      const applied = applyPatch(before, patch);
      if (applied.errors.length) { failed = `patch: ${applied.errors[0]}; nothing was applied. Send the whole patch again, fixed.`; continue; }
      message = String(reply.message ?? '');
      start = applied.document;
      const entry = start.stations[index];
      if (entry && !before.stations.some((station) => station.id === entry.id)) entry.code = code;
    }
    if (!start) {
      this.proposal = null;
      return { kind: 'noChange', message: 'Sorry, I could not place that station in the line. Please ask again, in other words.', lines: [], problems: [], warnings: [] };
    }
    const owned = lineOwnFields(start, { revision: before.meta.revision, status: before.meta.status, before, brief: this.brief });
    const repaired = await this.repairLine(owned, { mode: 'change', before, list });
    this.attempted('add', repaired);
    const fresh = repaired.spec.stations.find((station) => !before.stations.some(({ id }) => id === station.id));
    if (!fresh || repaired.spec.stations.length !== list.length) {
      this.proposal = null;
      return { kind: 'noChange', message: `The new station could not be placed in the line: ${repaired.problems[0] ?? 'the line spec came back without it'}`, lines: [], problems: [], warnings: [] };
    }
    return this.weigh({ request, message, line: repaired.spec, lineChecked: { problems: repaired.problems, warnings: repaired.warnings }, requests: { [fresh.id]: request } });
  }

  /**
   * Documents the program changed (agent/sim/changes.mjs), as a proposal: checked like any other.
   * `asked`: [{ id, request }] for the stations whose writer has to finish the change.
   */
  async proposeDocs({ line, stations, request, message = '', asked = [], requests = {} }) {
    const list = line.stations.map((station) => (this.line.stations.some(({ id }) => id === station.id) ? station : null));
    const fresh = list.includes(null) ? { before: this.line, list } : {};
    return this.weigh({ request, message, line, lineChecked: { problems: checkLine(line, { mode: 'change', brief: this.brief, ...fresh }).problems, warnings: [] }, given: stations, asked: new Map(asked.map((item) => [item.id, item.request])), requests });
  }

  /**
   * A writer of its own that stands where this one does: what is accepted there changes nothing here, until
   * its documents come back through proposeDocs. Its calls count here.
   */
  scratch() {
    const { call, callLine, brief, stations, onEvent, maxRepairs, movement, log, attempts } = this;
    const copy = LineSpecWriter.fromRecord(structuredClone({ ...this.toRecord(), proposal: null }), { call, callLine, brief, stations, onEvent, maxRepairs, movement });
    [copy, ...copy.writers].forEach((writer) => Object.assign(writer, { log, attempts }));
    return copy;
  }

  /**
   * The rest of a change, once its line spec is known: every station's document (its writer's change
   * when `asked`, written when it is new, `given` when the program changed it, else its own) with
   * what the line decides, all checked together. Becomes this.proposal.
   */
  async weigh({ request, message, line, lineChecked, asked = new Map(), given = {}, requests = {} }) {
    const before = this.line;
    const mine = new Map(this.writers.map((writer) => [writer.id, writer]));
    const saved = this.requests;
    this.requests = { ...this.requests, ...requests };
    const candidates = {};
    const results = {};
    const writers = line.stations.map(({ id }) => mine.get(id) ?? this.stationWriter(id, line));
    this.pending = new Map(this.writers.map((writer) => [writer.id, writer.spec]));
    try {
      for (const writer of writers) {
        const { id } = writer;
        const { code } = line.stations.find((station) => station.id === id);
        writer.line = line;
        const wish = asked.get(id) ?? asked.get(code);
        if (!mine.has(id) && given[id]) {
          candidates[id] = lineFields(structuredClone(given[id]), line, line.stations.findIndex((station) => station.id === id));
        } else if (!mine.has(id)) {
          const written = await writer.write();
          candidates[id] = writer.spec;
          results[id] = { message: written.message };
        } else if (wish) {
          // Asked on top of what the program already changed, but shown against today's document.
          const today = writer.spec;
          if (given[id]) writer.spec = lineFields(structuredClone(given[id]), line, line.stations.findIndex((station) => station.id === id));
          const result = await writer.propose(wish);
          candidates[id] = writer.proposal?.spec ?? lineFields(structuredClone(writer.spec), line, line.stations.findIndex((station) => station.id === id));
          results[id] = { message: result.message };
          writer.proposal = null;
          writer.spec = today;
        } else {
          candidates[id] = lineFields(structuredClone(given[id] ?? writer.spec), line, line.stations.findIndex((station) => station.id === id));
        }
        this.pending.set(id, candidates[id]);
      }
      // Checked again with every candidate in place: a change to one station can break a cross-check of another.
      writers.forEach((writer) => {
        const { id } = writer;
        const checked = writer.check(candidates[id], { mode: 'change', before: mine.get(id)?.spec ?? null });
        results[id] = { ...(results[id] ?? {}), problems: checked.problems, warnings: checked.warnings };
      });
      if (!lineChecked.problems.length) {
        const cross = crossProblems(line, candidates, { before });
        lineChecked.problems.push(...cross.line);
        lineChecked.warnings = [...new Set([...(lineChecked.warnings ?? []), ...cross.warnings])];
      }
    } finally {
      this.pending = null;
      this.requests = saved;
      this.writers.forEach((writer) => { writer.line = this.line; });
    }

    const codeOf = Object.fromEntries([...before.stations, ...line.stations].map((station) => [station.id, station.code]));
    const lines = [
      ...linesFor('Line', before, line),
      ...line.stations.flatMap(({ id }) => (mine.has(id) ? linesFor(codeOf[id], mine.get(id).spec, candidates[id]) : [])),
    ];
    const named = (key) => line.stations.flatMap(({ id }) => (results[id][key] ?? []).map((text) => `${codeOf[id]}: ${text}`));
    const problems = [...lineChecked.problems.map((problem) => `Line: ${problem}`), ...named('problems')];
    const warnings = [...(lineChecked.warnings ?? []).map((warning) => `Line: ${warning}`), ...named('warnings')];
    const fullMessage = [message, ...line.stations.map(({ id }) => (results[id].message ? `${codeOf[id]}: ${results[id].message}` : null))].filter(Boolean).join('\n\n');
    if (!lines.length) {
      this.proposal = null;
      return { kind: 'noChange', message: fullMessage, lines: [], problems: [], warnings: [] };
    }
    this.proposal = { request, message: fullMessage, line, stations: candidates, requests, lineProblems: lineChecked.problems, lineWarnings: lineChecked.warnings ?? [], results, problems, warnings, lines };
    return { kind: 'changes', message: fullMessage, lines, problems, warnings };
  }

  /** The writers of `line`'s stations, in its order: the ones there are, and one for each new station. */
  writersOf(line) {
    const mine = new Map(this.writers.map((writer) => [writer.id, writer]));
    return line.stations.map(({ id }) => {
      const writer = mine.get(id) ?? this.stationWriter(id, line);
      writer.line = line;
      writer.label = line.stations.find((station) => station.id === id).code;
      return writer;
    });
  }

  /** The proposal becomes the next revision of every document. */
  accept() {
    if (!this.proposal) throw new Error('no change to accept');
    const revision = this.line.meta.revision + 1;
    const p = this.proposal;
    const line = lineOwnFields(structuredClone(p.line), { revision, status: 'draft', before: withCodes(this.line, p.line), brief: this.brief });
    this.requests = { ...this.requests, ...p.requests };
    this.writers = this.writersOf(line);
    this.writers.forEach((writer) => {
      writer.spec = writer.own(structuredClone(p.stations[writer.id]), { revision, status: 'draft', before: writer.spec });
      writer.problems = p.results[writer.id].problems;
      writer.warnings = p.results[writer.id].warnings ?? [];
    });
    this.line = line;
    this.lineProblems = p.lineProblems;
    this.lineWarnings = p.lineWarnings;
    this.history.push({ revision, ...this.snapshot(), request: p.request, lines: p.lines });
    this.proposal = null;
    return this.line;
  }

  reject() {
    this.proposal = null;
  }

  /** Back to an earlier revision, as a new revision (version history with undo, D12). */
  revert(revision) {
    const target = this.history.find((entry) => entry.revision === Number(revision));
    if (!target || target.revision === this.line.meta.revision) throw new Error('No such earlier revision.');
    const next = this.line.meta.revision + 1;
    const before = this.snapshot();
    const line = lineOwnFields(structuredClone(target.line), { revision: next, status: 'draft', before: withCodes(this.line, target.line), brief: this.brief });
    this.writers = this.writersOf(line);
    this.writers.forEach((writer) => {
      writer.spec = writer.own(structuredClone(target.stations[writer.id] ?? before.stations[writer.id]), { revision: next, status: 'draft', before: writer.spec });
    });
    this.line = line;
    const lineChecked = this.checkLineSpecWith(line, { mode: 'change', before: before.line, list: line.stations });
    this.setLine(line, { mode: 'change', befores: before.stations });
    this.lineProblems = lineChecked.problems;
    this.lineWarnings = lineChecked.warnings;
    const lines = [
      ...linesFor('Line', before.line, line),
      ...this.writers.flatMap((writer, i) => (before.stations[writer.id] ? linesFor(line.stations[i].code, before.stations[writer.id], writer.spec) : [])),
    ];
    this.history.push({ revision: next, ...this.snapshot(), request: `Back to revision ${target.revision}`, lines });
    return this.line;
  }

  checkLineSpecWith(line, options) {
    const saved = this.writers.map((writer) => writer.line);
    this.writers.forEach((writer) => { writer.line = line; });
    try {
      return this.checkLineSpec(line, options);
    } finally {
      this.writers.forEach((writer, i) => { writer.line = saved[i]; });
    }
  }

  /** The user approves: every document of the line at once, every guess counted as checked. */
  approve() {
    if (!this.approvable) throw new Error(`the line still has ${this.problems.length} problem(s) and can't be approved`);
    this.writers.forEach((writer) => writer.approve());
    this.line = lineOwnFields(structuredClone(this.line), { revision: this.line.meta.revision, status: 'approved', brief: this.brief });
    for (const assumption of this.line.assumptions) assumption.confirmed = true;
    return this.line;
  }

  // ---- The build record ----------------------------------------------------------------------------

  /** What the pipeline stores between requests (build.spec, with kind 'line'). */
  toRecord() {
    return {
      kind: 'line',
      current: this.line,
      lineProblems: this.lineProblems,
      lineWarnings: this.lineWarnings,
      stations: this.writers.map((writer, i) => ({ id: this.line.stations[i].id, code: this.line.stations[i].code, current: writer.spec, problems: writer.problems, warnings: writer.warnings })),
      problems: this.problems,
      warnings: this.warnings,
      history: this.history,
      proposal: this.proposal,
      requests: this.requests,
    };
  }

  /** A writer that goes on from a stored record. */
  static fromRecord(record, options) {
    const writer = new LineSpecWriter(options);
    if (!record?.current) return writer;
    writer.line = record.current;
    writer.lineProblems = record.lineProblems ?? [];
    writer.lineWarnings = record.lineWarnings ?? [];
    writer.requests = record.requests ?? {};
    writer.writers = (record.stations ?? []).map((stored) => {
      const station = writer.stationWriter(stored.id);
      station.spec = stored.current;
      station.problems = stored.problems ?? [];
      station.warnings = stored.warnings ?? [];
      return station;
    });
    writer.history = record.history ?? [];
    writer.proposal = byStation(record.proposal ?? null, writer.line);
    return writer;
  }
}
