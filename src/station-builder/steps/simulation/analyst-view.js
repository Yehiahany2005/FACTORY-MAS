// The Analyst: a question in plain words, the experiment it plans (nothing runs before your yes), and
// its report, whose every number is checked against the results. What it runs lands in "My
// configurations" with everything else.
import { h, icon } from '../../common/dom.js';
import { money } from '../../common/api.js';
import { thread } from '../../common/thread.js';
import { analystBot, followPointer } from './art.js';
import { buildButton } from './lab.js';
import { resultRows } from './lab-model.js';
import { goTo, see } from './places.js';
import { analystNow, cash, downtimeRows, markUnknown, num, numberCheckBadge, planScenarios, signed } from './sim-model.js';
import { changeLabel, table, whereFrom } from './sim-parts.js';
import { MOST } from './workspace-model.js';

const TYPE = { investment: 'Investment', capacity: 'Capacity', bottleneck: 'Bottleneck', breakdowns: 'Breakdowns', whatif: 'What-if' };
const KPI_NAME = { output: 'Good output', oee: 'OEE', contribution: 'Contribution', hit: 'Target hit', downtime: 'Downtime', availability: 'Availability', performance: 'Performance', quality: 'Quality', scrap: 'Scrap' };

/** What the Analyst does, in order; each lit by where the conversation is. */
const STAGES = [['ask', 'Ask'], ['plan', 'Plan'], ['check', 'Check'], ['run', 'Run'], ['report', 'Report']];

/** Each stage's state: done, active, waiting (for you), failed or todo. */
function stagesOf(analyst) {
  const status = analyst?.status ?? 'idle';
  const asked = Boolean(analyst?.thread?.length);
  const checkOk = analyst?.plan ? !analyst.problems?.length : null;
  const at = {
    idle: asked ? 1 : 0, thinking: 1, planned: 3, running: 3, writing: 4, reported: 5,
    failed: analyst?.report ? 4 : analyst?.plan ? 3 : 1,
  }[status] ?? 0;
  return STAGES.map(([id], i) => {
    if (status === 'failed' && i === at) return 'failed';
    if (id === 'check' && checkOk === false) return 'failed';
    if (i < at) return 'done';
    if (i === at) return status === 'planned' || (status === 'idle' && i === 0) ? 'wait' : 'active';
    return 'todo';
  });
}

/** Questions the Analyst can take, made from this line's own results and from what you already tried. */
function starters(sim, results) {
  if (!results) return [];
  const out = [];
  const neck = sim.stations.find((s) => s.id === results.bottleneck);
  if (neck) out.push(['crosshair', `What would lift output at ${neck.code}, the bottleneck?`]);
  const invest = sim.effective.economics.investments[0];
  if (invest) out.push(['coins', `Should we buy the ${invest.name.replace(/^./, (c) => c.toLowerCase())}?`]);
  if (sim.saved?.length) out.push(['folder', `Is "${sim.saved.at(-1).name}" worth it?`]);
  const down = downtimeRows(results, sim.stations)[0];
  if (down) out.push(['wrench', `What do breakdowns at ${down.code} cost us a week?`]);
  if (results.target?.perShift) out.push(['target', `Can the line reach ${num(results.target.perShift)} good units every shift?`]);
  return out;
}
const STARTERS = 4;
function questions(sim, results, onMock) {
  return [...(onMock && sim.mockQuestion ? [['history', sim.mockQuestion]] : []), ...starters(sim, results)]
    .filter(([, text], i, all) => all.findIndex(([, other]) => other.toLowerCase() === text.toLowerCase()) === i).slice(0, STARTERS);
}

/** What the Analyst is given with every question (agent/sim/analyst.mjs planInput). */
function knows(sim, results) {
  const won = sim.optimizer?.last?.status === 'done' && sim.optimizer.last.result?.winner;
  return [
    ['factory', `${sim.stations.length} stations and their belts`],
    results && ['chart-column', `${results.runs} runs of the line now`],
    sim.upgrades?.length > 0 && ['coins', `${sim.upgrades.length} upgrades with their prices`],
    sim.saved?.length > 0 && ['folder', `${sim.saved.length} configuration${sim.saved.length === 1 ? '' : 's'} you saved`],
    won && ['crosshair', 'The best settings the search found'],
  ].filter(Boolean);
}

const MOOD = { thinking: 'busy', running: 'busy', writing: 'busy', planned: 'wait', reported: 'happy', failed: 'sad' };

