// What the Optimizer tab shows, worked out from view(build).simulation.optimizer without any DOM
// (optimizer.js draws it). The search and every number come from the server (sim/twinsim/optimize.py);
// here they are only picked, rounded and put into words.
import { PAYBACK_LIMIT, worthOf } from '../../../sim/worth.js';
import { cash, num, pct, signed, signedCash } from './sim-model.js';

/** A number as someone may type it: "1,5" and " 2 " too. NaN when it isn't one. */
const typedNumber = (value) => { const text = String(value ?? '').trim().replace(',', '.'); return text === '' ? NaN : Number(text); };
const plain = (value) => String(Number(Number(value).toFixed(4)));

/** The form as it opens: the settings kept on the server, on the version to start from. */
export function formOf(optimizer, version = null) {
  const start = optimizer.starts.find((item) => item.n === version) ?? optimizer.starts.find((item) => item.default) ?? optimizer.starts[0];
  const { goal, secondGoal = null, keepOutput, within, co2PerKwh } = optimizer.settings;
  return {
    version: start.n, goal, second: secondGoal, keepOutput, within: plain(within * 100), co2: plain(co2PerKwh),
    levers: Object.fromEntries(start.levers.map((lever) => [lever.id, { on: lever.on, min: plain(lever.min ?? 0), max: plain(lever.max ?? 0), cost: plain(lever.cost) }])),
  };
}

/** What the form sends, or the first thing wrong with it. The server checks it again. */
export function studyOf(form, start) {
  const levers = {};
  for (const lever of start.levers) {
    const typed = form.levers[lever.id];
    const name = `${lever.code}, ${lever.name}`;
    const cost = typedNumber(typed.cost);
    if (typed.on && !(cost >= 0)) return { problem: `${name}: the cost is a number of at least 0.` };
    levers[lever.id] = { on: typed.on, ...(cost >= 0 ? { cost } : {}) };
    if (lever.kind === 'stop' || !typed.on) continue;
    const [min, max] = [typedNumber(typed.min), typedNumber(typed.max)];
    if (!Number.isFinite(min) || !Number.isFinite(max)) return { problem: `${name}: both limits are numbers.` };
    if (min > lever.now || max < lever.now) return { problem: `${name}: today's ${lever.now} must be inside the limits.` };
    Object.assign(levers[lever.id], { min, max });
  }
  if (!start.levers.some((lever) => form.levers[lever.id].on)) return { problem: 'Tick at least one thing that may change.' };
  const [within, co2] = [typedNumber(form.within), typedNumber(form.co2)];
  if (!(within >= 0 && within <= 20)) return { problem: 'Results that count as equal: from 0 to 20 %.' };
  if (!(co2 >= 0)) return { problem: 'CO₂ for a kWh is a number of at least 0.' };
  return { body: { version: start.n, settings: { goal: form.goal, secondGoal: form.second && form.second !== form.goal ? form.second : null, keepOutput: form.keepOutput, within: within / 100, co2PerKwh: co2, levers } } };
}

/** What the goal can be weighed against: nothing, the cost of the changes, or another goal this line has the numbers for. */
export const againstOf = (goals, goal) => [
  { id: null, label: 'Nothing, one goal' }, { id: 'cost', label: 'Cost of the changes' },
  ...goals.filter((item) => item.available && item.id !== goal).map(({ id, label }) => ({ id, label })),
];

const GROUPS = [['buffer', 'Belts', 'How many units may wait between two stations. A higher limit than now can make the belt longer.'], ['repair', 'Repairs', 'How long a stop takes, never longer than now'], ['stop', 'Planned stops', 'Done in the break, when the line stands still anyway']];
/** The levers in their three groups, empty ones left out. */
export const leverGroups = (start) => GROUPS.map(([kind, name, about]) => ({ kind, name, about, levers: start.levers.filter((lever) => lever.kind === kind) })).filter((group) => group.levers.length);

