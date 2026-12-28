/*
 * The Analyst on Mock (D18, D52): no call to Claude. Plain rules read the question and plan the
 * experiment, and the report is written from the results code worked out, so every number in it
 * is one of theirs. It answers in the same JSON a model does, so the real checklist, the real
 * experiment and the real number check run on it, on any line.
 *
 *   rulesAnalystCall({ mode, params, docs, upgrades, thread, saved, overview }) → async (text) → { output, costUsd, ms }
 *     text with <results>: the report on them; any other text: a plan (or a question back)
 *   planFor(question, { mode, params, docs, upgrades, saved, overview })  → the reply JSON, for the tests
 *   reportFor(plan, compact)                              → the report JSON
 *
 * What it understands: an upgrade of the catalogue ("should we buy a faster camera for ST3?"), what
 * would lift a station's output (it tries the upgrades that station has), the bottleneck, what
 * breakdowns cost, whether the line makes its target, and a what-if: one station faster or slower
 * (by a %, or to a time in seconds), one more machine, more or less scrap, quicker repairs, fewer
 * breakdowns, the places on a belt, a longer or shorter shift or break. A saved scenario named in the
 * question is run as it is. "Explain the optimizer's result" runs its winner whole and each of its
 * changes alone. Each scenario says why it was chosen, from the base case.
 */
import { upgradeCatalogue, whyMissing } from './upgrades.mjs';
import { resolveChanges } from './what-if.mjs';

const round = (value, digits = 4) => Number(Number(value).toFixed(digits));
const lower = (text) => String(text ?? '').toLowerCase();
/** 'Second ST2 Cap screwing machine' → 'second ST2 Cap screwing machine' */
const lead = (text) => String(text).replace(/^[A-Z](?![A-Z0-9])/, (c) => c.toLowerCase());

const ASK = 'On Saved Runs I plan from plain rules, so ask one of these: "Should we buy the second machine?", "Which station is the bottleneck?", "What do breakdowns cost us a week?", "Can we reach the target every shift?", or a what-if on one station, such as "What if ST2 were 20 % faster?", "What if ST3 had a second machine?", "What if repairs at ST1 took half as long?" or "What if ST3 scrapped 2 %?". Upgrades work too: "Should we buy a faster camera for ST3?" or "What would lift output at ST3?".';

/** The station a question names (ST2, "the bottleneck", or a station's name), as its index. */
function stationIn(q, params, overview) {
  const code = q.match(/\bst\s?(\d+)\b/i);
  if (code) {
    const index = params.stations.findIndex((station) => lower(station.code) === `st${code[1]}`);
    if (index >= 0) return index;
  }
  const named = params.stations.findIndex((station) => station.name && q.includes(lower(station.name)));
  if (named >= 0) return named;
  if (/\bbottleneck|slowest\b/.test(q) && overview?.bottleneck) return params.stations.findIndex((station) => station.id === overview.bottleneck);
  return -1;
}

/** "20 %" → 0.2 */
const percentIn = (q) => { const m = q.match(/(\d+(?:\.\d+)?)\s*(%|percent)/); return m ? Number(m[1]) / 100 : null; };
const secondsIn = (q) => { const m = q.match(/(\d+(?:\.\d+)?)\s*(s|sec|secs|seconds?)\b/); return m ? Number(m[1]) : null; };
const workPhase = (station) => (station.phases.work ? 'work' : Object.keys(station.phases)[0]);

