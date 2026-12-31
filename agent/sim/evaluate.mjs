/*
 * What the evaluation scripts share (step 6; results/README.md): plain code on results.json, nothing
 * is run here.
 *
 *   gainOf(scenario, { cost, price, spread })   what a change gives a shift: units, money, the money
 *                                               left after its cost is spread over `spread` shifts
 *   splitGains(results, rows, { spread })       what tuning gains and what the machine gains, of the four
 *                                               lines (fourLines in optimizer.mjs) run on the same seeds
 *   comparable(a, b)                            → { problems, notes }: may two results be compared?
 *   compareResults(a, b, { scenario })          → { paired, rows: [{ key, a, b, difference, low, high, clear }] }
 *   scoreRows(rows)                             → { fields, right, share, worst }
 *
 * A difference is `clear` when its 95 % range leaves out zero. Shifts with the same seed are compared
 * one by one (paired); otherwise the two ranges are combined, which is wider.
 */
import { MEASURES } from './measures.mjs';

const round = (value, digits = 2) => Number(value.toFixed(digits));

export function gainOf(scenario, { cost = 0, price = 0, spread = 500 } = {}) {
  const range = (key) => (scenario?.vsBase?.[key] ? { mean: scenario.vsBase[key].mean, low: scenario.vsBase[key].low, high: scenario.vsBase[key].high } : { mean: 0, low: 0, high: 0 });
  const equipment = cost + (price ?? 0);
  const aShift = equipment / spread;
  const money = range('contribution');
  return {
    output: range('output'), leadTime: range('leadTimeMean'), money, equipment, spread,
    net: { mean: round(money.mean - aShift), low: round(money.low - aShift), high: round(money.high - aShift) },
  };
}

/** results.json from a trial, a kept run, or the results themselves. */
export const resultsOf = (kept) => (kept?.format === 'twinsim-results' ? kept : kept?.results);
const lineOf = (results) => results.line;

export function comparable(a, b) {
  const problems = [];
  const notes = [];
  if (lineOf(a) !== lineOf(b)) notes.push(`different lines: ${lineOf(a)} and ${lineOf(b)}`);
  if (a.shift.plannedSeconds !== b.shift.plannedSeconds) problems.push(`the shifts differ: ${a.shift.plannedSeconds / 60} and ${b.shift.plannedSeconds / 60} working minutes`);
  if (a.modelHash !== b.modelHash) notes.push('the model is another one');
  if (a.paramsHash !== b.paramsHash) notes.push('the numbers it ran on are others');
  return { problems, notes };
}

/** The 97.5 % point of Student's t, close enough for n ≥ 5. */
export const tPoint = (df) => 1.96 + 2.42 / df + 3.1 / df ** 2;

function meanRange(values) {
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  if (values.length < 2) return { mean, half: null };
  const sd = Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length - 1));
  return { mean, half: (tPoint(values.length - 1) * sd) / Math.sqrt(values.length) };
}

const SPLIT_KEYS = ['output', 'leadTimeMean', 'contribution', 'profit', 'energyPerUnit'];
/** Each part as a sum over the four lines. tuning + machine = whole, and alone + tuning − overlap = whole. */
const PARTS = {
  tuning: { optimized: 1, base: -1 },
  machine: { both: 1, optimized: -1 },
  alone: { upgraded: 1, base: -1 },
  whole: { both: 1, base: -1 },
  overlap: { optimized: 1, upgraded: 1, both: -1, base: -1 },
};

/**
 * → { tuning, machine, alone, whole, overlap }, each { [KPI]: { mean, low, high } }, paired run by run.
 * All but the overlap also have their one-off `cost` and `net`: the contribution left a shift after
 * that cost is spread. `machine` is what it adds to the tuned line, `alone` what it adds to the line
 * as it is. A line with nothing changed was not run on its own: it is the base case.
 */
export function splitGains(results, rows, { spread = 500 } = {}) {
  const find = (id) => results.scenarios.find((scenario) => scenario.id === id);
  const runs = Object.fromEntries(['base', 'optimized', 'upgraded', 'both'].map((id) => [id, (find(id) ?? find('base')).perRun]));
  const costOf = (id) => { const row = rows.find((item) => item.id === id); return row ? row.cost + (row.price ?? 0) : 0; };
  const keys = SPLIT_KEYS.filter((key) => Object.values(runs).every((list) => list.every((run) => run[key] != null)));
  return Object.fromEntries(Object.entries(PARTS).map(([part, signs]) => {
    const total = (of) => Object.entries(signs).reduce((sum, [id, sign]) => sum + sign * of(id), 0);
    const gains = Object.fromEntries(keys.map((key) => {
      const { mean, half } = meanRange(runs.base.map((_, i) => total((id) => runs[id][i][key])));
      return [key, { mean: round(mean, 4), low: round(mean - half, 4), high: round(mean + half, 4) }];
    }));
    if (part === 'overlap') return [part, gains];
    const cost = round(total(costOf));
    const net = Object.fromEntries(Object.entries(gains.contribution).map(([key, value]) => [key, round(value - cost / spread)]));
    return [part, { ...gains, cost, net }];
  }));
}

export function compareResults(a, b, { scenario = 'base', other = scenario } = {}) {
  const [one, two] = [a.scenarios.find(({ id }) => id === scenario), b.scenarios.find(({ id }) => id === other)];
  if (!one || !two) throw new Error(`There is no scenario "${one ? other : scenario}" in ${one ? 'the second' : 'the first'}.`);
  const sameSeeds = JSON.stringify(a.seeds) === JSON.stringify(b.seeds);
  const rows = Object.entries(MEASURES).filter(([key]) => one.kpis[key]?.mean != null && two.kpis[key]?.mean != null).map(([key, { name, unit }]) => {
    const [first, second] = [one.kpis[key], two.kpis[key]];
    const pairs = sameSeeds && one.perRun?.[0]?.[key] != null && two.perRun?.[0]?.[key] != null;
    let half = null;
    if (pairs) ({ half } = meanRange(two.perRun.map((run, i) => run[key] - one.perRun[i][key])));
    else if (first.high != null && second.high != null) half = Math.hypot((first.high - first.low) / 2, (second.high - second.low) / 2);
    const difference = second.mean - first.mean;
    return {
      key, name, unit, a: first.mean, b: second.mean, difference: round(difference, 4), paired: Boolean(pairs),
      low: half === null ? null : round(difference - half, 4), high: half === null ? null : round(difference + half, 4),
      clear: half === null ? difference !== 0 : Math.abs(difference) > half,
    };
  });
  return { sameSeeds, rows };
}

export function scoreRows(rows) {
  const scored = rows.filter((row) => row.ok !== null);
  const right = scored.filter((row) => row.ok).length;
  const worst = scored.filter((row) => !row.ok).sort((a, b) => (b.off ?? Infinity) - (a.off ?? Infinity)).slice(0, 5);
  return { fields: scored.length, right, share: scored.length ? right / scored.length : null, worst };
}
