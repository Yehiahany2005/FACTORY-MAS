/*
 * One format for a change to a line, used by Line Edits, the what-ifs, the Analyst, the upgrades
 * and the Optimizer. Plain code; the documents given are never modified.
 *
 *   { target, field, from, to, source }
 *     target   'line', a station's id, or 'belt:<id of the station it leaves from>'
 *     field    line      targetPerShift, marginPerUnit, scrapCostPerUnit, runningCostPerHour,
 *                        downtimeCostPerHour, lengthHours, breakMinutes, runSize; add (to: {
 *                        after: station id or null, request })
 *              station   scrapRate, powerKw, mtbf:<n>, mttr:<n>, timing:<n> (its n-th stop),
 *                        step:<id> (that step's seconds), pace:<equipment id> (2 = twice as fast),
 *                        phase:<intake|work|output> (seconds), machines, feed ('first' or 'middle': where
 *                        units come in to its copies), code (its name on the sign, 'ST0'), remove (to: null, or
 *                        { rebuild: true } when the next station must be built again)
 *              belt      capacity (places), gap (its length in metres)
 *     from     what it was (filled in here; a stale one is refused). A pace has `base` instead: the
 *              seconds a unit the machine's steps took when it was asked
 *     source   who asked: 'you', 'whatif', 'analyst', 'upgrade', 'optimizer'
 *
 * Each change gets one label (LABELS): 'ready' new numbers, the simulation runs again; 'scene' the
 * program writes the line's files again; 'build' a builder agent makes a station; 'sim' only the
 * simulation can have it (what-if.mjs gives this one); 'no' refused, with the reason.
 *
 *   applyChanges(docs, changes)       docs = { lineSpec, stationSpecs } → { docs, results: [{ change,
 *                                     text, label, why, simulate?, writer? }], problems }
 *                                     simulate: refused for the line, but a what-if can try it;
 *                                     same: refused because it is so already;
 *                                     writer: [{ id, request }] what the document writer must finish
 *   needsBuild(one, two)              whether a station whose code was made from document `one` has to
 *                                     be built again for document `two`
 *   changeOptions(docs)               the changes a form can offer, with today's values
 *   recode(value, codes)              a document (or any value) with station codes renamed in all its texts
 *   affects(before, after)            what a pair of document sets needs: { label, items: [{ code,
 *                                     id, label, text }], build: [station ids], added, removed }
 *   overridesOf(params, changes, stationSpecs)  the changes as { '/json/pointer': value }; the station
 *                                     documents are needed for a machine's or a step's pace only
 *   stepsMoved(spec, change)          the steps a pace or step change moves, and the seconds it adds
 *                                     to each simulated phase → { steps, phases, seconds (now) }
 *   phaseRange(spec, phase)           how short and how long a phase can be made → { min, max, … }
 *   changesFromSet(params, set)       the other way round, for a what-if that becomes a version
 */
import { resolvePointer, validateSpec } from '../../src/spec/validateSpec.js';
import { joinAfter, joinAt } from '../../src/spec/lineJoins.js';
import { bufferAfter, layoutOptions, layoutStations, validateLineSpec } from '../../src/spec/validateLineSpec.js';
import { gapAfter } from '../../src/spec/lineLayout.js';
import { machinesAt, mostPerHour } from '../../src/spec/rates.js';
import { layoutLine } from '../../src/station/kit/LineLayout.js';
import { lineFields } from '../spec-writer/line-fields.mjs';
import { describeChanges, diffSpecs } from '../spec-writer/patch.mjs';

export const LABELS = Object.freeze({ ready: 'Ready now', scene: 'Updates the scene', build: 'Needs a station build', sim: 'Simulation only', no: 'Not possible' });
const ORDER = ['ready', 'scene', 'build', 'sim', 'no'];
/** The label that asks for the most of these. */
export const heaviest = (labels) => labels.reduce((worst, label) => (ORDER.indexOf(label) > ORDER.indexOf(worst) ? label : worst), 'ready');

/** A resolved change as it is asked for again: with `from` or `base`, so a line that changed since refuses it. */
export const asked = ({ target, field, from, base, to, source }) => ({ target, field, ...(from === undefined ? {} : { from }), ...(base === undefined ? {} : { base }), to, source });

/** The most a machine may be sped up or slowed down before its motion no longer looks real. */
const PACE = [0.25, 4];
const TIMINGS = { unplanned: [false, false], due: [true, false], break: [true, true] };
const TIMING_WORDS = { unplanned: 'whenever it happens', due: 'planned, when it is due', break: 'planned, in every break' };
const FEEDS = { first: 'in line with copy A', middle: 'centred on the copies' };
const MONEY = { marginPerUnit: 'Margin per good unit', scrapCostPerUnit: 'Cost of a scrapped unit', runningCostPerHour: 'Running cost per hour', downtimeCostPerHour: 'Extra cost of an hour down' };
const LINE_FIELDS = {
  targetPerShift: { name: 'Target per shift', unit: 'units', min: 1, whole: true },
  ...Object.fromEntries(Object.entries(MONEY).map(([key, name]) => [key, { name, unit: '', min: 0 }])),
  lengthHours: { name: 'Shift length', unit: 'h', min: 1, max: 12 },
  breakMinutes: { name: 'Break', unit: 'min', min: 0, max: 120 },
  runSize: { name: 'Units in one run', unit: 'units', min: 1, max: 500, whole: true, scene: true },
};

/** Cleaning, changes of a tool and the like can be planned, so they can wait for a break: told from the name where the document doesn't say. */
const PLANNABLE = /\b(?:clean(?:ing|ed)?|(?:bit|tool|blade|reel|roll) change|change-?over|refill(?:ing|ed)?|maintenance|empt(?:y|ied|ying)\b.*\bbin|bin\b.*\bempt(?:y|ied|ying))\b/i;
export const isPlanned = ({ planned, name }) => planned ?? PLANNABLE.test(name);

/** The most machines a station can have that is built with `own` of them: copies of the whole station. */
export const mostMachines = (own) => Math.max(6 - (6 % own), 2 * own);

const round = (value, digits = 4) => Number(value.toFixed(digits));
const near = (a, b) => Math.abs(a - b) <= 1e-6 * Math.max(1, Math.abs(a), Math.abs(b));
const percent = (value) => `${round(value * 100, 2)} %`;

/** Thrown by a change that can't be made: its message is the reason the user reads. */
class Refused extends Error {
  constructor(message, more = {}) {
    super(message);
    this.more = more;
  }
}

function number(value, { min = -Infinity, max = Infinity, whole = false, share = false, what }) {
  if (typeof value !== 'number' || !Number.isFinite(value) || (whole && !Number.isInteger(value))) throw new Refused(`${what} needs a ${whole ? 'whole ' : ''}number.`);
  if (value < min || value > max) {
    const say = (bound) => (share ? percent(bound) : bound);
    throw new Refused(max === Infinity ? `${what} is at least ${say(min)}.` : `${what} is between ${say(min)} and ${say(max)}.`);
  }
  return value;
}

/** Texts with station codes renamed, all at once: codes = Map(old → new). */
export function recode(value, codes) {
  if (!codes.size) return value;
  const word = new RegExp(`(?<![A-Za-z0-9_])(?:${[...codes.keys()].join('|')})(?![A-Za-z0-9_])`, 'g');
  const inside = (item) => {
    if (typeof item === 'string') return item.replace(word, (code) => codes.get(code));
    if (Array.isArray(item)) return item.map(inside);
    return item && typeof item === 'object' ? Object.fromEntries(Object.entries(item).map(([key, one]) => [key, inside(one)])) : item;
  };
  return inside(value);
}

