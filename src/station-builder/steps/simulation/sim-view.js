// Step 5, Simulation (simulation crew, batch 7): the line's accepted SimPy model, run as one exact
// shift (the default) or over 30 random shifts on the same seeds; every result says which, and the
// two are never compared (sim/KPIS.md, "Two ways to run"). KPI instruments of the base case and the
// diagnostics behind them; the Analyst tab (a question → a plan you approve → code runs it → a
// report whose every number is checked; then what-ifs without AI, the one results list and the
// upgrades, in lab.js); the Optimizer (optimizer.js); the versions (edit-line.js); and the settings (the shift, the target, the
// money, and every number of the line itself).
// Every number comes from results.json; the page only lays it out (sim-model.js). Batch 8: the
// shift theatre (sim-theatre.js) plays one shift on the line's 3D stations, alone or against
// another scenario on the same seed; "Show in 3D" on the instruments, charts, scenarios and the
// report takes it to the moment that explains them.
import { h, icon, notice, toast } from '../../common/dom.js';
import { showInTheatre, theatreView } from './sim-theatre.js';
import { editSection } from './edit-line.js';
import { lineDoor } from '../line-edits/line-door.js';
import { openLineEdits, syncLineEdits } from '../line-edits/line-room.js';
import { buildButton, labSection } from './lab.js';
import { resultRows } from './lab-model.js';
import { optimizerSection } from './optimizer.js';
import { changeLabel, modeChip, sectionHead, table, whereFrom } from './sim-parts.js';
import { thread } from '../../common/thread.js';
import { money } from '../../common/api.js';
import {
  RUN_MODES, analystNow, baseOf, cash, downtimeRows, isExact, lossSteps, markUnknown, modeOf, num, numberCheckBadge, overviewStale, pct,
  planScenarios, runningFigures, shiftStrip, shiftsWord, signed, simCards, stationRows,
} from './sim-model.js';

const TYPE = { investment: 'Investment', capacity: 'Capacity', bottleneck: 'Bottleneck', breakdowns: 'Breakdowns', whatif: 'What-if' };
const KPI_NAME = { output: 'Good output', oee: 'OEE', contribution: 'Contribution', hit: 'Target hit', downtime: 'Downtime', availability: 'Availability', performance: 'Performance', quality: 'Quality', scrap: 'Scrap' };

/** Builds whose page has already played its entrance: a repaint doesn't replay it. */
const entered = new Set();

/**
 * The page's tabs: one part of the step at a time, so the KPIs, the 3D shift, the Analyst with
 * its results, the versions and the settings don't all stack up. Every panel stays in the page (hidden), so the 3D
 * view, a half-typed question and the what-if form carry on when you switch.
 */
export const SIM_TABS = [
  ['overview', 'gauge', 'Overview'],
  ['twin', 'boxes', 'Watch in 3D'],
  ['lab', 'bot', 'Analyst'],
  ['optimizer', 'crosshair', 'Optimizer'],
  ['edit', 'git-compare-arrows', 'Versions'],
  ['settings', 'settings-2', 'Settings'],
];
/** Where each old section id lives now (the 3D theatre, "Try a what-if here" and the chips jump to them). */
const TAB_OF = { 'ag-sim-kpis': 'overview', 'ag-sim-why': 'overview', 'ag-sim-twin': 'twin', 'ag-sim-lab': 'lab', 'ag-sim-whatif': 'lab', 'ag-sim-analyst': 'lab', 'ag-sim-upgrades': 'lab', 'ag-sim-optimizer': 'optimizer', 'ag-sim-settings': 'settings', 'ag-sim-edit': 'edit' };
/** The section a tab opens with: jumping to it goes to the tabs, to any other section to itself. */
const FIRST = new Set(['ag-sim-twin', 'ag-sim-analyst', 'ag-sim-optimizer', 'ag-sim-settings', 'ag-sim-edit']);
/** Another page may ask for a tab; 'line-edits' ("Revise" on the documents) opens the room. Read once, on arrival. */
export const OPEN_TAB = 'twingen.agent.simTab';
const LAST_TAB = 'twingen.agent.simLastTab';
/** The page was loaded again (you, or the dev server when a new version's files arrive): stay on the tab. */
let reloaded = performance.getEntriesByType('navigation')[0]?.type === 'reload';
function firstTab(build) {
  const [of, last] = (sessionStorage.getItem(LAST_TAB) ?? '').split(':');
  const tab = sessionStorage.getItem(OPEN_TAB) ?? (reloaded && of === build ? last : 'overview');
  sessionStorage.removeItem(OPEN_TAB);
  reloaded = false;
  return tab;
}

/** Shows one tab without repainting the page (state.simTab keeps it across repaints). */
export function showSimTab(state, tab) {
  state.simTab = tab;
  sessionStorage.setItem(LAST_TAB, `${state.simTabBuild}:${tab}`);
  document.querySelectorAll('[data-sim-tab]').forEach((el) => {
    const on = el.dataset.simTab === tab;
    el.classList.toggle('is-on', on);
    el.setAttribute('aria-selected', String(on));
    el.tabIndex = on ? 0 : -1;
  });
  document.querySelectorAll('[data-sim-panel]').forEach((el) => { el.hidden = el.dataset.simPanel !== tab; });
}

let pageState = null;
/** Opens the tab a section is on, then brings the section into view. */
function jumpTo(id, { focus = null } = {}) {
  if (pageState && TAB_OF[id] && pageState.simTab !== TAB_OF[id]) showSimTab(pageState, TAB_OF[id]);
  const el = document.getElementById(id);
  const tabs = document.querySelector('.ag-sim-tabs');
  const to = FIRST.has(id) && tabs ? tabs : el;
  to?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  if (focus) setTimeout(() => el?.querySelector(focus)?.focus({ preventScroll: true }), 350);
}

export function renderSim(state, actions) {
  const b = state.build;
  const sim = b?.simulation;
  if (!sim?.ready) {
    return notice({
      iconName: 'chart-network', title: 'Nothing to simulate yet',
      body: sim?.refusal ?? 'Build a line first: the simulation opens once the Sim validator accepts the line\'s SimPy model.',
      action: h('a', { class: 'ag-btn is-primary is-small ag-notice-action', href: '#/build' }, 'Go to the build', icon('arrow-right', 14)),
    });
  }
  // The KPI instruments need the overview: run it once, by itself, when there is none for these settings.
  const key = `${b.id}:${sim.rev}:${sim.runMode}:${sim.version.n}:${b.build?.sim?.finishedAt}`;
  if (overviewStale(sim) && !state.busy && state.simAuto !== key && sim.overview?.status !== 'failed') {
    state.simAuto = key;
    queueMicrotask(() => actions.simExperiment());
  }
  const results = sim.overview?.status === 'done' ? sim.overview.results : null;
  const stale = sim.overview && sim.overview.rev !== sim.rev;
  const enter = Boolean(results) && !entered.has(b.id);
  if (results) entered.add(b.id);
  pageState = state;
  // A build opens on its overview; the tab you were on stays through repaints.
  if (state.simTabBuild !== b.id) Object.assign(state, { simTab: firstTab(b.id), simTabBuild: b.id });
  const edits = (options) => openLineEdits(state, actions, options);
  if (state.simTab === 'line-edits') { state.simTab = 'overview'; if (b.versions) queueMicrotask(() => edits()); }
  // The room follows the page, after the repaint this is a part of.
  queueMicrotask(() => syncLineEdits(state, actions));
  // "Build this version": its changes wait in Line Edits, one step from being made.
  const jump = (id, options) => (id === 'ag-sim-edit' ? edits() : jumpTo(id, options));
  const tab = SIM_TABS.some(([id]) => id === state.simTab) ? state.simTab : 'overview';
  sessionStorage.setItem(LAST_TAB, `${b.id}:${tab}`);
  const panel = (id, ...body) => h('div', { class: 'ag-sim-panel', role: 'tabpanel', id: `ag-sim-panel-${id}`, 'aria-labelledby': `ag-sim-tab-${id}`, 'data-sim-panel': id, hidden: id !== tab }, ...body);
  return h('section', { class: `ag-sim${enter ? ' is-entering' : ''}` },
    head(state, sim, results, actions),
    sim.overview?.status === 'failed' && notice({ iconName: 'circle-alert', title: 'The shifts didn\'t run', body: sim.overview.error, action: h('button', { type: 'button', class: 'ag-btn is-primary is-small ag-notice-action', disabled: state.busy, onclick: () => actions.simExperiment() }, icon('refresh-ccw', 14), 'Try again') }),
    !results && sim.overview?.status !== 'failed' && runningCard(sim),
    results && sim.effective.operations.problem && h('p', { class: 'ag-sim-stale is-target', role: 'status' }, icon('triangle-alert', 15), h('span', {}, sim.effective.operations.problem)),
    stale && h('p', { class: 'ag-sim-stale', role: 'status' }, icon('info', 15), h('span', {}, 'The settings changed since these shifts ran.'), h('button', { type: 'button', class: 'ag-btn is-small', disabled: state.busy, onclick: () => actions.simExperiment() }, icon('refresh-ccw', 14), 'Run them again')),
    b.versions && lineDoor(state, edits),
    tabBar(state, sim, results, tab),
    panel('overview', results && [kpiBand(results, sim), whereFrom(sim.overview.source, { result: 'overview', state, sim, actions }), nextSteps(state, sim, results, actions), diagnostics(results, sim), trialsList(sim)]),
    panel('twin', results && h('div', { class: 'ag-sim-stage', id: 'ag-sim-twin' }, theatreView(state, sim, results, { ...actions, openLineEdits: () => edits() }))),
    panel('lab', analystSection(state, sim, results, actions), labSection(state, sim, results, actions, { jumpTo: jump })),
    panel('optimizer', optimizerSection(state, sim, actions, { jumpTo: jump })),
    panel('edit', editSection(state, sim, actions)),
    panel('settings', settingsSection(state, sim, actions)));
}