/** One what-if on one station from the question: { id, changes } or null. */
function whatIfIn(q, params, index) {
  const station = params.stations[index];
  const tag = lower(station.code).replace(/\s+/g, '');
  const phase = workPhase(station);
  const p = station.phases[phase];
  const resource = p?.resource;
  const one = (id, field, to) => ({ id: `${id}-${tag}`, changes: [{ target: station.id, field, to }] });
  if (/\b(second|another|extra|one more|two|double|add(?:ed)? a)\b.*\b(machine|cell|robot|unit|station)\b|\b(machine|cell)s?\b.*\b(two|2|double)\b/.test(q) && resource) {
    return one('more-machines', 'machines', station.resources[resource].capacity + 1);
  }
  if (/\bscrap|reject|defect|quality\b/.test(q)) {
    const share = percentIn(q);
    const value = share != null ? share : station.scrapRate > 0 ? station.scrapRate / 2 : null;
    if (value == null || value === station.scrapRate || !(value >= 0 && value < 1)) return null;
    return one(value < station.scrapRate ? 'less-scrap' : 'more-scrap', 'scrapRate', round(value));
  }
  const breakdown = station.breakdowns[0];
  if (breakdown && /\b(repair|fix|mttr|recover)/.test(q)) {
    const seconds = secondsIn(q);
    const value = seconds ?? round(breakdown.mttr * (/\bhalf|twice as fast|double speed\b/.test(q) || !percentIn(q) ? 0.5 : 1 - percentIn(q)), 2);
    return value > 0 && value !== breakdown.mttr ? one('quicker-repair', 'mttr:0', value) : null;
  }
  if (breakdown && /\b(mtbf|fewer|less often|breakdowns?|breaks? down|jams?|failures?)\b/.test(q)) {
    const never = /\b(no|never|without|zero)\b/.test(q);
    return one('fewer-breakdowns', 'mtbf:0', never ? breakdown.mtbf * 100 : round(breakdown.mtbf * (percentIn(q) ? 1 + percentIn(q) : 2), 1));
  }
  if (p && /\b(faster|quicker|slower|speed|cycle|work time|takes?|seconds?|time)\b/.test(q)) {
    const seconds = secondsIn(q);
    const factor = seconds ? seconds / p.typical : /\bslower\b/.test(q) ? 1 + (percentIn(q) ?? 0.2) : 1 - (percentIn(q) ?? 0.2);
    return factor > 0 && factor !== 1 ? one(factor < 1 ? 'faster' : 'slower', `phase:${phase}`, round(p.typical * factor)) : null;
  }
  return null;
}

/** A what-if on the shift or on a belt: { id, changes, about } or null. */
function lineChangeIn(q, params, index) {
  const said = q.replace(/\bst\s?\d+\b/g, '').match(/\d+(?:\.\d+)?/)?.[0];
  if (/\b(belt|buffer|queue)\b/.test(q) && said && index >= 0) {
    const belt = params.belts.find((item) => item.from === params.stations[index].id) ?? params.belts.find((item) => item.to === params.stations[index].id);
    const to = Number(said);
    return belt && Number.isInteger(to) ? { id: 'buffer', about: 'A belt decides how long the stations beside it can keep going when the other one stops.', changes: [{ target: `belt:${belt.from}`, field: 'capacity', to }] } : null;
  }
  if (/\bbreak\b/.test(q) && /\bmin/.test(q) && said) return { id: 'break', about: 'Planned time is what every station has to work in, and a break takes from it.', changes: [{ target: 'line', field: 'breakMinutes', to: Number(said) }] };
  if (/\bshifts?\b/.test(q) && /\d\s*-?\s*h(ours?)?\b/.test(q) && said) return { id: 'shift', about: 'Planned time is what every station has to work in, so its length moves the whole shift.', changes: [{ target: 'line', field: 'lengthHours', to: Number(said) }] };
  return null;
}

const ASKED = [
  ['camera', /\b(camera|tester|inspection|vision)\b/], ['robot', /\b(robot|arm|scara|gantry)\b/], ['tooling', /\btooling\b|\bbetter tools?\b/],
  ['reliable', /\b(more reliable|reliability|better parts)\b/], ['buffer', /\b(bigger|larger|longer) (buffer|belt)\b/],
];
/** The upgrades a question asks for by their kind: { found } or { missing: why the line has none }, or null. */
function upgradeIn(q, params, upgrades, index) {
  if (/\b(second|another|extra|one more)\b/.test(q)) return null; // that is one more machine
  const kind = ASKED.find(([, words]) => words.test(q))?.[0];
  if (!kind || (['camera', 'robot'].includes(kind) && !/\b(faster|quicker|better|new|upgrade)\b/.test(q))) return null;
  const station = params.stations[index];
  const found = upgrades.filter((item) => item.kind === kind && (!station || (kind === 'buffer' ? item.code.includes(station.code) : item.target === station.id)));
  if (found.length) return { found: found.slice(0, 4) };
  return { missing: station ? whyMissing(params, upgrades, `${kind}-${lower(station.code).replace(/\s+/g, '')}`) : `No station of this line has equipment for that.` };
}

