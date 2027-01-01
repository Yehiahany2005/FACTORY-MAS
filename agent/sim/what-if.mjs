/*
 * What-ifs: one or more changes to a line (changes.mjs), tried in the simulation before the line is changed. Plain code.
 *
 *   whatIfOptions(params, docs)          the form's rows: every station, every belt and the shift, each
 *                                        with the fields that can change and today's values; a machine's
 *                                        speed also has its `seconds` a unit, those `inWork`, and its `steps`
 *   resolveChanges({ params, docs }, changes)
 *       → { problem } or { set, name, changes, label, why }
 *         set      { '/json/pointer': value }, as the runner takes it
 *         changes  each { target, field, to, source, from or base (what makes a later one stale), was,
 *                  text, label, why, length ({ from, to } in metres, of a belt that must grow) }: with these
 *                  a what-if can become a version of the line
 *         label    what the line would need for all of them: 'ready', 'scene', or 'sim' when the
 *                  documents or the 3D can't have one of them (`why` says which, and why not)
 *   scenarioProblem(params, set)         what is wrong with a set of pointers, or null
 *
 * The values are the simulation's (params, with the user's settings); what the line itself could
 * have is asked of its documents (docs = { lineSpec, stationSpecs }, or null when they are gone: then
 * a machine's pace can't be tried and no label is given).
 */
import { machinesAt } from '../../src/spec/rates.js';
import { groupOf, lineData } from '../line-builder/line-files.mjs';
import { applyChanges, canReject, changeOptions, gateFits, leastBetween, longestStop, heaviest, machineResource, mostMachines, overridesOf, phaseRange, stepsMoved } from './changes.mjs';
import { LANES, applyOverrides } from './params.mjs';

export const MAX_CHANGES = 12;
const round = (value, digits = 4) => Number(Number(value).toFixed(digits));
const TIMING_WORDS = { unplanned: 'whenever it happens', due: 'planned, when it is due', break: 'planned, in every break' };
const timingOf = (stop) => (!stop.planned ? 'unplanned' : stop.inBreak ? 'break' : 'due');
const breakMinutes = (params) => (params.operations?.shift?.breaks ?? []).reduce((sum, item) => sum + item.minutes, 0);
/** The phase whose resource is the station's machine (the work phase, else the first). */
const workPhase = (station) => (station.phases.work ? 'work' : Object.keys(station.phases)[0]);
const LINE = {
  lengthHours: { label: 'Shift length', unit: 'h', min: 1, max: 12, step: 0.5, value: (params) => params.operations.shift.lengthHours },
  breakMinutes: { label: 'Break', unit: 'min', min: 0, max: 120, step: 5, value: breakMinutes },
  targetPerShift: { label: 'Target per shift', unit: 'units', value: (params) => params.operations.target?.perShift ?? null },
  marginPerUnit: { label: 'Margin per good unit', unit: '', value: (params) => params.economics.marginPerUnit },
  scrapCostPerUnit: { label: 'Cost of a scrapped unit', unit: '', value: (params) => params.economics.scrapCostPerUnit },
  runningCostPerHour: { label: 'Running cost per hour', unit: '', value: (params) => params.economics.runningCostPerHour ?? 0 },
  downtimeCostPerHour: { label: 'Extra cost of an hour down', unit: '', value: (params) => params.economics.downtimeCostPerHour },
};

const machinesOf = (station) => station.resources[machineResource(station)]?.capacity ?? 1;
/** How many machines: one by one, or in the steps of a station that is built with several. */
function machinesField(station, spec, docs) {
  const own = spec ? machinesAt(spec) : 1;
  const most = spec ? roomFor(docs, station.id, own) : mostMachines(own);
  return { field: 'machines', label: 'Machines', unit: '', value: machinesOf(station), step: own, min: own, max: Math.max(most, machinesOf(station)), ...(most < mostMachines(own) ? { hint: `The floor the line may use has no room for more than ${most}` } : own > 1 ? { hint: `${station.code} is built with ${own} machines: a copy of it adds ${own} more` } : {}) };
}

/** The most machines this station can have before the line no longer fits its floor or itself. */
function roomFor(docs, id, own) {
  const fits = (copies) => { const [result] = applyChanges(docs, [{ target: id, field: 'machines', to: copies * own }]).results; return !result.refused || result.same; };
  let copies = 1;
  while ((copies + 1) * own <= mostMachines(own) && fits(copies + 1)) copies += 1;
  return copies * own;
}