/** The tabs, each with what waits there: a plan to approve, a report, results, assumed settings. */
function tabBar(state, sim, results, tab) {
  const analyst = sim.analyst;
  const done = sim.whatIfs.filter((w) => w.status === 'done').length;
  const running = sim.whatIfs.some((w) => w.status === 'running');
  const assumed = assumedNames(sim).length > 0;
  const badge = {
    lab: analyst?.status === 'planned' && !analyst.problems?.length ? ['is-wait', 'plan to approve']
      : running || ['thinking', 'running', 'writing'].includes(analyst?.status) ? ['is-busy', 'working']
        : analyst?.status === 'reported' ? ['is-done', 'report'] : done ? ['', `${done} result${done === 1 ? '' : 's'}`] : null,
    optimizer: [sim.optimizer.last, sim.optimizer.last?.four].some((run) => run?.status === 'running') ? ['is-busy', 'searching'] : sim.optimizer.words?.settings ? ['is-wait', 'to confirm'] : sim.optimizer.last?.status === 'done' ? ['is-done', 'result'] : null,
    settings: assumed ? ['is-warn', 'assumed'] : null,
    edit: state.build.versions?.draft ? [state.build.versions.draft.status === 'editing' ? '' : 'is-busy', `version ${state.build.versions.draft.n}`] : null,
  };
  const keys = (event) => {
    const ids = SIM_TABS.map(([id]) => id);
    const at = ids.indexOf(state.simTab);
    const next = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: ids.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    const id = ids[(next + ids.length) % ids.length];
    showSimTab(state, id);
    document.getElementById(`ag-sim-tab-${id}`)?.focus();
  };
  return h('nav', { class: 'ag-sim-tabs', role: 'tablist', 'aria-label': 'Parts of the simulation', onkeydown: keys },
    SIM_TABS.map(([id, iconName, label]) => h('button', {
      type: 'button', role: 'tab', id: `ag-sim-tab-${id}`, class: id === tab ? 'is-on' : '', 'data-sim-tab': id,
      'aria-selected': String(id === tab), 'aria-controls': `ag-sim-panel-${id}`, tabindex: id === tab ? '0' : '-1',
      disabled: !results && id === 'twin', onclick: () => showSimTab(state, id),
    }, icon(iconName, 15), h('span', {}, label), badge[id] && h('em', { class: `ag-sim-tab-badge ${badge[id][0]}` }, badge[id][1]))));
}

/** Under the KPIs: what to do next, a question to ask, a what-if to try, a shift to watch. */
function nextSteps(state, sim, results, actions) {
  const ask = (text) => { jumpTo('ag-sim-analyst'); actions.simAsk(text); };
  const list = starters(sim, results).slice(0, 3);
  return h('section', { class: 'ag-sim-next', 'aria-label': 'What to do next' },
    h('div', { class: 'ag-sim-next-ask' },
      h('span', { class: 'ag-sim-next-icon', 'aria-hidden': 'true' }, icon('bot', 18)),
      h('div', { class: 'ag-sim-next-copy' },
        h('strong', {}, 'Ask the Analyst about these numbers'),
        h('p', {}, 'It plans an experiment, code runs it, and it explains what came out.')),
      h('ul', { class: 'ag-sim-next-chips' }, list.map(([iconName, text]) => h('li', {},
        h('button', { type: 'button', disabled: state.busy || ['thinking', 'running', 'writing'].includes(sim.analyst?.status), onclick: () => ask(text) }, icon(iconName, 13), h('span', {}, text))))),
      h('button', { type: 'button', class: 'ag-btn is-small', onclick: () => jumpTo('ag-sim-analyst', { focus: 'textarea, input' }) }, icon('message-circle-question-mark', 14), 'Ask your own')),
    h('div', { class: 'ag-sim-next-side' },
      h('button', { type: 'button', class: 'ag-sim-next-card', onclick: () => jumpTo('ag-sim-whatif', { focus: 'input' }) },
        icon('flask-conical', 16), h('span', {}, h('b', {}, 'Try a what-if'), h('small', {}, `Change one number or several, run ${shiftsWord(sim.runMode)}`))),
      sim.upgrades?.length > 0 && h('button', { type: 'button', class: 'ag-sim-next-card', onclick: () => jumpTo('ag-sim-upgrades') },
        icon('zap', 16), h('span', {}, h('b', {}, 'See the upgrades'), h('small', {}, `${sim.upgrades.filter((item) => !item.problem).length} this line can take, and when they pay back`))),
      h('button', { type: 'button', class: 'ag-sim-next-card', onclick: () => { jumpTo('ag-sim-twin'); showInTheatre({ a: 'base', b: null, which: 'typical' }); } },
        icon('play', 16), h('span', {}, h('b', {}, 'Watch a shift in 3D'), h('small', {}, 'Click a part there to edit it')))));
}

/** The numbers of the shift and the money that are still guesses, by name. */
const assumedNames = (sim) => [...sim.effective.operations.assumedNames, ...sim.effective.economics.assumedNames];

/** Switches how shifts are run. Each mode keeps its own results, so switching back is instant. */
function modeSwitch(state, sim, actions) {
  return h('div', { class: 'ag-sim-mode', role: 'radiogroup', 'aria-label': 'How shifts are run' },
    RUN_MODES.map(({ id, label, hint }) => h('button', {
      type: 'button', role: 'radio', 'aria-checked': String(sim.runMode === id), class: sim.runMode === id ? 'is-on' : '', title: hint, disabled: state.busy && sim.runMode !== id,
      onclick: () => { if (sim.runMode !== id) actions.simMode(id); },
    }, icon(id === 'deterministic' ? 'target' : 'activity', 14), label)));
}

/** "Save as trial": the results on the page, kept whole in results/trials/ to report and to run again. */
async function saveTrial(state, sim, actions) {
  const name = window.prompt('Name this trial', `${state.build?.title || 'Line'}, ${modeOf(sim.runMode).short.toLowerCase()}`);
  if (!name?.trim()) return;
  if (await actions.simTrial({ name })) toast(`Saved the trial "${name.trim()}" in results/trials`, 'ok');
}

/** The trials saved from this build, newest first. */
function trialsList(sim) {
  if (!sim.trials?.length) return null;
  return h('section', { class: 'ag-sim-section', id: 'ag-sim-trials' },
    sectionHead('folder', 'Saved trials', 'Each file holds the model, the settings and the results, so it can be run again to the same numbers.'),
    h('ul', { class: 'ag-sim-trials' }, [...sim.trials].reverse().map((t) => h('li', {},
      h('div', {}, h('b', {}, t.name), h('span', {}, t.outcome)), modeChip(t.mode), h('code', {}, t.file)))));
}

// ---------- the head ----------

