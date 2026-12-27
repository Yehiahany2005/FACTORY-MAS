/*
 * The Analyst (simulation crew, batch 6; docs/planning/SimPlan.md): turns a question about a modelled line into
 * an experiment plan, and explains the results code worked out. It never computes a number: the
 * experiment runner does (sim/twinsim/experiment.py), and a number check rejects any number in
 * its report that isn't in the results (D47, as D33's checklist checks the clarifier).
 *
 * `mode` (sim/KPIS.md, "Two ways to run"): 'deterministic', one exact shift a scenario and no
 * ranges, or 'seeds', many random shifts with 95 % ranges. One conversation runs in one mode.
 *
 *   analystPrompt(mode)                     the system prompt
 *   planInput({ params, upgrades, overview, thread })  a chat turn's message: the line, what can
 *                                           change, the upgrades for sale, the base case, the talk
 *   checkPlan(plan, params, { mode, docs, upgrades, said })  the checklist, by code → { plan, checks,
 *                                           problems }. docs: the line's documents, for what it could
 *                                           have; said: amounts of money the user wrote
 *   checkScenario(params, set)              what is wrong with one scenario's changes, or null
 *   scenariosOf(plan, params)               the plan's scenarios as the runner takes them
 *   compactResults(results, plan, params, { paybackLimit })  what the report is written from (and
 *                                           checked against)
 *   reportInput({ plan, compact })          the report's message
 *   numbersIn(text)                         every number a text writes, as { text, value, decimals }
 *   numberCheck(text, allowed)              → { ok, unknown: [the numbers it can't find] }
 *   allowedNumbers(compact, params, extra)  the numbers a report may use
 *   analystTurn({ call, mode, params, overview, thread })  one chat turn → { reply, message, plan, checks, problems, calls }
 *   analystReport({ call, plan, results, params, thread })  → { report, unknown, rounds, calls, compact }
 *
 * Its scenarios are changes to the line in the one format of changes.mjs, and upgrades by their id in
 * the catalogue (upgrades.mjs): it can't write a price, and what the line can't have is refused or
 * marked "simulation only" by code. Each scenario says why it was chosen (`why`), which is kept with
 * the plan, its results and its report.
 *
 * A reply is JSON (readReply from the spec writer: a fence or stray text around it is removed):
 *   { "reply": "ask", "message": "…" }                  a question back to the user
 *   { "reply": "plan", "message": "…", "plan": {…} }    the plan for the user to approve
 * A report: { "answer": "…", "sections": [{ "heading", "text" }], "caveats": ["…"] }.
 */
import { worthOf, PAYBACK_LIMIT } from '../../src/sim/worth.js';
import { readReply } from '../spec-writer/writer.mjs';
import { LABELS } from './changes.mjs';
import { idealCycle } from './params.mjs';
import { scenarioOf, upgradeCatalogue } from './upgrades.mjs';
import { scenarioProblem, whatIfOptions } from './what-if.mjs';

export const QUESTION_TYPES = {
  investment: 'Is an upgrade worth it, or which one is (its gain, its payback)?',
  capacity: 'How much can the line make, and does it meet its target?',
  bottleneck: 'Which station limits the line, and by how much?',
  breakdowns: 'What do breakdowns cost, and where?',
  whatif: 'What changes if a number changes (a time, a capacity, an MTBF, a scrap rate)?',
};
export const KPIS = {
  output: 'good units a shift', scrap: 'scrapped units a shift', attainment: 'output ÷ target', hit: 'share of shifts reaching the target',
  throughputPerHour: 'good units a working hour', oee: 'OEE at the bottleneck', availability: 'OEE availability', performance: 'OEE performance', quality: 'OEE quality',
  contribution: 'money a shift: good × margin − scrap × scrap cost', profit: 'contribution less the running cost and the cost of stops', downtimeCost: 'downtime hours × rate', downtimeMinutes: 'minutes down a shift', stops: 'breakdowns a shift',
  wipMean: 'units in the line on average', leadTimeMean: 'seconds from release to exit', leadTimeP95: '95th percentile lead time',
};
export const MIN_RUNS = 10;
export const MAX_RUNS = 100;
/** Scenarios a plan may add to the base case: more would answer no question better. */
export const MAX_SCENARIOS = 6;
export const MAX_PLAN_REPAIRS = 2;
export const MAX_REPORT_REWRITES = 2;
const ID = /^[a-z0-9][a-z0-9_-]{0,39}$/;