export function whatIfOptions(params, docs = null) {
  const offered = docs ? changeOptions(docs) : [];
  const speeds = new Map(docs ? offered.filter((row) => row.kind === 'station').map((row) => [row.target, row.fields.filter((field) => field.field.startsWith('pace:'))]) : []);
  const stations = params.stations.map((station, index) => {
    const phase = workPhase(station);
    const spec = docs?.stationSpecs[station.id];
    const range = spec ? phaseRange(spec, phase) : { min: 0.1, max: 3600 };
    // A machine's own seconds a unit, those of them in the work time, and its steps: two machines on the same steps are one control.
    const timed = (row) => { const { steps, seconds, phases } = stepsMoved(docs.stationSpecs[station.id], { field: row.field, to: 2 }); return { ...row, seconds, inWork: round(-2 * (phases[phase] ?? 0)), steps }; };
    return {
      target: station.id, kind: 'station', index, code: station.code, name: station.name,
      fields: [
        machinesField(station, spec, docs),
        // Only as fast and as slow as its machines can really go; a phase that is all belt ride has no time to choose.
        ...(range ? [{ field: `phase:${phase}`, label: `${phase[0].toUpperCase()}${phase.slice(1)} time`, unit: 's', value: station.phases[phase]?.typical ?? 0, step: 0.1, min: range.min, max: range.max }] : []),
        ...(speeds.get(station.id) ?? []).map(timed),
        // Not where the line has no way, and no room, to take a bad unit out.
        ...(!spec || canReject(docs.lineSpec.stations.find(({ id }) => id === station.id), spec) || gateFits(docs.lineSpec, station.id) ? [{ field: 'scrapRate', label: 'Scrap rate', unit: '%', scale: 100, value: station.scrapRate, step: 0.1, min: 0, max: 0.5 }] : []),
        ...station.breakdowns.flatMap((stop, b) => [
          { field: `mtbf:${b}`, label: `${stop.name}: MTBF`, unit: 's', value: stop.mtbf, step: 10, min: leastBetween(stop), hint: 'The working time between two of these stops' },
          { field: `mttr:${b}`, label: `${stop.name}: MTTR`, unit: 's', value: stop.mttr, step: 1, min: 1, max: longestStop(stop), hint: 'How long one takes' },
          { field: `timing:${b}`, label: `${stop.name}: when`, unit: '', choices: Object.entries(TIMING_WORDS), value: timingOf(stop) },
        ]),
        ...(station.powerKw == null ? [] : [{ field: 'powerKw', label: 'Power while it works', unit: 'kW', value: station.powerKw, step: 0.1, min: 0 }]),
      ],
    };
  });
  const code = (id) => params.stations.find((station) => station.id === id)?.code ?? id;
  const belts = params.belts.map((belt) => ({
    target: `belt:${belt.from}`, kind: 'belt', code: `${code(belt.from)} → ${code(belt.to)}`, name: 'The belt between them',
    fields: [{ field: 'capacity', label: 'Places on the belt', unit: 'units', value: belt.capacity, step: 1, min: 1, max: Math.max(belt.capacity, offered.find(({ target }) => target === `belt:${belt.from}`)?.fields[0].max ?? 200), hint: 'More than fit on it today make the belt longer' }],
  }));
  const shift = {
    target: 'line', kind: 'line', code: 'Shift', name: 'The shift',
    fields: ['lengthHours', 'breakMinutes'].map((field) => { const { value, ...about } = LINE[field]; return { field, ...about, value: value(params) }; }),
  };
  return [...stations, ...belts, shift];
}

/** What is wrong with one change to params, or null. */
function badPointer(params, pointer, value) {
  // The only thing a station may get that it didn't have: the lanes to its copies.
  const lanes = LANES.test(pointer) ? params.stations?.[pointer.split('/')[2]] : null;
  if (lanes) return value === null || Array.isArray(value) ? null : `${pointer} needs a list`;
  const before = pointer.slice(1).split('/').map((key) => key.replace(/~1/g, '/').replace(/~0/g, '~')).reduce((node, key) => (node == null ? undefined : node[key]), params);
  if (before === undefined) return `${pointer} names nothing in params.json`;
  if (typeof before === 'number' && (typeof value !== 'number' || !Number.isFinite(value))) return `${pointer} needs a number`;
  if (before !== null && (typeof before !== typeof value || Array.isArray(before) !== Array.isArray(value))) return `${pointer} needs a ${Array.isArray(before) ? 'list' : typeof before}`;
  if (/\/capacity$/.test(pointer) && !(Number.isInteger(value) && value >= 1)) return `${pointer}: a capacity is a whole number of at least 1`;
  if (/\/scrapRate$/.test(pointer) && !(value >= 0 && value < 1)) return `${pointer}: a scrap rate is between 0 and 1`;
  if (/\/(mtbf|mttr|min|typical|max|travelSeconds)$/.test(pointer) && !(value > 0)) return `${pointer} must be more than 0`;
  return null;
}