/** The stations both line specs have under another code: Map(old → new). */
export function renamedCodes(before, after) {
  const now = new Map(after.stations.map(({ id, code }) => [id, code]));
  return new Map(before.stations.filter(({ id, code }) => now.has(id) && now.get(id) !== code).map(({ id, code }) => [code, now.get(id)]));
}

// ---- A station's numbers ---------------------------------------------------------------------------

/** Seconds of the steps a unit with the usual outcome goes through in a line. */
function motion(spec, only = () => true) {
  const usual = spec.process.outcomes?.[0]?.id;
  return spec.process.steps.filter((step) => (!step.onlyFor || step.onlyFor === usual) && !step.standAloneOnly && only(step)).reduce((sum, step) => sum + step.duration, 0);
}

const uses = (step, equipment) => step.robot === equipment || (step.equipment ?? []).includes(equipment);
/** Steps the 3D moves as one step of its own; a pick, or a run of screws, is several there. */
const SEVERAL = new Set(['pickPlace', 'driveScrews']);
export const severalMoves = (step) => SEVERAL.has(step.action);

/**
 * Gives steps new durations, and carries the difference to every number of the document that counts
 * them: the simulated phase, the unit interval, the output an hour and the times the checks test.
 */
function retime(spec, durations) {
  const before = structuredClone(spec);
  spec.process.steps.forEach((step) => { if (durations.has(step.id)) step.duration = round(durations.get(step.id)); });
  spec.simulation.phases.forEach((phase) => {
    const more = motion(spec, (step) => step.phase === phase.phase) - motion(before, (step) => step.phase === phase.phase);
    if (!near(more, 0)) ['min', 'typical', 'max'].forEach((key) => { phase[key] = round(phase[key] + more); });
  });
  const total = (doc) => motion(doc);
  // Machines side by side share it: a second less at each of two is half a second less between units.
  const more = (total(spec) - total(before)) / machinesAt(spec);
  const interval = spec.kpis?.find((kpi) => kpi.id === 'unitInterval');
  if (interval) {
    const was = interval.target;
    interval.target = round(was + more);
    spec.kpis.filter((kpi) => kpi.unit === '1/h' && Math.abs(kpi.target - 3600 / was) <= 0.01 * kpi.target).forEach((kpi) => { kpi.target = round(3600 / interval.target, 1); });
  }
  spec.acceptance.forEach(({ check }) => {
    if (check?.kind === 'unitInterval') check.target = round(check.target + more);
    if (check?.kind === 'stateTime') check.target = round(check.target + motion(spec, (step) => check.states.includes(step.state)) - motion(before, (step) => check.states.includes(step.state)));
  });
  // A slower station can no longer keep a promise it kept before.
  const paceOf = (doc) => doc.acceptance.find(({ check }) => check?.kind === 'unitInterval')?.check.target ?? 0;
  spec.kpis?.filter((kpi) => kpi.unit === '1/h').forEach((kpi) => {
    const [was, now] = [mostPerHour(kpi, paceOf(before)), mostPerHour(kpi, paceOf(spec))];
    if (now && now < was && kpi.target > now) kpi.target = now;
  });
}

/** Changes the steps of `chosen` by `factor` of their time; refuses what the 3D can't follow. */
function repace(spec, chosen, factor, what) {
  if (!(factor >= 1 / PACE[1] - 1e-9 && factor <= 1 / PACE[0] + 1e-9)) throw new Refused(`${what} can be between ${PACE[0]} and ${PACE[1]} times as fast as it is now.`);
  const durations = new Map(chosen.map((step) => [step.id, step.duration * factor]));
  // The 3D finds a step by its name. One it moves in several parts is only found by its state, so there
  // the whole state goes at the pace that gives the right time (stationPace, line-files.mjs).
  const steps = spec.process.steps;
  const blended = chosen.filter((step) => severalMoves(step) && steps.some((other) => other.state === step.state && other.duration > 0 && !durations.has(other.id)));
  const split = blended.find((step) => steps.some((other) => other.state === step.state && other.duration > 0 && other.phase !== step.phase));
  if (split) throw new Refused(`"${split.name}" is several movements in the 3D, mixed with steps of another part of the cycle, so its time can't be changed on its own. Ask for it as a change to the station instead: that builds the station again.`, { label: 'build', simulate: true });
  retime(spec, durations);
  return blended.length ? ` ${blended.map((step) => `"${step.name}"`).join(' and ')} ${blended.length === 1 ? 'is' : 'are'} several movements there, so the other movements around ${blended.length === 1 ? 'it' : 'them'} change pace a little too; the time is exact.` : '';
}

const isRide = (step) => step.action === 'conveyorTravel';
/** Waiting for the units to come (a carton for its cars): they decide how long it is, no machine does. */
const isWait = (step) => step.phase === 'intake' && step.action === 'wait';
/** Whether a faster machine makes this step shorter. */
const canHurry = (step) => step.duration > 0 && !isRide(step) && !isWait(step);

/**
 * How short and how long a phase can be made, and the steps that make it so: { min, max, seconds (of
 * those steps), rides (seconds on a belt, which can't be hurried), steps }, or null when it is all ride.
 */
export function phaseRange(spec, which) {
  const phase = spec.simulation.phases.find((entry) => entry.phase === which);
  const steps = spec.process.steps.filter((step) => step.phase === which && canHurry(step) && !step.standAloneOnly);
  const seconds = motion(spec, (step) => steps.includes(step));
  if (!phase || !(seconds > 0)) return null;
  const tenth = (value, way) => way(value * 10 + (way === Math.ceil ? -1e-6 : 1e-6)) / 10;
  return {
    min: Math.max(0.1, tenth(phase.typical - seconds * (1 - 1 / PACE[1]), Math.ceil)), max: Math.min(3600, tenth(phase.typical + seconds * (1 / PACE[0] - 1), Math.floor)),
    seconds: round(seconds), rides: round(motion(spec, (step) => step.phase === which && isRide(step)), 2), steps,
  };
}

/** Whether a station can take a bad unit out: by itself, as it was built, or with a reject gate behind it. */
export const canReject = (station, spec) => Boolean(station.gate || (spec.simulation.scrapRate ?? 0) > 0 || (spec.process.outcomes ?? []).length > 1);

/** Whether there is room for a reject gate behind a station: not between two that touch. */
export const gateFits = (line, id) => joinAfter(line, id)?.kind !== 'direct';

/** Sets a station's scrap; gives why the scene changes, when it gets a reject gate or loses it again. */
function setScrap(line, station, spec, to) {
  const { code } = station;
  const was = spec.simulation.scrapRate ?? 0;
  number(to, { min: 0, max: 0.5, what: `${code}'s scrap`, share: true });
  const outcomes = spec.process.outcomes ?? [];
  const gate = to > 0 && !canReject(station, spec);
  if (gate && !gateFits(line, station.id)) throw new Refused(`${code} never rejects a unit, and it touches the next station: there is no room for a reject bin between them.`);
  const gone = to === 0 && station.gate;
  if (gate) station.gate = true;
  if (gone) delete station.gate;
  spec.simulation.scrapRate = to;
  // The same number where the document says it again: its outcomes, its yield and its rejects.
  if (outcomes.length === 2 && near(outcomes[1].share, was)) {
    outcomes[0].share = round(1 - to);
    outcomes[1].share = to;
  }
  spec.kpis?.forEach((kpi) => {
    if (kpi.unit === 'fraction' && near(kpi.target, 1 - was) && was > 0) kpi.target = round(1 - to);
    else if (was > 0 && /reject|scrap/i.test(`${kpi.id} ${kpi.name}`) && kpi.unit !== 'fraction') kpi.target = round((kpi.target * to) / was, 1);
  });
  return gate ? `${code} never rejected a unit, so it gets a reject gate behind it: a pusher and a bin.` : gone ? `The reject gate behind ${code} goes.` : null;
}

