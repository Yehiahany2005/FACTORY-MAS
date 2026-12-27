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
  const { goal, keepOutput, within, co2PerKwh } = optimizer.settings;
  return {
    version: start.n, goal, keepOutput, within: plain(within * 100), co2: plain(co2PerKwh),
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
  return { body: { version: start.n, settings: { goal: form.goal, keepOutput: form.keepOutput, within: within / 100, co2PerKwh: co2, levers } } };
}

const GROUPS = [['buffer', 'Belts', 'How many units may wait between two stations. A higher limit than now can make the belt longer.'], ['repair', 'Repairs', 'How long a stop takes, never longer than now'], ['stop', 'Planned stops', 'Done in the break, when the line stands still anyway']];
/** The levers in their three groups, empty ones left out. */
export const leverGroups = (start) => GROUPS.map(([kind, name, about]) => ({ kind, name, about, levers: start.levers.filter((lever) => lever.kind === kind) })).filter((group) => group.levers.length);

/** The three stages of a search, each with the kind of shift it runs: they are never compared. */
export const STAGES = [
  { id: 'search', name: 'Search', about: 'One exact shift for each configuration', mode: 'deterministic' },
  { id: 'check', name: 'Check the best', about: 'Random shifts 1 to 30', mode: 'seeds' },
  { id: 'confirm', name: 'Confirm the winner', about: 'Fresh shifts 101 to 130', mode: 'seeds' },
];
export function stagesOf(run) {
  const at = STAGES.findIndex((stage) => stage.id === run.stage);
  return STAGES.map((stage, i) => ({ ...stage, state: run.status !== 'running' || i < at ? 'done' : i === at ? 'active' : 'todo' }));
}
/** How far a running search is, in words and as a share. */
export function progressOf(run) {
  if (run.stage === 'search') return { share: run.of ? run.done / run.of : 0, text: run.of ? `${num(run.done)} of ${num(run.of)} configurations tried` : 'Starting' };
  return { share: null, text: run.stage === 'check' ? 'Running the best ones on random shifts' : 'Running the winner on shifts it was not chosen on' };
}

/** A part of the page to repaint by: the bar moves in tenths, not with every batch. */
export const optimizerShape = (optimizer) => {
  const { last, words } = optimizer ?? {};
  const pace = (run) => run && [run.status, run.stage, run.of ? Math.floor((10 * run.done) / run.of) : 0, run.at].join();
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
const written = (key, value, currency) => (value === null || value === undefined ? '–' : KPIS[key].write(value, currency));
const difference = (key, value, currency) => (value === 0 ? '±0' : `${value > 0 ? '+' : '−'}${written(key, Math.abs(value), currency)}`);

/** A paired difference as the page shows it; coloured only when its 95 % range leaves out zero. */
function changeOf(key, paired, currency) {
  if (!paired) return { text: '', range: null, tone: 'same' };
  const real = paired.low > 0 || paired.high < 0;
  return {
    text: difference(key, paired.mean, currency), range: `${difference(key, paired.low, currency)} to ${difference(key, paired.high, currency)}`,
    tone: !real ? 'same' : paired.mean * KPIS[key].better > 0 ? 'better' : 'worse',
  };
}

/** The winner beside the line as it is, on the fresh shifts: the goal first. CO₂ only when the power is known. */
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
  switch (verdict.id) {
    case 'confirmed': return { id: 'confirmed', tone: 'ok', title: 'Confirmed on fresh shifts', text: `${goal.name}: ${changeOf(metric, verdict.gain, currency).text} on 30 shifts it was not chosen on, and your limits hold.` };
    case 'limits': return { id: 'limits', tone: 'warn', title: 'Better, but not safely within your limits', text: `The gain is there on fresh shifts too, but an unlucky shift may fall below ${target ? `the target of ${num(target)} units` : 'your limits'} or what the line makes now. Leave it more room, or let more things change.` };
    case 'luck': return { id: 'luck', tone: 'warn', title: 'Not confirmed: the gain may be luck', text: 'On 30 fresh shifts the 95 % range of the gain includes no gain at all. Don\'t change the line for this.' };
    case 'today': return { id: 'today', tone: 'ok', title: 'Keep the line as it is', text: `Nothing within your choices and limits is more than ${share} better for this goal, so no change is worth making.` };
    default: return { id: 'none', tone: 'bad', title: 'Nothing holds your limits', text: `${target ? `On random shifts no configuration is sure to reach the target of ${num(target)} units` : 'No configuration keeps the output'}. ${result.check.today.ok ? '' : `The line as it is makes ${num(result.check.today.kpis.output.mean)} (${num(result.check.today.kpis.output.low)} to ${num(result.check.today.kpis.output.high)}). `}Let more things change, lower the target, or try an upgrade on the Analyst tab.` };
  }
}