export function scenarioProblem(params, set) {
  const bad = Object.entries(set).map(([pointer, value]) => (pointer.startsWith('/') ? badPointer(params, pointer, value) : `${pointer} is not a JSON pointer`)).filter(Boolean);
  if (bad.length) return bad.join('; ');
  try {
    applyOverrides(params, set).stations.forEach((station) => Object.entries(station.phases).forEach(([phase, p]) => {
      if (!(p.min <= p.typical && p.typical <= p.max)) throw new Error(`${station.code} ${phase}: min ${p.min} ≤ typical ${p.typical} ≤ max ${p.max} no longer holds; set all three`);
    }));
  } catch (error) {
    return error.message;
  }
  return null;
}

/** One change in words, with the simulation's own number before it: { was, text }. Throws what it can't name. */
function wordsOf(params, docs, change) {
  const { target, field, to } = change;
  const arrow = (name, was, unit = '', scale = 1) => ({ was, text: `${name} ${was == null ? 'not set' : `${round(was * scale)}${unit}`} → ${round(to * scale)}${unit}` });
  const unknown = () => { throw new Error(`"${field}" of "${target}" is not something a what-if can change.`); };
  if (target === 'line') {
    const about = LINE[field] ?? unknown();
    return arrow(about.label, about.value(params), about.unit ? ` ${about.unit}` : ` ${params.economics.currency}`);
  }
  if (String(target).startsWith('belt:')) {
    const belt = params.belts.find((item) => item.from === target.slice(5));
    if (!belt) throw new Error('The line has no such belt.');
    if (field !== 'capacity') unknown();
    const code = (id) => params.stations.find((station) => station.id === id)?.code ?? id;
    return { was: belt.capacity, text: `Belt ${code(belt.from)} → ${code(belt.to)}: ${belt.capacity} → ${to} place${to === 1 ? '' : 's'}` };
  }
  const station = params.stations.find((item) => item.id === target);
  if (!station) throw new Error('Choose a station of this line.');
  const [kind, which] = String(field).split(':');
  const { code } = station;
  const stop = station.breakdowns[which];
  switch (kind) {
    case 'machines': return arrow(`${code} machines`, machinesOf(station));
    case 'scrapRate': return arrow(`${code} scrap rate`, station.scrapRate, ' %', 100);
    case 'powerKw': return arrow(`${code} power`, station.powerKw ?? null, ' kW');
    case 'mtbf':
    case 'mttr': return stop ? arrow(`${code} ${stop.name}: ${kind.toUpperCase()}`, stop[kind], ' s') : unknown();
    case 'timing': return stop && TIMING_WORDS[to] ? { was: timingOf(stop), text: `${code} ${stop.name}: ${TIMING_WORDS[timingOf(stop)]} → ${TIMING_WORDS[to]}` } : unknown();
    case 'phase': return station.phases[which] ? arrow(`${code} ${which} time`, station.phases[which].typical, ' s') : unknown();
    case 'pace':
    case 'step': {
      const spec = docs?.stationSpecs[target];
      if (!spec) throw new Error(`${code}'s document is missing, so the time its machines take is not known.`);
      const { steps, seconds } = stepsMoved(spec, change);
      if (kind === 'step') {
        const step = spec.process.steps.find((item) => item.id === which) ?? unknown();
        return arrow(`${code} ${step.name}:`, step.duration, ' s');
      }
      const machine = spec.equipment.find((item) => item.id === which);
      if (!machine) throw new Error(`${code} has no such machine.`);
      if (!steps.length) throw new Error(`${code}'s ${machine.name ?? which} has no step whose time it decides.`);
      return { was: 1, base: seconds, text: `${code} ${machine.name ?? which}: ${to} times as fast (${round(seconds, 2)} → ${round(seconds / to, 2)} s a unit)` };
    }
    case 'add':
    case 'remove': throw new Error('Adding a station or taking one out is a change to the line: do it in Line Edits.');
    default: return unknown();
  }
}