/** The three stages of a search, each on its own runs: their numbers are never set side by side. */
export const STAGES = [
  { id: 'search', name: 'Search', about: '5 runs for each configuration' },
  { id: 'check', name: 'Check the best', about: '30 runs for each of them' },
  { id: 'confirm', name: 'Confirm the winner', about: '30 new runs' },
];
export function stagesOf(run) {
  const at = STAGES.findIndex((stage) => stage.id === run.stage);
  return STAGES.map((stage, i) => ({ ...stage, state: run.status !== 'running' || i < at ? 'done' : i === at ? 'active' : 'todo' }));
}
/** How far a running search is, in words and as a share. */
export function progressOf(run) {
  if (run.stage === 'search') {
    if (!run.of || !run.done) return { share: 0, text: 'Starting' };
    const { metric } = metricsOf(run);
    const best = run.best == null ? 'nothing within your limits yet' : `best so far ${written(metric, run.best)}`;
    return { share: run.done / run.of, text: `${run.generation ? `Generation ${run.generation + 1}. ` : ''}${num(run.done)} configurations tried, ${num(run.of)} at most. ${best[0].toUpperCase()}${best.slice(1)}` };
  }
  const several = run.settings?.secondGoal;
  return { share: null, text: run.stage === 'check' ? 'Running the best ones 30 times' : `Running ${several ? 'the points of the curve' : 'the winner'} 30 more times, on runs ${several ? 'they were' : 'it was'} not chosen on` };
}

/** A part of the page to repaint by: while a search runs only its stage does, the rest is drawn in place. */
export const optimizerShape = (optimizer) => {
  const { last, words } = optimizer ?? {};
  const pace = (run) => run && [run.status, run.stage, run.at, run.result?.winner?.id].join();
  return JSON.stringify([pace(last), pace(last?.four), words?.at]);
};

const seconds = (value) => `${num(value, value < 100 ? 1 : 0)} s`;
/** The KPIs of the comparison: how each is written, and whether more of it is better. */
const KPIS = {
  output: { name: 'Good output a shift', write: (v) => num(v, 1), better: 1 },
  leadTimeMean: { name: 'Time through the line', write: seconds, better: -1 },
  wipMean: { name: 'Unfinished units in the line', write: (v) => num(v, 1), better: -1 },
  profit: { name: 'Profit a shift', write: (v, currency) => cash(v, currency), better: 1 },
  contribution: { name: 'Contribution a shift', write: (v, currency) => cash(v, currency), better: 1 },
  oee: { name: 'OEE at the bottleneck', write: (v) => pct(v), better: 1 },
  energyPerUnit: { name: 'Electricity a good unit', write: (v) => `${num(v, 3)} kWh`, better: -1 },
};
KPIS.cost = { name: 'One-off cost', write: (v, currency) => cash(v, currency), better: -1 };
const GOAL_KPI = { throughput: 'output', profit: 'profit', leadTime: 'leadTimeMean', energy: 'energyPerUnit', cost: 'cost' };
const written = (key, value, currency) => (value === null || value === undefined ? '–' : KPIS[key].write(value, currency));
const difference = (key, value, currency) => (value === 0 ? '±0' : `${value > 0 ? '+' : '−'}${written(key, Math.abs(value), currency)}`);

/** The KPIs a search is about: { metric, second (null with one goal) }, of a finished result or a running one. */
export function metricsOf({ result, settings, goal, secondGoal }) {
  const about = result ?? settings ?? { goal, secondGoal };
  return { metric: GOAL_KPI[about.goal], second: about.secondGoal ? GOAL_KPI[about.secondGoal] : null };
}

/** A paired difference as the page shows it; coloured only when its 95 % range leaves out zero. */
function changeOf(key, paired, currency) {
  if (!paired) return { text: '', range: null, tone: 'same' };
  const real = paired.low > 0 || paired.high < 0;
  return {
    text: difference(key, paired.mean, currency), range: `${difference(key, paired.low, currency)} to ${difference(key, paired.high, currency)}`,
    tone: !real ? 'same' : paired.mean * KPIS[key].better > 0 ? 'better' : 'worse',
  };
}