// ---- Taking a station out --------------------------------------------------------------------------

/** Moves the assumptions' pointers into a list whose entries moved: index → new index, or null when it went. */
function moveRefs(line, list, to) {
  line.assumptions = line.assumptions.flatMap((assumption) => {
    const refs = assumption.refs.flatMap((ref) => {
      const match = ref.match(new RegExp(`^${list}/(\\d+)(/.*)?$`));
      if (!match) return [ref];
      const index = to(Number(match[1]));
      return index === null ? [] : [`${list}/${index}${match[2] ?? ''}`];
    });
    return refs.length || !assumption.refs.length ? [{ ...assumption, refs }] : [];
  });
}

function keepIn(line, holder, key, list, keep) {
  const kept = holder[key].map((item, i) => (keep(item, i) ? i : null)).filter((i) => i !== null);
  if (kept.length === holder[key].length) return;
  holder[key] = kept.map((i) => holder[key][i]);
  moveRefs(line, list, (i) => (kept.includes(i) ? kept.indexOf(i) : null));
}

/**
 * Takes a station out of the line spec and joins its neighbours. The other stations keep their ids
 * and codes. When the stations after it were made for a stage the product no longer reaches, they
 * have to be built again: refused unless `rebuild`, and then returned with what to ask for.
 */
function removeStation(docs, id, { rebuild = false } = {}) {
  const line = docs.lineSpec;
  const index = line.stations.findIndex((station) => station.id === id);
  const gone = line.stations[index];
  if (line.stations.length === 1) throw new Refused(`${gone.code} is the only station: a line keeps at least one.`);
  const after = line.stations[index + 1] ?? null;
  const writer = [];
  if (index > 0 && after && gone.takes !== gone.gives) {
    if (!rebuild) {
      throw new Refused(`${after.code} was made for a product that ${gone.code} has already worked on (stage "${gone.gives}"). Without ${gone.code} it would get one at stage "${gone.takes}". Have ${after.code} built again to do what is missing, or keep ${gone.code}.`, { label: 'build', rebuild: after.id });
    }
    // Each station that only checked what it was given now hands on the earlier stage too.
    for (let i = index + 1, stage = gone.takes; i < line.stations.length; i += 1) {
      const next = line.stations[i];
      const checks = next.takes === next.gives;
      const was = next.takes;
      next.takes = stage;
      if (checks) next.gives = stage;
      writer.push({ id: next.id, request: `${gone.code} (${gone.name}: ${gone.does}) has been taken out of the line, so the product now arrives at stage "${stage}", not "${was}".${checks ? ' This station still hands on the stage it is given.' : ` It must still leave at stage "${next.gives}": this station now also does what is missing.`} Change its parts, equipment, steps, times and checks to match.` });
      if (!checks) break;
    }
  }
  const { layout } = line;
  const count = line.stations.length - 1;
  keepIn(line, line, 'stations', '/stations', (station) => station.id !== id);
  delete docs.stationSpecs[id];
  if (line.buffers) {
    const last = line.stations.at(-1).id;
    keepIn(line, line, 'buffers', '/buffers', (buffer) => buffer.after !== id && buffer.after !== last);
    if (!line.buffers.length) delete line.buffers;
  }
  if (line.joins) {
    const last = line.stations.at(-1).id;
    keepIn(line, line, 'joins', '/joins', (join) => join.after !== id && join.after !== last);
    if (!line.joins.length) delete line.joins;
  }
  if (layout.template !== 'straight') {
    if (count < 2) {
      layout.template = 'straight';
      delete layout.turnAfter;
    } else if (layout.turnAfter !== undefined) layout.turnAfter = Math.min(count - 2, Math.max(0, layout.turnAfter - (index <= layout.turnAfter ? 1 : 0)));
  }
  // The product now starts at what the first station takes, and skips a stage nobody makes any more.
  const { product } = line;
  const start = product.stages.findIndex(({ stage }) => stage === line.stations[0].takes);
  const made = new Set(line.stations.flatMap((station) => [station.takes, station.gives]));
  const gaveLast = !after;
  keepIn(line, product, 'stages', '/product/stages', ({ stage }, i) => i >= start && (made.has(stage) || (stage !== gone.gives && !(gaveLast && i > product.stages.findIndex((entry) => entry.stage === line.stations.at(-1).gives)))));
  line.assumptions = line.assumptions.map((assumption) => ({ ...assumption, refs: assumption.refs.filter((ref) => resolvePointer(line, ref) !== undefined) }));
  return { after, writer };
}

// ---- One change ------------------------------------------------------------------------------------

const belt = (target) => (target.startsWith('belt:') ? target.slice(5) : null);

/** The belts of a line as laid out: [{ after, before, length, fits }]; the layout must work. */
function beltsOf({ lineSpec, stationSpecs }) {
  const { joins } = layoutLine(layoutStations(lineSpec, stationSpecs), layoutOptions(lineSpec));
  return joins.map((join, i) => ({ after: lineSpec.stations[i], before: lineSpec.stations[i + 1], length: join.travel.length, fits: joinAt(lineSpec, i, join.travel.length).most, pitch: joinAt(lineSpec, i, join.travel.length).pitch, kind: joinAt(lineSpec, i, join.travel.length).kind, own: bufferAfter(lineSpec, lineSpec.stations[i].id) }));
}

function setBuffer(lineSpec, after, values) {
  const list = [...(lineSpec.buffers ?? [])];
  const index = list.findIndex((buffer) => buffer.after === after);
  const next = { after, ...(list[index] ?? {}), ...values };
  Object.keys(next).forEach((key) => { if (next[key] === null) delete next[key]; });
  const empty = Object.keys(next).length === 1;
  if (index < 0) { if (!empty) list.push(next); } else if (empty) list.splice(index, 1);
  else list[index] = next;
  if (list.length) lineSpec.buffers = list;
  else delete lineSpec.buffers;
}