function head(state, sim, results, actions) {
  const o = sim.overview;
  const assumed = results ? assumedNames(sim) : [];
  const stale = o && o.rev !== sim.rev;
  return h('header', { class: 'ag-sim-head' },
    h('div', { class: 'ag-sim-head-main' },
      h('small', { class: 'ag-sim-eyebrow' }, h('i', { 'aria-hidden': 'true' }), 'Live simulation'),
      h('h1', {}, state.build?.title || 'Production line'),
      h('p', { class: 'ag-sim-head-lede' }, sim.runMode === 'deterministic'
        ? 'One shift, worked out exactly from the averages: no luck in it, so a change\'s effect is the whole difference.'
        : `${results?.runs ?? 30} simulated shifts, each on its own seed. Every number carries its 95 % range, and every change runs on the same seeds.`),
      h('div', { class: 'ag-sim-meta' },
        sim.version.n > 1 && h('button', { type: 'button', class: 'ag-chip is-soon ag-sim-chip-btn', title: 'The version of the line in use. See all of them.', onclick: () => jumpTo('ag-sim-edit') }, icon('layers', 12), sim.version.name),
        h('span', { class: 'ag-chip is-quiet' }, icon(sim.mode === 'local' ? 'cpu' : 'shield-check', 12), sim.mode === 'local' ? 'Team-made model, run on this computer' : 'Crew\'s model, run in the sandbox'),
        results && h('span', { class: 'ag-chip is-quiet' }, icon('clock', 12), `${results.shift.lengthHours} h shift, ${num(results.shift.plannedSeconds / 60)} planned min`),
        o?.ms && h('span', { class: 'ag-chip is-quiet' }, icon('timer', 12), `ran in ${num(o.ms / 1000, 1)} s`),
        assumed.length > 0 && h('button', { type: 'button', class: 'ag-chip is-warn ag-sim-chip-btn', title: `Assumed: ${assumed.join(', ')}. Set them in the settings.`, onclick: () => jumpTo('ag-sim-settings') }, icon('triangle-alert', 12), `${assumed.length} number${assumed.length === 1 ? '' : 's'} assumed`, icon('arrow-right', 12))),
      modeSwitch(state, sim, actions)),
    h('div', { class: 'ag-sim-head-actions' },
      results && h('button', { type: 'button', class: 'ag-btn is-primary', title: 'Ask a question about the line in plain words', onclick: () => jumpTo('ag-sim-analyst', { focus: 'textarea, input' }) }, icon('bot', 16), 'Ask the Analyst'),
      results && h('button', { type: 'button', class: 'ag-btn', title: `Change one number or several and run ${sim.runMode === 'deterministic' ? 'the exact shift again' : 'the same 30 shifts'}`, onclick: () => jumpTo('ag-sim-whatif', { focus: 'input' }) }, icon('flask-conical', 15), 'Try a what-if'),
      results && h('button', { type: 'button', class: 'ag-btn', title: `Plays the ${sim.runMode === 'deterministic' ? 'exact' : 'typical'} shift of the base case on the line's 3D stations, from the start`, onclick: () => { jumpTo('ag-sim-twin'); showInTheatre({ a: 'base', b: null, which: 'typical' }); } }, icon('play', 15), 'Watch a shift'),
      results && h('button', { type: 'button', class: 'ag-btn', disabled: state.busy || stale, title: stale ? 'Run the shifts on the new settings first' : 'Keeps these results with everything needed to run them again, as a file in results/trials', onclick: () => saveTrial(state, sim, actions) }, icon('folder', 15), 'Save as trial'),
      h('button', { type: 'button', class: 'ag-icon-btn', disabled: state.busy, title: 'Run the shifts again: the base case, the investments and the line without breakdowns', 'aria-label': 'Run the shifts again', onclick: () => actions.simExperiment() }, icon('refresh-ccw', 15))));
}

function runningCard(sim) {
  return h('div', { class: 'ag-sim-running', role: 'status' },
    h('div', { class: 'ag-sim-running-copy' },
      h('span', { class: 'ag-sim-spin' }, icon('loader-circle', 20)),
      h('div', {}, h('strong', {}, sim.runMode === 'deterministic' ? 'Running the exact shift' : 'Running the shifts'),
        h('p', {}, `The base case, ${sim.effective.economics.investments.length ? 'each investment, ' : ''}and the line without breakdowns: ${sim.runMode === 'deterministic' ? 'one exact shift each' : '30 shifts each, on the same seeds'}. ${sim.mode === 'local' ? 'A few seconds.' : 'About ten seconds in the sandbox.'}`))),
    h('div', { class: 'ag-sim-kpis is-skeleton', 'aria-hidden': 'true' }, [0, 1, 2, 3, 4].map(() => h('div', { class: 'ag-kpi' }, h('i'), h('i'), h('i')))));
}

// ---------- the KPI instruments ----------

/** Where each instrument's "Show in 3D" goes: a shift and the moment in it that explains the number. */
const SHOW = {
  output: { which: 'typical', moment: 'output', hint: 'The typical shift, from the unit that reaches the target' },
  oee: { which: 'worst', moment: 'oee', hint: 'The worst shift, at the bottleneck\'s longest breakdown' },
  contribution: { which: 'typical', moment: 'output', hint: 'The typical shift' },
  breakdowns: { which: 'worst', moment: 'breakdowns', hint: 'The worst shift, at its longest breakdown' },
  bottleneck: { which: 'typical', moment: 'bottleneck', hint: 'The queue before the bottleneck' },
};

/** The same places in words for an exact shift, the only one there is. */
const SHOW_EXACT = {
  output: 'From the unit that reaches the target', oee: 'At the bottleneck\'s longest breakdown', contribution: 'The exact shift',
  breakdowns: 'At its longest breakdown', bottleneck: 'The queue before the bottleneck',
};

/** A "Show in 3D" button: the theatre jumps to a moment (and a shift, a scenario pair). */
function showMe(request, label = 'Show in 3D', hint = null) {
  return h('button', {
    type: 'button', class: `ag-sim-showme${label ? '' : ' is-icon'}`, title: hint ?? 'Plays the moment in the 3D view', 'aria-label': label || hint || 'Show in 3D',
    onclick: () => { jumpTo('ag-sim-twin'); showInTheatre(request); },
  }, icon('scan-eye', 13), label);
}

/** An instrument's frame: its label, a Show-in-3D link, then its body. */
function instrument(c, cls, iconName, i, ...body) {
  const show = SHOW[c.id] && { ...SHOW[c.id], ...(pageState?.build?.simulation?.runMode === 'deterministic' ? { hint: SHOW_EXACT[c.id] } : {}) };
  return h('article', { class: `ag-kpi ${cls}${c.tone ? ` is-${c.tone}` : ''}`, style: { '--i': i } },
    h('header', { class: 'ag-kpi-head' },
      h('span', { class: 'ag-kpi-label' }, icon(iconName, 14), c.label),
      show && showMe({ a: 'base', b: null, which: show.which, moment: show.moment }, '', show.hint)),
    body);
}

const value = (text, unit) => h('strong', { class: 'ag-kpi-value' }, text, unit && h('small', {}, unit));
/** A KPI's 95 % range, written low to high under its value; an exact shift has none. */
const rangeOf = (stats, write) => (stats.low === null || stats.low === undefined ? null : h('span', { class: 'ag-kpi-range' }, h('em', {}, '95 %'), `${write(stats.low)} to ${write(stats.high)}`));

function kpiBand(results, sim) {
  const cards = Object.fromEntries(simCards(results, sim.stations).map((c) => [c.id, c]));
  const k = baseOf(results).kpis;
  const currency = results.economics.currency;
  const { profit, energy } = runningFigures(results);
  const assumed = sim.effective.economics.assumedNames.filter((name) => name !== 'the machine prices');
  return h('section', { class: 'ag-sim-kpis', id: 'ag-sim-kpis', 'aria-label': 'Key results of the base case' },
    h('p', { class: 'ag-kpi-caption' }, modeChip(results.mode), h('span', {}, 'The line as it is now, a shift'),
      energy && h('span', { title: 'Each station\'s power while it works, times how long it worked' }, icon('zap', 13), `${num(energy.kwh, 1)} kWh a shift${energy.perUnit ? `, ${num(energy.perUnit, 2)} kWh a good unit` : ''}`)),
    outputTile(cards.output, results),
    oeeTile(cards.oee, k),
    instrument(cards.contribution, 'is-money', 'wallet', 2,
      value(cash(k.contribution.mean, currency), 'a shift'),
      rangeOf(k.contribution, (v) => cash(v, currency)),
      profit && h('span', { class: 'ag-kpi-text', title: 'The contribution, less what it costs to run the line for the shift' }, `${cash(profit.mean, currency)} left after ${cash(profit.cost, currency)} of running cost`),
      h('div', { class: 'ag-kpi-week' }, h('b', {}, cash(results.week?.contribution?.mean, currency)), h('span', {}, `a week, ${results.shiftsPerWeek} shifts`)),
      assumed.length > 0 && h('span', { class: 'ag-kpi-flag', title: `Assumed: ${assumed.join(', ')}` }, icon('triangle-alert', 12), 'Rates assumed')),
    instrument({ ...cards.breakdowns, label: 'Breakdowns cost' }, 'is-loss', 'wrench', 3,
      value(cash(results.breakdownCost?.moneyPerShift, currency), 'a shift'),
      h('span', { class: 'ag-kpi-text' }, cards.breakdowns.range),
      h('div', { class: 'ag-kpi-week', title: 'Lost margin and downtime cost, against the run without breakdowns' }, h('b', {}, cash(results.breakdownCost?.moneyPerWeek, currency)), h('span', {}, 'a week lost to breakdowns'))),
    bottleneckTile(cards.bottleneck, results, sim.stations));
}

