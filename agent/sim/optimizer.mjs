/*
 * The Optimizer's settings (sim/README.md, "The Optimizer"): what "best" means and what may change of
 * a line that is there already. Plain code: the search itself is sim/twinsim/optimize.py, and no
 * model ever picks the winner. It buys nothing (that is the upgrade catalogue, upgrades.mjs).
 *
 *   goalsOf(params)                       the goals, each with whether this line has the numbers for it
 *   leversOf({ params, docs }, settings)  what can change, with its limits and its cost now
 *   checkStudy({ params, docs }, input)   the form, checked → { settings, problems }
 *   studyOf({ params, docs }, settings)   → { problem } or { study, levers }: the study optimize.py reads
 *                                         (sim/FORMAT.md, "Optimizer studies")
 *   changesOf(levers, picked)             the change each [{ lever, option }] of a result stands for
 *   resultOf(raw, levers)                 optimize.py's answer as the page keeps it
 *   fourLines({ tuned, bought, both })    the line tuned, with an upgrade, and with both, beside the line as
 *                                         it is → { rows, scenarios }: what to run, and what each costs
 *
 * settings: { goal, keepOutput, within (a share), co2PerKwh, levers: { [id]: { on, min, max, cost } } }.
 * Only what differs from a lever's defaults is kept in `levers`.
 *
 * Every option is made by resolveChanges (what-if.mjs), the same code a what-if goes through, and one
 * the line's documents can't have is left out: a winner can always be built.
 */
import { resolveChanges } from './what-if.mjs';

export const GOALS = {
  throughput: { label: 'Highest throughput', kpi: 'output', unit: 'units', better: 1, about: 'Most good units a shift' },
  profit: { label: 'Highest profit', kpi: 'profit', unit: 'money', better: 1, about: 'Most money left a shift, after running cost, stops and the cost of the changes' },
  leadTime: { label: 'Shortest lead time', kpi: 'leadTimeMean', unit: 's', better: -1, about: 'Least time from start to finish, so the fewest unfinished units in the line' },
  energy: { label: 'Lowest electricity per good unit', kpi: 'energyPerUnit', unit: 'kWh', better: -1, about: 'Least electricity for each good unit' },
};
/** No price here has a source: round numbers to start from, shown as assumed until they are set. */
export const LEVER_COSTS = { buffer: 100, repair: 500, stop: 50 };
/** kg of CO₂ for a kWh: a round number to start from. It is shown, never a goal. */
export const CO2_PER_KWH = 0.4;
export const WITHIN = 0.01;
const MAX_VALUES = 10;
const MAX_LEVERS = 40;
const round = (value, digits = 1) => Number(Number(value).toFixed(digits));

export function goalsOf(params) {
  const powered = params.stations.every((station) => station.powerKw != null);
  return Object.entries(GOALS).map(([id, goal]) => ({
    id, ...goal, available: id !== 'energy' || powered,
    why: id === 'energy' && !powered ? 'Not every station has its power yet: set it in the input table first.' : null,
  }));
}

/** Whole numbers from min to max, today's among them. Of a wide range at most MAX_VALUES: closer together
 * at the low end, where one place more changes most. */
function places(min, max, now) {
  const all = Array.from({ length: max - min + 1 }, (_, i) => min + i);
  const some = all.length <= MAX_VALUES ? all : Array.from({ length: MAX_VALUES - 1 }, (_, i) => Math.round(min * (max / min) ** (i / (MAX_VALUES - 2))));
  return [...new Set([...some, now])].sort((a, b) => a - b);
}

/** Today's repair time, the shortest allowed, and the one between them. */
const repairs = (min, now) => [...new Set([min, round((min + now) / 2), now])].sort((a, b) => a - b);