/** Makes one change on `docs` (already a copy). → { from, text, label, why?, writer? }; throws Refused. */
function make(docs, change, said) {
  const { lineSpec, stationSpecs } = docs;
  const { target, field, to } = change;
  const stale = (from) => {
    if (change.from !== undefined && JSON.stringify(change.from) !== JSON.stringify(from)) throw new Refused(`This was asked when it was ${JSON.stringify(change.from)}; it is ${JSON.stringify(from)} now. Ask again.`);
    if (JSON.stringify(from) === JSON.stringify(to) && field !== 'remove') throw new Refused('That is what it is already.', { same: true });
    return from;
  };

  if (target === 'line') {
    if (field === 'add') {
      const { after = null, request } = to ?? {};
      if (after !== null && !lineSpec.stations.some((station) => station.id === after)) throw new Refused(`The new station can't stand after "${after}": the line has no such station.`);
      if (!String(request ?? '').trim()) throw new Refused('Say what the new station does.');
      if (lineSpec.stations.length >= 12) throw new Refused('A line has at most 12 stations.');
      const place = after === null ? `before ${lineSpec.stations[0].code}` : `after ${lineSpec.stations.find((station) => station.id === after).code}`;
      return { from: null, text: `New station ${place}: ${String(request).trim()}`, label: 'build', why: 'The document writer writes it, and a builder agent makes it.', writer: [{ id: null, after, request: String(request).trim() }] };
    }
    const about = LINE_FIELDS[field];
    if (!about) throw new Refused(`"${field}" is not something of the line that can be changed here.`);
    said(about.name);
    number(to, { ...about, what: about.name });
    if (field === 'runSize') {
      const from = stale(lineSpec.runSize);
      lineSpec.runSize = to;
      return { from, text: `${about.name}: ${from} → ${to}`, label: 'scene' };
    }
    const from = stale(lineSpec.production?.[field] ?? null);
    lineSpec.production = { ...lineSpec.production, [field]: to };
    if (field in MONEY) lineSpec.production.currency ??= change.currency ?? 'EUR';
    const unit = field in MONEY ? ` ${lineSpec.production.currency}` : ` ${about.unit}`;
    return { from, text: `${about.name}: ${from === null ? 'not given' : `${from}${unit}`} → ${to}${unit}`, label: 'ready' };
  }

  const from = belt(target);
  if (from !== null) {
    const index = lineSpec.stations.findIndex((station) => station.id === from);
    if (index < 0 || index === lineSpec.stations.length - 1) throw new Refused('The line has no such belt.');
    const mine = beltsOf(docs)[index];
    if (!mine) throw new Refused('The line can\'t be laid out, so its belts have no length yet.');
    const name = `Belt ${mine.after.code} → ${mine.before.code}`;
    said(name);
    if (field === 'capacity') {
      const was = stale(Math.min(mine.fits, mine.own?.capacity ?? mine.fits));
      number(to, { min: 1, max: 200, whole: true, what: 'The places on a belt' });
      if (to <= mine.fits) {
        setBuffer(lineSpec, from, { capacity: to === mine.fits ? null : to });
        return { from: was, text: `${name}: ${was} → ${to} place${to === 1 ? '' : 's'}`, label: 'scene' };
      }
      // More than fit: the belt grows by what is missing.
      if (['direct', 'carried'].includes(mine.kind)) throw new Refused(`${name} holds one product at a time: there is no belt between these stations.`);
      // An overhead rail or a roller conveyor has a spacing of its own.
      const { pitch } = mine;
      let gap = Math.ceil((gapAfter(lineSpec, index) + to * pitch - mine.length) * 100 - 1e-6) / 100;
      // Around a corner the line also makes a belt longer to keep its stations apart: that part may shrink as the rest grows.
      for (let tries = 0; tries < 8 && gap <= LONGEST; tries += 1) {
        setBuffer(lineSpec, from, { gap, capacity: null });
        const short = to * pitch - (beltsOf(docs)[index]?.length ?? Infinity);
        if (short <= 1e-6) break;
        gap = Math.ceil((gap + short) * 100 - 1e-6) / 100;
      }
      if (gap > LONGEST) throw new Refused(`${to} places need a belt of ${round(to * pitch, 1)} m, longer than the ${LONGEST} m a belt may be.`);
      setBuffer(lineSpec, from, { gap, capacity: null });
      const now = beltsOf(docs)[index];
      if (now && now.fits < to) throw new Refused(`${name} can't be made long enough for ${to} places.`);
      if (now && now.fits > to) setBuffer(lineSpec, from, { capacity: to });
      return { from: was, text: `${name}: ${was} → ${to} place${to === 1 ? '' : 's'}`, label: 'scene', length: { from: round(mine.length), to: round(now ? now.length : to * pitch) }, why: `${mine.fits} fit on it today, so the belt becomes ${now ? round(now.length, 2) : round(to * pitch, 2)} m long, from ${round(mine.length, 2)} m.` };
    }
    if (field === 'gap') {
      const was = stale(mine.own?.gap ?? lineSpec.layout.gap);
      number(to, { min: 0.2, max: 50, what: 'The length of a belt (m)' });
      setBuffer(lineSpec, from, { gap: to === lineSpec.layout.gap ? null : to });
      const now = beltsOf(docs)[index];
      if (now && (mine.own?.capacity ?? 0) > now.fits) setBuffer(lineSpec, from, { capacity: null });
      return { from: was, text: `${name}: ${was} → ${to} m between the stations`, label: 'scene' };
    }
    throw new Refused(`"${field}" is not something of a belt that can be changed here.`);
  }

  const station = lineSpec.stations.find((entry) => entry.id === target);
  const spec = stationSpecs[target];
  if (!station || !spec) throw new Refused('The line has no such station (it may have been removed).');
  const { code } = station;
  said(`${code} ${station.name}`);
  const [kind, which] = field.split(':');
  const stop = () => {
    const found = spec.simulation.breakdowns[Number(which)];
    if (!found) throw new Refused(`${code} has no such stop.`);
    return found;
  };
  switch (kind) {
    case 'scrapRate': {
      const was = stale(spec.simulation.scrapRate ?? 0);
      const why = setScrap(lineSpec, station, spec, to);
      // The gate's own rule in the 3D follows the share too.
      return { from: was, text: `${code} scrap: ${percent(was)} → ${percent(to)}`, label: why || station.gate ? 'scene' : 'ready', ...(why ? { why } : {}) };
    }
    case 'powerKw': {
      const was = stale(spec.simulation.powerKw ?? null);
      number(to, { min: 0, max: 10000, what: 'The power (kW)' });
      spec.simulation.powerKw = to;
      return { from: was, text: `${code} power while it works: ${was ?? 'not given'}${was === null ? '' : ' kW'} → ${to} kW`, label: 'ready' };
    }
    case 'mtbf':
    case 'mttr': {
      const item = stop();
      const was = stale(item[kind]);
      number(to, { min: 1, what: `${item.name} (s)` });
      item[kind] = to;
      return { from: was, text: `${code} ${item.name}: ${kind === 'mtbf' ? 'every' : 'lasts'} ${was} → ${to} s${kind === 'mtbf' ? ' of work' : ''}`, label: 'ready' };
    }
    case 'timing': {
      const item = stop();
      const was = stale(!isPlanned(item) ? 'unplanned' : item.inBreak ? 'break' : 'due');
      if (!TIMINGS[to]) throw new Refused('Choose when the stop happens.');
      const [planned, inBreak] = TIMINGS[to];
      item.planned = planned;
      if (inBreak) item.inBreak = true;
      else delete item.inBreak;
      return { from: was, text: `${code} ${item.name}: ${TIMING_WORDS[was]} → ${TIMING_WORDS[to]}`, label: 'ready' };
    }
    case 'step': {
      const step = spec.process.steps.find((entry) => entry.id === which);
      if (!step) throw new Refused(`${code} has no such step.`);
      const was = stale(step.duration);
      if (isRide(step)) throw new Refused(`"${step.name}" is a ride on a belt: its time follows from the distance and the belt's speed.`);
      if (isWait(step)) throw new Refused(`"${step.name}" takes as long as the units take to come: make the stations before it faster instead.`);
      number(to, { min: 0.05, max: 3600, what: `"${step.name}" (s)` });
      if (!(was > 0)) throw new Refused(`"${step.name}" takes no time of its own.`);
      const around = repace(spec, [step], to / was, `"${step.name}"`);
      return { from: was, text: `${code} ${step.name}: ${was} → ${to} s`, label: 'scene', why: `The machine moves at the new pace in the 3D too.${around}` };
    }
    case 'pace': {
      const item = spec.equipment.find((entry) => entry.id === which);
      if (!item) throw new Refused(`${code} has no such machine.`);
      const steps = spec.process.steps.filter((step) => uses(step, which) && canHurry(step));
      if (!steps.length) throw new Refused(`${code}'s ${item.name ?? which} has no step whose time it decides${spec.process.steps.some((step) => uses(step, which)) ? ' (a belt\'s ride follows from its speed, and waiting from the stations before)' : ''}.`);
      number(to, { min: PACE[0], max: PACE[1], what: 'How fast the machine works (1 = as now)' });
      stale(1);
      if (near(to, 1)) throw new Refused('That is what it is already.', { same: true });
      const was = motion(spec, (step) => steps.includes(step));
      // "Twice as fast" is as it was when asked: a line that has been sped up since would get it twice.
      if (change.base !== undefined && !near(change.base, round(was))) throw new Refused(`This was asked when ${code}'s ${item.name ?? which} took ${change.base} s a unit; it takes ${round(was, 2)} s now. Ask again.`);
      const around = repace(spec, steps, 1 / to, `${code}'s ${item.name ?? which}`);
      return { from: 1, text: `${code} ${item.name ?? which}: ${to} times as fast (${round(was, 2)} → ${round(motion(spec, (step) => steps.some(({ id }) => id === step.id)), 2)} s a unit)`, label: 'scene', why: `The machine moves at the new pace in the 3D too.${around}` };
    }
    case 'phase': {
      const phase = spec.simulation.phases.find((entry) => entry.phase === which);
      if (!phase) throw new Refused(`${code} has no ${which} time.`);
      const was = stale(phase.typical);
      number(to, { min: 0.1, max: 3600, what: `${code}'s ${which} time (s)` });
      const range = phaseRange(spec, which);
      if (!range) throw new Refused(`${code}'s ${which} time is a ride on a belt: it follows from the belt's speed.`, { simulate: true });
      if (to < range.min || to > range.max) throw new Refused(`${code}'s ${which} time can be between ${range.min} and ${range.max} s: its machines can go up to ${PACE[1]} times as fast or as slow as now${range.rides ? `, and ${range.rides} s of it is a ride on a belt` : ''}.`);
      const around = repace(spec, range.steps, (range.seconds + to - was) / range.seconds, `${code}'s ${which}`);
      return { from: was, text: `${code} ${which} time: ${was} → ${to} s`, label: 'scene', why: `Every machine step of it is ${to < was ? 'faster' : 'slower'} in the 3D too.${around}` };
    }
    case 'machines': {
      const own = machinesAt(spec);
      const was = stale(own * (station.machines ?? 1));
      number(to, { min: own, max: mostMachines(own), whole: true, what: `The machines at ${code}` });
      // The line can only put the whole station there again, with all the machines it is built with.
      if (to % own) throw new Refused(`${code} is built with ${own} machines in one, and a copy adds all of them: it can have ${Array.from({ length: mostMachines(own) / own }, (_, n) => (n + 1) * own).join(', ')}.`);
      const copies = to / own;
      if (copies > 1) station.machines = copies;
      else { delete station.machines; delete station.feed; }
      return { from: was, text: `${code} machines: ${was} → ${to}`, label: 'scene', why: copies > 1 ? `${code} stands in the line ${copies} times, side by side. Belts beside it share out the units and bring them back together.` : `${code} stands in the line once again.` };
    }
    case 'feed': {
      if (!FEEDS[to]) throw new Refused('Choose where the units come in.');
      if (!((station.machines ?? 1) > 1)) throw new Refused(`${code} stands in the line once: only a station with copies side by side has a middle.`);
      if (lineSpec.stations[0] === station) throw new Refused(`${code} is the first station: nothing stands before it.`);
      const was = stale(station.feed ?? 'first');
      if (to === 'middle') station.feed = to;
      else delete station.feed;
      const before = lineSpec.stations[lineSpec.stations.indexOf(station) - 1];
      return { from: was, text: `${before.code} stands ${FEEDS[to].replace('copies', `copies of ${code}`).replace('copy A', `${code} A`)}`, label: 'scene', why: `The copies of ${code} and what comes after them stay where they are; ${before.code} and its belt move.` };
    }
    case 'code': {
      const was = stale(code);
      if (!/^[A-Z0-9]{1,8}$/.test(to)) throw new Refused('A station\'s code is 1 to 8 capital letters and digits, such as ST0.');
      const other = lineSpec.stations.find((entry) => entry !== station && entry.code === to);
      if (other) throw new Refused(`${other.name} is called ${to} already.`);
      const codes = new Map([[was, to]]);
      docs.lineSpec = recode(lineSpec, codes);
      docs.stationSpecs = recode(stationSpecs, codes);
      return { from: was, text: `${was} ${station.name} is now called ${to}`, label: 'scene', why: 'Its sign, its panel and the texts that name it say the new code.' };
    }
    case 'remove': {
      const { after, writer } = removeStation(docs, target, to ?? {});
      const neighbour = after ?? lineSpec.stations.at(-1);
      const text = `${code} ${station.name} taken out`;
      if (writer.length) return { from: null, text, label: 'build', why: `${writer.map(({ id }) => lineSpec.stations.find((entry) => entry.id === id).code).join(', ')} must be built again for the earlier stage.`, writer };
      const first = after && lineSpec.stations[0].id === after.id;
      return { from: null, text, label: 'scene', why: first ? `The line now starts at ${neighbour.code}, with the product at stage "${neighbour.takes}".` : after ? `${code} left the product as it was, so ${neighbour.code} gets what it got before.` : `The line now ends at ${neighbour.code}, with the product at stage "${neighbour.gives}".` };
    }
    default:
      throw new Refused(`"${field}" is not something of a station that can be changed here.`);
  }
}

