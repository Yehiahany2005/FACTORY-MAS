// What the Analyst tab shows, worked out from view(build).simulation without any DOM (lab.js draws
// it). One list holds every result, however it was asked for: your what-ifs, the Analyst's
// experiments and the investments the overview runs by itself. All of it is of the mode the page is
// on: the server keeps the two modes apart, and results of two modes are never set side by side.
import { PAYBACK_LIMIT, worthOf } from '../../../sim/worth.js';
import { baseOf, cash, num, pct, signed, signedCash, versus } from './sim-model.js';

/** The most results side by side: more would not fit beside the base case. */
export const MAX_PICKED = 4;

const sameSet = (a, b) => {
  const flat = (set) => JSON.stringify(Object.entries(set ?? {}).sort(([x], [y]) => x.localeCompare(y)));
  return flat(a) === flat(b);
};
/** Changes that make the shift longer or shorter: units a shift alone would flatter them. */
const movesShift = (item) => (item.changes ?? []).some(({ target, field }) => target === 'line' && ['lengthHours', 'breakMinutes'].includes(field));

/**
 * The one results list, newest first, the overview's own investments last.
 * → [{ id, by: 'you'|'analyst'|'overview', status, item, row (versus), worth, price, assumed, stale, comparable, label, labelWhy, notes, build }]
 */
export function resultRows(sim, results) {
  const { currency } = sim.effective.economics;
  const limit = sim.paybackLimit ?? PAYBACK_LIMIT;
  const exact = sim.runMode === 'deterministic';
  const made = (entry, scenario, base, set) => {
    const row = versus(scenario, { kpis: base }, currency);
    if (!row) return null;
    const { throughputPerHour: hour, profit } = scenario.vsBase;
    return {
      ...entry, status: 'done', row, scenario, base,
      price: row.price, worth: worthOf(row, limit), comparable: !entry.stale && row.exact === exact,
      notes: movesShift(entry.item) ? [hour && `${signed(hour.mean)} units an hour`, profit && scenario.kpis.runningCost?.mean > 0 && `${signedCash(profit.mean, currency)} profit a shift`, row.price && 'the other shift is part of this gain'].filter(Boolean) : [],
      build: buildOf(entry.item, entry.label, entry.labelWhy, set),
    };
  };
  const listed = [...sim.whatIfs].reverse().map((item) => {
    const entry = {
      id: item.id, item, by: item.by ?? 'you', status: item.status, stale: item.rev !== sim.rev, label: item.label ?? null, labelWhy: item.labelWhy ?? null,
      assumed: (item.upgrades ?? []).some((upgrade) => upgrade.assumed),
    };
    return item.status === 'done' ? made(entry, item.scenario, item.base.kpis, item.set) : entry;
  });
  const fresh = sim.whatIfs.filter((item) => item.status === 'done' && item.rev === sim.rev);
  const setOf = (id) => sim.scenarios?.find((item) => item.id === id)?.set;
  const own = (results?.scenarios ?? []).filter((item) => item.kind === 'investment' && !(setOf(item.id) && fresh.some((other) => sameSet(other.set, setOf(item.id))))).map((scenario) => {
    const upgrade = sim.upgrades?.find((item) => item.id === scenario.id);
    const item = { name: scenario.name, changes: [], upgrades: upgrade ? [upgrade] : [] };
    return made({ id: scenario.id, item, by: 'overview', stale: sim.overview?.rev !== undefined && sim.overview.rev !== sim.rev, label: upgrade?.label ?? null, labelWhy: upgrade?.why ?? null, assumed: upgrade?.assumed ?? true }, scenario, baseOf(results).kpis, setOf(scenario.id));
  });
  return [...listed, ...own].filter(Boolean);
}

/** What "Build this version" sends, or why the line can't have it. */
function buildOf(item, label, why, set) {
  if (label === 'sim' || label === 'no') return { refused: why ?? 'The 3D line can\'t have this yet: it is a result of the simulation only.' };
  if (item.changes?.length) return { body: { changes: item.changes.map(({ target, field, from, base, to, source }) => ({ target, field, ...(from === undefined ? {} : { from }), ...(base === undefined ? {} : { base }), to, source })) } };
  return set ? { body: { set } } : { refused: 'What it changes is not known any more: run it again.' };
}