/** The winner beside the line as it is, on the fresh runs: the goal first. CO₂ only when the power is known. */
export function freshRows(result, currency, co2PerKwh) {
  const { fresh, metric } = result;
  if (!fresh) return [];
  const rows = [...new Set([metric, ...Object.keys(KPIS)])].filter((key) => fresh.today[key]?.mean != null).map((key) => ({
    key, name: KPIS[key].name, goal: key === metric, before: written(key, fresh.today[key].mean, currency), after: written(key, fresh.winner[key].mean, currency), change: changeOf(key, fresh.vsToday[key], currency),
  }));
  const [before, after] = [fresh.today, fresh.winner].map((kpis) => kpis.energyKwh?.mean);
  if (fresh.today.energyPerUnit?.mean != null && before != null) rows.push({ key: 'co2', name: 'CO₂ a shift (assumed factor)', goal: false, before: `${num(before * co2PerKwh, 1)} kg`, after: `${num(after * co2PerKwh, 1)} kg`, change: { text: `${signed((after - before) * co2PerKwh)} kg`, range: null, tone: 'same' } });
  return rows;
}

/** What the search came to: { id, tone, title, text }. */
export function verdictOf(result, currency) {
  const { verdict, metric, target } = result;
  const goal = KPIS[metric];
  const share = `${plain(result.within * 100)} %`;
  if (result.secondGoal && ['confirmed', 'luck'].includes(verdict.id)) {
    const said = pointGains(result, { verdict, cost: result.winner.cost }, currency).map((gain) => `${gain.name}: ${gain.text}`).join('. ');
    return verdict.id === 'confirmed' ? { id: 'confirmed', tone: 'ok', title: 'Confirmed on fresh runs', text: `${said}. Your limits hold, on 30 runs it was not chosen on.` }
      : { id: 'luck', tone: 'warn', title: 'Not confirmed: the gain may be luck', text: 'On 30 fresh runs neither goal is surely better than now. Don\'t change the line for this.' };
  }
  switch (verdict.id) {
    case 'confirmed': return { id: 'confirmed', tone: 'ok', title: 'Confirmed on fresh runs', text: `${goal.name}: ${changeOf(metric, verdict.gain, currency).text} on 30 runs it was not chosen on, and your limits hold.` };
    case 'limits': return { id: 'limits', tone: 'warn', title: 'Better, but not safely within your limits', text: `The gain is there on fresh runs too, but an unlucky run may fall below ${target ? `the target of ${num(target)} units` : 'your limits'} or what the line makes now. Leave it more room, or let more things change.` };
    case 'luck': return { id: 'luck', tone: 'warn', title: 'Not confirmed: the gain may be luck', text: 'On 30 fresh runs the 95 % range of the gain includes no gain at all. Don\'t change the line for this.' };
    case 'today': return { id: 'today', tone: 'ok', title: 'Keep the line as it is', text: `Nothing within your choices and limits is more than ${share} better for this goal, so no change is worth making.` };
    default: return { id: 'none', tone: 'bad', title: 'Nothing holds your limits', text: `${target ? `No configuration is sure to reach the target of ${num(target)} units` : 'No configuration keeps the output'}. ${result.check.today.ok ? '' : `The line as it is makes ${num(result.check.today.kpis.output.mean)} (${num(result.check.today.kpis.output.low)} to ${num(result.check.today.kpis.output.high)}). `}Let more things change, lower the target, or try an upgrade on the Analyst tab.` };
  }
}

/** The big number of the result: the gain on fresh runs with its range. */
export function gainOf(result, currency) {
  const { gain } = result.verdict;
  if (!gain) return null;
  const { metric } = result;
  const before = result.fresh.today[metric].mean;
  return { ...changeOf(metric, gain, currency), name: KPIS[metric].name, share: before ? `${signed((gain.mean / Math.abs(before)) * 100)} %` : null, afterCost: metric === 'profit' };
}

