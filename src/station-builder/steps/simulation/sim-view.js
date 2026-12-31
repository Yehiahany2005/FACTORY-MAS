// Step 5, Simulation: the workspace where the line is read, changed and compared. This file is its frame:
// the line's name, the four places, and "My configurations" at the foot.
//
//   Line       line-home.js      the line now, station by station, and why it does as it does
//   Improve    improve-view.js   change it yourself (lab.js), ask the Analyst (analyst-view.js), search (optimizer.js)
//   Compare    compare-view.js   configurations side by side, in numbers
//   3D view    theatre-room.js   one shift on the line's own stations, over the whole window
//   Versions (edit-line.js) and Settings (settings-view.js) are beside them, Line Edits (../line-edits/) has its own door.
//
// Every number comes from the server's results; what they mean in words is worked out in workspace-model.js.
// Every result is the average of 30 runs of one shift (sim/KPIS.md).
import { h, icon, notice } from '../../common/dom.js';
import { openLineEdits, syncLineEdits } from '../line-edits/line-room.js';
import { turnOf } from '../line-edits/line-model.js';
import { compareView } from './compare-view.js';
import { configShelf } from './config-shelf.js';
import { editSection } from './edit-line.js';
import { botMark } from './editor-hud.js';
import { improveMark, improveView } from './improve-view.js';
import { resultRows } from './lab-model.js';
import { lineHome } from './line-home.js';
import { lineMap } from './line-map.js';
import { PLACES, TOOLS, goTo, setWay } from './places.js';
import { settingsSection } from './settings-view.js';
import { overviewStale } from './sim-model.js';
import { openTheatre, syncTheatre } from './theatre-room.js';
import { assumedNames, comparedIds } from './workspace-model.js';
import './workspace.css';
import './improve.css';

/** Another page may ask for a place; 'line-edits' ("Revise" on the documents) opens the room. Read once, on arrival. */
const OPEN_TAB = 'twingen.agent.simTab';
const LAST_TAB = 'twingen.agent.simLastTab';
const PANELS = ['line', 'improve', 'compare', 'versions', 'settings'];
/** The page was loaded again (you, or the dev server when a new version's files arrive): stay where you were. */
let reloaded = performance.getEntriesByType('navigation')[0]?.type === 'reload';
function firstPlace(build) {
  const [of, last] = (sessionStorage.getItem(LAST_TAB) ?? '').split(':');
  const place = sessionStorage.getItem(OPEN_TAB) ?? (reloaded && of === build ? last : 'line');
  sessionStorage.removeItem(OPEN_TAB);
  reloaded = false;
  return place;
}

/** Builds whose page has already played its entrance: a repaint doesn't replay it. */
const entered = new Set();

export function renderSim(state, actions) {
  const { build } = state;
  const sim = build?.simulation;
  if (!sim?.ready) {
    return notice({
      iconName: 'chart-network', title: 'Nothing to simulate yet',
      body: sim?.refusal ?? 'Build a line first: the simulation opens once the line is finished and its model is accepted.',
      action: h('a', { class: 'ag-btn is-primary is-small ag-notice-action', href: '#/build' }, 'Go to the build', icon('arrow-right', 14)),
    });
  }
  // The page needs the line's own results: run them once, by itself, when there are none for these settings.
  const key = `${build.id}:${sim.rev}:${sim.version.n}:${build.build?.sim?.finishedAt}`;
  if (overviewStale(sim) && !state.busy && state.simAuto !== key && sim.overview?.status !== 'failed') {
    state.simAuto = key;
    queueMicrotask(() => actions.simExperiment());
  }
  const results = sim.overview?.status === 'done' ? sim.overview.results : null;
  const enter = Boolean(results) && !entered.has(build.id);
  if (results) entered.add(build.id);
  if (state.simTabBuild !== build.id) Object.assign(state, { simTab: firstPlace(build.id), simTabBuild: build.id });

  const edits = (options) => openLineEdits(state, actions, options);
  if (state.simTab === 'line-edits') { state.simTab = 'line'; if (build.versions) queueMicrotask(() => edits()); }
  const place = PANELS.includes(state.simTab) ? state.simTab : 'line';
  state.simTab = place;
  sessionStorage.setItem(LAST_TAB, `${build.id}:${place}`);
  setWay({
    go: (to, options) => go(state, actions, to, options),
    see: (request) => openTheatre(state, actions, request),
    edit: edits,
  });
  // The rooms over the page follow it, after the repaint this is a part of.
  queueMicrotask(() => { syncLineEdits(state, actions); syncTheatre(state, actions); });

  const rows = results ? resultRows(sim, results) : [];
  const body = place === 'settings' ? settingsSection(state, sim, actions)
    : place === 'versions' ? editSection(state, sim, actions)
      : place === 'improve' ? improveView(state, sim, results, actions)
        : !results ? null
          : place === 'compare' ? compareView(state, sim, results, rows, actions)
            : lineHome(state, sim, results, actions);
  return h('section', { class: `ag-sim sw${enter ? ' is-entering' : ''}`, 'data-place': place },
    topLine(state, sim, results, rows, place, actions, edits),
    notices(state, sim, results, actions),
    !results && sim.overview?.status !== 'failed' && ['line', 'compare'].includes(place) && firstRun(sim),
    body && h('div', { class: 'sw-body', id: 'sw-body' }, body),
    results && ['line', 'improve', 'compare'].includes(place) && configShelf(state, sim, results, rows, actions));
}