/**
 * What a station standing there several times brings with it: the lanes to its copies and back, on which units
 * take time too; and a belt that gets longer because a station or a reject gate needs more room.
 */
function groupNumbers(params, before, after, set) {
  const out = {};
  params.stations.forEach((_, i) => {
    // What the changes do to them, so a change of something else leaves them as they are.
    const [was, now] = [before, after].map((docs) => JSON.stringify(groupOf(docs.lineSpec, docs.stationSpecs, i)?.lanes ?? null));
    if (was !== now) out[`/stations/${i}/lanes`] = JSON.parse(now);
  });
  const gates = (docs) => docs.lineSpec.stations.map(({ gate }) => Boolean(gate)).join();
  if (!Object.keys(out).length && gates(before) === gates(after)) return out;
  const [was, now] = [before, after].map((docs) => lineData(docs.lineSpec, docs.stationSpecs).belts);
  const { speed } = after.lineSpec.belt;
  now.forEach((belt, i) => {
    if (belt.length === was[i].length) return;
    const mine = params.belts[i];
    const asked = set[`/belts/${i}/capacity`];
    out[`/belts/${i}`] = { ...mine, length: belt.length, capacity: asked ?? (mine.capacity === was[i].capacity ? belt.capacity : mine.capacity), travelSeconds: belt.rideSeconds ?? round(belt.length / speed) };
  });
  return out;
}

export function resolveChanges({ params, docs = null }, changes, { max = MAX_CHANGES } = {}) {
  if (!Array.isArray(changes) || !changes.length) return { problem: 'Say what to change.' };
  if (changes.length > max) return { problem: `At most ${max} changes in one what-if.` };
  try {
    const seen = new Set();
    const made = changes.map(({ target, field, to, source = 'whatif' }) => {
      if (seen.has(`${target} ${field}`)) throw new Error('One of these numbers is changed twice: choose one value.');
      seen.add(`${target} ${field}`);
      if (typeof to !== 'string' && !(typeof to === 'number' && Number.isFinite(to))) throw new Error('The new value is a number.');
      const { was, text, base } = wordsOf(params, docs, { target, field, to });
      if (typeof to !== (was === null ? 'number' : typeof was)) throw new Error('The new value is a number.');
      if (was === to) throw new Error(`That changes nothing: ${text.replace(/ → .*$/, '')} is what it is already.`);
      const [kind] = field.split(':');
      if (kind === 'machines' && !(Number.isInteger(to) && to >= 1 && to <= (docs ? 12 : 6))) throw new Error('Machines at a station: a whole number from 1 to 6.');
      return { target, field, to, source, ...(kind === 'step' ? { from: was } : {}), ...(base === undefined ? {} : { base }), was, text };
    });
    // First as numbers of the simulation: two changes of the same steps are refused here, in words.
    const set = overridesOf(params, made, docs?.stationSpecs);
    // What the line itself could have, in its documents and its 3D.
    const applied = docs ? applyChanges(docs, made) : null;
    const results = applied?.results ?? null;
    const labelled = made.map((change, i) => {
      if (!results) return { ...change, label: null, why: null };
      const { refused, same, simulate, label, why, length } = results[i];
      if (!refused && length) {
        // A longer belt also takes longer to ride.
        const at = params.belts.findIndex((belt) => `belt:${belt.from}` === change.target);
        set[`/belts/${at}/travelSeconds`] = round((params.belts[at].travelSeconds * length.to) / length.from);
      }
      if (!refused) return { ...change, label, why, ...(length ? { length } : {}) };
      if (same) return { ...change, label: 'ready', why: 'The documents say so already.' };
      if (!simulate) throw new Error(why);
      // Line Edits sends you here with it; here it is being tried already.
      return { ...change, label: 'sim', why: why.replace(' Try it as a what-if: the simulation can.', '') };
    });
    // The ways to the copies of a station and back, as the line would have them: units take time on them too.
    if (applied) Object.assign(set, groupNumbers(params, docs, applied.docs, set));
    const problem = scenarioProblem(params, set);
    if (problem) return { problem };
    const texts = labelled.map((change) => change.text);
    return {
      set, changes: labelled, name: texts.length > 3 ? `${texts.slice(0, 2).join(' + ')} + ${texts.length - 2} more` : texts.join(' + '),
      label: results ? heaviest(labelled.map((change) => change.label)) : null,
      why: labelled.filter((change) => change.label === 'sim').map((change) => change.why).join(' ') || null,
    };
  } catch (error) {
    return { problem: error.message };
  }
}