/** The same what-if again, on the numbers of today: its own changes and its upgrades. */
export const againOf = (item) => ({
  changes: (item.changes ?? []).filter((change) => change.source !== 'upgrade').map(({ target, field, to }) => ({ target, field, to })),
  upgrades: (item.upgrades ?? []).map((upgrade) => upgrade.id),
});

const MONEY = (value, currency) => cash(value, currency);
const ROWS = [
  ['output', 'Good output a shift', (v) => num(v, 1), 1],
  ['throughputPerHour', 'Good output an hour', (v) => num(v, 1), 1],
  ['contribution', 'Contribution a shift', MONEY, 1],
  ['profit', 'Profit after running cost', MONEY, 1],
  ['oee', 'OEE at the bottleneck', (v) => pct(v), 1, 'points'],
  ['scrap', 'Scrap a shift', (v) => num(v, 1), -1],
  ['downtimeMinutes', 'Downtime a shift', (v) => `${num(v, 1)} min`, -1],
  ['leadTimeMean', 'Time through the line', (v) => `${num(v)} s`, -1],
  ['energyKwh', 'Electricity a shift', (v) => `${num(v, 1)} kWh`, -1],
];

/**
 * The picked results beside the base case. → { columns: [name], rows: [{ name, base, cells: [{ text, difference, tone }] }] }
 * On random shifts a difference is coloured only when its paired 95 % range leaves 0 out.
 */
export function sideBySide(picked, currency) {
  if (!picked.length) return null;
  const { base } = picked[0];
  const has = (key) => base[key]?.mean !== undefined && base[key].mean !== null && (key !== 'profit' || base.runningCost?.mean > 0) && picked.every((entry) => entry.scenario.kpis[key]?.mean !== undefined);
  const rows = ROWS.filter(([key]) => has(key)).map(([key, name, write, better, points]) => ({
    name, base: write(base[key].mean, currency),
    cells: picked.map(({ scenario, row }) => {
      const after = scenario.kpis[key].mean;
      const paired = scenario.vsBase[key];
      const change = paired?.mean ?? after - base[key].mean;
      const same = write(after, currency) === write(base[key].mean, currency);
      const real = row.exact || (paired && (paired.low > 0 || paired.high < 0));
      return {
        text: write(after, currency),
        difference: same ? 'the same' : points ? `${signed(change * 100)} points` : `${change > 0 ? '+' : '−'}${write(Math.abs(change), currency)}`,
        tone: same || !real ? 'same' : change * better > 0 ? 'better' : 'worse',
      };
    }),
  }));
  if (picked.some((entry) => entry.price)) {
    const plain = (text, tone = 'same') => ({ text, difference: null, tone });
    rows.push({ name: 'Price', base: '–', cells: picked.map(({ price, assumed }) => plain(price ? `${cash(price, currency)}${assumed ? ' (assumed)' : ''}` : 'no price')) });
    rows.push({ name: 'Pays back in', base: '–', cells: picked.map(({ row, price }) => plain(!price ? '–' : row.payback?.shifts ? `${num(row.payback.shifts, 1)} shifts` : 'never')) });
    rows.push({ name: 'Worth it?', base: '–', cells: picked.map(({ worth }) => plain(worth?.text ?? '–', worth?.ok ? 'better' : 'same')) });
  }
  return { columns: picked.map((entry) => entry.item.name), rows };
}

/** The ids still ticked: results that are gone, or of settings from before, can't be compared. */
export const pickedOf = (rows, ids = []) => ids.map((id) => rows.find((entry) => entry.id === id)).filter((entry) => entry?.comparable).slice(0, MAX_PICKED);

/** The catalogue by station, the one that limits the line first, the belts last. */
export function catalogueGroups(sim, bottleneck = null) {
  const stations = sim.stations.map((station) => ({ ...station, limits: station.id === bottleneck, items: sim.upgrades.filter((item) => item.target === station.id) }));
  const belts = { id: 'belts', code: 'Belts', name: 'Between the stations', limits: false, items: sim.upgrades.filter((item) => item.target.startsWith('belt:')) };
  return [...stations.filter((group) => group.limits), ...stations.filter((group) => !group.limits), belts].filter((group) => group.items.length);
}

/** A typed change joins the ones waiting; a second value for the same number replaces the first. */
export const addChange = (changes, change) => [...changes.filter((item) => !(item.target === change.target && item.field === change.field)), change];