const copyOf = ({ lineSpec, stationSpecs }) => ({ lineSpec: structuredClone(lineSpec), stationSpecs: structuredClone(stationSpecs) });

/** Every station's fields that the line decides (its place, neighbours, stages), filled in again. */
export function joinDocs(docs) {
  docs.lineSpec.stations.forEach((station, i) => { if (docs.stationSpecs[station.id]) lineFields(docs.stationSpecs[station.id], docs.lineSpec, i); });
  return docs;
}

/**
 * What the checks say of a whole set of documents: ['Line: …', 'ST2: …'], empty when all is well. A
 * target the line can't reach counts only when it is what was `asked` for: a change that puts the old
 * target out of reach can be right, and the Simulation page says so.
 */
export function docProblems({ lineSpec, stationSpecs }, { asked = false } = {}) {
  const said = ({ path, message }) => `${path || '/'}: ${message}`;
  return [
    ...validateLineSpec(lineSpec, { stations: stationSpecs }).errors.filter(({ path }) => asked || !path.startsWith('/production/')).map((error) => `Line: ${said(error)}`),
    ...lineSpec.stations.flatMap(({ id, code }) => (stationSpecs[id] ? validateSpec(stationSpecs[id]).errors.map((error) => `${code}: ${said(error)}`) : [])),
  ];
}

/**
 * Makes the changes in order on a copy of the documents. A change that is refused, or that leaves
 * the documents with a problem they didn't have, is skipped and says why.
 */
