// What the simulation's workspace says, worked out without any page code: the
// stations of the line map, the cards of "My configurations", and two configurations side by side.
// Nothing is computed that the server didn't: a difference is one number less another, and the ranges
// and verdicts are the ones that came with the results (sim-model.js versus, lab-model.js resultRows).
import { resultRows } from './lab-model.js';
import { baseOf, cash, num, pct, signed } from './sim-model.js';

/** The numbers of the shift and the money that are still guesses, by name. */
export const assumedNames = (sim) => [...sim.effective.operations.assumedNames, ...sim.effective.economics.assumedNames];

const mean = (stats) => (stats?.mean === undefined ? null : stats.mean);
/** A count is an average over the runs: it has a decimal. */
const units = (value) => num(value, 1);

// ---------- the line ----------

/** The station that limits a scenario's line: the one that did so for the longest. */
export function neckOf(scenario) {
  const rows = Object.entries(scenario?.stations ?? {});
  if (!rows.length) return null;
  const [id, row] = rows.reduce((a, b) => ((b[1].bottleneckShare?.mean ?? 0) > (a[1].bottleneckShare?.mean ?? 0) ? b : a));
  return row.bottleneckShare?.mean > 0 ? id : null;
}

/** The stations of any scenario in line order: what each did with the shift, and its own numbers. */
export function mapRows(scenario, stations, { bottleneck = neckOf(scenario), plannedSeconds = null } = {}) {
  return (stations ?? []).filter((station) => scenario?.stations?.[station.id]).map((station) => {
    const row = scenario.stations[station.id];
    const working = mean(row.utilisation) ?? 0;
    const waiting = mean(row.starvedShare) ?? 0;
    const blocked = mean(row.blockedShare) ?? 0;
    const rest = Math.max(0, 1 - working - waiting - blocked);
    // Some of what is left it was stopped, the rest it stood (warming up, between two units).
    const down = plannedSeconds ? Math.min(rest, ((mean(row.downMinutes) ?? 0) * 60) / plannedSeconds) : 0;
    return {
      id: station.id, code: station.code, name: station.name, bottleneck: station.id === bottleneck,
      working, waiting, blocked, down, idle: Math.max(0, rest - down),
      units: mean(row.units), oee: mean(row.oee), downMinutes: mean(row.downMinutes) ?? 0, stops: mean(row.stops) ?? 0,
    };
  });
}

/** How many of a dial's `count` ticks a share fills. Full and empty only when the percentage says 100 or 0. */
export function filledTicks(share, count) {
  const percent = Math.round((share ?? 0) * 100);
  if (percent <= 0) return 0;
  if (percent >= 100) return count;
  return Math.min(count - 1, Math.max(1, Math.round(share * count)));
}

/** In a few words, what a station mostly does with its shift. */
export function roleOf(row) {
  if (row.bottleneck) return { id: 'neck', text: 'Holds the line back' };
  if (row.blocked >= 0.15 && row.blocked >= row.waiting) return { id: 'blocked', text: 'Often blocked' };
  if (row.waiting >= 0.15) return { id: 'waiting', text: 'Often waiting' };
  return { id: 'fine', text: 'Keeps up' };
}

/** What that means, in a sentence for the station's panel. */
export function roleSentence(row) {
  switch (roleOf(row).id) {
    case 'neck': return 'The slowest part of the line. Making it faster or stopping it less is what lifts the output.';
    case 'blocked': return `It could do more, but for ${pct(row.blocked, 0)} of the shift the next station had no room for its units.`;
    case 'waiting': return `It could do more, but for ${pct(row.waiting, 0)} of the shift it had no unit to work on.`;
    default: return 'It keeps up with the line. Changing it alone changes little.';
  }
}

// ---------- my configurations ----------

/** Names that people read: what the server calls the base case is the line as it is now. */
export const LINE_NOW = 'Line now';

const pretty = (name) => String(name ?? '').replace(/\s\+\s/g, ' and ');

