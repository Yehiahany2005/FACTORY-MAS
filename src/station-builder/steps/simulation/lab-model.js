// The results of the simulation, worked out from view(build).simulation without any DOM (the shelf,
// Compare and Improve draw them). One list holds every result, however it was asked for: your what-ifs, the Analyst's
// experiments and the investments the overview runs by itself. All of them
// were run 30 times on the same luck, so any two can be set side by side.
import { PAYBACK_LIMIT, worthOf } from '../../../sim/worth.js';
import { baseOf, num, signed, signedCash, versus } from './sim-model.js';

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
  const made = (entry, scenario, base, set) => {
    const row = versus(scenario, { kpis: base }, currency);
    if (!row) return null;
    const { throughputPerHour: hour, profit } = scenario.vsBase;
    return {
      ...entry, status: 'done', row, scenario, base,
      price: row.price, worth: worthOf(row, limit), comparable: !entry.stale,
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

/** The catalogue by station, the one that limits the line first, the belts last. */
export function catalogueGroups(sim, bottleneck = null) {
  const stations = sim.stations.map((station) => ({ ...station, limits: station.id === bottleneck, items: sim.upgrades.filter((item) => item.target === station.id) }));
  const belts = { id: 'belts', code: 'Belts', name: 'Between the stations', limits: false, items: sim.upgrades.filter((item) => item.target.startsWith('belt:')) };
  return [...stations.filter((group) => group.limits), ...stations.filter((group) => !group.limits), belts].filter((group) => group.items.length);
}

const VALUE = String.raw`(\d[\d.,]*)\s?((?:%|[a-z]+(?: a unit)?)?)`;
const STEP = new RegExp(`${VALUE} → ${VALUE}`);
/** What an upgrade moves, read from its own words ("… 25.5 → 20.4 s a unit"): → { before, after, share } or null; share: after ÷ before. */
export function stepOf(text) {
  const [, from, fromUnit, to, toUnit] = STEP.exec(text ?? '') ?? [];
  if (from === undefined) return null;
  const [a, b] = [from, to].map((value) => Number(value.replace(/,/g, '')));
  const unit = toUnit || fromUnit;
  // Long times read better in minutes.
  if (unit === 's' && Math.max(a, b) >= 120) return { before: `${num(a / 60, a % 60 ? 1 : 0)} min`, after: `${num(b / 60, b % 60 ? 1 : 0)} min`, share: a > 0 ? Number((b / a).toFixed(4)) : null };
  const write = (value) => `${value}${unit ? ` ${unit}` : ''}`;
  return { before: write(from), after: write(to), share: a > 0 ? Number((b / a).toFixed(4)) : null };
}