/** Good output: the mean, its range, every shift as a tick against the target. */
function outputTile(c, results) {
  const s = shiftStrip(results);
  const k = baseOf(results).kpis;
  const x = (v) => `${((v - s.min) / (s.max - s.min)) * 100}%`;
  return instrument(c, 'is-output', 'package', 0,
    h('div', { class: 'ag-kpi-row' }, value(c.value, 'units'), s?.target != null && h('span', { class: 'ag-kpi-target' }, icon('target', 12), num(s.target))),
    rangeOf(k.output, num),
    s && h('div', { class: 'ag-kpi-strip', role: 'img', 'aria-label': isExact(results) ? `The shift ${s.hits ? 'reaches' : 'misses'} the target` : `${s.points.length} shifts; ${s.hits} reach the target` },
      s.target !== null && h('span', { class: 'ag-kpi-strip-miss', style: { width: x(s.target) } }),
      s.target !== null && h('span', { class: 'ag-kpi-strip-target', style: { left: x(s.target) } }),
      s.points.map((p, i) => h('i', { class: p.hit ? '' : 'is-miss', style: { left: x(p.output), '--d': `${i * 12}ms` } }))),
    c.note && h('span', { class: 'ag-kpi-note' }, icon(c.tone === 'good' ? 'circle-check' : 'triangle-alert', 13), c.note));
}

/** OEE at the bottleneck: a ring, and its three factors. */
function oeeTile(c, k) {
  const share = Math.max(0, Math.min(1, k.oee.mean));
  const R = 22;
  const length = 2 * Math.PI * R;
  const ring = h('span', { class: 'ag-kpi-ring', 'aria-hidden': 'true', style: { '--len': length, '--off': length * (1 - share) } });
  ring.innerHTML = `<svg viewBox="0 0 56 56" width="56" height="56"><circle cx="28" cy="28" r="${R}" class="is-track"/><circle cx="28" cy="28" r="${R}" class="is-fill" stroke-dasharray="${length}" stroke-dashoffset="${length * (1 - share)}"/></svg>`;
  const factor = (label, v) => h('div', { class: 'ag-kpi-factor' }, h('span', {}, label), h('i', { style: { '--w': `${Math.max(0, Math.min(1, v)) * 100}%` } }), h('b', {}, pct(v)));
  return instrument(c, 'is-oee', 'gauge', 1,
    h('div', { class: 'ag-kpi-row' }, value(c.value), ring),
    rangeOf(k.oee, pct),
    h('div', { class: 'ag-kpi-factors', title: 'OEE = availability × performance × quality' },
      factor('Availability', k.availability.mean), factor('Performance', k.performance.mean), factor('Quality', k.quality.mean)));
}

/** The bottleneck: the line's stations in order, the one that holds it back lit. */
function bottleneckTile(c, results, stations) {
  const rows = stationRows(results, stations);
  return instrument(c, 'is-neck', 'crosshair', 4,
    h('div', { class: 'ag-kpi-row' }, value(c.value), c.note && h('span', { class: 'ag-kpi-sub' }, c.note)),
    c.range && h('span', { class: 'ag-kpi-text' }, c.range),
    h('ol', { class: 'ag-kpi-line', 'aria-label': 'Stations, how busy each is' },
      rows.map((r) => h('li', { class: r.bottleneck ? 'is-neck' : '', title: `${r.code} ${r.name}: working ${pct(r.utilisation, 0)} of the shift` },
        h('b', {}, r.code),
        h('span', { class: 'ag-kpi-line-meter' }, h('i', { style: { '--w': `${Math.min(1, r.utilisation) * 100}%` } })),
        h('small', {}, pct(r.utilisation, 0))))));
}

// ---------- the diagnostics ----------

/** A chart's frame: its title, what it shows, the chart, and the same numbers as a table. */
function chartCard(cls, iconName, title, lede, chart, tableView) {
  return h('article', { class: `ag-sim-chart ${cls}` },
    h('header', {}, h('h3', {}, icon(iconName, 15), title), lede && h('p', {}, lede)),
    chart,
    tableView && h('details', { class: 'ag-sim-table-view' }, h('summary', {}, icon('layout-grid', 13), 'As a table'), tableView));
}

function diagnostics(results, sim) {
  return h('section', { class: 'ag-sim-section', id: 'ag-sim-why' },
    sectionHead('chart-column', 'Why the line performs this way', isExact(results) ? 'Where the bottleneck\'s capacity goes, and what each station does all shift.' : 'Where the bottleneck\'s capacity goes, how the shifts spread, and what each station does all shift.', modeChip(results.mode)),
    h('div', { class: `ag-sim-diag${isExact(results) ? ' is-exact' : ''}` },
      isExact(results)
        ? [lossChart(results), downtimeChart(results, sim.stations), stationChart(results, sim.stations)]
        : [lossChart(results), stripChart(results), stationChart(results, sim.stations), downtimeChart(results, sim.stations)]));
}

/** Where the bottleneck's capacity went: a waterfall from its capacity down to the good output. */
function lossChart(results) {
  const steps = lossSteps(results);
  const scale = (v) => `${(v / steps.capacity) * 100}%`;
  const chart = h('div', { class: 'ag-sim-loss-story', role: 'img', 'aria-label': `The bottleneck starts with capacity for ${num(steps.capacity, 1)} units a shift. Losses remove output until ${num(steps.rows.at(-1).value, 1)} good units remain.` },
    h('div', { class: 'ag-sim-loss-intro' },
      h('div', {}, h('span', {}, 'Ideal capacity'), h('strong', {}, num(steps.capacity, 1), h('small', {}, ' units'))),
      h('i', {}, icon('arrow-right', 16)),
      h('div', {}, h('span', {}, 'Good output'), h('strong', {}, num(steps.rows.at(-1).value, 1), h('small', {}, ' units')))),
    h('p', { class: 'ag-sim-loss-caption' }, 'Each row below is output lost on the way from an ideal bottleneck cycle to a good unit.'),
    h('div', { class: 'ag-sim-fall' }, steps.rows.map((r, i) => h('div', { class: `ag-sim-fall-row is-${r.kind}`, title: `${r.name}: ${num(r.value, 1)} units a shift (${r.why})`, style: { '--i': i } },
      h('span', { class: 'ag-sim-fall-name' }, r.name, r.kind === 'loss' && h('small', {}, r.why)),
      h('span', { class: 'ag-sim-fall-track' }, h('i', { style: { left: scale(r.from), width: r.value > 0 ? `max(2px, ${scale(r.value)})` : '0' } })),
      h('span', { class: 'ag-sim-fall-value' }, r.kind === 'loss' ? (r.value > 0 ? `−${num(r.value, 1)}` : '0') : num(r.value, 1))))));
  return chartCard('is-loss', 'chart-column', 'Where the bottleneck\'s shift goes', 'A clear bridge from ideal capacity to the good output the line actually delivers.', chart,
    table(['', 'Units a shift', 'What it is'], steps.rows.map((r) => [r.name, num(r.value, 1), r.why])));
}

/** Each shift has its own column, including shifts with identical output. */
function stripChart(results) {
  const s = shiftStrip(results);
  if (!s) return null;
  const outputs = s.points.map((p) => p.output);
  const low = Math.min(...outputs, s.mean);
  const high = Math.max(...outputs, s.mean);
  const y = (v) => `${high === low ? 50 : 10 + 80 * (v - low) / (high - low)}%`;
  const hint = 'Select a shift to replay it in 3D';
  const readout = h('span', {}, hint);
  const reset = () => { readout.textContent = hint; };
  const bars = s.points.map((p) => {
    const label = `Shift ${p.seed} · ${num(p.output)} units${s.target === null ? '' : p.hit ? ' · Target met' : ' · Below target'}`;
    const preview = () => { readout.textContent = label; };
    return h('button', {
      type: 'button', class: p.hit ? '' : 'is-miss', 'aria-label': `Watch ${label}`,
      style: { '--level': y(p.output) }, onfocus: preview, onblur: reset,
      onmouseenter: preview, onmouseleave: reset,
      onclick: () => {
        jumpTo('ag-sim-twin');
        showInTheatre({ a: 'base', b: null, seed: p.seed });
      },
    }, h('i'));
  });
  const plot = h('div', { class: 'ag-output-plot' },
    high !== low && [high, low].map((v) => h('span', { style: { bottom: y(v) } }, num(v))),
    h('div', { class: 'ag-output-columns' }, bars,
      h('i', { class: 'ag-output-mean', style: { bottom: y(s.mean) } })));
  const chart = h('div', { class: 'ag-output' },
    h('div', { class: 'ag-output-summary' },
      h('div', {}, h('strong', {}, num(s.mean, 1)), h('span', {}, 'Average units')),
      s.target !== null && h('div', {}, h('strong', {}, String(s.hits), h('small', {}, ` / ${bars.length}`)), h('span', {}, `Met target of ${num(s.target)}`))),
    plot,
    h('div', { class: 'ag-output-axis' }, `Shift ${s.points[0].seed}`, h('span', {}, 'Average'), `Shift ${s.points.at(-1).seed}`),
    h('div', { class: 'ag-output-preview' }, icon('play', 13), readout));
  return chartCard('is-strip', 'activity', `Output across ${bars.length} shifts`,
    s.target === null ? 'Good units per shift. No target set.' : 'Good units per shift. Amber marks shifts below target.', chart,
    table(['Shift', 'Seed', 'Good units', 'Target'], s.points.map((p, i) => [String(i + 1), String(p.seed), num(p.output), s.target === null ? '–' : p.hit ? 'reached' : 'missed'])));
}