/** Every lever of the line with its defaults: { id, kind, target, field, code, name, now, min, max, cost, on, … }. */
function defaults({ params }) {
  const code = (id) => params.stations.find((station) => station.id === id)?.code ?? id;
  const hasBreak = (params.operations?.shift?.breaks ?? []).length > 0;
  const buffers = params.belts.map((belt) => ({
    id: `buffer:${belt.from}`, kind: 'buffer', target: `belt:${belt.from}`, field: 'capacity', code: `${code(belt.from)} → ${code(belt.to)}`, name: 'Places on the belt', unit: 'places',
    now: belt.capacity, min: 1, max: belt.capacity, least: 1, most: 200, on: true, cost: LEVER_COSTS.buffer, costOf: 'for changing it',
    hint: null,
  }));
  const stops = params.stations.flatMap((station) => station.breakdowns.flatMap((stop, n) => {
    const about = { target: station.id, code: station.code };
    const timing = !stop.planned ? 'unplanned' : stop.inBreak ? 'break' : 'due';
    return [
      { ...about, id: `repair:${station.id}:${n}`, kind: 'repair', field: `mttr:${n}`, name: `${stop.name}: time to repair`, unit: 's', now: stop.mttr, min: round(stop.mttr / 2), max: stop.mttr, least: 0.1, most: stop.mttr, on: true, cost: LEVER_COSTS.repair, costOf: 'for halving it', hint: null },
      ...(hasBreak && timing !== 'break' ? [{
        ...about, id: `stop:${station.id}:${n}`, kind: 'stop', field: `timing:${n}`, name: `${stop.name}: done in the break`, unit: '', now: timing, min: null, max: null, cost: LEVER_COSTS.stop, costOf: 'for moving it',
        // Nothing in the documents says a stop can be planned, so only the engineer can.
        on: timing === 'due', hint: timing === 'due' ? null : 'Only if it can be planned, like changing a tool. A jam can\'t be.',
      }] : []),
    ];
  }));
  return [...buffers, ...stops];
}

export function leversOf(bench, settings = null) {
  return defaults(bench).map((lever) => {
    const set = settings?.levers?.[lever.id] ?? {};
    const merged = { ...lever, ...Object.fromEntries(['on', 'min', 'max', 'cost'].filter((key) => set[key] !== undefined).map((key) => [key, set[key]])), costAssumed: set.cost === undefined };
    // A limit set before the line's own number changed never leaves today's value out.
    if (lever.kind === 'stop') return merged;
    return { ...merged, min: Math.min(merged.min, lever.now), max: Math.max(merged.max, lever.now) };
  });
}

/** The defaults, with what was set before laid over them. */
export const studySettings = (settings = null) => ({ goal: 'throughput', keepOutput: true, within: WITHIN, co2PerKwh: CO2_PER_KWH, ...settings, levers: settings?.levers ?? {} });

export function checkStudy(bench, input = {}) {
  const problems = [];
  const goal = goalsOf(bench.params).find((item) => item.id === input.goal);
  if (!goal) problems.push('Choose what "best" means first.');
  else if (!goal.available) problems.push(goal.why);
  const read = (value, name, { least = 0, most = Infinity, whole = false } = {}) => {
    const number = typeof value === 'string' && !value.trim() ? NaN : Number(value);
    if (!Number.isFinite(number) || number < least || number > most) problems.push(`${name}: a number ${most === Infinity ? `of at least ${least}` : `from ${least} to ${most}`}.`);
    else if (whole && !Number.isInteger(number)) problems.push(`${name}: a whole number.`);
    return number;
  };
  const known = defaults(bench);
  const levers = {};
  Object.entries(input.levers ?? {}).forEach(([id, sent]) => {
    const lever = known.find((item) => item.id === id);
    if (!lever) return; // of a station the line doesn't have any more
    const name = `${lever.code}, ${lever.name}`;
    const kept = {};
    if (sent.on !== undefined && Boolean(sent.on) !== lever.on) kept.on = Boolean(sent.on);
    if (sent.cost !== undefined) kept.cost = read(sent.cost, `${name}: the cost`);
    if (lever.kind !== 'stop') {
      const rule = { least: lever.least, most: lever.most, whole: lever.kind === 'buffer' };
      ['min', 'max'].forEach((key) => {
        if (sent[key] === undefined || Number(sent[key]) === lever[key]) return;
        kept[key] = read(sent[key], `${name}: the ${key === 'min' ? 'lowest' : 'highest'} value`, rule);
      });
      const [min, max] = [kept.min ?? lever.min, kept.max ?? lever.max];
      if (min > lever.now || max < lever.now) problems.push(`${name}: today's ${lever.now} must be inside the limits.`);
    }
    if (kept.cost === lever.cost) delete kept.cost; // still the round number it started from
    if (Object.keys(kept).length) levers[id] = kept;
  });
  const settings = {
    goal: input.goal, keepOutput: input.keepOutput !== false,
    within: input.within === undefined ? WITHIN : read(input.within, 'Equal within', { most: 0.2 }),
    co2PerKwh: input.co2PerKwh === undefined ? CO2_PER_KWH : read(input.co2PerKwh, 'CO₂ for a kWh', { most: 5 }),
    levers,
  };
  return { settings, problems: [...new Set(problems)] };
}

/** The values a lever may take, today's among them: [{ to, cost, current }]. */
function valuesOf(lever) {
  if (lever.kind === 'stop') return [{ to: lever.now, cost: 0, current: true }, { to: 'break', cost: lever.cost, current: false }];
  const values = lever.kind === 'buffer' ? places(lever.min, lever.max, lever.now) : repairs(lever.min, lever.now);
  // Halving a repair costs what is written; a quarter less costs half of it, and so on.
  const costOf = (to) => (lever.kind === 'buffer' ? lever.cost : round((lever.cost * (lever.now - to)) / lever.now / 0.5, 2));
  return values.map((to) => (to === lever.now ? { to, cost: 0, current: true } : { to, cost: costOf(to), current: false }));
}

