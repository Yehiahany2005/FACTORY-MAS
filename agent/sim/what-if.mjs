/*
 * What-ifs: one or more changes to a line (changes.mjs), tried in the simulation only. Plain code.
 *
 *   whatIfOptions(params, docs)          the form's rows: every station, every belt and the shift, each
 *                                        with the fields that can change and today's values
 *   resolveChanges({ params, docs }, changes)
 *       → { problem } or { set, name, changes, label, why }
 *         set      { '/json/pointer': value }, as the runner takes it
 *         changes  each { target, field, to, source, from or base (what makes a later one stale), was,
 *                  text, label, why }: with these a what-if can become a version of the line
 *         label    what the line would need for all of them: 'ready', 'scene', or 'sim' when the
 *                  documents or the 3D can't have one of them (`why` says which, and why not)
 *   scenarioProblem(params, set)         what is wrong with a set of pointers, or null
 *
 * The values are the simulation's (params, with the user's settings); what the line itself could
 * have is asked of its documents (docs = { lineSpec, stationSpecs }, or null when they are gone: then
 * a machine's pace can't be tried and no label is given).
 */
import { applyChanges, changeOptions, heaviest, overridesOf, stepsMoved } from './changes.mjs';
import { applyOverrides } from './params.mjs';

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

export function whatIfOptions(params, docs = null) {
  const speeds = new Map(docs ? changeOptions(docs).filter((row) => row.kind === 'station').map((row) => [row.target, row.fields.filter((field) => field.field.startsWith('pace:'))]) : []);
  const stations = params.stations.map((station, index) => {
    const phase = workPhase(station);
    return {
      target: station.id, kind: 'station', index, code: station.code, name: station.name,
      fields: [
        { field: 'machines', label: 'Machines', unit: '', value: station.resources[station.phases[phase]?.resource]?.capacity ?? 1, step: 1, min: 1, max: 6 },
        { field: `phase:${phase}`, label: `${phase[0].toUpperCase()}${phase.slice(1)} time`, unit: 's', value: station.phases[phase]?.typical ?? 0, step: 0.1, min: 0.1, max: 3600 },
        ...(speeds.get(station.id) ?? []),
        { field: 'scrapRate', label: 'Scrap rate', unit: '%', scale: 100, value: station.scrapRate, step: 0.1, min: 0, max: 0.5 },
        ...station.breakdowns.flatMap((stop, b) => [
          { field: `mtbf:${b}`, label: `${stop.name}: MTBF`, unit: 's', value: stop.mtbf, step: 10, min: 1, hint: 'The working time between two of these stops' },
          { field: `mttr:${b}`, label: `${stop.name}: MTTR`, unit: 's', value: stop.mttr, step: 1, min: 1, hint: 'How long one takes' },
          { field: `timing:${b}`, label: `${stop.name}: when`, unit: '', choices: Object.entries(TIMING_WORDS), value: timingOf(stop) },
        ]),
        ...(station.powerKw == null ? [] : [{ field: 'powerKw', label: 'Power while it works', unit: 'kW', value: station.powerKw, step: 0.1, min: 0 }]),
      ],
    };
  });
  const code = (id) => params.stations.find((station) => station.id === id)?.code ?? id;
  const belts = params.belts.map((belt) => ({
    target: `belt:${belt.from}`, kind: 'belt', code: `${code(belt.from)} → ${code(belt.to)}`, name: 'The belt between them',
    fields: [{ field: 'capacity', label: 'Places on the belt', unit: 'units', value: belt.capacity, step: 1, min: 1, max: 200, hint: 'More than fit on it today make the belt longer' }],
  }));
  const shift = {
    target: 'line', kind: 'line', code: 'Shift', name: 'The shift',
    fields: ['lengthHours', 'breakMinutes'].map((field) => { const { value, ...about } = LINE[field]; return { field, ...about, value: value(params) }; }),
  };
  return [...stations, ...belts, shift];
}

/** What is wrong with one change to params, or null. */
function badPointer(params, pointer, value) {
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
    case 'machines': return arrow(`${code} machines`, station.resources[station.phases[workPhase(station)].resource].capacity);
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
      if (kind === 'machines' && !(Number.isInteger(to) && to >= 1 && to <= 6)) throw new Error('Machines at a station: a whole number from 1 to 6.');
      return { target, field, to, source, ...(kind === 'step' ? { from: was } : {}), ...(base === undefined ? {} : { base }), was, text };
    });
    // First as numbers of the simulation: two changes of the same steps are refused here, in words.
    const set = overridesOf(params, made, docs?.stationSpecs);
    // What the line itself could have, in its documents and its 3D.
    const results = docs ? applyChanges(docs, made).results : null;
    const labelled = made.map((change, i) => {
      if (!results) return { ...change, label: null, why: null };
      const { refused, same, simulate, label, why } = results[i];
      if (!refused) return { ...change, label, why };
      if (same) return { ...change, label: 'ready', why: 'The documents say so already.' };
      if (!simulate) throw new Error(why);
      // Line Edits sends you here with it; here it is being tried already.
      return { ...change, label: 'sim', why: why.replace(' Try it as a what-if: the simulation can.', '') };
    });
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