/**
 * The cards of the shelf: the line now, every result (newest first), and saved changes that weren't
 * run on these settings. → [{ id, state: 'now'|'done'|'running'|'failed'|'old'|'saved', name, entry, output, gain, verdict }]
 */
export function shelfCards(sim, results) {
  const base = baseOf(results);
  if (!base) return [];
  const rows = resultRows(sim, results);
  const ran = new Set(rows.map((entry) => entry.item.saved).filter(Boolean));
  const cards = rows.map((entry) => ({
    id: entry.id, entry, name: pretty(entry.item.name), by: entry.by,
    state: entry.status === 'running' ? 'running' : entry.status === 'failed' ? 'failed' : entry.stale ? 'old' : 'done',
    output: entry.row?.output ?? null, gain: entry.row?.gain ?? null, verdict: entry.row?.verdict ?? null, error: entry.item.error ?? null,
  }));
  const saved = (sim.saved ?? []).filter((item) => !ran.has(item.id)).map((item) => ({ id: item.id, state: 'saved', name: pretty(item.name), saved: item }));
  return [{ id: 'base', state: 'now', name: LINE_NOW, output: mean(base.kpis.output), gain: null, verdict: null }, ...cards, ...saved];
}

/** A configuration as the Compare page needs it: the line now, or a result. */
export function configOf(id, rows, results) {
  if (id === 'base') {
    const scenario = baseOf(results);
    return scenario && { id, name: LINE_NOW, isBase: true, scenario, kpis: scenario.kpis, bottleneck: results.bottleneck, changes: [], notes: [], price: null, payback: null, entry: null };
  }
  const entry = rows.find((row) => row.id === id);
  if (entry?.status !== 'done') return null;
  return {
    id, name: pretty(entry.item.name), isBase: false, scenario: entry.scenario, kpis: entry.scenario.kpis, bottleneck: neckOf(entry.scenario),
    changes: (entry.item.changes ?? []).map((change) => change.text).filter(Boolean), notes: entry.notes ?? [],
    price: entry.price ?? null, assumed: entry.assumed, payback: entry.row.payback, worth: entry.worth, entry,
  };
}

/** The most configurations beside each other. */
export const MOST = 5;

/** The ids to compare: those ticked that can be, else the line now beside the newest result. */
export function comparedIds(picked, rows) {
  const can = (id) => id === 'base' || rows.some((entry) => entry.id === id && entry.comparable);
  const ids = [...new Set(picked ?? [])].filter(can).slice(0, MOST);
  if (ids.length > 1) return ids;
  if (ids.length && ids[0] !== 'base') return ['base', ids[0]];
  const other = rows.find((entry) => entry.comparable);
  return other ? ['base', other.id] : ['base'];
}

// ---------- two side by side ----------

const minutes = (value) => `${num(value, 1)} min`;
const FIGURES = [
  // key, name, how it is written, 1 more is better / -1 fewer, group, 'points' for shares
  ['output', 'Good units a shift', units, 1, 'Output'],
  ['throughputPerHour', 'Good units an hour', (v) => num(v, 1), 1, 'Output'],
  ['scrap', 'Scrapped units', units, -1, 'Output'],
  ['contribution', 'Contribution a shift', (v, c) => cash(v, c), 1, 'Money'],
  ['profit', 'Profit after running cost', (v, c) => cash(v, c), 1, 'Money'],
  ['downtimeCost', 'Extra cost of stops', (v, c) => cash(v, c), -1, 'Money'],
  ['oee', 'OEE at the bottleneck', (v) => pct(v), 1, 'Time', 'points'],
  ['availability', 'Availability', (v) => pct(v), 1, 'Time', 'points'],
  ['performance', 'Performance', (v) => pct(v), 1, 'Time', 'points'],
  ['quality', 'Quality', (v) => pct(v), 1, 'Time', 'points'],
  ['downtimeMinutes', 'Time stopped, all stations', minutes, -1, 'Time'],
  ['leadTimeMean', 'Time a unit takes through the line', (v) => minutes(v / 60), -1, 'Time'],
  ['energyKwh', 'Electricity a shift', (v) => `${num(v, 1)} kWh`, -1, 'Energy'],
  ['energyPerUnit', 'Electricity a good unit', (v) => `${num(v, 2)} kWh`, -1, 'Energy'],
];
export const GROUPS = ['Output', 'Money', 'Time', 'Energy'];