export function applyChanges(docs, changes) {
  let current = copyOf(docs);
  const had = new Set(docProblems(current));
  const results = changes.map((change) => {
    const next = copyOf(current);
    let name = null;
    try {
      const { from, text, label, why = null, writer = null, length = null } = make(next, change, (words) => { name = words; });
      joinDocs(next);
      // The document's own sentences may still say the old number, so it says what was changed.
      const { meta } = next.stationSpecs[change.target] ?? {};
      if (meta) meta.notes = [...(meta.notes ?? []), `Changed later: ${text}.`];
      // What the document writer still has to finish can't be checked yet.
      const broken = writer ? [] : docProblems(next, { asked: change.target === 'line' }).filter((problem) => !had.has(problem));
      if (broken.length) throw new Refused(`${text} doesn't work: ${broken[0].replace(/^(\w+): \/\S*: /, '$1: ')}`);
      current = next;
      return { change: { ...change, from }, text, label, why, ...(writer ? { writer } : {}), ...(length ? { length } : {}) };
    } catch (error) {
      if (!(error instanceof Refused)) throw error;
      const { label = 'no', ...more } = error.more;
      return { change, text: name ?? change.target, label, refused: true, why: error.message, ...more };
    }
  });
  return { docs: current, results, problems: results.filter((result) => result.refused).map((result) => result.why) };
}

// ---- What a form can offer -------------------------------------------------------------------------

/** A stop comes less often than it lasts, or the station would be stopped more than it works. */
export const leastBetween = ({ mttr }) => Math.floor(mttr) + 1;
export const longestStop = ({ mtbf }) => Math.max(1, Math.ceil(mtbf) - 1);

/** The longest belt between two stations, in metres between them, and the most places one may be asked for. */
const LONGEST = 50;
const MOST_PLACES = 200;

/** The most places the belt at `index` can have: as many as its longest length holds, and as the floor has room for. */
export function mostPlaces(docs, index, mine = beltsOf(docs)[index]) {
  if (['direct', 'carried'].includes(mine.kind)) return mine.fits;
  const { lineSpec } = docs;
  const long = Math.min(MOST_PLACES, Math.max(mine.fits, Math.floor((LONGEST - gapAfter(lineSpec, index) + mine.length) / mine.pitch - 1e-6)));
  const can = (to) => to <= mine.fits || !applyChanges(docs, [{ target: `belt:${mine.after.id}`, field: 'capacity', to }]).results[0].refused || to === (mine.own?.capacity ?? mine.fits);
  // On a straight line with the floor to itself a belt only gets longer.
  if ((lineSpec.layout.template === 'straight' && !lineSpec.layout.floor) || can(long)) return long;
  let [low, high] = [mine.fits, long];
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (can(middle)) low = middle;
    else high = middle;
  }
  return low;
}

export function changeOptions(docs) {
  const { lineSpec, stationSpecs } = docs;
  const rows = [];
  lineSpec.stations.forEach((entry) => {
    const { id, code, name } = entry;
    const spec = stationSpecs[id];
    if (!spec) return;
    const { simulation, process } = spec;
    const own = machinesAt(spec);
    const fields = [
      { field: 'machines', label: 'Machines side by side', unit: '', value: own * (entry.machines ?? 1), min: own, max: mostMachines(own), step: own, hint: own > 1 ? `Built with ${own}: a copy of the station adds ${own} more` : 'Each one is a copy of the whole station' },
      ...((entry.machines ?? 1) > 1 && entry !== lineSpec.stations[0] ? [{ field: 'feed', label: 'Where the station before it stands', choices: Object.entries(FEEDS), value: entry.feed ?? 'first' }] : []),
      // Not where no bad unit can be taken out.
      ...(canReject(entry, spec) || gateFits(lineSpec, id) ? [{ field: 'scrapRate', label: 'Scrap', unit: '%', scale: 100, value: simulation.scrapRate ?? 0, min: 0, max: 0.5, step: 0.1 }] : []),
      ...simulation.breakdowns.flatMap((stop, b) => [
        { field: `mtbf:${b}`, label: `${stop.name}: every`, unit: 's of work', value: stop.mtbf, min: leastBetween(stop), step: 10 },
        { field: `mttr:${b}`, label: `${stop.name}: lasts`, unit: 's', value: stop.mttr, min: 1, max: longestStop(stop), step: 1 },
        { field: `timing:${b}`, label: `${stop.name}: when`, choices: Object.entries(TIMING_WORDS), value: !isPlanned(stop) ? 'unplanned' : stop.inBreak ? 'break' : 'due' },
      ]),
      ...process.steps.filter((step) => canHurry(step) && !severalMoves(step)).map((step) => ({ field: `step:${step.id}`, label: step.name, unit: 's', value: step.duration, min: 0.05, step: 0.1 })),
      // A machine with tools, or one that leads a step, that can go faster or slower (tried, since the 3D has a say in it).
      ...spec.equipment.filter(({ id: machine, tools }) => (tools?.length > 0 || process.steps.some((step) => step.equipment?.[0] === machine && canHurry(step))) && !applyChanges(docs, [{ target: id, field: `pace:${machine}`, to: 1.25 }]).results[0].refused)
        .map((machine) => ({ field: `pace:${machine.id}`, label: `Speed of the ${machine.name ?? machine.id}`, unit: '× as now', value: 1, min: PACE[0], max: PACE[1], step: 0.05, hint: '2 is twice as fast. Its movements go at that speed in the 3D too' })),
      { field: 'code', label: 'Its code, on the sign', unit: '', value: code },
      { field: 'powerKw', label: 'Power while it works', unit: 'kW', value: simulation.powerKw ?? null, min: 0, step: 0.1 },
    ];
    rows.push({ target: id, kind: 'station', code, name, fields });
  });
  let belts = [];
  try { belts = beltsOf(docs); } catch { /* a layout that doesn't work has no belts to offer */ }
  belts.forEach(({ after, before, fits, own }, index) => rows.push({
    target: `belt:${after.id}`, kind: 'belt', code: `${after.code} → ${before.code}`, name: 'Belt',
    fields: [{ field: 'capacity', label: 'Places on the belt', unit: 'units', value: Math.min(fits, own?.capacity ?? fits), min: 1, max: mostPlaces(docs, index, belts[index]), step: 1, hint: `${fits} fit on it today; more make it longer` }],
  }));
  rows.push({ target: 'line', kind: 'line', code: 'Line', name: lineSpec.meta.name, fields: Object.entries(LINE_FIELDS).map(([field, { name, unit, min, max, whole }]) => ({ field, label: name, unit: field in MONEY ? lineSpec.production?.currency ?? 'EUR' : unit, value: field === 'runSize' ? lineSpec.runSize : lineSpec.production?.[field] ?? null, min, max, step: whole ? 1 : 0.1 })) });
  return rows;
}

// ---- What a set of documents needs -----------------------------------------------------------------

const QUIET = /^\/(?:\$schema|format|formatVersion|assumptions|meta\/(?:status|revision|line|notes|units)|connections\/(?:upstream|downstream)|products\/\d+\/(?:arrives|leaves)\/description)(?:\/|$)/;
const NUMBERS = /^\/(?:simulation\/(?:breakdowns|scrapRate|powerKw|phases|details)|kpis|process\/(?:outcomes\/\d+\/share|details)|acceptance\/\d+\/(?:text|check\/(?:target|tolerance)))(?:\/|$)/;
const SCENE = /^\/(?:process\/steps\/\d+\/duration|meta\/(?:name|summary))$/;

/** Which label one difference inside a station's document has, or null when it means nothing. */
function stationLabel(change) {
  if (QUIET.test(change.path)) return null;
  if (NUMBERS.test(change.path)) return 'ready';
  return SCENE.test(change.path) && change.kind === 'changed' ? 'scene' : 'build';
}

function lineLabel({ path }) {
  if (/^\/(?:\$schema|format|formatVersion|assumptions|meta\/(?:status|revision|units))(?:\/|$)/.test(path)) return null;
  if (/^\/production(?:\/|$)/.test(path)) return 'ready';
  if (/^\/product\/(?!stages)/.test(path)) return 'no';
  if (path === '/belt/height') return 'build';
  return 'scene';
}

