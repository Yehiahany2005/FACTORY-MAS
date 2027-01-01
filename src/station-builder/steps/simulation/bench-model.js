// "Change it myself", worked out without any page: every number of a part that can be set, once each.
// A number that something could be bought for (agent/sim/upgrades.mjs) carries that purchase with it, so
// "make it faster" and "buy a faster one" are the same control, with or without a price.
//
//   sectionsOf(part, upgrades)      → { sections: [{ id, name, about, icon, levers }], refused: [{ name, problem }] }
//     a lever: { ...field, key, target, name, upgrade, buyTo, group, seconds, inWork, steps, parts }
//   leversOf(options, upgrades)     every lever of the line, by key
//   buyOf(lever, to)                what its price stands for at that value: 'same' (the price is for it),
//                                   'other' (it is for another value), 'no' (nothing to pay) or null (nothing for sale)
//   amountOf(lever, to)             that value as the upgrade's own amount (times as fast, places added …)
//   draftOf(draft, levers)          what is typed → { changes: [{ key, target, lever, to, text, price, bought }], problems, body, price, unpriced }
//     its `build`: what the Editor Agent gets to put the same changes in the line itself, { kind, body } with kind
//     'scene' (the 3D line changes too) or 'numbers' (only its numbers)
//   lockOf(lever, changes)          why it can't be moved beside the other changes, or null
//   workTime(part, changes)         → { now, then } the station's seconds a unit
//   stopsIn(part, value, seconds)   → [{ name, count, minutes, inBreak }] what its stops come to in a shift
import { groupOf } from '../../../sim/improvement-groups.js';
import { shown, typed } from './versions-model.js';

const SECTIONS = [
  { id: 'speed', name: 'Speed', icon: 'gauge', about: 'How long one unit takes', has: /^(phase|pace|check):/ },
  { id: 'stops', name: 'Stops', icon: 'wrench', about: 'How often it stands still, and for how long', has: /^(mtbf|mttr|timing):/ },
  { id: 'quality', name: 'Quality', icon: 'shield-check', about: 'How much is scrapped', has: /^scrapRate$/ },
  { id: 'machines', name: 'Machines', icon: 'factory', about: 'How many work side by side', has: /^(machines|powerKw)$/ },
  { id: 'places', name: 'Places', icon: 'unfold-horizontal', about: 'How many units can wait on it', has: /^capacity$/ },
  { id: 'time', name: 'Time', icon: 'clock', about: 'How long everyone works', has: /^(lengthHours|breakMinutes)$/ },
];
const NAMES = { mtbf: 'Runs between two stops', mttr: 'Each stop lasts', timing: 'When it stops', machines: 'Machines side by side' };

const near = (a, b) => Math.abs(a - b) <= 1e-3 * Math.max(Math.abs(a), Math.abs(b), 1e-6);
const isSpeed = (lever) => /^(pace|check):/.test(lever.field);
const isWhole = (lever) => lever.field.startsWith('phase:');
const upperFirst = (text) => text.replace(/^./, (c) => c.toUpperCase());

/** A station's machines, one lever for each: those on the same steps are one, and a checker's is its checking. */
function speedLevers(part, own) {
  const sold = own.filter((item) => ['robot', 'camera'].includes(item.kind) && !item.problem && item.lever);
  const levers = sold.map(({ lever }) => ({ value: 1, min: 0.25, max: 4, step: 0.05, unit: '×', ...lever }));
  const same = (a, b) => a.length === b.length && a.every((step) => b.includes(step));
  part.fields.filter((field) => field.field.startsWith('pace:') && field.seconds !== 0).forEach((field) => {
    const machine = field.field.slice(5);
    if (levers.some((lever) => lever.field === field.field || lever.field === `check:${machine}`)) return;
    const name = field.label.replace(/^Speed of the /, '');
    const twin = field.steps && levers.find((lever) => lever.steps && same(lever.steps, field.steps));
    if (!twin) levers.push({ ...field, unit: '×', name });
    else if (!twin.name.includes(name)) twin.name += ` and ${name}`;
  });
  return levers.map((lever) => ({ ...lever, name: upperFirst(lever.name) })).sort((a, b) => (b.seconds ?? 0) - (a.seconds ?? 0));
}

export function sectionsOf(part, upgrades = []) {
  const own = upgrades.filter((item) => item.target === part.target);
  // A number with one value left is no choice (no room for another machine): `refused` says why.
  const fields = [...part.fields.filter((field) => !field.field.startsWith('pace:') && !(field.max != null && field.max === field.min)), ...speedLevers(part, own)];
  const levers = fields.map((field) => {
    const upgrade = own.find((item) => item.lever?.field === field.field && !item.problem) ?? null;
    const kind = field.field.split(':')[0];
    return {
      ...field, ...(kind === 'capacity' ? { unit: 'places' } : {}), key: `${part.target}|${field.field}`, target: part.target, code: part.code,
      name: field.name ?? NAMES[kind] ?? (kind === 'phase' ? 'The whole station' : field.label),
      cause: ['mtbf', 'mttr', 'timing'].includes(kind) ? field.label.replace(/: [^:]*$/, '') : null,
      upgrade, buyTo: upgrade?.lever.to ?? null, group: upgrade ? groupOf(upgrade.kind) : null,
    };
  });
  return {
    sections: SECTIONS.map(({ has, ...section }) => ({ ...section, levers: levers.filter((lever) => has.test(lever.field)) })).filter((section) => section.levers.length),
    refused: own.filter((item) => item.problem).map(({ name, problem }) => ({ name, problem })),
  };
}