/** The stations: one bar each, split into working, starved, blocked and the rest of the shift. */
function stationChart(results, stations) {
  const rows = stationRows(results, stations);
  const parts = (r) => {
    const rest = Math.max(0, 1 - r.utilisation - r.starved - r.blocked);
    return [['work', r.utilisation], ['starved', r.starved], ['blocked', r.blocked], ['rest', rest]];
  };
  const chart = h('div', { class: 'ag-sim-st' },
    h('ul', { class: 'ag-sim-legend', 'aria-hidden': 'true' },
      [['work', 'Working'], ['starved', 'Starved'], ['blocked', 'Blocked'], ['rest', 'Down or idle']].map(([k, l]) => h('li', { class: `is-${k}` }, h('i'), l))),
    rows.map((r) => h('div', { class: `ag-sim-st-row${r.bottleneck ? ' is-neck' : ''}`, title: `${r.code} ${r.name}: working ${pct(r.utilisation, 0)}, starved ${pct(r.starved, 0)}, blocked ${pct(r.blocked, 0)}; ${num(r.downMinutes, 1)} min down; limits the line ${pct(r.bottleneckShare, 0)} of the time` },
      h('div', { class: 'ag-sim-st-name' },
        h('b', {}, r.code), h('span', {}, r.name),
        r.bottleneck && h('em', {}, 'bottleneck')),
      h('div', { class: 'ag-sim-st-bar' }, parts(r).map(([k, v]) => v > 0 && h('i', { class: `is-${k}`, style: { width: `${v * 100}%` } }))),
      h('div', { class: 'ag-sim-st-nums' },
        h('span', {}, h('b', {}, pct(r.utilisation, 0)), ' busy'),
        h('span', {}, `${num(r.downMinutes, 1)} min down`),
        showMe({ a: 'base', b: null, which: 'typical', moment: 'station', station: r.id }, '', `Watch ${r.code} at its longest breakdown`)))));
  return chartCard('is-stations', 'factory', 'The stations', 'Share of the shift each station works, waits for a unit (starved) or waits for room on the belt after it (blocked).', chart,
    table(['Station', 'Working', 'Starved', 'Blocked', 'Down', 'Bottleneck'], rows.map((r) => [`${r.code} ${r.name}`, pct(r.utilisation, 0), pct(r.starved, 0), pct(r.blocked, 0), `${num(r.downMinutes, 1)} min`, pct(r.bottleneckShare, 0)])));
}

/** The breakdown causes, longest first. */
function downtimeChart(results, stations) {
  const rows = downtimeRows(results, stations);
  if (!rows.length) return chartCard('is-down', 'wrench', 'Breakdowns, by cause', null, h('p', { class: 'ag-sim-empty-note' }, icon('circle-check', 14), 'Nothing broke down in these shifts.'), null);
  const exact = isExact(results);
  const most = Math.max(...rows.map((r) => r.high ?? r.minutes));
  const chart = h('div', { class: 'ag-sim-bars' }, rows.map((r, i) => h('div', { class: 'ag-sim-bar-row', style: { '--i': i }, title: `${r.code} ${r.cause}: ${num(r.minutes, 1)} min a shift${exact ? '' : ` (95 % range ${num(r.low, 1)} to ${num(r.high, 1)})`}, ${num(r.stops, exact ? 0 : 1)} stops` },
    h('span', { class: 'ag-sim-bar-name' }, h('b', {}, r.code), h('span', {}, r.cause)),
    h('span', { class: 'ag-sim-bar-track' }, h('i', { style: { width: `${(r.minutes / most) * 100}%` } }), !exact && h('b', { style: { left: `${(r.low / most) * 100}%`, width: `${((r.high - r.low) / most) * 100}%` } })),
    h('span', { class: 'ag-sim-bar-value' }, h('span', {}, num(r.minutes, 1), h('small', {}, ' min')), showMe({ a: 'base', b: null, which: 'worst', moment: 'station', station: r.station }, '', `Watch ${r.code}'s longest breakdown${exact ? '' : ' in the worst shift'}`)))));
  return chartCard('is-down', 'wrench', 'Breakdowns, by cause', exact ? 'Minutes down in the shift, longest first.' : 'Minutes down a shift; the thin line is the 95 % range.', chart,
    exact ? table(['Station', 'Cause', 'Minutes a shift', 'Stops a shift'], rows.map((r) => [r.code, r.cause, num(r.minutes, 1), num(r.stops)]))
      : table(['Station', 'Cause', 'Minutes a shift', '95 % range', 'Stops a shift'], rows.map((r) => [r.code, r.cause, num(r.minutes, 1), `${num(r.low, 1)} to ${num(r.high, 1)}`, num(r.stops, 1)])));
}

// ---------- the Analyst ----------

/** What the Analyst does, in order; each stage lit by where the conversation is. */
const STAGES = [
  ['ask', 'message-circle-question-mark', 'Ask', 'You ask in plain words'],
  ['plan', 'brain-circuit', 'Plan', 'It drafts an experiment'],
  ['check', 'list-checks', 'Check', 'Code checks the plan'],
  ['run', 'play', 'Run', 'Code runs the shifts'],
  ['report', 'file-text', 'Report', 'It explains; numbers checked'],
];
const STATUS = {
  idle: ['Ready', 'is-idle'], thinking: ['Thinking', 'is-busy'], planned: ['Waiting for your go', 'is-wait'], running: ['Running shifts', 'is-busy'],
  writing: ['Writing the report', 'is-busy'], reported: ['Report ready', 'is-done'], failed: ['Stopped', 'is-fail'],
};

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
    if (i === at) return status === 'planned' || (status === 'idle' && i === 0) ? 'wait' : status === 'reported' ? 'done' : 'active';
    return 'todo';
  });
}

/** Questions the Analyst can take, made from this line's own results. */
function starters(sim, results) {
  if (!results) return [];
  const out = [];
  const invest = sim.effective.economics.investments[0];
  if (invest) out.push(['coins', `Should we buy the ${invest.name.replace(/^./, (c) => c.toLowerCase())}?`]);
  const neck = sim.stations.find((s) => s.id === results.bottleneck);
  if (neck) out.push(['crosshair', `What would lift output at ${neck.code}, the bottleneck?`]);
  const down = downtimeRows(results, sim.stations)[0];
  if (down) out.push(['wrench', `What do breakdowns at ${down.code} cost us a week?`]);
  if (results.target?.perShift) out.push(['target', `Can the line reach ${num(results.target.perShift)} good units every shift?`]);
  return out.slice(0, 4);
}

const GREETING = 'Ask me about this line: an upgrade, the bottleneck, breakdowns or a what-if. I plan an experiment, you approve it, code runs the shifts, and I explain what came out. Every number I write is checked against the results.';