const json = (value) => JSON.stringify(value, null, 1);
const round = (value, digits) => (value == null ? null : Number(Number(value).toFixed(digits)));
/** One exact shift, or many random ones? */
const isExact = (mode) => mode === 'deterministic';
/** A mean or bound, rounded as the report should quote it: units to 1 decimal, shares to 3. */
const tidy = (value) => (value == null ? null : Math.abs(value) >= 100 ? round(value, 1) : round(value, 3));
/** A statistic: its mean and 95 % range, or the value alone when the run was exact (it has no range). */
const range = (stats) => (stats ? { mean: tidy(stats.mean), ...(stats.low == null ? {} : { low: tidy(stats.low), high: tidy(stats.high) }) } : null);

export function analystPrompt(mode = 'seeds') {
  const exact = isExact(mode);
  return [
    'You are the Analyst of the Factory MAS simulation crew. A production line has a SimPy model that plain code has checked',
    'against its specs and its 3D twin. People ask you questions about the line ("should we buy a second ST3?",',
    ...(exact ? [
      '"what do breakdowns cost us?"). You never compute or guess a number yourself: code runs the model over one',
      'deterministic shift a scenario (every time is its average, breakdowns come at fixed intervals), so each number is',
      'one exact value with no range. You plan the experiment, the user approves the plan, code runs it, then you',
      'explain what came out.',
    ] : [
      '"what do breakdowns cost us?"). You never compute or guess a number yourself: code runs the model over many',
      'shifts on the same random seeds and works out every number with its 95 % range. You plan the experiment, the',
      'user approves the plan, code runs it, then you explain what came out.',
    ]),
    '',
    'Answer with JSON only, one of:',
    '{ "reply": "ask", "message": "one short question back, when the question is unclear" }',
    '{ "reply": "plan", "message": "what you will run and why, in two or three sentences", "plan": {',
    '    "question": "the question in one line",',
    `    "type": one of ${Object.keys(QUESTION_TYPES).map((t) => `"${t}"`).join(', ')},`,
    `    "kpis": from ${Object.keys(KPIS).map((k) => `"${k}"`).join(', ')},`,
    '    "scenarios": [ { "id": "short-id", "name": "what it is", "why": "why this experiment, in one sentence",',
    '                     "upgrades": ["<an id from <upgrades>>"],',
    '                     "changes": [ { "target": "…", "field": "…", "to": value } ] } ],',
    `    "runs": ${exact ? 1 : 30}, "horizon": "shift" or "week", "assumptions": ["what you assumed that the user should know"] } }`,
    '',
    'Rules for the plan:',
    '- The base case and a run without breakdowns are always run; add only the scenarios the question needs (none for',
    '  "bottleneck" or "breakdowns" questions if the base case answers them).',
    '- A scenario is upgrades, changes, or both together (both lists may be left out, not both at once). A change is a',
    '  target and a field listed in <can_change>, and the new value in that field\'s unit (a share such as scrapRate from 0',
    '  to 1; pace is a factor: 2 is twice as fast). For something to buy, use its upgrade, not a change of your own.',
    `- At most ${MAX_SCENARIOS} scenarios. Say in "why" what makes each one worth running for this question, from the base case.`,
    '- Every upgrade has a label. "Simulation only" can be tried but not built: say so. One marked "Not possible" is refused.',
    '- Prices are the catalogue\'s. Never write a price of your own in a scenario or in your words; one marked assumed has no',
    '  source yet: say so. If the user names another price, ask them to set it in the upgrade catalogue on this page.',
    `- ${exact ? 'runs is always 1: another run would give the same numbers' : 'runs between 10 and 100 (30 is the default)'}. Money rates marked assumed are placeholders: say so.`,
    ...(exact ? ['- "hit" is 1 when the shift reaches its target and 0 when it misses it: say reached or missed, never a share of shifts.'] : []),
    '',
    'When asked for a report, answer with JSON only:',
    '{ "answer": "the answer in two or three sentences", "sections": [ { "heading": "…", "text": "…" } ], "caveats": ["…"] }',
    'Every number you write must be in the <results> you are given (rounded as they are, or as a percentage of a share',
    `such as 0.926 → 92.6 %). Write numbers in full (1,666, not 1.7k); ${exact ? 'there are no ranges, so claim none' : 'give the 95 % range where it matters'}; never`,
    'invent, add up or estimate a number. A check rejects any number it can\'t find, and you are asked to rewrite.',
    'Whether a purchase is worth it is worked out by code ("worth" in the results, against the payback limit): report that',
    'verdict, don\'t make your own. Name what is simulation only, since it can\'t be built as a version of the line.',
  ].join('\n');
}