/** To another place, and to a part of it when one is named. */
function go(state, actions, place, { focus = null, at = null } = {}) {
  if (place === '3d') { openTheatre(state, actions, {}); return; }
  const moved = state.simTab !== place;
  state.simTab = place;
  state.simBenchAt = at;
  actions.repaint();
  const target = at && document.getElementById(at);
  if (target) target.scrollIntoView({ behavior: moved ? 'instant' : 'smooth', block: 'center' });
  else if (moved) window.scrollTo({ top: 0 });
  if (focus) document.querySelector(focus)?.focus({ preventScroll: true });
}

// ---------- the top line ----------

function topLine(state, sim, results, rows, place, actions, edits) {
  const { build } = state;
  const ready = rows.filter((entry) => entry.comparable).length;
  const marks = { improve: improveMark(sim), compare: null };
  const count = comparedIds(state.simPicked, rows).length;
  const door = (id, name, label, extra = null) => h('button', {
    type: 'button', 'aria-current': id === place ? 'page' : null, disabled: !results && ['compare', '3d'].includes(id),
    title: id === 'compare' && ready ? `${count} chosen` : null, onclick: () => goTo(id),
  }, icon(name, 17), h('span', {}, label), extra);
  const { draft } = build.versions ?? {};
  const { turn } = build.versions ? turnOf(build) : {};
  const waiting = { asks: 'has a question', plan: 'has a plan', approve: 'waits for you', made: 'is done' }[turn?.status];
  const guesses = assumedNames(sim).length;
  const belt = () => h('span', { class: 'sw-belt', 'aria-hidden': 'true' }, [0, 1, 2, 3].map((k) => h('i', { style: { '--k': k } })));
  const title = build.title || 'Production line';
  return h('header', { class: 'sw-top' },
    // The line's sign, hung from the emblem as the stations' own signs hang from their poles in 3D.
    h('div', { class: `sw-sign${title.length > 40 ? ' is-long' : ''}` }, h('h1', {}, title)),
    h('div', { class: 'sw-bar' },
      h('div', { class: 'sw-tools' }, h('div', {}, TOOLS.map(([id, name, label]) => h('button', { type: 'button', class: 'sw-tool', 'aria-current': id === place ? 'page' : null, title: id === 'versions' ? `${label}: ${sim.version.name} in use` : guesses ? `${label}: ${guesses} numbers are still guesses` : label, onclick: () => goTo(id) },
        icon(name, 17), h('span', {}, label), (id === 'versions' ? draft : guesses > 0) && h('i', { class: 'sw-mark is-wait' })))), belt()),
      h('nav', { class: 'sw-places', 'aria-label': 'Places of the simulation' },
        PLACES.map(([id, name, label]) => door(id, name, label, marks[id] && h('i', { class: `sw-mark is-${marks[id]}`, title: marks[id] === 'wait' ? 'Something waits for your yes' : 'At work' })))),
      h('div', { class: 'sw-end' }, belt(),
        build.versions && h('button', { type: 'button', class: `sw-editor${waiting ? ' is-waiting' : ''}`, title: 'Line Edits: change the product, the stations or the robots in words and in 3D', onclick: () => edits() }, botMark(20), h('span', {}, waiting ? `Editor Agent ${waiting}` : 'Editor Agent')))));
}

// ---------- what to know before reading on ----------

function notices(state, sim, results, actions) {
  const { overview } = sim;
  const line = (cls, name, text, button = null) => h('p', { class: `sw-note ${cls}`, role: 'status' }, icon(name, 16), h('span', {}, text), button);
  const run = (label) => h('button', { type: 'button', class: 'ag-btn is-small', disabled: state.busy, onclick: () => actions.simExperiment() }, icon('refresh-ccw', 14), label);
  return [
    overview?.status === 'failed' && line('is-bad', 'circle-alert', `The shift didn't run. ${overview.error ?? ''}`, run('Try again')),
    results && sim.effective.operations.problem && line('is-warn', 'triangle-alert', sim.effective.operations.problem, h('button', { type: 'button', class: 'ag-btn is-small', onclick: () => goTo('settings') }, 'Set the target')),
    overview && overview.status === 'done' && overview.rev !== sim.rev && line('', 'info', 'The settings changed since this was run.', run('Run it again')),
  ];
}

/** Before the first results: the line itself, already there, and what is going on. */
function firstRun(sim) {
  const rows = sim.stations.map((station) => ({ id: station.id, code: station.code, name: station.name, pending: true, bottleneck: false, working: 0, waiting: 0, blocked: 0, down: 0, idle: 0, downMinutes: 0 }));
  return h('div', { class: 'sw-first', role: 'status' },
    lineMap({ rows, line: sim.line, onPick: () => {} }),
    h('p', {}, icon('loader-circle', 18), h('span', {}, h('b', {}, 'Running the shift 30 times. '), sim.mode === 'local' ? 'A few seconds.' : 'About ten seconds.')));
}