function analystSection(state, sim, results, actions) {
  const analyst = sim.analyst;
  const chosen = state.crew?.crew?.roles?.analyst;
  const onMock = (analyst?.runsOn ?? chosen?.runsOn) === 'mock';
  const status = analyst?.status ?? 'idle';
  const working = ['thinking', 'running', 'writing'].includes(status);
  const asked = Boolean(analyst?.thread?.length);
  const items = asked
    ? analyst.thread.map((t) => ({ from: t.role === 'user' ? 'you' : 'analyst', text: t.kind === 'report' ? `${t.text}\n\nThe full report is below.` : t.text }))
    : [{ from: 'analyst', text: GREETING }];
  const now = analystNow(analyst);
  const [statusText, statusCls] = STATUS[status] ?? STATUS.idle;
  const stages = stagesOf(analyst);
  const side = analyst?.plan ? planCard(state, sim, analyst, actions) : askPanel(state, sim, results, actions, { onMock, asked });
  return h('section', { class: `ag-sim-analyst${working ? ' is-working' : ''}`, id: 'ag-sim-analyst' },
    h('header', { class: 'ag-sim-agent-bar' },
      h('div', { class: 'ag-sim-agent-avatar', 'aria-hidden': 'true' },
        h('span', { class: 'ag-sim-agent-orbit' }),
        h('span', { class: 'ag-sim-agent-orbit is-inner' }),
        h('span', { class: 'ag-sim-agent-face' }, icon('bot', 26))),
      h('div', { class: 'ag-sim-agent-id' },
        h('h2', {}, 'The Analyst'),
        h('p', {}, 'Your simulation agent. Consult it on what to change in your factory: it designs the experiment, has code run it, and tells you what to do.')),
      h('div', { class: 'ag-sim-agent-end' },
        h('span', { class: `ag-sim-agent-status ${statusCls}`, role: 'status' }, h('i'), statusText),
        asked && h('button', { type: 'button', class: 'ag-btn is-small', disabled: state.busy, onclick: () => actions.simRestart() }, icon('rotate-ccw', 13), 'New question'))),
    h('ol', { class: 'ag-sim-agent-flow', 'aria-label': 'How the Analyst works' },
      STAGES.map(([, iconName, label, caption], i) => h('li', { class: `is-${stages[i]}`, 'aria-current': stages[i] === 'active' || stages[i] === 'wait' ? 'step' : null },
        h('span', { class: 'ag-sim-flow-node' }, icon(stages[i] === 'done' ? 'check' : stages[i] === 'failed' ? 'x' : iconName, 14)),
        h('span', { class: 'ag-sim-flow-text' }, h('b', {}, label), h('small', {}, caption))))),
    h('div', { class: 'ag-sim-agent-body' },
      h('div', { class: 'ag-sim-chat' },
        thread(items, state, { placeholder: 'Ask the Analyst about the line', onSend: (text) => actions.simAsk(text), typing: 'analyst', suggestion: null, draftKey: 'simAsk' }),
        now && h('p', { class: 'ag-sim-now', role: 'status' }, working && icon('loader-circle', 14), now)),
      side),
    analyst?.report && reportCard(state, sim, results, analyst, actions),
    h('footer', { class: 'ag-sim-agent-foot' },
      onMock && h('span', {}, icon('flask-conical', 12), 'Saved run: plain rules plan and write the report, no Claude; the checklist, the experiment and the number check are real.'),
      analyst?.costUsd > 0 && h('span', {}, icon('coins', 12), `${money(analyst.costUsd)} so far in this conversation (at API prices)`)));
}

/** Beside the conversation before there is a plan: questions to start from, and what it answers. */
function askPanel(state, sim, results, actions, { onMock, asked }) {
  const list = [...(onMock && sim.mockQuestion ? [['history', sim.mockQuestion]] : []), ...starters(sim, results)]
    .filter(([, text], i, all) => all.findIndex(([, other]) => other.toLowerCase() === text.toLowerCase()) === i).slice(0, 4);
  return h('aside', { class: 'ag-sim-ask' },
    h('h3', {}, icon('sparkles', 14), asked ? 'Ask a follow-up' : 'Start with a question'),
    onMock && h('p', {}, 'On Saved Runs the Analyst plans from plain rules: an upgrade, the bottleneck, breakdowns, the target, or one change ("What if ST2 were 20 % faster?").'),
    list.length > 0 && h('ul', { class: 'ag-sim-starters' }, list.map(([iconName, text]) => h('li', {},
      h('button', { type: 'button', disabled: state.busy, onclick: () => actions.simAsk(text) }, icon(iconName, 15), h('span', {}, text), icon('arrow-up-right', 14))))),
    h('div', { class: 'ag-sim-ask-kinds' },
      h('span', {}, 'It answers'),
      h('ul', {}, Object.values(TYPE).map((t) => h('li', {}, t)))));
}

function planCard(state, sim, analyst, actions) {
  const plan = analyst.plan;
  const ok = !analyst.problems.length;
  const ran = ['running', 'writing', 'reported'].includes(analyst.status);
  const scenarios = planScenarios(analyst);
  const passed = analyst.checks.filter((c) => c.ok).length;
  return h('article', { class: `ag-sim-plan${ok ? '' : ' is-blocked'}${ran ? ' is-ran' : ''}` },
    h('header', {},
      h('span', { class: 'ag-sim-plan-kicker' }, icon('brain-circuit', 14), 'Experiment plan'),
      h('span', { class: 'ag-chip is-soon' }, TYPE[plan.type] ?? plan.type)),
    h('h3', {}, plan.question),
    h('dl', { class: 'ag-sim-plan-stats' },
      h('div', {}, h('dt', {}, 'Scenarios'), h('dd', {}, String(scenarios.length + 2))),
      h('div', {}, h('dt', {}, 'Shifts each'), h('dd', {}, sim.runMode === 'deterministic' ? '1 exact' : String(plan.runs))),
      h('div', {}, h('dt', {}, 'Per'), h('dd', {}, plan.horizon))),
    h('ul', { class: 'ag-sim-plan-scen' },
      h('li', { class: 'is-fixed' }, h('b', {}, 'Base case'), h('span', {}, 'always run')),
      h('li', { class: 'is-fixed' }, h('b', {}, 'Without breakdowns'), h('span', {}, 'always run')),
      scenarios.map((s) => h('li', {},
        h('b', {}, s.name),
        s.label ? changeLabel(s.label, s.labelWhy) : h('span', {}, !s.playable && 'numbers only in 3D'),
        h('p', {}, [s.changes.join(', '), s.price && `${cash(s.price, sim.effective.economics.currency)}${s.assumed ? ' (assumed)' : ''}`].filter(Boolean).join('. ')),
        s.why && h('p', { class: 'is-why' }, h('b', {}, 'Why: '), s.why)))),
    h('div', { class: 'ag-sim-plan-kpis' }, plan.kpis.map((k) => h('span', {}, KPI_NAME[k] ?? k))),
    plan.assumptions.length > 0 && h('details', { class: 'ag-sim-plan-assume' },
      h('summary', {}, icon('info', 13), `${plan.assumptions.length} assumption${plan.assumptions.length === 1 ? '' : 's'}`),
      h('ul', {}, plan.assumptions.map((a) => h('li', {}, a)))),
    h('div', { class: 'ag-sim-checks-wrap' },
      h('span', { class: `ag-sim-checks-head${ok ? '' : ' is-fail'}` }, icon(ok ? 'shield-check' : 'triangle-alert', 14), `Checked by code: ${passed} of ${analyst.checks.length} pass`),
      h('ul', { class: 'ag-sim-checks', 'aria-label': 'The checklist, checked by code' }, analyst.checks.map((c) => h('li', { class: c.ok ? 'is-ok' : 'is-fail', title: c.ok ? c.label : `${c.label}: ${c.detail}` }, icon(c.ok ? 'check' : 'x', 12), h('span', {}, c.label), !c.ok && h('em', {}, c.detail))))),
    h('footer', {},
      ok
        ? (ran ? h('p', { class: 'ag-sim-plan-done' }, icon('circle-check', 14), 'This plan has run.') : h('p', {}, 'Nothing runs until you say so.'))
        : h('p', { class: 'ag-sim-error' }, 'The plan still fails its checklist after two repairs: ask the Analyst to change it.'),
      !ran && h('button', { type: 'button', class: 'ag-btn is-primary', disabled: state.busy || !ok, onclick: () => actions.simRun() }, icon('play', 15), 'Run the experiment')));
}

function reportCard(state, sim, results, analyst, actions) {
  const report = analyst.report;
  const badge = numberCheckBadge(analyst);
  const marked = (text) => markUnknown(text, analyst.unknown).map((part) => (part.unknown ? h('mark', { class: 'ag-sim-unknown', title: 'Not in the results' }, part.text) : part.text));
  const compact = analyst.compact;
  const exact = sim.runMode === 'deterministic';
  const currency = compact?.currency ?? 'EUR';
  // What the plan ran is in the results list below: each can go straight to a version of the line.
  const listed = resultRows(sim, results);
  const tried = (analyst.plan?.scenarios ?? []).map((s) => listed.find((entry) => entry.id === analyst.resultIds?.[s.id] && entry.status === 'done')).filter(Boolean);
  return h('article', { class: 'ag-sim-report' },
    h('header', {},
      h('span', { class: 'ag-sim-plan-kicker' }, icon('file-text', 14), 'The Analyst\'s report'),
      modeChip(sim.runMode),
      h('span', { class: `ag-sim-badge is-${badge.ok ? 'ok' : 'bad'}` }, icon(badge.ok ? 'shield-check' : 'triangle-alert', 13), badge.text)),
    h('p', { class: 'ag-sim-verdict' }, marked(report.answer)),
    report.sections.length > 0 && h('div', { class: 'ag-sim-report-grid' }, report.sections.map((s) => h('section', {}, s.heading && h('h4', {}, s.heading), h('p', {}, marked(s.text))))),
    report.caveats.length > 0 && h('ul', { class: 'ag-sim-caveats' }, report.caveats.map((c) => h('li', {}, icon('triangle-alert', 13), h('span', {}, marked(c))))),
    tried.length > 0 && h('div', { class: 'ag-lab-next' },
      h('h4', {}, 'What it tried, and the next step'),
      h('ul', {}, tried.map((entry) => h('li', {},
        h('div', {}, h('b', {}, entry.item.name), h('span', {}, [entry.row.text, entry.worth && `${entry.worth.text}.`].filter(Boolean).join(' ')), entry.build.refused && h('small', {}, entry.build.refused)),
        entry.label && changeLabel(entry.label, entry.labelWhy),
        state.build.versions && buildButton(state, entry, actions, jumpTo)))),
      h('button', { type: 'button', class: 'ag-ver-from', onclick: () => { state.simPicked = tried.filter((entry) => entry.comparable).slice(0, 4).map((entry) => entry.id); actions.repaint(); jumpTo('ag-sim-lab'); } }, icon('git-compare-arrows', 13), 'Compare them side by side')),
    whereFrom(analyst.source, { result: 'analyst', state, sim, actions }),
    compact && h('details', { class: 'ag-sim-table-view', open: true },
      h('summary', {}, icon('layout-grid', 13), 'The numbers it was written from'),
      h('div', { class: 'ag-sim-table-scroll' }, table(['Scenario', 'Good a shift', ...(exact ? [] : ['95 % range']), 'Against the base', 'Contribution', 'Payback', ''], compact.scenarios.map((s) => [
        s.name, num(s.kpis.output?.mean, exact ? 0 : 1), ...(exact ? [] : [`${num(s.kpis.output?.low, 1)} to ${num(s.kpis.output?.high, 1)}`]),
        s.vsBase?.output ? `${signed(s.vsBase.output.mean)} (${signed(s.vsBase.output.changePercent)} %)` : '–',
        s.kpis.contribution ? cash(s.kpis.contribution.mean, currency, 1) : '–',
        !s.price ? '–' : s.payback?.shifts ? `${num(s.payback.shifts, 1)} shifts` : 'never',
        s.kind === 'base' || s.kind === 'reference' ? ''
          : showMe({ a: 'base', b: analyst.resultIds?.[s.id] ?? s.id, which: 'typical' }, 'Show in 3D', analyst.playable?.[s.id] ? 'Plays the base case and this scenario on the same shift, one 3D view' : 'The 3D line can\'t build it: it moves as the base case; the colours, lanes and numbers are this scenario\'s'),
      ])))));
}