/** A change in a few words, for a table: "ST1 → ST2: 3 places", "ST2 repair: 15 s", "ST1 stop in the break". */
export function shortChange({ target, field, to }, levers) {
  const code = levers.find((lever) => lever.target === target)?.code ?? target;
  if (field === 'capacity') return `${code}: ${to} place${to === 1 ? '' : 's'}`;
  return field.startsWith('mttr') ? `${code} repair: ${plain(to)} s` : `${code} stop in the break`;
}
/** How many configurations the table shows before the rest is folded away. */
export const SHOWN = 6;

/** Every configuration of the check, the winner first, each with why it won or lost. */
export function runnerRows(result, currency, levers = []) {
  const { metric, within } = result;
  const { second } = metricsOf({ result });
  const share = `${plain(within * 100)} %`;
  const chosen = result.winner?.id;
  const why = (row) => (!second || !['winner', 'curve'].includes(row.why) ? row.why : row.id === chosen ? 'winner' : 'curve');
  const all = [result.check.today, ...result.check.candidates].map((row) => ({ ...row, why: why(row) }));
  const best = all.find((row) => row.why === 'winner');
  const say = (row) => {
    if (row.why === 'curve') return row.id === 'today' ? 'On the curve: costs nothing' : 'On the curve: better on one goal, worse on the other';
    if (second && row.why === 'winner') return result.front?.find((point) => point.id === row.id)?.suggested === false ? 'The point you chose' : 'On the curve, the best balance of both goals';
    if (second && row.why === 'behind') return 'Another one is at least as good on both goals';
    if (row.why === 'winner') return row.id === 'today' ? 'Best: no change is worth making' : all.some((other) => other.why === 'dearer') ? `Best, or within ${share} of it for less` : 'Best for the goal';
    if (row.why === 'limits') return `May fall ${num(Math.max(1, row.short))} unit${Math.max(1, Math.round(row.short)) === 1 ? '' : 's'} short of your limits when unlucky`;
    if (row.why === 'dearer') return row.cost > (best?.cost ?? 0) ? `No more than ${share} better, and costs more` : `No more than ${share} better, with more to change`;
    return 'Behind the winner on the goal';
  };
  const rank = { winner: 0, curve: 1, dearer: 1, behind: 2, limits: 3 };
  return all.map((row) => ({
    id: row.id, name: row.texts.length ? row.changes.map((change) => shortChange(change, levers)).join(', ') : 'The line as it is', full: row.texts.join(', '), why: row.why, reason: say(row), cost: row.cost ? cash(row.cost, currency) : '–',
    goal: written(metric, row.kpis[metric]?.mean, currency), second: second && second !== 'cost' ? written(second, row.kpis[second]?.mean, currency) : null, output: num(row.kpis.output.mean, 1),
    short: row.short ?? 0,
  })).sort((a, b) => rank[a.why] - rank[b.why] || a.short - b.short);
}

/** How much of what was possible the search has seen, in words. */
export function searchWords({ search, check }) {
  const seen = search.every ? `All ${num(search.combinations)} combinations` : `${num(search.tried)} of ${num(search.combinations)} combinations, by ${search.algorithm === 'nsga2' ? 'a genetic algorithm' : 'a guided search'}`;
  return `${seen} on 5 runs each; ${check.candidates.length} on 30 runs, beside the line as it is.`;
}

/** "Build this version": the winner's changes, or why not now. */
export const buildBody = (last) => bodyOf(last.result?.winner?.changes);

/** The same for the tuned line with the machine. A comparison from before the rows had their changes can't be built. */
export function buildBoth(four) {
  const both = four.rows?.find((row) => row.id === 'both');
  if (!both?.changes) return { refused: 'This comparison is from before it could be built. Compare again first.' };
  if (['sim', 'no'].includes(both.label)) return { refused: both.labelWhy ?? 'The 3D line can\'t have this yet.' };
  return bodyOf(both.changes);
}

function bodyOf(changes = []) {
  if (!changes.length) return { refused: 'There is nothing to build: the line stays as it is.' };
  return { body: { changes: changes.map(({ target, field, from, base, to, source }) => ({ target, field, ...(from === undefined ? {} : { from }), ...(base === undefined ? {} : { base }), to, source })) } };
}

