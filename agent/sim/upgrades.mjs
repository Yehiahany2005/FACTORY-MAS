/*
 * The upgrade catalogue: what could be bought for this line, only where the equipment for it exists.
 * Plain code. An upgrade is a set of changes (changes.mjs) with a price, so it runs as a what-if and
 * can become a version like any other change.
 *
 *   robot     a faster robot          the steps of that robot only
 *   camera    a faster camera (or     the checking steps only: what follows from the result, such as
 *             tester)                 deciding or a light, takes as long as before
 *   machine   one more machine        the whole station again beside it (all the machines it is built with)
 *   buffer    a bigger buffer         places on one belt
 *   reliable  a more reliable part    MTBF of one stop
 *   repair    quicker repairs         MTTR of one stop
 *   tooling   better tooling          the scrap rate
 *
 *   upgradeCatalogue({ params, docs, values })  → [{ id, kind, target, code, name, equipment, amount,
 *       amountAbout, price, powerKw, source, assumed, edited, changes, text, label, why, problem,
 *       lever }]   lever: the one number of the line it moves, { field, to }; of a robot or a camera also
 *       { name, seconds, inWork, steps }, and of a camera its `parts` [{ field, seconds }], one for each check
 *       values: what the user set, { id: { amount, price, powerKw, equipment, source } }
 *   whyMissing(params, catalogue, id)    why an upgrade asked for isn't in it
 *   checkUpgrade(entry, input)           the edit form, checked → { value, problems }
 *   scenarioOf({ params, docs, upgrades }, { changes, upgrades: [ids], set })  a what-if from changes,
 *       upgrades or both → { problem } or { name, set, changes, upgrades, price, label, why }
 *
 * No price here has a source: each is a round number to start from, marked `assumed` until the user
 * writes where theirs comes from. The power is what the upgrade adds to its station while that works;
 * nobody knows it at first, so it is left out (null), never guessed.
 */
import { asked, changesFromSet, machineResource, stepsMoved } from './changes.mjs';
import { joinAfter } from '../../src/spec/lineJoins.js';
import { DEFAULT_RATES } from './params.mjs';
import { resolveChanges, scenarioProblem } from './what-if.mjs';

const ROBOTS = { scara: 'SCARA robot', sixAxisArm: 'Six-axis arm', cartesianGantry: 'Gantry robot' };
/** A step that looks at the product, not one that acts on what was seen. */
const CHECKS = /check|inspect|scan|measur|photo|camera|test/i;
const FOLLOWS = /decid|result|light|sort/i;

const times = (what) => ({ label: what, unit: '×', scale: 1, min: 1.05, max: 4, step: 0.05 });
const KINDS = {
  robot: { amount: 1.25, about: times('Times as fast'), price: 15000 },
  camera: { amount: 2, about: times('Times as fast'), price: 5000 },
  machine: { amount: null, about: null, price: DEFAULT_RATES.machinePrice },
  buffer: { amount: null, about: { label: 'Places added', unit: 'places', scale: 1, min: 1, max: 100, step: 1, whole: true }, price: 2000 },
  reliable: { amount: 2, about: { ...times('Times as long between stops'), max: 20 }, price: 3000 },
  repair: { amount: 2, about: { ...times('Times as quick to repair'), max: 20 }, price: 1500 },
  tooling: { amount: 0.5, about: { label: 'Less scrap', unit: '%', scale: 100, min: 0.05, max: 1, step: 5 }, price: 4000 },
};
const round = (value, digits = 4) => Number(Number(value).toFixed(digits));
const slug = (code) => code.toLowerCase().replace(/[^a-z0-9]+/g, '');

/** What a machine's steps take, from what half their time would save: a unit's `seconds`, those `inWork`, and the `steps`. */
function timeOf(spec, station, ...halved) {
  const work = station.phases.work ? 'work' : Object.keys(station.phases)[0];
  const sum = (of) => round(halved.reduce((total, moved) => total + of(moved), 0));
  return { seconds: sum((moved) => moved.seconds), inWork: sum((moved) => -2 * (moved.phases[work] ?? 0)), steps: halved.flatMap((moved) => moved.steps) };
}