/** The line as the analyst needs it: stations, their cycles, breakdowns, scrap, the shift and the money. */
function lineBrief(params) {
  const { investments: _, ...economics } = params.economics ?? {};
  return {
    name: params.name,
    stations: params.stations.map((station, i) => ({
      index: i, id: station.id, code: station.code, name: station.name, idealCycleSeconds: idealCycle(station),
      resources: station.resources, phases: station.phases, breakdowns: station.breakdowns, scrapRate: station.scrapRate,
    })),
    belts: params.belts.map(({ id, from, to, capacity, travelSeconds }) => ({ id, from, to, capacity, travelSeconds })),
    operations: params.operations,
    economics,
  };
}

const changesBrief = (options) => options.map(({ target, code, fields }) => ({ target, code, fields: fields.map(({ field, label, unit, value, min, max, choices }) => ({ field, label, now: value, ...(unit && unit !== '%' ? { unit } : {}), ...(choices ? { choices: choices.map(([id]) => id) } : { min, max }) })) }));
const upgradesBrief = (upgrades) => upgrades.map(({ id, name, text, why, label, price, assumed }) => ({ id, name, effect: text, label: LABELS[label] ?? null, ...(label === 'no' ? { why } : {}), price, assumed }));

export function planInput({ params, docs = null, upgrades = upgradeCatalogue({ params, docs }), overview = null, thread = [], saved = [], optimizer = null }) {
  return [
    '<line>', json(lineBrief(params)), '</line>',
    '', '<can_change> (what a scenario may change, with the value now)', JSON.stringify(changesBrief(whatIfOptions(params, docs))), '</can_change>',
    '', '<upgrades> (what can be bought for this line)', json(upgradesBrief(upgrades)), '</upgrades>',
    ...(overview ? ['', `<base_case> (already run: ${overview.mode === 'deterministic' ? 'one deterministic shift' : '30 shifts'})`, json(overview), '</base_case>'] : []),
    // Scenarios the user named (batch 8): when the user mentions one, use its changes as they are.
    ...(saved.length ? ['', '<saved_scenarios> (named by the user; reuse their changes when the user names one)', json(saved.map(({ name, set, changes, upgrades: bought }) => (changes ? { name, changes: changes.filter((change) => change.source !== 'upgrade').map(({ target, field, to }) => ({ target, field, to })), upgrades: (bought ?? []).map((item) => item.id) } : { name, set }))), '</saved_scenarios>'] : []),
    // The Optimizer's last winner (optimizer.mjs): to explain it, run it whole and its changes one by one.
    ...(optimizer ? ['', '<optimizer> (the best configuration plain code found; to explain it, test all its changes together and each alone)', json(optimizer), '</optimizer>'] : []),
    '', '<conversation>',
    ...thread.map((turn) => `${turn.role === 'user' ? 'User' : 'Analyst'}: ${turn.text}`),
    '</conversation>',
    '', 'Answer the user\'s last message with JSON: a question back, or a plan.',
  ].join('\n');
}

/** What is wrong with a scenario's changes to params ({ '/pointer': value }), or null. */
export const checkScenario = scenarioProblem;

const SIGNS = '€|\\$|£|EUR|USD|GBP|EGP';
const AMOUNT = new RegExp(`(?:${SIGNS})\\s?(\\d[\\d,]*(?:\\.\\d+)?)|(\\d[\\d,]*(?:\\.\\d+)?)\\s?(?:${SIGNS})`, 'g');
/** The amounts of money a text names. */
export const amountsIn = (text) => [...String(text ?? '').matchAll(AMOUNT)].map((match) => Number((match[1] ?? match[2]).replace(/,/g, '')));