/** B less A in words, with whether that is better; `real`: false when it may be luck. */
function apart(a, b, write, better, points, real = true) {
  const change = b - a;
  const same = Math.abs(change) < 1e-9 || write(a) === write(b) || write(Math.abs(change)) === write(0) || (points && Math.abs(change * 100) < 0.05);
  return {
    change,
    text: same ? 'the same' : points ? `${signed(change * 100)} points` : `${change > 0 ? '+' : '−'}${write(Math.abs(change))}`,
    tone: same ? 'same' : !real ? 'unclear' : change * better > 0 ? 'better' : 'worse',
    // Of a share, the points themselves: 5 % to 6 % is one point, not a fifth more.
    percent: same ? 0 : points ? change * 100 : Math.abs(a) > 1e-9 ? (change / Math.abs(a)) * 100 : null,
  };
}

/**
 * Every figure of A beside B. A difference counts only when its paired 95 % range,
 * which is known against the line now alone, leaves out zero.
 * → [{ key, name, group, a, b, difference: { text, tone, percent, range } }]
 */
export function figureRows(a, b, { currency }) {
  const has = (config, key) => mean(config.kpis[key]) !== null && mean(config.kpis[key]) !== undefined && (key !== 'profit' || mean(config.kpis.runningCost) > 0);
  return FIGURES.filter(([key]) => has(a, key) && has(b, key)).map(([key, name, write, better, group, points]) => {
    const text = (value) => write(value, currency);
    const from = mean(a.kpis[key]);
    const to = mean(b.kpis[key]);
    const other = a.isBase ? b : b.isBase ? a : null;
    const paired = other?.scenario.vsBase?.[key] ?? null;
    const flip = b.isBase ? -1 : 1;
    const range = paired ? [paired.low * flip, paired.high * flip].sort((x, y) => x - y) : null;
    const difference = apart(from, to, text, better, points, Boolean(range && (range[0] > 0 || range[1] < 0)));
    if (range && difference.tone !== 'same') difference.range = points ? `${signed(range[0] * 100)} to ${signed(range[1] * 100)} points` : range.map((v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${text(Math.abs(v))}`).join(' to ');
    return { key, name, group, a: text(from), b: text(to), difference };
  });
}

const STATION_FIGURES = [
  ['units', 'Units', units, 1],
  ['oee', 'OEE', (v) => pct(v, 0), 1, 'points'],
  ['working', 'Working', (v) => pct(v, 0), 1, 'points'],
  ['waiting', 'Waiting', (v) => pct(v, 0), -1, 'points'],
  ['blocked', 'Blocked', (v) => pct(v, 0), -1, 'points'],
  ['downMinutes', 'Min stopped', (v) => num(v, 1), -1],
  ['stops', 'Stops', units, -1],
];
export const STATION_COLUMNS = STATION_FIGURES.map(([key, name]) => ({ key, name }));

/** Each station's figures in A and B; `most`: the figures that moved the most in the whole table (up to three). */
export function stationRowsOf(a, b, stations, { plannedSeconds = null } = {}) {
  const [rowsA, rowsB] = [a, b].map((config) => mapRows(config.scenario, stations, { bottleneck: config.bottleneck, plannedSeconds }));
  const rows = rowsA.map((from) => {
    const to = rowsB.find((row) => row.id === from.id);
    return to && {
      id: from.id, code: from.code, name: from.name, neckA: from.bottleneck, neckB: to.bottleneck,
      cells: STATION_FIGURES.map(([key, , write, better, points]) => {
        if (from[key] === null || to[key] === null) return { key, a: '–', b: '–', text: '', tone: 'same', weight: 0 };
        // No range comes with a station's own numbers: they are shown, not judged.
        const difference = apart(from[key], to[key], write, better, points, false);
        // Whole points here: less than half of one is no difference to show.
        if (points && Math.abs(difference.change * 100) < 0.5) Object.assign(difference, { text: 'the same', tone: 'same' });
        return { key, a: write(from[key]), b: write(to[key]), text: difference.text === 'the same' ? '' : points ? signed(difference.change * 100, 0) : difference.text, tone: difference.tone, weight: Math.abs(points ? difference.change * 100 : difference.percent ?? 0) };
      }),
    };
  }).filter(Boolean);
  const shares = rows.flatMap((row) => row.cells.filter((cell) => ['working', 'waiting', 'blocked'].includes(cell.key) && cell.weight >= 5));
  shares.sort((x, y) => y.weight - x.weight).slice(0, 3).forEach((cell) => { cell.most = true; });
  return rows;
}

/** The answer in one sentence: what B gives over A. → { text, tone } */
export function answerOf(a, b, { currency }) {
  const [output, money] = ['output', 'contribution'].map((key) => figureRows(a, b, { currency }).find((row) => row.key === key));
  const nameB = b.isBase ? 'The line now' : b.name;
  const than = a.isBase ? 'the line now' : a.name;
  const { change, tone } = output.difference;
  const size = units(Math.abs(change));
  const more = `${size} ${change > 0 ? 'more' : 'fewer'}`;
  const one = size === '1.0' ? 'unit' : 'units';
  if (tone === 'same') {
    const pays = money && !['same', 'unclear'].includes(money.difference.tone);
    return { tone: pays ? money.difference.tone : 'same', text: `${nameB} makes as many units a shift as ${than}${pays ? `, but its contribution differs by ${money.difference.text}` : ''}.` };
  }
  if (tone === 'unclear') {
    return { tone: 'unclear', text: a.isBase || b.isBase
      ? `No clear winner: ${nameB} averages ${more} ${one} a shift than ${than}, which may be luck.`
      : `${nameB} averages ${more} ${one} a shift than ${than}. Compare each with the line now to see what is sure.` };
  }
  return { tone, text: `${nameB} makes ${more} good ${one} a shift than ${than}.` };
}

/** The same for a finished version beside the one it was made from. `output`: its row of figures. */
export function draftAnswer(name, before, { difference }) {
  const { tone, text } = difference;
  if (text === 'the same') return { tone: 'same', text: `${name} makes as many units a shift as ${before}.` };
  const size = `${text.slice(1)} ${text[0] === '+' ? 'more' : 'fewer'}`;
  return tone === 'unclear' ? { tone, text: `No clear winner: ${name} averages ${size} units a shift than ${before}, which may be luck.` }
    : { tone, text: `${name} makes ${size} good units a shift than ${before}.` };
}

/** Where the bottleneck went from A to B, or null when it stayed. */
export function neckMove(a, b, stations) {
  if (!a.bottleneck || !b.bottleneck || a.bottleneck === b.bottleneck) return null;
  const [from, to] = [a, b].map((config) => stations.find((station) => station.id === config.bottleneck));
  return from && to ? `The bottleneck moves from ${from.code} ${from.name} to ${to.code} ${to.name}.` : null;
}

/** What a configuration costs and when it is paid back, or null when nothing is bought. */
export function priceOf(config, currency) {
  if (!config.price) return null;
  const shifts = config.payback?.shifts ?? null;
  return {
    price: cash(config.price, currency), assumed: Boolean(config.assumed),
    payback: shifts === null ? 'Never pays back' : `Pays back in ${num(shifts, shifts < 10 ? 1 : 0)} shifts`,
    worth: config.worth ?? null,
  };
}