/** Every upgrade this line has the equipment for: { id, kind, target, code, name, equipment, make(amount) → changes }. */
function candidates(params, docs) {
  const out = [];
  params.stations.forEach((station) => {
    const { id: target, code } = station;
    const tag = slug(code);
    const spec = docs?.stationSpecs[target];
    // Several of one kind at a station get a number after the first.
    const many = (stem, list, make) => list.forEach((item, i) => out.push({ target, code, id: `${stem}-${tag}${i ? `-${i + 1}` : ''}`, ...make(item) }));
    if (spec) {
      // Robots that work every step together are one upgrade: only one of them faster would gain nothing.
      const robots = [];
      spec.equipment.filter((item) => ROBOTS[item.kind]).forEach((item) => {
        const steps = stepsMoved(spec, { field: `pace:${item.id}`, to: 2 }).steps.join();
        const same = robots.find((group) => group.steps === steps);
        if (same) same.items.push(item);
        else if (steps) robots.push({ steps, items: [item] });
      });
      many('robot', robots, ({ items }) => ({
        kind: 'robot', name: `Faster ${items.map((item) => item.name ?? item.id).join(' and ')} at ${code}`, equipment: ROBOTS[items[0].kind],
        lever: { name: items.map((item) => item.name ?? item.id).join(' and '), ...timeOf(spec, station, stepsMoved(spec, { field: `pace:${items[0].id}`, to: 2 })) },
        make: (amount) => [{ target, field: `pace:${items[0].id}`, to: amount }],
      }));
      const cameras = new Map();
      spec.process.steps.filter((step) => step.action === 'inspect' && step.duration > 0 && CHECKS.test(step.name) && !FOLLOWS.test(step.name)).forEach((step) => {
        const lead = step.equipment?.[0] ?? step.robot;
        if (lead) cameras.set(lead, [...(cameras.get(lead) ?? []), step]);
      });
      many('camera', [...cameras], ([lead, steps]) => {
        const name = spec.equipment.find((item) => item.id === lead)?.name ?? lead;
        return {
          kind: 'camera', name: `Faster ${name} at ${code}`, equipment: /camera|vision|scan/i.test(`${lead} ${name}`) ? 'Inspection camera' : 'Test equipment',
          lever: { field: `check:${lead}`, name, ...timeOf(spec, station, ...steps.map((step) => stepsMoved(spec, { field: `step:${step.id}`, to: step.duration / 2 }))), parts: steps.map((step) => ({ field: `step:${step.id}`, seconds: step.duration })) },
          make: (amount) => steps.map((step) => ({ target, field: `step:${step.id}`, to: round(step.duration / amount) })),
        };
      });
    }
    const machines = station.resources[machineResource(station)].capacity;
    const copies = station.lanes?.length ?? 1;
    out.push({ target, code, id: `${machines === 1 ? 'second' : 'extra'}-${tag}`, kind: 'machine', name: `${machines === 1 ? 'Second' : 'Extra'} ${station.label} machine`, equipment: 'The same machine again', make: () => [{ target, field: 'machines', to: machines + machines / copies }] });
    const stops = station.breakdowns.map((stop, b) => ({ stop, b }));
    // A stop the crew plans (cleaning, a bit change) comes when it is due: only its length can be bought down.
    many('reliable', stops.filter(({ stop }) => !stop.planned), ({ stop, b }) => ({ kind: 'reliable', name: `More reliable parts at ${code} (${stop.name})`, equipment: 'Better parts', make: (amount) => [{ target, field: `mtbf:${b}`, to: round(stop.mtbf * amount, 1) }] }));
    many('repair', stops, ({ stop, b }) => ({ kind: 'repair', name: `Quicker repair at ${code} (${stop.name})`, equipment: 'Spare parts and tools at the station', make: (amount) => [{ target, field: `mttr:${b}`, to: Math.max(1, round(stop.mttr / amount, 1)) }] }));
    if (station.scrapRate > 0) out.push({ target, code, id: `tooling-${tag}`, kind: 'tooling', name: `Better tooling at ${code}`, equipment: 'Tooling', make: (amount) => [{ target, field: 'scrapRate', to: round(station.scrapRate * (1 - amount), 6) }] });
  });
  params.belts.forEach((belt) => {
    // Where a shuttle or nothing stands between two stations, there is no belt to make bigger.
    if (docs && ['direct', 'carried'].includes(joinAfter(docs.lineSpec, belt.from)?.kind)) return;
    const code = (id) => params.stations.find((station) => station.id === id)?.code ?? id;
    const [one, two] = [code(belt.from), code(belt.to)];
    out.push({ target: `belt:${belt.from}`, code: `${one} → ${two}`, id: `buffer-${slug(one)}-${slug(two)}`, kind: 'buffer', name: `Bigger buffer between ${one} and ${two}`, equipment: 'Belt conveyor', start: Math.max(1, Math.ceil(belt.capacity * 0.25)), make: (amount) => [{ target: `belt:${belt.from}`, field: 'capacity', to: belt.capacity + amount }] });
  });
  return out;
}