/**
 * The checklist, by code (shown on the plan card). Returns the plan tidied up (each scenario with
 * its pointers, its changes and their labels, and the catalogue's price; runs and horizon filled
 * in), each check, and the problems.
 */
export function checkPlan(raw, params, { mode = 'seeds', docs = null, upgrades = upgradeCatalogue({ params, docs }), said = [] } = {}) {
  const checks = [];
  const check = (id, label, problem) => checks.push({ id, label, ok: !problem, detail: problem ?? null });
  const plan = {
    question: String(raw?.question ?? '').trim(),
    type: raw?.type,
    kpis: Array.isArray(raw?.kpis) ? [...new Set(raw.kpis)] : [],
    scenarios: [],
    runs: isExact(mode) ? 1 : raw?.runs ?? 30, // an exact shift is the same however often it runs
    horizon: raw?.horizon ?? 'shift',
    assumptions: Array.isArray(raw?.assumptions) ? raw.assumptions.map(String) : [],
  };
  check('question', 'The question in one line', plan.question ? null : 'the plan has no question');
  check('type', 'A kind of question code can answer', QUESTION_TYPES[plan.type] ? null : `"${plan.type}" is not one of ${Object.keys(QUESTION_TYPES).join(', ')}`);
  const unknown = plan.kpis.filter((kpi) => !KPIS[kpi]);
  check('kpis', 'KPIs code works out', !plan.kpis.length ? 'no KPIs chosen' : unknown.length ? `unknown KPIs: ${unknown.join(', ')}` : null);

  const problems = [];
  const prices = [];
  const silent = [];
  const ids = new Set();
  const sent = Array.isArray(raw?.scenarios) ? raw.scenarios : [];
  sent.forEach((item, i) => {
    // An upgrade alone may be named in short: { "investment": "<id>" }.
    const bought = item?.investment ? [item.investment] : Array.isArray(item?.upgrades) ? item.upgrades.map(String) : [];
    const id = String(item?.id ?? item?.investment ?? (bought.length === 1 ? bought[0] : ''));
    if (!ID.test(id) || ['base', 'no-breakdowns'].includes(id)) return problems.push(`scenario ${i + 1}: "${id}" is not a usable id (lower-case letters, digits, - and _)`);
    if (ids.has(id)) return problems.push(`scenario ${i + 1}: "${id}" twice`);
    const set = item.set && typeof item.set === 'object' && Object.keys(item.set).length ? item.set : null;
    const changes = Array.isArray(item.changes) ? item.changes.map((change) => ({ target: change?.target, field: change?.field, to: change?.to, source: 'analyst' })) : [];
    if (!set && !changes.length && !bought.length) return problems.push(`scenario "${id}": it changes nothing (no upgrades and no changes)`);
    const made = scenarioOf({ params, docs, upgrades }, { upgrades: bought, changes, set });
    if (made.problem) return problems.push(`scenario "${id}": ${made.problem}`);
    ids.add(id);
    if (item.price !== undefined) prices.push(`scenario "${id}" brings a price of its own: a price comes from the catalogue`);
    const why = String(item.why ?? '').trim();
    if (!why) silent.push(`"${id}"`);
    return plan.scenarios.push({
      id, name: String(item.name ?? made.name), kind: made.price ? 'investment' : 'custom', why: why || null, set: made.set, changes: made.changes, upgrades: made.upgrades,
      label: made.label, labelWhy: made.why, ...(made.price ? { price: made.price } : {}),
    });
  });
  if (sent.length > MAX_SCENARIOS) problems.push(`${sent.length} scenarios: at most ${MAX_SCENARIOS}`);
  const needsScenario = ['investment', 'whatif'].includes(plan.type) && !plan.scenarios.length;
  check('scenarios', 'Only changes this line can take, and upgrades it has the equipment for', problems.length ? problems.join(' · ') : needsScenario ? `a ${plan.type} question needs at least one scenario` : null);
  check('why', 'A reason for each experiment', silent.length ? `no "why" for ${silent.join(', ')}` : null);
  // Its words may name the catalogue's prices, the line's own rates and what the user wrote, nothing else.
  const known = [...upgrades.map((item) => item.price), ...plan.scenarios.map((item) => item.price ?? 0), ...Object.values(params.economics ?? {}).filter((value) => typeof value === 'number'), ...said];
  const words = [raw?.message, raw?.question, ...sent.flatMap((item) => [item?.name, item?.why]), ...plan.assumptions].join(' \n ');
  const strange = [...new Set(amountsIn(words))].filter((amount) => !known.some((value) => Math.abs(value - amount) < 0.005));
  if (strange.length) prices.push(`${strange.join(', ')} is not an amount of the catalogue or of the line`);
  check('prices', 'Prices from the catalogue only', prices.length ? prices.join(' · ') : null);
  if (isExact(mode)) check('runs', 'One exact shift a scenario', null);
  else check('runs', `Between ${MIN_RUNS} and ${MAX_RUNS} shifts a scenario`, Number.isInteger(plan.runs) && plan.runs >= MIN_RUNS && plan.runs <= MAX_RUNS ? null : `runs ${plan.runs} is not a whole number from ${MIN_RUNS} to ${MAX_RUNS}`);
  check('horizon', 'A shift or a week', ['shift', 'week'].includes(plan.horizon) ? null : `horizon "${plan.horizon}" is not shift or week`);
  const assumed = [params.operations?.assumed && 'the shift and target', params.economics?.assumed && 'the money rates'].filter(Boolean);
  check('assumptions', assumed.length ? `Says that ${assumed.join(' and ')} are assumed` : 'Assumptions stated',
    assumed.length && !plan.assumptions.length ? `${assumed.join(' and ')} are placeholders: the plan must say so in assumptions` : null);
  return { plan, checks, problems: checks.filter((item) => !item.ok).map((item) => `${item.label}: ${item.detail}`) };
}