/** Current, optimized, upgraded, both: { columns, rows }, all on the same fresh runs. */
export function fourWay(four, metric, currency, limit = PAYBACK_LIMIT) {
  const keys = [...new Set([metric, 'output', 'leadTimeMean', 'profit', 'contribution'])].filter((key) => four.rows[0].kpis[key]?.mean != null);
  const money = (row) => (row.price ? worthOf({ price: row.price, contribution: row.vsBase?.contribution, payback: row.payback }, limit)?.text : null);
  return {
    columns: four.rows.map((row) => row.name),
    rows: [
      ...keys.map((key) => ({ name: KPIS[key].name, cells: four.rows.map((row) => ({ text: written(key, row.kpis[key].mean, currency), ...(row.vsBase?.[key] ? { difference: changeOf(key, row.vsBase[key], currency).text, tone: changeOf(key, row.vsBase[key], currency).tone } : { difference: null, tone: 'same' }) })) })),
      { name: 'One-off cost of the tuning', cells: four.rows.map((row) => ({ text: row.cost ? cash(row.cost, currency) : '–', difference: null, tone: 'same' })) },
      { name: 'Price of the upgrade', cells: four.rows.map((row) => ({ text: row.price ? `${cash(row.price, currency)}${four.upgrade.assumed ? ' (assumed)' : ''}` : '–', difference: null, tone: 'same' })) },
      { name: 'Worth it?', cells: four.rows.map((row) => ({ text: money(row) ?? '–', difference: row.payback?.shifts && !money(row)?.startsWith('Not clear') ? `${num(row.payback.shifts, 1)} shifts` : null, tone: 'same' })) },
    ],
  };
}

/** The money a part leaves a shift once its one-off cost is spread, as text with its tone. */
function netOf(part, currency) {
  if (!part.net) return null;
  return { text: signedCash(part.net.mean, currency), range: `${signedCash(part.net.low, currency)} to ${signedCash(part.net.high, currency)}`, tone: part.net.low > 0 ? 'better' : part.net.high < 0 ? 'worse' : 'same' };
}

/**
 * The gain on the goal, split into what tuning gives and what the equipment adds to it; null for a
 * comparison kept from before it was worked out (agent/sim/evaluate.mjs, splitGains).
 * → { goal, before, after, again (why the equipment's cost isn't just its price), rows: [{ id, name, about, bars: [{ part, left, width }], change, cost, net }], zero, overlap, words }
 * Bars are shares of the chart's width; to the right is always better.
 */
export function splitOf(four, metric, currency) {
  const { split } = four;
  if (!split?.whole?.[metric]) return null;
  const { better, name: goal } = KPIS[metric];
  const what = four.upgrade.kind === 'machine' ? 'The extra machine' : 'The better equipment';
  const [tuning, machine, alone] = ['tuning', 'machine', 'alone'].map((part) => split[part][metric].mean * better);
  const points = [0, tuning, tuning + machine, alone];
  const [low, high] = [Math.min(...points), Math.max(...points)];
  const at = (value) => (high === low ? 0 : (value - low) / (high - low));
  const bar = (part, from, to) => ({ part, left: at(Math.min(from, to)), width: Math.abs(at(to) - at(from)) });
  const row = (id, name, about, bars) => ({ id, name, about, bars, change: changeOf(metric, split[id][metric], currency), cost: split[id].cost ? cash(split[id].cost, currency) : 'free', net: netOf(split[id], currency) });
  const clear = (range) => range.low > 0 || range.high < 0;
  const both = split.overlap[metric];
  const unit = metric === 'output' ? ' units' : '';
  const size = `${written(metric, Math.abs(both.mean), currency)}${unit}`;
  const overlap = !clear(both) || Number(both.mean.toFixed(1)) === 0 ? null
    : both.mean * better > 0 ? `Tuning and the new equipment partly fix the same problem, so together they give ${size} less than their two gains added up. That is why the equipment only gets credit for what it adds after tuning.`
      : `The two help each other: together they give ${size} more than their two gains added up.`;
  const part = (range, said) => (clear(range) ? `${said} ${difference(metric, range.mean, currency)}${unit}` : `${said} no clear gain`);
  const again = split.machine.cost - four.upgrade.price;
  return {
    goal, zero: at(0), before: written(metric, four.rows[0].kpis[metric].mean, currency), after: written(metric, four.rows[3].kpis[metric].mean, currency), overlap,
    again: Math.abs(again) < 0.5 ? null : `Tuned again with the new equipment, the settings cost ${cash(Math.abs(again), currency)} ${again > 0 ? 'more' : 'less'}: that is counted with the equipment.`,
    words: `${part(split.tuning[metric], 'Tuning gives')}. ${part(split.machine[metric], `${what} adds`)}.`,
    rows: [
      row('tuning', 'Tuning', four.rows[1].texts.length ? 'better settings, no new equipment' : 'nothing was worth changing', [bar('tuning', 0, tuning)]),
      row('machine', four.upgrade.name, 'on top of the tuning', [bar('machine', tuning, tuning + machine)]),
      row('whole', 'Both together', 'the two added up', [bar('tuning', 0, tuning), bar('machine', tuning, tuning + machine)]),
      row('alone', 'The same, without tuning', 'to compare', [bar('alone', 0, alone)]),
    ],
  };
}