export function upgradeCatalogue({ params, docs = null, values = {} }) {
  const listed = (params.economics?.investments ?? []);
  return candidates(params, docs).map(({ make, start, lever, ...entry }) => {
    const about = KINDS[entry.kind];
    const set = values?.[entry.id] ?? {};
    const amount = set.amount ?? start ?? about.amount;
    const investment = listed.find((item) => item.id === entry.id);
    const powerKw = set.powerKw ?? null;
    const changes = make(amount).map((change) => ({ ...change, source: 'upgrade' }));
    // More power counts only at a station whose own power is known: the rest would be a guess.
    const station = params.stations.find((item) => item.id === entry.target);
    if (powerKw && station?.powerKw != null) changes.push({ target: entry.target, field: 'powerKw', to: round(station.powerKw + powerKw), source: 'upgrade' });
    const made = resolveChanges({ params, docs }, changes);
    const moves = { field: changes[0].field, ...lever, to: entry.kind === 'camera' ? amount : changes[0].to };
    return {
      ...entry, equipment: set.equipment ?? entry.equipment, amount, amountAbout: about.about,
      price: set.price ?? investment?.price ?? about.price, powerKw, source: set.source ?? null, assumed: !set.source, edited: Object.keys(set).length > 0, changes, lever: moves,
      ...(made.problem ? { text: null, label: 'no', why: made.problem, problem: made.problem } : { changes: made.changes.map(asked), text: made.changes.map((change) => change.text).join(' + '), label: made.label, why: made.why, problem: null }),
    };
  });
}

export function whyMissing(params, catalogue, id) {
  const [, kind, code] = String(id ?? '').match(/^(robot|camera|second|extra|reliable|repair|tooling)-(st\d+)/) ?? [];
  const station = kind ? params.stations.find((item) => slug(item.code) === code) : null;
  if (kind && !station) return `The line has no station ${code.toUpperCase()}.`;
  const other = station && catalogue.find((item) => item.kind === 'machine' && item.target === station.id);
  const reason = station && {
    robot: `${station.code} has no robot to make faster.`,
    camera: `${station.code} has no camera or tester to make faster.`,
    second: other && `At ${station.code} the next machine is "${other.id}".`,
    extra: other && `At ${station.code} the next machine is "${other.id}".`,
    reliable: `${station.code} has no breakdown to make rarer.`,
    repair: `${station.code} has no stop to shorten.`,
    tooling: `${station.code} scraps nothing, so better tooling has nothing to save.`,
  }[kind];
  return reason || `There is no upgrade "${id}" for this line (there are: ${catalogue.map((item) => item.id).join(', ') || 'none'}).`;
}

/** The form of one upgrade. Only what differs from the start is kept; a source makes it no longer assumed. */
export function checkUpgrade(entry, input = {}) {
  const problems = [];
  const value = {};
  const read = (key, label, { min = 0, max = Infinity, whole = false, above = false } = {}) => {
    const sent = input[key];
    if (sent === undefined || sent === null || sent === '') return;
    const number = Number(sent);
    if (!Number.isFinite(number) || (whole && !Number.isInteger(number)) || number < min || number > max || (above && number <= min)) problems.push(`${entry.name}: ${label}`);
    else value[key] = number;
  };
  read('price', 'the price is more than 0.', { above: true });
  read('powerKw', 'the added power is between 0 and 1,000 kW.', { max: 1000 });
  if (entry.amountAbout) {
    const { min, max, scale, unit, whole, label } = entry.amountAbout;
    read('amount', `${label.toLowerCase()}: ${whole ? 'a whole number ' : ''}from ${min * scale} to ${max * scale} ${unit}.`, { min, max, whole });
  }
  ['equipment', 'source'].forEach((key) => {
    const text = String(input[key] ?? '').trim();
    if (text.length > 200) problems.push(`${entry.name}: at most 200 characters.`);
    else if (text) value[key] = text;
  });
  return { value, problems };
}

export function scenarioOf({ params, docs = null, upgrades: catalogue = [] }, { changes = [], upgrades: ids = [], set = null }) {
  const chosen = [];
  for (const id of ids ?? []) {
    const entry = catalogue.find((item) => item.id === id);
    if (!entry) return { problem: whyMissing(params, catalogue, id) };
    if (entry.problem) return { problem: `${entry.name}: ${entry.problem}` };
    if (chosen.includes(entry)) return { problem: `${entry.name} is in it twice.` };
    chosen.push(entry);
  }
  let own = changes ?? [];
  if (set) {
    const bad = scenarioProblem(params, set);
    if (bad) return { problem: bad };
    const read = changesFromSet(params, set);
    if (read.left.length) return { problem: `${read.left.join(', ')}: no change to a line stands for it` };
    own = [...own, ...read.changes];
  }
  const made = resolveChanges({ params, docs }, [...chosen.flatMap((entry) => entry.changes), ...own]);
  if (made.problem) return made;
  const price = chosen.reduce((sum, entry) => sum + entry.price, 0);
  const mine = made.changes.filter((change) => change.source !== 'upgrade').map((change) => change.text);
  const names = [...chosen.map((entry) => entry.name), ...mine];
  return {
    ...made, name: names.length > 3 ? `${names.slice(0, 2).join(' + ')} + ${names.length - 2} more` : names.join(' + '),
    upgrades: chosen.map(({ id, name, price: cost, assumed, source, amount }) => ({ id, name, price: cost, assumed, source, amount })), price: price || null,
  };
}