/** The plan's scenarios as runExperiment takes them. */
export function scenariosOf(plan) {
  return plan.scenarios.map(({ id, name, kind, set, price }) => ({ id, name, kind, set, ...(price ? { price } : {}) }));
}

/** The base case as the plan's conversation sees it (a few numbers, from an overview's results). */
export function overviewOf(results) {
  const base = results?.scenarios?.[0];
  if (!base) return null;
  return {
    mode: results.mode ?? 'seeds',
    runs: results.runs,
    output: range(base.kpis.output), oee: range(base.kpis.oee), contribution: range(base.kpis.contribution),
    bottleneck: results.bottleneck, breakdownCostPerShift: results.breakdownCost?.moneyPerShift ?? null,
  };
}

/**
 * What the report is written from, and checked against: for each scenario the chosen KPIs (and
 * output, OEE and contribution) with their ranges, the paired difference to the base case and its
 * change in %, the payback; the week; the cost of breakdowns; the stations of the base case.
 */
export function compactResults(results, plan, params, { paybackLimit = PAYBACK_LIMIT } = {}) {
  const kpis = [...new Set(['output', 'oee', 'contribution', ...plan.kpis])];
  const code = (id) => params.stations.find((station) => station.id === id)?.code ?? id;
  const base = results.scenarios[0];
  const planned = new Map((plan.scenarios ?? []).map((scenario) => [scenario.id, scenario]));
  const bought = [...planned.values()].flatMap((scenario) => scenario.upgrades ?? []);
  return {
    mode: results.mode ?? 'seeds',
    runs: results.runs,
    ...(bought.length ? { paybackLimitShifts: paybackLimit, pricesAssumed: bought.some((item) => item.assumed) } : {}),
    shiftHours: results.shift.lengthHours,
    shiftsPerWeek: results.shiftsPerWeek,
    target: results.target?.perShift ?? null,
    currency: results.economics.currency,
    ratesAssumed: Boolean(results.economics.assumed),
    targetAssumed: Boolean(results.target?.assumed),
    bottleneck: code(results.bottleneck),
    scenarios: results.scenarios.map((scenario) => ({
      id: scenario.id, name: scenario.name, kind: scenario.kind, ...(scenario.price ? { price: scenario.price } : {}),
      kpis: Object.fromEntries(kpis.filter((k) => scenario.kpis[k]).map((k) => [k, range(scenario.kpis[k])])),
      ...(scenario.vsBase ? {
        vsBase: Object.fromEntries(Object.entries(scenario.vsBase).filter(([k]) => kpis.includes(k)).map(([k, stats]) => [k, {
          ...range(stats),
          changePercent: base.kpis[k]?.mean ? round((stats.mean / base.kpis[k].mean) * 100, 1) : null,
        }])),
      } : {}),
      ...(scenario.payback !== undefined ? { payback: scenario.payback } : {}),
      ...(scenario.price ? { worth: worthOf({ price: scenario.price, contribution: scenario.vsBase?.contribution, payback: scenario.payback }, paybackLimit)?.text } : {}),
      ...(planned.get(scenario.id)?.changes ? { changes: planned.get(scenario.id).changes.map((change) => change.text), label: LABELS[planned.get(scenario.id).label] ?? null } : {}),
    })),
    week: plan.horizon === 'week' ? Object.fromEntries(Object.entries(results.week).map(([k, stats]) => [k, range(stats)])) : undefined,
    breakdownCost: results.breakdownCost ? {
      unitsPerShift: range(results.breakdownCost.unitsPerShift),
      moneyPerShift: results.breakdownCost.moneyPerShift,
      moneyPerWeek: results.breakdownCost.moneyPerWeek,
    } : null,
    stations: Object.entries(base.stations).map(([id, station]) => ({
      code: code(id), utilisation: tidy(station.utilisation.mean), oee: tidy(station.oee.mean), bottleneckShare: tidy(station.bottleneckShare?.mean),
      downMinutes: tidy(station.downMinutes.mean), starvedShare: tidy(station.starvedShare.mean), blockedShare: tidy(station.blockedShare.mean),
    })),
  };
}