// ---------- two goals, and how it was found ----------

/** What a point of the curve gains on each goal against the line now: [{ name, text, range, tone }]. */
export function pointGains(result, { verdict, cost }, currency) {
  const { metric, second } = metricsOf({ result });
  const gain = (key, paired) => ({ key, name: KPIS[key].name, ...changeOf(key, paired, currency) });
  return [gain(metric, verdict.gain), second === 'cost' ? { key: 'cost', name: KPIS.cost.name, text: cost ? cash(cost, currency) : 'free', range: null, tone: 'same' } : gain(second, verdict.gain2)];
}

/** The curve of a search with two goals, on the 30 fresh runs: today's line first. Null when there is none. */
export function curveOf(result, currency) {
  if (!result.front?.length) return null;
  const { metric, second } = metricsOf({ result });
  const value = (key, { kpis, cost }) => (key === 'cost' ? cost : kpis[key].mean);
  const point = (row) => ({ y: value(metric, row), x: value(second, row), said: `${KPIS[metric].name} ${written(metric, value(metric, row), currency)}, ${KPIS[second].name.toLowerCase()} ${written(second, value(second, row), currency)}` });
  const tone = { confirmed: 'ok', limits: 'warn', luck: 'warn' };
  return {
    metric, second, today: point({ kpis: result.fresh.today, cost: 0 }),
    points: result.front.map((row) => ({ id: row.id, ...point(row), texts: row.texts, suggested: row.suggested, chosen: row.id === result.winner.id, tone: tone[row.verdict.id], verdict: row.verdict.id, gains: pointGains(result, row, currency) })).sort((a, b) => a.x - b.x || a.y - b.y),
  };
}

/** Round numbers for an axis, at most `most` of them. */
export function ticksOf(low, high, most = 5) {
  if (!(high > low)) return [low];
  const rough = (high - low) / most;
  const size = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((n) => n * size).find((n) => n >= rough);
  const ticks = [];
  for (let at = Math.ceil(low / step - 1e-9) * step; at <= high + step * 1e-9; at += step) ticks.push(Number(at.toPrecision(10)));
  return ticks;
}
/** The two ends of an axis, with some air around the values. */
export function spanOf(values, air = 0.08) {
  const [low, high] = [Math.min(...values), Math.max(...values)];
  const more = (high - low || Math.abs(high) || 1) * air;
  return [low - more, high + more];
}

/**
 * The picture of a search: every configuration a dot ([generation, goal, second goal or cost, within the limits], today's
 * line first), left to right in the order they were tried, or by the second goal when there is one.
 * → { metric, second, dots: [{ x, y, share (of the generations), ok, said }], best: [{ x, y }], today, x: [low, high], y: [low, high], xName, yName, better }
 * The axis fits those within the limits: the others are kept at its edge.
 */