// ---------- the settings ----------

/** The settings form's draft, from what the server uses now (kept across repaints). */
function draftOf(state, sim) {
  if (state.simForm?.rev === sim.rev && state.simForm.build === state.build.id) return state.simForm;
  const { operations: o, economics: e } = sim.effective;
  state.simForm = {
    rev: sim.rev, build: state.build.id,
    ops: { lengthHours: o.lengthHours, breaks: o.breaks.map((x) => ({ ...x })), shiftsPerWeek: o.shiftsPerWeek, start: o.start, target: sim.settings.operations?.target ?? (o.sources.target ? o.target : '') },
    money: { currency: e.currency, marginPerUnit: e.marginPerUnit, scrapCostPerUnit: e.scrapCostPerUnit, downtimeCostPerHour: e.downtimeCostPerHour, runningCostPerHour: e.runningCostPerHour, prices: sim.settings.economics?.prices ?? {} },
    line: {}, // the rows of the line's table you have typed in, by key, as typed
  };
  return state.simForm;
}

/** The shift as a bar: hours along it, each break a block where it falls. Redrawn as you type. */
function shiftTimeline(ops) {
  const length = Math.max(0.5, Number(ops.lengthHours) || 0);
  const breaks = ops.breaks.map((x) => ({ name: x.name, at: Number(x.afterHours) || 0, minutes: Number(x.minutes) || 0 }));
  const breakMinutes = breaks.reduce((sum, x) => sum + x.minutes, 0);
  const ticks = Array.from({ length: Math.floor(length) + 1 }, (_, i) => i);
  return [
    h('div', { class: 'ag-sim-tl-bar' },
      breaks.map((x) => h('span', { class: 'ag-sim-tl-break', style: { left: `${Math.min(100, (x.at / length) * 100)}%`, width: `${Math.min(100, (x.minutes / 60 / length) * 100)}%` }, title: `${x.name}: ${x.minutes} min after ${x.at} h` }, h('em', {}, x.name)))),
    h('div', { class: 'ag-sim-tl-axis' }, ticks.map((t) => h('span', { style: { left: `${(t / length) * 100}%` } }, `${t} h`))),
    h('p', { class: 'ag-sim-tl-sum' }, h('b', {}, num(Math.max(0, length * 60 - breakMinutes))), ' planned minutes', breaks.length ? `, ${num(breakMinutes)} min of breaks` : ', no breaks'),
  ];
}