/** Why an upgrade is worth an experiment here, from the base case, without a number of its own. */
function reasonOf(item, params, overview) {
  const neck = params.stations.find((station) => station.id === overview?.bottleneck);
  const at = params.stations.find((station) => station.id === item.target);
  const limits = neck && at && neck.id === at.id;
  const where = limits ? `${at.code} is the station that limits the line, so ` : neck && at ? `${neck.code} limits the line, not ${at.code}, so this tests whether ` : '';
  const says = {
    robot: 'a shorter cycle there', camera: 'a shorter check there', machine: 'more capacity there', reliable: 'fewer stops there', repair: 'shorter stops there', tooling: 'less scrap there',
  }[item.kind];
  if (item.kind === 'buffer') return 'It tests whether a longer queue between the two keeps them working through each other\'s stops.';
  return limits ? `${where}${says} should reach the output of the whole line.` : where ? `${where}${says} changes the output at all.` : `It tests what ${says} is worth.`;
}

function assumptionsOf(params) {
  return [
    params.operations?.assumed && 'The shift and the target are placeholders until you set them on the Settings tab.',
    params.economics?.assumed && 'The margin, the scrap cost and the downtime rate are placeholders until you set them, so any money figure is only as good as they are.',
  ].filter(Boolean);
}

const plan = (message, body) => ({ reply: 'plan', message, plan: { runs: 30, assumptions: [], ...body } });

/** What the Optimizer went for, as the KPI a report can compare it by. */
const GOAL_KPI = { throughput: 'output', profit: 'profit', leadTime: 'leadTimeMean', energy: 'output' };

/** The Optimizer's winner, taken apart: all of its changes together, then each one alone. */
function explainPlan(common, optimizer, each) {
  if (!optimizer) return { reply: 'ask', message: 'The Optimizer has found no better configuration of this line yet, or the settings changed since: run it first. What else would you like to know?' };
  const strip = ({ target, field, to }) => ({ target, field, to });
  const { changes } = optimizer;
  const alone = changes.length > 1 ? changes.slice(0, 5).map((change, i) => ({ id: `alone-${i + 1}`, name: change.text, why: 'Alone, it shows how much of the gain is its own.', changes: [strip(change)] })) : [];
  return plan(`I'll run the Optimizer's configuration whole${alone.length ? ' and each of its changes alone' : ''}, ${each}, to show where the gain comes from.`, {
    ...common, type: 'whatif', kpis: [...new Set([GOAL_KPI[optimizer.goal], 'output', 'leadTimeMean', 'profit'])],
    scenarios: [{ id: 'optimized', name: 'The optimized line', why: 'It is the configuration the Optimizer chose.', changes: changes.map(strip) }, ...alone],
  });
}