export function reportInput({ plan, compact, problems = [] }) {
  return [
    '<plan>', json(plan), '</plan>',
    '', '<results> (worked out by code over the runs; every number you write must be here)', json(compact), '</results>',
    ...(problems.length ? ['', '<rejected> your last report wrote numbers that are not in the results:', ...problems.map((p) => `- ${p}`), 'Rewrite it with numbers from the results only.', '</rejected>'] : []),
    '', 'Write the report as JSON: { "answer", "sections": [{ "heading", "text" }], "caveats" }.',
  ].join('\n');
}

/** Every number a text writes: "1,666", "92.6", "€181" and "9.5" count; "ST3" and "D47" don't. */
export function numbersIn(text) {
  const found = [];
  const pattern = /(?<![A-Za-z_\d.,])(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?(?![\d])/g;
  for (const match of String(text ?? '').matchAll(pattern)) {
    const whole = match[1].replace(/,/g, '');
    const decimals = match[2] ? match[2].length - 1 : 0;
    found.push({ text: match[0], value: Number(`${whole}${match[2] ?? ''}`), decimals });
  }
  return found;
}

/** Every number in a value (recursively), each also as a percentage when it is a share. */
function collect(value, into) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    into.push(Math.abs(value));
    if (Math.abs(value) <= 1.5) into.push(Math.abs(value) * 100);
  } else if (Array.isArray(value)) value.forEach((item) => collect(item, into));
  else if (value && typeof value === 'object') Object.values(value).forEach((item) => collect(item, into));
  return into;
}

/** The numbers a report may use: the results, the line's own numbers, the plan, 95 (%) and 0–10. */
export function allowedNumbers(compact, params, extra = []) {
  const into = collect(compact, []);
  collect(params.economics, into);
  collect(params.operations, into);
  params.stations.forEach((station) => {
    into.push(idealCycle(station), station.scrapRate * 100);
    collect(station.breakdowns.map(({ mtbf, mttr }) => ({ mtbf, mttr })), into);
    Object.values(station.resources).forEach((resource) => into.push(resource.capacity));
  });
  into.push(95, ...Array.from({ length: 11 }, (_, i) => i));
  extra.forEach((value) => collect(value, into));
  return into;
}

/** The numbers of `text` that aren't in `allowed` (as written, rounded to their own decimals). */
export function numberCheck(text, allowed) {
  const unknown = numbersIn(text).filter(({ value, decimals }) => {
    const slack = 0.5 * 10 ** -decimals + 1e-9;
    return !allowed.some((v) => Math.abs(v - value) <= slack);
  });
  return { ok: unknown.length === 0, unknown: [...new Set(unknown.map((item) => item.text))] };
}