/** The study optimize.py runs, and the levers it is about ({ …, options: [{ to, text, set, cost, current, label }] }). */
export function studyOf(bench, settings, { spread = 500 } = {}) {
  const skipped = [];
  const levers = leversOf(bench, settings).filter((lever) => lever.on).map((lever) => ({
    ...lever,
    options: valuesOf(lever).flatMap(({ to, cost, current }) => {
      if (current) return [{ to, cost, current, set: {}, text: 'as it is', label: 'ready' }];
      const made = resolveChanges(bench, [{ target: lever.target, field: lever.field, to, source: 'optimizer' }]);
      if (made.problem || made.label === 'sim' || made.label === 'no') {
        skipped.push({ lever: lever.id, to, why: made.problem ?? made.why });
        return [];
      }
      return [{ to, cost, current, set: made.set, text: made.name, label: made.label }];
    }),
  })).filter((lever) => lever.options.length > 1);
  if (!levers.length) return { problem: skipped.length ? `Nothing left to try: ${skipped[0].why}` : 'Choose at least one thing that may change, with limits that leave it room.' };
  if (levers.length > MAX_LEVERS) return { problem: `At most ${MAX_LEVERS} things may change in one search.` };
  return {
    levers, skipped,
    study: {
      goal: settings.goal, keepOutput: settings.keepOutput, within: settings.within, spread,
      levers: levers.map(({ id, name, options }) => ({ id, name, options: options.map(({ text, set, cost, current }) => ({ text, set, cost, ...(current ? { current } : {}) })) })),
    },
  };
}

export const changesOf = (levers, picked) => picked.map(({ lever: id, option }) => {
  const lever = levers.find((item) => item.id === id);
  return { target: lever.target, field: lever.field, to: lever.options[option].to, source: 'optimizer' };
});

/** tuned, both: a search's winner or null; bought: scenarioOf's answer for one upgrade. A line with nothing changed isn't run. */
export function fourLines({ tuned, bought, both }) {
  const [upgrade] = bought.upgrades;
  const line = (id, name, winner, upgraded) => ({
    id, name, set: { ...(upgraded ? bought.set : {}), ...winner?.set }, texts: [...(upgraded ? [upgrade.name] : []), ...(winner?.texts ?? [])],
    cost: winner?.cost ?? 0, price: upgraded ? upgrade.price : null,
  });
  const rows = [line('optimized', 'Tuned', tuned, false), line('upgraded', upgrade.name, null, true), line('both', `${upgrade.name}, tuned`, both, true)];
  const scenarios = rows.filter((row) => Object.keys(row.set).length).map(({ id, name, set, price }) => ({ id, name, kind: price ? 'investment' : 'custom', set, ...(price ? { price } : {}) }));
  return { rows, scenarios };
}

const KEPT = ['output', 'profit', 'contribution', 'leadTimeMean', 'wipMean', 'energyPerUnit', 'energyKwh', 'oee', 'scrap', 'hit'];
const pick = (kpis) => Object.fromEntries(KEPT.filter((key) => kpis?.[key] !== undefined).map((key) => [key, kpis[key]]));

/** Whole results stay in the build's folder; the page gets what it shows. */
export function resultOf(raw, levers) {
  const row = ({ id = null, changes, set, cost, kpis, vsToday = null, short, ok, why }) => ({ id, changes: changesOf(levers, changes), texts: changes.map((change) => change.text), set, cost, kpis: pick(kpis), vsToday, short, ok, why });
  const fresh = raw.fresh && { seeds: [raw.fresh.seeds[0], raw.fresh.seeds.at(-1)], today: pick(raw.fresh.scenarios[0].kpis), winner: pick(raw.fresh.scenarios[1].kpis), vsToday: raw.fresh.scenarios[1].vsBase };
  return {
    goal: raw.goal, metric: raw.metric, better: raw.better, target: raw.target, keepOutput: raw.keepOutput, within: raw.within, spread: raw.spread,
    search: { ...raw.search, best: raw.search.best.map(row) },
    check: raw.check && { ...raw.check, today: row(raw.check.today), candidates: raw.check.candidates.map(row) },
    winner: raw.winner && { id: raw.winner.id, changes: changesOf(levers, raw.winner.changes), texts: raw.winner.changes.map((change) => change.text), set: raw.winner.set, cost: raw.winner.cost },
    fresh, verdict: raw.verdict,
  };
}