/** The plan for the user's question, as the Analyst's reply JSON. */
export function planFor(question, { mode = 'seeds', params, docs = null, upgrades = upgradeCatalogue({ params, docs }), saved = [], overview = null, optimizer = null }) {
  const q = lower(question);
  const runs = Number(q.match(/(\d+)\s*(shifts|runs)\b/)?.[1]) || 30;
  const horizon = /\bweek|weekly\b/.test(q) ? 'week' : 'shift';
  const exact = mode === 'deterministic';
  const common = { question: String(question).trim().replace(/\s+/g, ' ').slice(0, 200), runs: exact ? 1 : Math.min(100, Math.max(10, runs)), horizon, assumptions: assumptionsOf(params) };
  const investments = upgrades.filter((item) => item.kind === 'machine');
  const listed = params.economics?.investments?.[0]?.id;
  // How each kind of plan says what it runs.
  const together = exact ? 'for one exact shift' : `over ${common.runs} shifts on the same seeds`;
  const each = exact ? 'for one exact shift each' : `over ${common.runs} shifts each on the same seeds`;

  if (/\boptimi[sz]|\bbest configuration\b/.test(q)) return explainPlan(common, optimizer, each);

  const named = saved.find((item) => q.includes(lower(item.name)));
  if (named) {
    return plan(`I'll run your saved scenario "${named.name}" against the base case ${together}, and compare good output, OEE and the money.`,
      { ...common, type: 'whatif', kpis: ['output', 'oee', 'contribution', 'hit'], scenarios: [{ id: 'saved-scenario', name: named.name, why: 'You saved it to try, and named it in your question.', ...(named.changes ? { changes: named.changes.filter((item) => item.source !== 'upgrade'), upgrades: (named.upgrades ?? []).map((item) => item.id) } : { set: named.set }) }] });
  }
  const index = stationIn(q, params, overview);
  const buy = (items, message) => plan(message, { ...common, horizon: 'week', type: 'investment', kpis: ['output', 'oee', 'contribution', 'hit'], scenarios: items.map((item) => ({ id: item.id, name: item.name, why: reasonOf(item, params, overview), upgrades: [item.id] })) });
  const wanted = upgradeIn(q, params, upgrades, index);
  if (wanted?.missing) return { reply: 'ask', message: `${wanted.missing} Which other change would you like to try?` };
  if (wanted) return buy(wanted.found, `I'll run the base case and ${wanted.found.map((item) => `"${item.name}"`).join(' and ')} from the upgrade catalogue ${each}, and compare good output, OEE, the contribution and the payback.`);
  // "What would lift output at ST3?": the upgrades that station has, side by side.
  if (index >= 0 && /\b(lift|raise|improve|increase|boost|upgrades?|best)\b/.test(q) && !/\d\s*(%|percent|s\b|sec)/.test(q)) {
    const mine = upgrades.filter((item) => item.target === params.stations[index].id && item.label !== 'no').slice(0, 6);
    if (mine.length) return buy(mine, `I'll try each upgrade ${params.stations[index].code} has the equipment for, ${each}, and compare what they gain with what they cost.`);
  }
  const change = lineChangeIn(q, params, index) ?? (index >= 0 ? whatIfIn(q, params, index) : null);
  const buying = /\b(buy|invest|investment|purchase|worth|pay(?:s|back)?)\b/.test(q);
  const investment = investments.find((item) => q.includes(lower(item.name)) || q.includes(item.id))
    ?? (buying ? investments.find((item) => index >= 0 && item.target === params.stations[index].id) ?? (index < 0 ? investments.find((item) => item.id === listed) ?? investments[0] : null) : null);
  if (investment && (buying || !change)) {
    return buy([investment], `I'll run the base case and the ${lead(investment.name)} from the upgrade catalogue ${each}, and compare good output, OEE, the contribution and the payback.`);
  }
  if (change) {
    const made = resolveChanges({ params, docs }, change.changes);
    if (made.problem) return { reply: 'ask', message: `I can't try that: ${made.problem} What else would you like to know?` };
    const why = change.about ?? reasonOf({ kind: { 'more-machines': 'machine', 'less-scrap': 'tooling', 'more-scrap': 'tooling', 'quicker-repair': 'repair', 'fewer-breakdowns': 'reliable' }[change.id.replace(/-st\d+$/, '')] ?? 'robot', target: params.stations[index].id }, params, overview);
    return plan(`I'll run the base case and one change, ${made.name}, ${each}, and compare good output, OEE and the money${exact ? '' : ', with the 95 % range of each difference'}.`,
      { ...common, type: 'whatif', kpis: ['output', 'oee', 'contribution', 'hit', 'throughputPerHour'], scenarios: [{ id: change.id, name: made.name, why, changes: change.changes }] });
  }
  if (/\b(bottleneck|slowest|limits?|holds? (?:the line )?back|constrain)/.test(q)) {
    return plan(`The base case answers this: I'll run it ${exact ? 'for one exact shift' : `over ${common.runs} shifts`} and show which station limits the line, how busy each one is and how long they wait.`,
      { ...common, type: 'bottleneck', kpis: ['output', 'oee', 'throughputPerHour'], scenarios: [] });
  }
  if (/\b(breakdowns?|downtime|down time|stops?|failures?|repairs?|jams?)\b/.test(q)) {
    return plan(`I'll run the base case and the same line without breakdowns ${exact ? 'for one exact shift each' : `over ${common.runs} shifts each`}, so the difference is what breakdowns cost, in units and in money.`,
      { ...common, type: 'breakdowns', kpis: ['output', 'downtimeCost', 'downtimeMinutes', 'stops'], scenarios: [] });
  }
  if (/\b(target|capacity|how (?:many|much)|output|throughput|reach|make|produce)\b/.test(q)) {
    return plan(`I'll run the base case ${exact ? 'for one exact shift and compare its good output with the target' : `over ${common.runs} shifts and compare its good output with the target, shift by shift`}.`,
      { ...common, type: 'capacity', kpis: ['output', 'attainment', 'hit', 'throughputPerHour'], scenarios: [] });
  }
  return { reply: 'ask', message: index >= 0 ? `What should change at ${params.stations[index].code}? ${ASK}` : ASK };
}