const reportText = (report) => [report?.answer, ...(report?.sections ?? []).flatMap((s) => [s.heading, s.text]), ...(report?.caveats ?? [])].filter(Boolean).join('\n');

/** The numbers the user wrote in the conversation (they may be quoted back). */
const userNumbers = (thread) => thread.filter((turn) => turn.role === 'user').flatMap((turn) => numbersIn(turn.text).map((n) => n.value));

/**
 * One chat turn: the analyst answers the conversation with a question or a plan. A plan the
 * checklist finds problems in goes back to it (at most 2 times); what is still wrong is returned.
 */
export async function analystTurn({ call, mode = 'seeds', params, docs = null, upgrades = upgradeCatalogue({ params, docs }), overview = null, thread, saved = [], optimizer = null }) {
  const calls = [];
  const said = thread.filter((turn) => turn.role === 'user').flatMap((turn) => amountsIn(turn.text));
  let problems = [];
  const input = planInput({ params, docs, upgrades, overview, thread, saved, optimizer });
  let text = input;
  for (let attempt = 0; attempt <= MAX_PLAN_REPAIRS; attempt += 1) {
    const result = await call(text);
    calls.push({ purpose: attempt ? 'repair the plan' : 'plan', costUsd: result.costUsd ?? 0, ms: result.ms ?? 0 });
    const { value, error } = readReply(result.output);
    if (!value || !['ask', 'plan'].includes(value.reply)) {
      problems = [error ? `the reply is not JSON: ${error}` : 'the reply must be {"reply": "ask" | "plan", …}'];
    } else if (value.reply === 'ask') {
      return { reply: 'ask', message: String(value.message ?? ''), plan: null, checks: [], problems: [], calls };
    } else {
      const checked = checkPlan({ ...value.plan, message: value.message }, params, { mode, docs, upgrades, said });
      if (!checked.problems.length) return { reply: 'plan', message: String(value.message ?? ''), ...checked, calls };
      problems = checked.problems;
      if (attempt === MAX_PLAN_REPAIRS) return { reply: 'plan', message: String(value.message ?? ''), ...checked, calls };
    }
    text = `${input}\n\n<checklist_problems> code found these in your last answer; answer again with them fixed:\n${problems.map((p) => `- ${p}`).join('\n')}\n</checklist_problems>`;
  }
  return { reply: 'error', message: `The Analyst's answer could not be used: ${problems.join('; ')}`, plan: null, checks: [], problems, calls };
}

/**
 * The report on an experiment's results: written by the analyst, then the number check; a report
 * with numbers not in the results is sent back (at most 2 rewrites). `unknown` is what is left.
 */
export async function analystReport({ call, plan, results, params, thread = [], paybackLimit = PAYBACK_LIMIT }) {
  const compact = compactResults(results, plan, params, { paybackLimit });
  // What the plan changes may be quoted too: its new values, and the ones before them.
  const planned = plan.scenarios.flatMap((scenario) => [scenario.name, ...(scenario.changes ?? []).map((change) => change.text)]).flatMap((text) => numbersIn(text).map((n) => n.value));
  const allowed = allowedNumbers(compact, params, [plan.runs, userNumbers(thread), planned]);
  const calls = [];
  let problems = [];
  let report = null;
  let unknown = [];
  for (let attempt = 0; attempt <= MAX_REPORT_REWRITES; attempt += 1) {
    const result = await call(reportInput({ plan, compact, problems }));
    calls.push({ purpose: attempt ? 'rewrite the report' : 'report', costUsd: result.costUsd ?? 0, ms: result.ms ?? 0 });
    const { value, error } = readReply(result.output);
    if (!value || typeof value.answer !== 'string') {
      problems = [error ? `the report is not JSON: ${error}` : 'the report needs an "answer"'];
      continue;
    }
    report = { answer: value.answer, sections: Array.isArray(value.sections) ? value.sections.filter((s) => s?.text).map((s) => ({ heading: String(s.heading ?? ''), text: String(s.text) })) : [], caveats: Array.isArray(value.caveats) ? value.caveats.map(String) : [] };
    ({ unknown } = numberCheck(reportText(report), allowed));
    if (!unknown.length) break;
    problems = unknown.map((n) => `"${n}"`);
  }
  return { report, unknown, rounds: calls.length, calls, compact, problems: report ? [] : problems };
}