export const needsBuild = (one, two) => diffSpecs(one.meta.code === two.meta.code ? one : recode(one, new Map([[one.meta.code, two.meta.code]])), two).some((change) => !/^\/products\/\d+\/arrives\/stage$/.test(change.path) && stationLabel(change) === 'build');

/**
 * What it takes to go from one set of documents to the other: a line per difference with its label,
 * and which stations a builder must make. The product is shared by every station, so a change to its
 * shape is refused: that is another line.
 */
export function affects(before, after) {
  const items = [];
  // A new name is no other work: what is left after it is compared.
  const codes = renamedCodes(before.lineSpec, after.lineSpec);
  codes.forEach((to, from) => items.push({ id: after.lineSpec.stations.find(({ code }) => code === to).id, code: to, label: 'scene', text: `It was called ${from}: its sign, its panel and the texts that name it change` }));
  before = recode(before, codes);
  const build = new Set();
  const was = new Map(before.lineSpec.stations.map((station) => [station.id, station]));
  const now = new Map(after.lineSpec.stations.map((station) => [station.id, station]));
  const added = [...now.keys()].filter((id) => !was.has(id));
  const removed = [...was.keys()].filter((id) => !now.has(id));
  removed.forEach((id) => items.push({ id, code: was.get(id).code, label: 'scene', text: `${was.get(id).name} is taken out` }));
  added.forEach((id) => {
    build.add(id);
    items.push({ id, code: now.get(id).code, label: 'build', text: `New station: ${now.get(id).name}` });
  });
  const lineChanges = diffSpecs(before.lineSpec, after.lineSpec).filter((change) => !(/^\/stations\/\d+$/.test(change.path) && change.kind !== 'changed'));
  const lines = describeChanges(lineChanges, before.lineSpec, after.lineSpec);
  lineChanges.forEach((change, i) => {
    const label = lineLabel(change);
    if (!label || change.path.startsWith('/buffers')) return; // the belts: below
    // The stages of a station are the station's own work: said there, below.
    if (/^\/stations\/\d+\/(?:takes|gives)$/.test(change.path)) return;
    if (label === 'build') now.forEach((_, id) => build.add(id));
    // A stage that comes or goes with its station, in words.
    const stage = /^\/product\/stages\/\d+$/.test(change.path) && change.kind !== 'changed' ? (change.after ?? change.before)?.stage : null;
    items.push({ id: 'line', code: 'Line', label, text: stage ? `The product ${change.kind === 'added' ? 'gets the stage' : 'no longer has the stage'} "${stage}"` : lines[i], ...(label === 'no' ? { why: 'Every station is made for this product: another product is another line.' } : {}) });
  });
  items.push(...beltWords(before.lineSpec, after.lineSpec));
  now.forEach(({ code, takes, gives }, id) => {
    if (!was.has(id)) return;
    const old = was.get(id);
    const stages = before.lineSpec.product.stages.map(({ stage }) => stage);
    if (old.gives === gives && old.takes !== takes && !stages.includes(takes)) {
      // A new station before it gives the product a new stage. It looks like the stage before it
      // (extendProduct), so this station does what it always did.
      items.push({ id, code, label: 'scene', text: `It now takes "${takes}" from the new station; it works as before` });
    } else if (old.takes !== takes || old.gives !== gives) {
      build.add(id);
      items.push({ id, code, label: 'build', text: `It now takes "${takes}" and gives "${gives}" (it was "${old.takes}" and "${old.gives}")` });
    }
    const [one, two] = [before.stationSpecs[id], after.stationSpecs[id]];
    if (!one || !two) return;
    const changes = diffSpecs(one, two).map((change) => ({ change, label: stationLabel(change) })).filter(({ label }) => label);
    const words = describeChanges(changes.map(({ change }) => change), one, two);
    changes.forEach(({ change, label }, i) => {
      if (/^\/products\/\d+\/(?:arrives|leaves)\/stage$/.test(change.path)) return;
      if (label === 'build') build.add(id);
      items.push({ id, code, label, text: words[i] });
    });
  });
  return { label: heaviest(items.map((item) => item.label)), items, build: after.lineSpec.stations.map(({ id }) => id).filter((id) => build.has(id)), added, removed };
}

// ---- The same changes as numbers of params.json ------------------------------------------------------

/** The resource of a station's machines: the one its first phase holds. */
export const machineResource = (station) => station.phases[['intake', 'work', 'output'].find((phase) => station.phases[phase])].resource;

/** The belts whose own places or length changed, in words. */
function beltWords(before, after) {
  const own = (line) => new Map((line.buffers ?? []).map((buffer) => [buffer.after, buffer]));
  const [was, now] = [own(before), own(after)];
  const says = (buffer) => [buffer?.capacity !== undefined && `${buffer.capacity} place${buffer.capacity === 1 ? '' : 's'}`, buffer?.gap !== undefined && `${round(buffer.gap, 2)} m long`].filter(Boolean).join(', ') || 'as many places as fit on it';
  return after.stations.filter(({ id }) => JSON.stringify(was.get(id)) !== JSON.stringify(now.get(id))).map(({ id, code }) => ({ id: 'line', code: 'Line', label: 'scene', text: `The belt after ${code}: ${says(now.get(id))} (it was ${says(was.get(id))})` }));
}

/** The steps a change of pace moves, and the seconds it adds to each phase (less than 0: faster). */
export function stepsMoved(spec, { field, to }, { packs = 1 } = {}) {
  const [kind, which] = field.split(':');
  const steps = spec.process.steps.filter((step) => canHurry(step) && (kind === 'step' ? step.id === which : uses(step, which)));
  const longer = (step) => (kind === 'step' ? to - step.duration : step.duration / to - step.duration);
  const phases = {};
  // A station that packs gets its carton ready first and then waits for the units: the simulation has the
  // first as a time of its own and works the second out (packing(), params.mjs).
  const intake = spec.process.steps.filter((step) => step.phase === 'intake' && !step.standAloneOnly);
  const waits = packs > 1 ? intake.findIndex((step) => step.action === 'wait') : -1;
  const partOf = (step) => {
    const at = waits < 0 ? -1 : intake.indexOf(step);
    return at < 0 || at > waits ? step.phase : at < waits ? 'prepare' : null;
  };
  // As retime() counts them: only the steps every good unit goes through in a line.
  steps.filter((step) => partOf(step) && motion(spec, (other) => other === step) > 0).forEach((step) => { const part = partOf(step); phases[part] = round((phases[part] ?? 0) + longer(step)); });
  return { steps: steps.map((step) => step.id), phases, seconds: round(motion(spec, (step) => steps.includes(step))) };
}

const quarter = (hours) => Math.max(0.25, Math.round(hours * 4) / 4);
const minutesOf = (breaks) => (breaks ?? []).reduce((sum, item) => sum + item.minutes, 0);

/** The breaks of a shift with another length or other minutes of break: each keeps its place in the shift. */
function breaksFor(shift, { lengthHours = shift.lengthHours, breakMinutes = minutesOf(shift.breaks) }) {
  const total = minutesOf(shift.breaks);
  const breaks = total > 0
    ? shift.breaks.map((item) => ({ ...item, afterHours: lengthHours === shift.lengthHours ? item.afterHours : quarter((item.afterHours * lengthHours) / shift.lengthHours), minutes: round((item.minutes * breakMinutes) / total, 2) }))
    : [{ name: 'Break', afterHours: quarter(lengthHours / 2), minutes: breakMinutes }];
  const kept = breaks.filter((item) => item.minutes > 0);
  kept.forEach((item, i) => {
    const end = i + 1 < kept.length ? kept[i + 1].afterHours : lengthHours;
    if (item.afterHours * 60 + item.minutes > end * 60) throw new Error(`${breakMinutes} minutes of break don't fit in a shift of ${lengthHours} hours.`);
  });
  return kept;
}