// ---- The report, from the results ------------------------------------------------------------

/** A number as the results hold it, with thousands grouped: the number check reads it back. */
const n = (value) => (value == null ? '–' : Number(value).toLocaleString('en-US', { maximumFractionDigits: 3 }));
/** A share as a percentage, one decimal (0.926 → 92.6 %). */
const pc = (share) => `${n(round(share * 100, 1))} %`;
const money = (value, currency) => `${currency} ${n(value)}`;
/** " (95 % range 3 to 5)", or nothing for an exact run, which has no range. */
const rangeText = (stats, { flip = false, tail = '' } = {}) => {
  if (stats?.low == null) return '';
  return flip ? ` (95 % range ${n(Math.abs(stats.high))} to ${n(Math.abs(stats.low))}${tail})` : ` (95 % range ${n(stats.low)} to ${n(stats.high)}${tail})`;
};
const sizeWord = (value, up, down) => (value >= 0 ? up : down);

/** What a scenario is, in words without numbers (its name may hold numbers the results don't). */
function label(scenario) {
  if (scenario.kind === 'investment') return `the ${lead(scenario.name)}`;
  const [, kind, code] = scenario.id.match(/^(more-machines|less-scrap|more-scrap|quicker-repair|fewer-breakdowns|faster|slower|saved-scenario|buffer|shift|break)-?(.*)$/) ?? [];
  const at = code ? code.toUpperCase() : '';
  return {
    'more-machines': `one more machine at ${at}`, 'less-scrap': `less scrap at ${at}`, 'more-scrap': `more scrap at ${at}`,
    'quicker-repair': `quicker repairs at ${at}`, 'fewer-breakdowns': `fewer breakdowns at ${at}`, faster: `a faster ${at}`, slower: `a slower ${at}`,
    'saved-scenario': 'your saved scenario', buffer: 'that belt', shift: 'that shift', break: 'that break',
  }[kind] ?? 'the change';
}