/** The big number of the result: the gain on fresh shifts with its range. */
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
  const share = `${plain(within * 100)} %`;
  const all = [result.check.today, ...result.check.candidates];
  const best = all.find((row) => row.why === 'winner');
  const say = (row) => {
    if (row.why === 'winner') return row === result.check.today ? 'Best: no change is worth making' : all.some((other) => other.why === 'dearer') ? `Best, or within ${share} of it for less` : 'Best for the goal';
    if (row.why === 'limits') return `May fall ${num(Math.max(1, row.short))} unit${Math.max(1, Math.round(row.short)) === 1 ? '' : 's'} short of your limits on an unlucky run of shifts`;
    if (row.why === 'dearer') return row.cost > (best?.cost ?? 0) ? `No more than ${share} better, and costs more` : `No more than ${share} better, with more to change`;
    return 'Behind the winner on the goal';
  };
  const rank = { winner: 0, dearer: 1, behind: 2, limits: 3 };
  return all.map((row) => ({
    id: row.id, name: row.texts.length ? row.changes.map((change) => shortChange(change, levers)).join(', ') : 'The line as it is', full: row.texts.join(', '), why: row.why, reason: say(row), cost: row.cost ? cash(row.cost, currency) : '–',
    goal: written(metric, row.kpis[metric]?.mean, currency), output: num(row.kpis.output.mean, 1),
    short: row.short ?? 0,
  })).sort((a, b) => rank[a.why] - rank[b.why] || a.short - b.short);
}

/** How much of what was possible the search has seen, in words. */
export function searchWords({ search, check }) {
  const seen = search.every ? `All ${num(search.combinations)} combinations` : `${num(search.tried)} of ${num(search.combinations)} combinations, by a guided search`;
  return `${seen} on one exact shift each; ${check.candidates.length} on 30 random shifts, beside the line as it is.`;
}

/** "Build this version": the winner's changes, or why not now. */
export function buildBody(last) {
  const changes = last.result?.winner?.changes ?? [];
  if (!changes.length) return { refused: 'There is nothing to build: the line stays as it is.' };
  return { body: { changes: changes.map(({ target, field, from, base, to, source }) => ({ target, field, ...(from === undefined ? {} : { from }), ...(base === undefined ? {} : { base }), to, source })) } };
}

/** Current, optimized, upgraded, both: { columns, rows }, all on the same fresh shifts. */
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

/** Which part of the whole gain is tuning's and which the machine's, on the goal; null when it can't be told. */
export function splitOf(four, metric, currency) {
  const [, tuned, bought, both] = four.rows;
  const gain = (row) => row.vsBase?.[metric]?.mean ?? 0;
  if (!both?.vsBase) return null;
  const say = (value) => (metric === 'profit' ? signedCash(value, currency) : difference(metric, value, currency));
  return `Tuning alone: ${say(gain(tuned))}. The upgrade alone: ${say(gain(bought))}. Both: ${say(gain(both))}.`;
}