function settingsSection(state, sim, actions) {
  const draft = draftOf(state, sim);
  const { operations: o, economics: e } = sim.effective;
  const timeline = h('div', { class: 'ag-sim-tl', 'aria-hidden': 'true' });
  const redraw = () => timeline.replaceChildren(...shiftTimeline(draft.ops));
  redraw();
  const set = (section, key, after) => (ev) => { draft[section][key] = ev.target.value; after?.(); };
  const input = (section, key, attrs = {}, after) => h('input', { class: 'ag-input', type: 'number', value: String(draft[section][key] ?? ''), oninput: set(section, key, after), ...attrs });
  const unit = (el, text) => h('span', { class: 'ag-input-unit is-wide' }, Object.assign(el, { className: '' }), h('span', {}, text));
  const save = (which) => {
    const body = {
      ...sim.settings,
      operations: which === 'ops' ? { ...draft.ops, lengthHours: Number(draft.ops.lengthHours), shiftsPerWeek: Number(draft.ops.shiftsPerWeek), target: draft.ops.target === '' ? null : Number(draft.ops.target), breaks: draft.ops.breaks.map((x) => ({ name: x.name, afterHours: Number(x.afterHours), minutes: Number(x.minutes) })) } : sim.settings.operations,
      economics: which === 'money' ? { ...draft.money, marginPerUnit: Number(draft.money.marginPerUnit), scrapCostPerUnit: Number(draft.money.scrapCostPerUnit), downtimeCostPerHour: Number(draft.money.downtimeCostPerHour), runningCostPerHour: Number(draft.money.runningCostPerHour) } : sim.settings.economics,
    };
    actions.simSettings(body);
  };
  const reset = (which) => actions.simSettings({ ...sim.settings, [which === 'ops' ? 'operations' : 'economics']: null });
  // How many of a form's numbers are still guesses, and under each field where its number came from.
  const mark = (names) => (names.length ? h('span', { class: 'ag-chip is-warn', title: `Assumed: ${names.join(', ')}` }, icon('triangle-alert', 11), `${names.length} assumed`) : h('span', { class: 'ag-chip is-soon' }, icon('check', 11), 'none assumed'));
  const from = (section, key) => {
    const said = section.sources[key];
    return sourceMark(said === 'you' ? 'you' : said ? 'document' : 'assumed', said === 'you' ? null : said);
  };
  const field = (label, section, key, control) => h('label', { class: 'ag-field' }, h('span', { class: 'ag-sim-field-name' }, label, from(section, key)), control);
  const cur = draft.money.currency || e.currency;
  return h('section', { class: 'ag-sim-section', id: 'ag-sim-settings' },
    sectionHead('settings-2', 'Simulation Settings', 'The shift, the money and the line\'s own numbers. Every result runs on them; saving runs the shifts again.'),
    o.problem && h('p', { class: 'ag-sim-assumed' }, icon('triangle-alert', 16), h('span', {}, h('b', {}, 'The target is out of reach. '), o.problem)),
    assumedNames(sim).length > 0 && h('p', { class: 'ag-sim-assumed' }, icon('triangle-alert', 16),
      h('span', {}, h('b', {}, 'Still guesses: '), `${assumedNames(sim).join(', ')}. No document says them, so the results mark them assumed until you set your own.`)),
    h('div', { class: 'ag-sim-settings-grid' },
      h('form', { class: `ag-sim-settings${o.assumedNames.length ? ' is-assumed' : ''}`, novalidate: true, onsubmit: (ev) => { ev.preventDefault(); save('ops'); } },
        h('header', {}, h('span', { class: 'ag-sim-settings-icon', 'aria-hidden': 'true' }, icon('clock', 17)), h('div', {}, h('h3', {}, 'The shift'), h('p', {}, 'Its length, breaks and target')), mark(o.assumedNames)),
        h('div', { class: 'ag-sim-fields' },
          field('Length and breaks', o, 'shift', unit(input('ops', 'lengthHours', { min: '1', max: '12', step: '0.5', 'aria-label': 'Shift length' }, redraw), 'hours')),
          field('Shifts a week', o, 'shiftsPerWeek', unit(input('ops', 'shiftsPerWeek', { min: '1', max: '21', step: '1', 'aria-label': 'Shifts a week' }), 'shifts')),
          field('Target a shift', o, 'target', unit(input('ops', 'target', { min: '1', max: String(o.most), step: '1', placeholder: o.targetAssumed ? `${o.target} (default)` : '', title: `At most ${num(o.most)}: what the slowest station could make with no stop, at its usual scrap`, 'aria-label': 'Target a shift' }), 'units')),
          h('label', { class: 'ag-field' }, h('span', {}, 'The line at the start'),
            h('select', { class: 'ag-input', 'aria-label': 'The line at the start', onchange: set('ops', 'start') }, [['empty', 'Empty (fills up first)'], ['running', 'Running (warmed up)']].map(([v, l]) => h('option', { value: v, selected: draft.ops.start === v }, l))))),
        timeline,
        h('div', { class: 'ag-sim-breaks' },
          draft.ops.breaks.map((x, i) => h('div', { class: 'ag-sim-break' },
            h('span', { class: 'ag-sim-break-icon', 'aria-hidden': 'true' }, icon('hourglass', 13)),
            h('input', { class: 'ag-input', value: x.name, 'aria-label': `Break ${i + 1} name`, oninput: (ev) => { x.name = ev.target.value; redraw(); } }),
            h('label', {}, h('span', {}, 'after'), h('span', { class: 'ag-input-unit' }, h('input', { type: 'number', step: '0.25', value: String(x.afterHours), 'aria-label': `Break ${i + 1} starts after (hours)`, oninput: (ev) => { x.afterHours = ev.target.value; redraw(); } }), h('span', {}, 'h'))),
            h('label', {}, h('span', {}, 'for'), h('span', { class: 'ag-input-unit' }, h('input', { type: 'number', step: '5', value: String(x.minutes), 'aria-label': `Break ${i + 1} minutes`, oninput: (ev) => { x.minutes = ev.target.value; redraw(); } }), h('span', {}, 'min'))),
            h('button', { type: 'button', class: 'ag-icon-btn is-small', 'aria-label': `Remove break ${i + 1}`, title: 'Remove this break', onclick: () => { draft.ops.breaks.splice(i, 1); actions.repaint(); } }, icon('x', 14)))),
          h('button', { type: 'button', class: 'ag-btn is-small is-ghost', onclick: () => { draft.ops.breaks.push({ name: `Break ${draft.ops.breaks.length + 1}`, afterHours: 2, minutes: 15 }); actions.repaint(); } }, icon('plus', 13), 'Add a break')),
        h('footer', {},
          sim.settings.operations && h('button', { type: 'button', class: 'ag-btn is-small is-ghost', disabled: state.busy, onclick: () => reset('ops') }, 'Undo my changes'),
          h('button', { type: 'submit', class: 'ag-btn is-primary is-small', disabled: state.busy }, icon('check', 14), 'Save the shift'))),
      h('form', { class: `ag-sim-settings${e.assumedNames.length ? ' is-assumed' : ''}`, novalidate: true, onsubmit: (ev) => { ev.preventDefault(); save('money'); } },
        h('header', {}, h('span', { class: 'ag-sim-settings-icon', 'aria-hidden': 'true' }, icon('coins', 17)), h('div', {}, h('h3', {}, 'The money'), h('p', {}, 'Margins and costs')), mark(e.assumedNames)),
        h('div', { class: 'ag-sim-fields' },
          h('label', { class: 'ag-field' }, h('span', {}, 'Currency'), h('input', { class: 'ag-input ag-sim-currency', value: draft.money.currency, maxlength: 3, 'aria-label': 'Currency', oninput: set('money', 'currency') })),
          field('Margin a good unit', e, 'marginPerUnit', unit(input('money', 'marginPerUnit', { min: '0', step: '0.01', 'aria-label': 'Margin a good unit' }), `${cur} / unit`)),
          field('Cost of a scrapped unit', e, 'scrapCostPerUnit', unit(input('money', 'scrapCostPerUnit', { min: '0', step: '0.01', 'aria-label': 'Cost of a scrapped unit' }), `${cur} / unit`)),
          field('Running cost an hour', e, 'runningCostPerHour', unit(input('money', 'runningCostPerHour', { min: '0', step: '1', title: 'People, energy and room for every planned hour, whether the line works or stands', 'aria-label': 'Running cost an hour' }), `${cur} / hour`)),
          field('Extra cost of an hour down', e, 'downtimeCostPerHour', unit(input('money', 'downtimeCostPerHour', { min: '0', step: '1', title: 'Only what a stop costs on top of the running cost, such as a repair crew: the running cost already counts that hour', 'aria-label': 'Extra cost of an hour down' }), `${cur} / hour`))),
        h('p', { class: 'ag-ver-hint' }, 'What a machine or an upgrade costs is set with the upgrades. ',
          h('button', { type: 'button', class: 'ag-ver-from', onclick: () => jumpTo('ag-sim-upgrades') }, 'Open the upgrades')),
        h('footer', {},
          sim.settings.economics && h('button', { type: 'button', class: 'ag-btn is-small is-ghost', disabled: state.busy, onclick: () => reset('money') }, 'Undo my changes'),
          h('button', { type: 'submit', class: 'ag-btn is-primary is-small', disabled: state.busy }, icon('check', 14), 'Save the money')))),
    lineForm(state, sim, draft, actions));
}

const SOURCE = {
  you: ['is-you', 'you set this'], document: ['is-doc', 'from the documents'], assumed: ['is-guess', 'assumed'], missing: ['is-missing', 'not known'],
};
/** Where a number came from, with the words it was read from (or why it was guessed) on hover. */
function sourceMark(source, why = null) {
  const [cls, text] = SOURCE[source];
  return h('em', { class: `ag-sim-src ${cls}`, title: why }, text);
}

/** The line's own numbers: every station's times, stops, scrap and power, and the belts, to change. */
function lineForm(state, sim, draft, actions) {
  const typed = draft.line;
  const shown = (row, v) => (v === null || v === undefined ? '' : row.type === 'choice' ? v : String(Math.round(v * (row.scale ?? 1) * 1e4) / 1e4));
  const rows = sim.inputs.flatMap((group) => group.rows);
  const save = () => {
    const line = { ...sim.settings.line };
    Object.entries(typed).forEach(([key, text]) => {
      const row = rows.find((item) => item.key === key);
      if (row) line[key] = row.type === 'choice' ? text : text === '' ? null : Math.round((Number(text) / (row.scale ?? 1)) * 1e6) / 1e6;
    });
    actions.simSettings({ ...sim.settings, line });
  };
  const control = (row) => {
    const now = typed[row.key] ?? shown(row, row.value);
    const label = `${row.group} ${row.label}`;
    if (row.type === 'choice') return h('select', { class: 'ag-input', 'aria-label': label, onchange: (ev) => { typed[row.key] = ev.target.value; } }, row.choices.map(([id, text]) => h('option', { value: id, selected: id === now }, text)));
    const scale = row.scale ?? 1;
    return h('span', { class: 'ag-input-unit' },
      h('input', { type: 'number', value: now, step: row.whole ? '1' : 'any', min: String(row.min * scale), max: row.max === undefined ? null : String(row.max * scale), placeholder: row.optional ? 'not set' : '', 'aria-label': label, oninput: (ev) => { typed[row.key] = ev.target.value; } }),
      row.unit && h('span', {}, row.unit));
  };
  const yours = rows.filter((row) => row.source === 'you').length;
  return h('form', { class: 'ag-sim-settings ag-sim-line', novalidate: true, onsubmit: (ev) => { ev.preventDefault(); save(); } },
    h('header', {},
      h('span', { class: 'ag-sim-settings-icon', 'aria-hidden': 'true' }, icon('factory', 17)),
      h('div', {}, h('h3', {}, 'The line\'s own numbers'), h('p', {}, 'Times, stops, scrap, power and belts. The approved documents stay as they are; these only change what is simulated.')),
      yours > 0 && h('span', { class: 'ag-chip is-soon' }, icon('check', 11), `${yours} set by you`)),
    h('div', { class: 'ag-sim-line-groups' }, sim.inputs.map((group) => h('section', { class: `ag-sim-line-group is-${group.kind}` },
      h('h4', {}, h('b', {}, group.code), group.name),
      h('table', {}, h('tbody', {}, group.rows.map((row) => h('tr', {},
        h('th', { scope: 'row', title: row.hint ?? null }, row.label),
        h('td', {}, control({ ...row, group: group.code })),
        h('td', {}, sourceMark(row.source, row.why),
          row.source === 'you' && h('button', { type: 'button', class: 'ag-icon-btn is-small', disabled: state.busy, title: `Back to ${shown(row, row.was) || 'not set'}${row.unit ? ` ${row.unit}` : ''}`, 'aria-label': `Undo ${group.code} ${row.label}`, onclick: () => { const line = { ...sim.settings.line }; delete line[row.key]; actions.simSettings({ ...sim.settings, line }); } }, icon('rotate-ccw', 12))))))))),
    ),
    h('footer', {},
      yours > 0 && h('button', { type: 'button', class: 'ag-btn is-small is-ghost', disabled: state.busy, onclick: () => actions.simSettings({ ...sim.settings, line: null }) }, 'Undo my changes'),
      h('button', { type: 'submit', class: 'ag-btn is-primary is-small', disabled: state.busy }, icon('check', 14), 'Save the numbers')));
}