function changeReport(compact, base, scenario, currency) {
  const what = label(scenario);
  const vs = scenario.vsBase?.output;
  const out = scenario.kpis.output;
  if (!vs || !out) return null;
  const exact = vs.low == null; // one exact shift: any difference is the change's own
  const clear = (exact ? vs.mean : vs.low) > 0 ? 'up' : (exact ? vs.mean : vs.high) < 0 ? 'down' : null;
  const gain = Math.abs(vs.mean);
  const share = vs.changePercent != null && Math.abs(vs.changePercent) >= 0.1 ? `, or ${n(Math.abs(vs.changePercent))} %` : '';
  const With = `With ${what}`;
  const answer = clear === 'up'
    ? `${Math.abs(vs.changePercent ?? 100) < 1 ? 'Yes, but barely' : 'Yes'}. ${With}, good output rises from ${n(base.kpis.output.mean)} to ${n(out.mean)} units a shift: ${n(gain)} more${rangeText(vs)}${share}.`
    : clear === 'down'
      ? `No. ${With}, good output falls from ${n(base.kpis.output.mean)} to ${n(out.mean)} units a shift: ${n(gain)} fewer${rangeText(vs, { flip: true, tail: ' fewer' })}${share}.`
      : exact ? `No. ${With}, good output stays at ${n(out.mean)} units a shift.`
      : `Not clearly. ${With}, good output is ${n(out.mean)} units a shift against ${n(base.kpis.output.mean)}, and the 95 % range of the difference (${n(vs.low)} to ${n(vs.high)}) includes no change at all.`;
  const sections = [];
  const contribution = scenario.vsBase?.contribution;
  if (contribution && scenario.kpis.contribution && base.kpis.contribution) {
    sections.push({ heading: 'Money', text: `The contribution goes from ${money(base.kpis.contribution.mean, currency)} to ${money(scenario.kpis.contribution.mean, currency)} a shift, ${sizeWord(contribution.mean, 'a gain', 'a loss')} of ${money(Math.abs(contribution.mean), currency)}.${scenario.price ? (scenario.payback ? ` The ${money(scenario.price, currency)} it costs pays back in ${n(scenario.payback.shifts)} shifts, about ${n(scenario.payback.weeks)} week${scenario.payback.weeks === 1 ? '' : 's'}.` : ` At this gain the ${money(scenario.price, currency)} it costs never pays back.`) : ''}${scenario.worth && scenario.payback ? ` Against the limit of ${n(compact.paybackLimitShifts)} shifts: ${lower(scenario.worth)}.` : ''}` });
  }
  if (scenario.label === 'Simulation only') sections.push({ heading: 'Can it be built?', text: 'Only the simulation can have it: it can\'t become a version of the line yet.' });
  const moved = (a, b) => pc(a) !== pc(b);
  if (scenario.kpis.oee && base.kpis.oee) sections.push({ heading: 'OEE', text: moved(base.kpis.oee.mean, scenario.kpis.oee.mean) ? `OEE at the bottleneck goes from ${pc(base.kpis.oee.mean)} to ${pc(scenario.kpis.oee.mean)}.` : `OEE at the bottleneck stays at ${pc(base.kpis.oee.mean)}.` });
  if (exact && scenario.kpis.hit && base.kpis.hit && compact.target != null) {
    const [before, after] = [base, scenario].map((item) => (item.kpis.hit.mean ? 'reaches' : 'misses'));
    sections.push({ heading: 'The target', text: before === after ? `The line ${after} the target of ${n(compact.target)} units either way.` : `The line ${after} the target of ${n(compact.target)} units with the change; without it, it ${before} it.` });
  } else if (scenario.kpis.hit && base.kpis.hit && compact.target != null) sections.push({ heading: 'The target', text: moved(base.kpis.hit.mean, scenario.kpis.hit.mean) ? `The target of ${n(compact.target)} units is reached in ${pc(scenario.kpis.hit.mean)} of the shifts, against ${pc(base.kpis.hit.mean)} in the base case.` : `The target of ${n(compact.target)} units is reached in ${pc(base.kpis.hit.mean)} of the shifts either way.` });
  return { answer, sections };
}

/** Several changes, best first: what a shift gains with each, and whether its price is worth it. */
function rankReport(compact, changes, currency) {
  const gain = (scenario) => scenario.vsBase?.contribution?.mean ?? 0;
  const ranked = [...changes].sort((a, b) => gain(b) - gain(a));
  const [best] = ranked;
  const soonest = ranked.filter((scenario) => scenario.payback && scenario.worth === 'Worth it').sort((a, b) => a.payback.shifts - b.payback.shifts)[0];
  const answer = !(gain(best) > 0) ? 'None of them earns more a shift than the line does now.'
    : `${best.name} gains most: ${n(Math.abs(best.vsBase.output.mean))} ${best.vsBase.output.mean < 0 ? 'fewer' : 'more'} good units and ${money(gain(best), currency)} more a shift.${soonest && soonest !== best ? ` ${soonest.name} pays back soonest, in ${n(soonest.payback.shifts)} shifts.` : best.payback ? ` It pays back in ${n(best.payback.shifts)} shifts.` : ''}`;
  return {
    answer,
    sections: ranked.map((scenario) => ({
      heading: scenario.name,
      text: `${n(Math.abs(scenario.vsBase.output.mean))} ${scenario.vsBase.output.mean < 0 ? 'fewer' : 'more'} good units a shift${rangeText(scenario.vsBase.output)}, and ${sizeWord(gain(scenario), 'a gain', 'a loss')} of ${money(Math.abs(gain(scenario)), currency)}.${scenario.price ? ` It costs ${money(scenario.price, currency)}: ${scenario.payback ? `${n(scenario.payback.shifts)} shifts to pay back, ` : ''}${lower(scenario.worth)}.` : ''}${scenario.label === 'Simulation only' ? ' Only the simulation can have it for now.' : ''}`,
    })),
  };
}