export const leversOf = (options, upgrades) => new Map(options.flatMap((part) => sectionsOf(part, upgrades).sections.flatMap((section) => section.levers)).map((lever) => [lever.key, lever]));

/** Whether a value is better than today's, for what is sold here: faster, rarer, shorter, less scrap, more. */
const better = (lever, to) => (['repair', 'tooling'].includes(lever.upgrade.kind) ? to < lever.value : to > lever.value);

export function buyOf(lever, to) {
  if (!lever.upgrade) return null;
  if (near(to, lever.buyTo)) return 'same';
  return better(lever, to) ? 'other' : 'no';
}

export function amountOf(lever, to) {
  const { value: now, upgrade } = lever;
  const amount = { robot: to, camera: to, reliable: to / now, repair: now / to, tooling: 1 - to / now, buffer: to - now }[upgrade.kind];
  return amount === undefined || !Number.isFinite(amount) ? null : amount;
}

const written = (lever, value) => (lever.choices ? lever.choices.find(([id]) => id === value)?.[1] ?? '' : `${shown(lever, value)}${lever.unit ? ` ${lever.unit}` : ''}`);
function textOf(lever, to) {
  const code = lever.target === 'line' ? '' : `${lever.code} `;
  if (isSpeed(lever)) return `${code}${lever.name}: ${shown(lever, to)} × as fast`;
  if (lever.cause) return `${code}${lever.cause}: ${lever.choices ? written(lever, to) : `${lever.name.toLowerCase()} ${written(lever, lever.value)} → ${written(lever, to)}`}`;
  if (lever.field === 'capacity') return `Belt ${lever.code}: ${lever.value} → ${to} places`;
  const name = isWhole(lever) ? 'work time' : lever.target === 'line' ? lever.label : lever.label.toLowerCase();
  return `${code}${name}: ${written(lever, lever.value)} → ${written(lever, to)}`;
}

/** What one lever sends: a checker's speed is a new time for each of its checks. */
const sentOf = (lever, to) => (lever.parts ? lever.parts.map((part) => ({ target: lever.target, field: part.field, to: Number((part.seconds / to).toPrecision(4)) })) : [{ target: lever.target, field: lever.field, to }]);

/** What the line itself would need for one change: a new pace, a longer belt or another machine shows in 3D, a rarer stop doesn't. */
const needs = ({ lever: { field } }) => (/^(phase|pace|check|capacity|machines)\b/.test(field) ? 'scene' : 'numbers');

function buildOf(changes) {
  const kinds = changes.map(needs);
  if (!changes.length) return null;
  return { kind: kinds.includes('scene') ? 'scene' : 'numbers', body: { changes: changes.flatMap((change) => sentOf(change.lever, change.to)).map((change) => ({ ...change, source: 'you' })) } };
}

export function draftOf(draft, levers) {
  const changes = [];
  const problems = {};
  Object.entries(draft.typed).forEach(([key, text]) => {
    const lever = levers.get(key);
    if (!lever || String(text).trim() === '') return;
    const { to, problem } = typed(lever, text);
    const outside = !problem && !lever.choices && ((lever.min != null && to < lever.min) || (lever.max != null && to > lever.max));
    if (problem || outside) { problems[key] = problem ?? `From ${shown(lever, lever.min ?? 0)} to ${lever.max == null ? 'any number' : written(lever, lever.max)}.`; return; }
    if (to === lever.value) return;
    const buy = buyOf(lever, to);
    const bought = buy === 'same' && draft.upgrades.includes(lever.upgrade.id);
    changes.push({ key, target: lever.target, lever, to, text: textOf(lever, to), buy, bought, price: bought ? lever.upgrade.price : null });
  });
  return {
    changes, problems,
    body: { changes: changes.filter((change) => !change.bought).flatMap((change) => sentOf(change.lever, change.to)), upgrades: changes.filter((change) => change.bought).map((change) => change.lever.upgrade.id) },
    build: buildOf(changes),
    price: changes.reduce((sum, change) => sum + (change.price ?? 0), 0),
    unpriced: changes.filter((change) => !change.bought && ['same', 'other'].includes(change.buy)).length,
  };
}

export function lockOf(lever, changes) {
  if (!isSpeed(lever) || !lever.steps) return null;
  const other = changes.find((change) => change.target === lever.target && change.key !== lever.key && isSpeed(change.lever) && change.lever.steps?.some((step) => lever.steps.includes(step)));
  return other ? `Works together with ${other.lever.name}, which you changed: only one of them can change at a time.` : null;
}

export function workTime(part, changes) {
  const whole = part.fields.find((field) => field.field.startsWith('phase:'));
  if (!whole) return null;
  const mine = changes.filter((change) => change.target === part.target);
  const set = mine.find((change) => isWhole(change.lever));
  const saved = mine.filter((change) => isSpeed(change.lever)).reduce((sum, { lever, to }) => sum + (lever.inWork ?? 0) * (1 - 1 / to), 0);
  return { now: whole.value, then: set ? set.to : Math.max(0, whole.value - saved) };
}

/** What its stops come to, if the station worked the whole shift: the most there can be, on average. */
export function stopsIn(part, value, seconds) {
  return part.fields.filter((field) => field.field.startsWith('mtbf:')).map((field) => {
    const n = field.field.split(':')[1];
    const [every, lasts] = [value(field.field), value(`mttr:${n}`)];
    const count = seconds / (every + lasts);
    return { name: field.label.replace(/: [^:]*$/, ''), count, minutes: (count * lasts) / 60, inBreak: value(`timing:${n}`) === 'break' };
  });
}