export function searchPicture({ points, metric, second = null, of = null }, currency) {
  if (!points?.length) return null;
  const last = Math.max(1, ...points.map(([generation]) => generation));
  const good = points.filter((point) => point[3]);
  const shown = [points[0], ...(good.length ? good : points)];
  const y = spanOf(shown.map((point) => point[1]).filter((value) => value !== null));
  const x = second ? spanOf(shown.map((point) => point[2]).filter((value) => value !== null)) : [0, Math.max(of ?? 0, points.length) + 1];
  if (second === 'cost') x[0] = Math.min(0, x[0]);
  const inside = ([low, high], value) => Math.min(high, Math.max(low, value));
  const { better } = KPIS[metric];
  const best = [];
  points.forEach(([, value, , ok], i) => { if (ok && value !== null && (!best.length || (value - best.at(-1).y) * better > 0)) best.push({ x: i + 1, y: value }); });
  return {
    metric, second, better, x, y, xName: second ? KPIS[second].name : 'Configurations tried', yName: KPIS[metric].name,
    dots: points.flatMap(([generation, value, across, ok], i) => (value === null || (second && across === null) ? [] : [{
      x: inside(x, second ? across : i + 1), y: inside(y, value), share: generation / last, generation, ok: Boolean(ok),
      said: `${i ? `Number ${num(i + 1)}${last > 1 ? `, generation ${generation + 1}` : ''}` : 'The line as it is'}: ${written(metric, value, currency)}${second ? `, ${written(second, across, currency)}` : ''}${ok ? '' : ', outside your limits'}`,
    }])),
    best: second ? [] : best, today: { x: second ? points[0][2] : null, y: points[0][1] },
  };
}
export const axisText = (key, value, currency) => (key ? written(key, value, currency) : num(value));

/** Name, method and end of a search in a few sentences, with the table behind its picture; null for one from before these were kept. */
export function howFound(result, currency) {
  const { search } = result;
  if (!search.algorithm) return null;
  const { metric } = metricsOf({ result });
  const ga = search.algorithm === 'nsga2';
  const what = {
    every: `There are only ${num(search.combinations)} combinations, so every one of them was tried. Nothing was left to chance.`,
    nsga2: `NSGA-II, a genetic algorithm from the Optuna library. It tries ${num(search.population)} configurations at a time, a generation. The best so far become parents: their settings are mixed, now and then one is changed at random, and the next generation is made of that.`,
  }[search.algorithm];
  const why = {
    every: ga ? 'It stopped because there was nothing left to try.' : null, limit: `It stopped at the limit of ${num(search.limit)} different configurations.`,
    converged: ga ? `It stopped because ${num(search.patience)} generations in a row found nothing better.` : null,
  }[search.stopped];
  return {
    title: { every: 'Every combination was tried', nsga2: 'Found by a genetic algorithm (NSGA-II)' }[search.algorithm],
    text: [what, `${num(search.tried)} of ${num(search.combinations)} combinations tried, ${num(search.withinLimits)} within your limits.`, why, ga && !result.secondGoal ? 'At the end each change was undone in turn, and those that made no real difference were left out.' : null, search.every ? null : 'It gives the best one found, which need not be the best there is.'].filter(Boolean),
    rows: search.generations.map((item, i) => ({ generation: i + 1, tried: num(item.tried), within: num(item.withinLimits), best: item.best === null ? 'none yet' : written(metric, item.best, currency) })),
  };
}

/** The belts a configuration makes longer: { metres, text }, or null. */
export function growthOf(changes = []) {
  const longer = changes.filter((change) => change.length);
  if (!longer.length) return null;
  const metres = longer.reduce((sum, { length }) => sum + length.to - length.from, 0);
  return { metres, text: `${longer.length === 1 ? 'One belt gets' : `${longer.length} belts get`} longer, ${num(metres, 1)} m in all. The price is the one from the form, whatever the length.` };
}