const EXPLAINED = {
  output: { name: 'good output', unit: ' units a shift', up: true }, profit: { name: 'the profit', money: true, up: true }, leadTimeMean: { name: 'the lead time', unit: ' seconds', up: false },
};
/** Where the Optimizer's gain comes from: the whole of it, then what each change does alone. */
function explainReport(planned, compact, base, changes, currency) {
  const key = EXPLAINED[planned.kpis?.[0]] ? planned.kpis[0] : 'output';
  const about = EXPLAINED[key];
  const say = (value) => (about.money ? money(value, currency) : `${n(value)}${about.unit}`);
  const [whole, ...alone] = changes;
  const effect = (scenario, of = key) => scenario.vsBase?.[of]?.mean ?? 0;
  const moved = (scenario, of = key) => {
    const by = effect(scenario, of);
    const { name } = EXPLAINED[of];
    const size = EXPLAINED[of].money ? money(Math.abs(by), currency) : `${n(Math.abs(by))}${EXPLAINED[of].unit}`;
    return by === 0 ? `${name} stays as it is` : `${name} goes ${by > 0 ? 'up' : 'down'} by ${size}${rangeText(scenario.vsBase[of], by < 0 ? { flip: true } : {})}`;
  };
  const ranked = [...alone].sort((a, b) => (effect(b) - effect(a)) * (about.up ? 1 : -1));
  const helps = ranked.filter((scenario) => effect(scenario) * (about.up ? 1 : -1) > 0);
  const upper = (text) => `${text[0].toUpperCase()}${text.slice(1)}`;
  return {
    answer: `With all of its changes, ${about.name} goes from ${say(base.kpis[key].mean)} to ${say(whole.kpis[key].mean)}.${helps.length ? ` Most of that is ${helps[0].name}.` : alone.length ? ' No single change does that alone.' : ''}`,
    sections: [
      ...ranked.map((scenario) => ({ heading: scenario.name, text: `Alone: ${moved(scenario)}${key === 'output' ? '' : `, and ${moved(scenario, 'output')}`}.` })),
      { heading: 'What it does to the rest', text: `${Object.keys(EXPLAINED).filter((of) => of !== key).map((of) => upper(moved(whole, of))).join('. ')}.` },
      { heading: 'How it was chosen', text: 'Plain code tried the configurations inside your limits and checked the best ones on random shifts. This run only shows where the gain comes from.' },
    ],
  };
}

function bottleneckReport(compact) {
  const neck = compact.stations.find((station) => station.code === compact.bottleneck) ?? compact.stations[0];
  const others = compact.stations.filter((station) => station !== neck);
  return {
    answer: `${neck.code} is the bottleneck: it works ${pc(neck.utilisation)} of the shift${neck.bottleneckShare != null ? ` and limits the line ${pc(neck.bottleneckShare)} of the time` : ''}.`,
    sections: [
      { heading: 'The other stations', text: others.map((station) => `${station.code} works ${pc(station.utilisation)}, waits for work ${pc(station.starvedShare)} and is blocked ${pc(station.blockedShare)} of the shift.`).join(' ') || 'There is only one station.' },
      { heading: 'What to try', text: `Output follows ${neck.code}: a what-if that makes it faster, adds a machine there or shortens its repairs shows how much more the line can make.` },
    ],
  };
}

function breakdownReport(compact, base, currency) {
  const cost = compact.breakdownCost;
  const worst = [...compact.stations].sort((a, b) => b.downMinutes - a.downMinutes)[0];
  return {
    answer: cost
      ? `Breakdowns cost ${n(cost.unitsPerShift?.mean)} good units a shift${rangeText(cost.unitsPerShift)}, about ${money(cost.moneyPerShift, currency)} a shift and ${money(cost.moneyPerWeek, currency)} a week.`
      : `The line makes ${n(base.kpis.output.mean)} good units a shift with its breakdowns.`,
    sections: worst ? [{ heading: 'Where', text: `${worst.code} is down longest, ${n(worst.downMinutes)} minutes a shift.${base.kpis.downtimeMinutes ? ` The whole line is down ${n(base.kpis.downtimeMinutes.mean)} minutes a shift.` : ''}` }] : [],
  };
}