/** The pointers of the changes, for a what-if. One that has none (add, remove) is refused. */
export function overridesOf(params, changes, stationSpecs = null) {
  const set = {};
  const shift = {};
  const moved = new Map(); // station index → { steps, phases }
  changes.forEach((change) => {
    const { target, field, to } = change;
    const refuse = () => { throw new Error(`"${field}" of ${target} can't be tried as a number of the simulation: make it a version of the line.`); };
    if (target === 'line') {
      if (field === 'lengthHours' || field === 'breakMinutes') { shift[field] = to; return; }
      const pointer = { targetPerShift: '/operations/target/perShift', runSize: '/runSize', ...Object.fromEntries(Object.keys(MONEY).map((key) => [key, `/economics/${key}`])) }[field];
      if (!pointer) refuse();
      set[pointer] = to;
      return;
    }
    const from = belt(target);
    if (from !== null) {
      const index = params.belts.findIndex((item) => item.from === from);
      if (index < 0 || field !== 'capacity') refuse();
      set[`/belts/${index}/capacity`] = to;
      return;
    }
    const index = params.stations.findIndex((station) => station.id === target);
    if (index < 0) refuse();
    const at = `/stations/${index}`;
    const station = params.stations[index];
    const [kind, which] = field.split(':');
    if (['scrapRate', 'powerKw'].includes(kind)) set[`${at}/${kind}`] = to;
    else if (['mtbf', 'mttr'].includes(kind) && station.breakdowns[which]) set[`${at}/breakdowns/${which}/${kind}`] = to;
    else if (kind === 'timing' && TIMINGS[to]) [set[`${at}/breakdowns/${which}/planned`], set[`${at}/breakdowns/${which}/inBreak`]] = TIMINGS[to];
    else if (kind === 'machines') {
      // Every resource of the station comes again with it; the ways to the copies are added in resolveChanges (what-if.mjs).
      const { capacity } = station.resources[machineResource(station)];
      Object.entries(station.resources).forEach(([id, resource]) => { set[`${at}/resources/${id}/capacity`] = Math.max(1, Math.round((resource.capacity * to) / capacity)); });
    }
    else if (kind === 'phase' && station.phases[which]) {
      if (which === 'intake' && station.packs > 1) throw new Error(`${station.code} spends its intake time waiting for the ${station.packs} units it packs: change its work time instead, or one of its machines.`);
      const p = station.phases[which];
      // Its shortest and longest move with it, as retime() writes them in the document; by share where that leaves nothing.
      const moved = p.min + to - p.typical > 0 ? (value) => value + to - p.typical : (value) => (value * to) / p.typical;
      ['min', 'typical', 'max'].forEach((key) => { set[`${at}/phases/${which}/${key}`] = round(moved(p[key])); });
    } else if (['pace', 'step'].includes(kind) && stationSpecs?.[target]) {
      const { steps, phases } = stepsMoved(stationSpecs[target], change, station);
      if (!steps.length) refuse();
      const sofar = moved.get(index) ?? { steps: new Set(), phases: {} };
      if (steps.some((id) => sofar.steps.has(id))) throw new Error(`Two of these changes speed up the same steps of ${station.code}: choose one of them.`);
      steps.forEach((id) => sofar.steps.add(id));
      Object.entries(phases).forEach(([phase, more]) => { sofar.phases[phase] = (sofar.phases[phase] ?? 0) + more; });
      moved.set(index, sofar);
    } else refuse();
  });
  // A machine's own pace moves its seconds of a phase and leaves the rest of the phase alone.
  moved.forEach(({ phases }, index) => Object.entries(phases).forEach(([phase, more]) => {
    const station = params.stations[index];
    if (phase === 'prepare') { set[`/stations/${index}/prepareSeconds`] = round(station.prepareSeconds + more); return; }
    const p = station.phases[phase];
    if (!p || near(more, 0)) return;
    const at = `/stations/${index}/phases/${phase}`;
    if (`${at}/typical` in set) throw new Error(`${station.code}'s ${phase} time is set, and one of its machines is sped up as well: choose one of them.`);
    if (!(p.min + more > 0)) throw new Error(`${station.code}'s ${phase} time is set to ${p.typical} s, which is less than this would save.`);
    ['min', 'typical', 'max'].forEach((key) => { set[`${at}/${key}`] = round(p[key] + more); });
  }));
  if (Object.keys(shift).length) {
    const now = params.operations.shift;
    if (shift.lengthHours !== undefined) set['/operations/shift/lengthHours'] = shift.lengthHours;
    const breaks = breaksFor(now, shift);
    if (JSON.stringify(breaks) !== JSON.stringify(now.breaks ?? [])) set['/operations/shift/breaks'] = breaks;
  }
  return set;
}

/** A what-if's numbers as changes. `left`: the pointers no change stands for. */
export function changesFromSet(params, set, source = 'whatif') {
  const changes = [];
  const left = [];
  const lineKeys = { '/operations/target/perShift': 'targetPerShift', '/runSize': 'runSize', '/operations/shift/lengthHours': 'lengthHours', ...Object.fromEntries(Object.keys(MONEY).map((key) => [`/economics/${key}`, key])) };
  Object.entries(set).forEach(([pointer, to]) => {
    if (lineKeys[pointer]) { changes.push({ target: 'line', field: lineKeys[pointer], to, source }); return; }
    if (pointer === '/operations/shift/breaks') {
      // Breaks that only moved along with the shift's length are no change of their own.
      if (minutesOf(to) !== minutesOf(params.operations.shift.breaks)) changes.push({ target: 'line', field: 'breakMinutes', to: minutesOf(to), source });
      return;
    }
    const [, list, index, part, which, last] = pointer.split('/');
    const item = params[list]?.[index];
    // A belt that only got longer because a station beside it needs more room.
    if (list === 'belts' && part === undefined) return;
    // The ride over a longer belt comes along with its places.
    if (list === 'belts' && part === 'travelSeconds' && `/belts/${index}/capacity` in set) return;
    if (list === 'belts' && part === 'capacity' && item) { changes.push({ target: `belt:${item.from}`, field: 'capacity', to, source }); return; }
    if (list !== 'stations' || !item) { left.push(pointer); return; }
    const add = (field, value = to) => changes.push({ target: item.id, field, to: value, source });
    if (part === 'scrapRate' || part === 'powerKw') add(part);
    else if (part === 'resources' && last === 'capacity') {
      // A station's resources grow together: one of them says how many machines it has.
      const lead = machineResource(item);
      if (which === lead || !(`/stations/${index}/resources/${lead}/capacity` in set)) add('machines');
    } else if (part === 'lanes') return; // they come with the machines
    else if (part === 'breakdowns' && ['mtbf', 'mttr'].includes(last)) add(`${last}:${which}`);
    else if (part === 'breakdowns' && last === 'planned') add(`timing:${which}`, !to ? 'unplanned' : set[`/stations/${index}/breakdowns/${which}/inBreak`] ? 'break' : 'due');
    else if (part === 'phases' && last === 'typical') add(`phase:${which}`);
    else if (!(part === 'phases' && ['min', 'max'].includes(last)) && !(part === 'breakdowns' && last === 'inBreak')) left.push(pointer);
  });
  return { changes, left };
}