export function analystView(state, sim, results, actions) {
  const { analyst } = sim;
  const chosen = state.crew?.crew?.roles?.analyst;
  const onMock = (analyst?.runsOn ?? chosen?.runsOn) === 'mock';
  if (!analyst?.thread?.length) return welcome(state, sim, results, actions, onMock);
  const items = analyst.thread.map((t) => ({ from: t.role === 'user' ? 'you' : 'analyst', text: t.kind === 'report' ? `${t.text}\n\nThe full report is beside this.` : t.text }));
  const stages = stagesOf(analyst);
  const { plan, report } = analyst;
  return h('section', { class: 'an', id: 'ag-sim-analyst', 'aria-label': 'Ask the Analyst' },
    followPointer(h('div', { class: 'an-talk' },
      h('header', {},
        analystBot(MOOD[analyst.status] ?? 'idle'),
        h('div', {}, h('h2', {}, 'The Analyst'), h('p', { role: 'status' }, analystNow(analyst) ?? (analyst.status === 'reported' ? 'The report is ready. Ask me more about it' : analyst.status === 'failed' ? 'Something went wrong. Ask me again' : 'Waiting for your answer'))),
        h('button', { type: 'button', class: 'ag-btn is-small', disabled: state.busy, onclick: () => actions.simRestart() }, icon('rotate-ccw', 13), 'New question')),
      h('ol', { class: 'an-stages', 'aria-label': 'How far the Analyst is' }, STAGES.map(([, name], i) => h('li', { class: `is-${stages[i]}`, 'aria-current': ['active', 'wait'].includes(stages[i]) ? 'step' : null }, h('i', { 'aria-hidden': 'true' }, stages[i] === 'done' ? icon('check', 12) : stages[i] === 'failed' ? icon('x', 12) : null), name))),
      thread(items, state, { placeholder: 'Ask the Analyst about the line', onSend: (text) => actions.simAsk(text), typing: 'analyst', suggestion: null, draftKey: 'simAsk' }),
      footNote(analyst, onMock))),
    h('div', { class: 'an-out' },
      report && reportCard(state, sim, results, analyst, actions),
      plan && (report
        ? h('details', { class: 'an-old-plan' }, h('summary', {}, icon('chevron-right', 14), 'The plan it ran'), planCard(state, sim, analyst, actions))
        : planCard(state, sim, analyst, actions)),
      !plan && h('div', { class: 'an-ask' }, h('h3', {}, 'Ask something else'), bubbles(state, questions(sim, results, onMock), actions))));
}

const footNote = (analyst, onMock) => (onMock || analyst?.costUsd > 0) && h('p', { class: 'an-foot' },
  onMock && 'On Saved Runs the Analyst answers from plain rules, for free. ',
  analyst?.costUsd > 0 && `${money(analyst.costUsd)} so far in this conversation (at API prices).`);

const bubbles = (state, list, actions) => h('ul', { class: 'an-bubbles' }, list.map(([iconName, text]) => h('li', {}, h('button', { type: 'button', disabled: state.busy, onclick: () => actions.simAsk(text) }, icon(iconName, 18), h('span', {}, text), icon('send', 15)))));

/** Before the first question: the Analyst itself, what it knows, and a place to talk to it. */
function welcome(state, sim, results, actions, onMock) {
  const send = () => { const text = input.value.trim(); if (!text || state.busy) return; state.simAsk = ''; actions.simAsk(text); };
  const input = h('textarea', { rows: 1, maxlength: 4000, placeholder: 'Would a second machine pay for itself?', 'aria-label': 'Ask the Analyst about the line', value: state.simAsk ?? '',
    oninput: (event) => { state.simAsk = event.target.value; }, onkeydown: (event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); send(); } } });
  return followPointer(h('section', { class: 'an-hello', id: 'ag-sim-analyst', 'aria-label': 'Ask the Analyst', 'aria-busy': state.busy ? 'true' : null },
    h('div', { class: 'an-hello-bot' }, h('p', {}, state.busy ? 'Let me think about it…' : 'Hi! What do you want to know?'), analystBot(state.busy ? 'busy' : 'idle')),
    h('div', { class: 'an-hello-words' },
      h('h2', {}, 'Consult the agent that knows your line'),
      h('p', {}, 'Ask in your own words. The Analyst plans an experiment, runs it once you say yes, and explains what came out.'),
      h('div', { class: 'an-hello-ask' }, input, h('button', { type: 'button', class: 'ag-btn', disabled: state.busy, onclick: send }, 'Ask', icon('send', 15))),
      h('div', { class: 'an-knows' }, h('h3', {}, 'It already knows'), h('ul', {}, knows(sim, results).map(([iconName, text]) => h('li', {}, icon(iconName, 15), text)))),
      footNote(sim.analyst, onMock)),
    h('div', { class: 'an-hello-start' }, bubbles(state, questions(sim, results, onMock), actions))));
}