function capacityReport(compact, base) {
  const out = base.kpis.output;
  const hit = base.kpis.hit;
  return {
    answer: compact.target != null && hit
      ? `The line makes ${n(out.mean)} good units a shift${rangeText(out)} against a target of ${n(compact.target)}, and ${out.low == null ? (hit.mean ? 'reaches it' : 'misses it') : `reaches it in ${pc(hit.mean)} of the shifts`}.`
      : `The line makes ${n(out.mean)} good units a shift${rangeText(out)}.`,
    sections: [
      base.kpis.throughputPerHour && { heading: 'An hour', text: `That is ${n(base.kpis.throughputPerHour.mean)} good units a working hour.` },
      { heading: 'What limits it', text: `${compact.bottleneck} is the bottleneck: making it faster is what lifts output.` },
    ].filter(Boolean),
  };
}

/** The report on the results (compactResults in analyst.mjs), as the Analyst's report JSON. */
export function reportFor(planned, compact) {
  const currency = compact.currency;
  const base = compact.scenarios.find((scenario) => scenario.kind === 'base') ?? compact.scenarios[0];
  const changes = compact.scenarios.filter((scenario) => !['base', 'reference'].includes(scenario.kind));
  let body;
  if (changes[0]?.id === 'optimized') body = explainReport(planned, compact, base, changes, currency);
  else if (changes.length > 1) body = rankReport(compact, changes, currency);
  else if (changes.length) {
    const parts = changes.map((scenario) => changeReport(compact, base, scenario, currency)).filter(Boolean);
    body = parts.length ? { answer: parts.map((part) => part.answer).join(' '), sections: parts.flatMap((part) => part.sections) } : capacityReport(compact, base);
  } else if (planned.type === 'bottleneck') body = bottleneckReport(compact);
  else if (planned.type === 'breakdowns') body = breakdownReport(compact, base, currency);
  else body = capacityReport(compact, base);
  const caveats = [
    compact.ratesAssumed && 'The money rates are placeholders until you set them on the Settings tab.',
    compact.pricesAssumed && 'The prices are assumed until you write where yours come from in the upgrade catalogue.',
    compact.targetAssumed && 'The target is a placeholder until you set it.',
    'Written by the Analyst without Claude, from plain rules; every number comes from the results, and the number check read them.',
  ].filter(Boolean);
  return { ...body, caveats };
}

/** The JSON block between <tag …> and </tag> of a prompt. */
function block(text, tag) {
  const start = text.indexOf(`<${tag}>`) >= 0 ? text.indexOf(`<${tag}>`) : text.indexOf(`<${tag} `);
  const end = text.indexOf(`</${tag}>`);
  if (start < 0 || end < 0) return null;
  const inside = text.slice(text.indexOf('\n', start) + 1, end);
  try { return JSON.parse(inside); } catch { return null; }
}

export function rulesAnalystCall({ mode = 'seeds', params, docs = null, upgrades, thread = () => [], saved = () => [], overview = () => null, optimizer = () => null, pace = 1 }) {
  return async (text) => {
    const ms = Math.round((text.includes('<results>') ? 1800 : 1100) * pace);
    await new Promise((resolve) => { setTimeout(resolve, ms); });
    if (text.includes('<results>')) {
      const value = reportFor(block(text, 'plan') ?? {}, block(text, 'results'));
      return { output: JSON.stringify(value), costUsd: 0, ms, usage: null, recordedCostUsd: null };
    }
    const question = [...thread()].reverse().find((turn) => turn.role === 'user')?.text ?? '';
    return { output: JSON.stringify(planFor(question, { mode, params, docs, upgrades, saved: saved(), overview: overview(), optimizer: optimizer() })), costUsd: 0, ms, usage: null, recordedCostUsd: null };
  };
}