function planCard(state, sim, analyst, actions) {
  const { plan } = analyst;
  const ok = !analyst.problems.length;
  const ran = ['running', 'writing', 'reported'].includes(analyst.status);
  const scenarios = planScenarios(analyst);
  const passed = analyst.checks.filter((c) => c.ok).length;
  const { currency } = sim.effective.economics;
  return h('article', { class: `an-plan${ok ? '' : ' is-blocked'}` },
    h('header', {}, h('h3', {}, plan.question), h('p', {}, `${TYPE[plan.type] ?? plan.type}. ${scenarios.length} change${scenarios.length === 1 ? '' : 's'} tried beside the line now and the line without breakdowns, ${plan.runs} runs each, per ${plan.horizon}.`)),
    h('ul', { class: 'an-plan-list' }, scenarios.map((s) => h('li', {},
      h('div', {}, h('b', {}, s.name), s.label ? changeLabel(s.label, s.labelWhy) : !s.playable && h('small', {}, 'numbers only in 3D')),
      h('p', {}, [s.changes.join(', '), s.price && `${cash(s.price, currency)}${s.assumed ? ' (assumed)' : ''}`].filter(Boolean).join('. ')),
      s.why && h('p', {}, s.why)))),
    h('details', { class: 'an-more', open: !ok },
      h('summary', {}, icon(ok ? 'shield-check' : 'triangle-alert', 14), `The plan is checked: ${passed} of ${analyst.checks.length} points hold`),
      h('ul', { 'aria-label': 'What was checked' }, analyst.checks.map((c) => h('li', { class: c.ok ? 'is-ok' : 'is-fail' }, icon(c.ok ? 'check' : 'x', 13), h('span', {}, c.label, !c.ok && h('em', {}, c.detail))))),
      h('p', {}, `It looks at: ${plan.kpis.map((k) => KPI_NAME[k] ?? k).join(', ')}.`),
      plan.assumptions.length > 0 && [h('p', {}, 'It assumes:'), h('ul', {}, plan.assumptions.map((a) => h('li', {}, icon('info', 13), h('span', {}, a))))]),
    !ran && h('footer', {},
      ok ? h('p', {}, 'Nothing runs until you say so.') : h('p', { class: 'ag-sim-error' }, 'The plan still has a problem after two repairs: ask the Analyst to change it.'),
      h('button', { type: 'button', class: 'ag-btn is-primary', disabled: state.busy || !ok, onclick: () => actions.simRun() }, icon('play', 15), 'Run the experiment')));
}

function reportCard(state, sim, results, analyst, actions) {
  const { report, compact } = analyst;
  const badge = numberCheckBadge(analyst);
  const marked = (text) => markUnknown(text, analyst.unknown).map((part) => (part.unknown ? h('mark', { class: 'ag-sim-unknown', title: 'Not in the results' }, part.text) : part.text));
  const currency = compact?.currency ?? 'EUR';
  // What the plan ran is in "My configurations": each can go straight to a version of the line.
  const listed = resultRows(sim, results);
  const tried = (analyst.plan?.scenarios ?? []).map((s) => listed.find((entry) => entry.id === analyst.resultIds?.[s.id] && entry.status === 'done')).filter(Boolean);
  const comparable = tried.filter((entry) => entry.comparable).slice(0, MOST - 1);
  return h('article', { class: 'an-report' },
    h('p', { class: 'an-answer' }, marked(report.answer)),
    h('p', { class: `an-badge is-${badge.ok ? 'ok' : 'bad'}` }, icon(badge.ok ? 'shield-check' : 'triangle-alert', 14), badge.text),
    tried.length > 0 && h('div', { class: 'an-tried' },
      h('ul', {}, tried.map((entry) => h('li', {},
        h('div', {}, h('b', {}, entry.item.name), h('span', {}, [entry.row.text, entry.worth && `${entry.worth.text}.`].filter(Boolean).join(' ')), entry.build.refused && h('small', {}, entry.build.refused)),
        state.build.versions && buildButton(state, entry, actions)))),
      comparable.length > 0 && h('button', { type: 'button', class: 'ag-btn', onclick: () => { state.simPicked = ['base', ...comparable.map((entry) => entry.id)]; goTo('compare'); } }, icon('git-compare-arrows', 15), comparable.length > 1 ? 'Compare them' : 'Compare with the line now')),
    report.sections.map((s) => h('section', {}, s.heading && h('h4', {}, s.heading), h('p', {}, marked(s.text)))),
    report.caveats.length > 0 && h('ul', { class: 'an-caveats' }, report.caveats.map((c) => h('li', {}, icon('info', 14), h('span', {}, marked(c))))),
    compact && h('details', { class: 'an-more' },
      h('summary', {}, icon('layout-grid', 14), 'The numbers it was written from'),
      h('div', { class: 'ag-sim-table-scroll' }, table(['', 'Good a shift', '95 % range', 'Against the line now', 'Contribution', 'Payback', ''], compact.scenarios.map((s) => [
        s.name, num(s.kpis.output?.mean, 1), `${num(s.kpis.output?.low, 1)} to ${num(s.kpis.output?.high, 1)}`,
        s.vsBase?.output ? `${signed(s.vsBase.output.mean)} (${signed(s.vsBase.output.changePercent)} %)` : '–',
        s.kpis.contribution ? cash(s.kpis.contribution.mean, currency, 1) : '–',
        !s.price ? '–' : s.payback?.shifts ? `${num(s.payback.shifts, 1)} shifts` : 'never',
        s.kind === 'base' || s.kind === 'reference' ? '' : h('button', { type: 'button', class: 'wc-see', title: `See ${s.name} in 3D`, 'aria-label': `See ${s.name} in 3D`, onclick: () => see({ a: 'base', b: analyst.resultIds?.[s.id] ?? s.id, which: 'typical' }) }, icon('boxes', 14)),
      ])))),
    whereFrom(analyst.source, { result: 'analyst', state, sim, actions }));
}
