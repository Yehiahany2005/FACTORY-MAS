// Line: where the simulation opens. The line's map, the station you point at beside it, four figures,
// and under them why the line does as it does, one chart at a time.
import { h, icon, toast } from '../../common/dom.js';
import { chartsOf } from './why-charts.js';
import { kpiCards } from './kpi-cards.js';
import { catalogueGroups } from './lab-model.js';
import { lineMap, stateLegend } from './line-map.js';
import { goTo, see } from './places.js';
import { baseOf, cash, downtimeRows, num, pct } from './sim-model.js';
import { whereFrom } from './sim-parts.js';
import { assumedNames, mapRows, roleOf, roleSentence } from './workspace-model.js';

/** The station looked at: the one chosen, else the one that holds the line back. */
export function stationAt(state, sim, results) {
  const chosen = sim.stations.find((station) => station.id === state.simStation);
  return (chosen ?? sim.stations.find((station) => station.id === results.bottleneck) ?? sim.stations[0]).id;
}

export function lineHome(state, sim, results, actions) {
  const rows = mapRows(baseOf(results), sim.stations, { bottleneck: results.bottleneck, plannedSeconds: results.shift?.plannedSeconds });
  const selected = stationAt(state, sim, results);
  return [
    h('div', { class: 'lh' },
      h('section', { class: 'lh-line', 'aria-label': 'The line now' },
        lineMap({ rows, line: sim.line, selected, onPick: (id) => { state.simStation = id; actions.repaint(); } }),
        stateLegend()),
      stationPanel(state, sim, results, rows.find((row) => row.id === selected), actions),
      kpiCards(results, sim, (id) => { state.simWhy = id; actions.repaint(); document.getElementById('lh-why')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); })),
    why(state, sim, results, actions),
    more(state, sim, results, actions),
  ];
}

// ---------- the station ----------

function stationPanel(state, sim, results, row, actions) {
  if (!row) return null;
  const stops = downtimeRows(results, sim.stations).filter((item) => item.station === row.id);
  const upgrades = catalogueGroups(sim).find((group) => group.id === row.id)?.items.filter((item) => !item.problem) ?? [];
  const fact = (value, name) => h('div', {}, h('dd', {}, value), h('dt', {}, name));
  return h('aside', { class: `lh-station is-${roleOf(row).id}`, 'aria-label': `${row.code} ${row.name}`, 'data-panel': row.id },
    h('header', {}, h('b', {}, row.code), h('h2', {}, row.name)),
    h('p', { class: 'lh-role' }, roleSentence(row)),
    h('dl', { class: 'lh-facts' },
      fact(num(row.units, 1), 'units'), fact(pct(row.oee, 0), 'OEE'), fact(`${num(row.downMinutes, 0)} min`, 'stopped')),
    h('div', { class: 'lh-why' },
      h('h3', {}, 'Why it stops'),
      stops.length ? h('ul', {}, stops.slice(0, 3).map((stop) => h('li', {}, h('span', {}, stop.cause), h('b', {}, `${num(stop.minutes, stop.minutes < 10 ? 1 : 0)} min`)))) : h('p', {}, 'It didn\'t stop in any run.')),
    upgrades.length > 0 && h('div', { class: 'lh-up' },
      h('h3', {}, 'Upgrades it can take', h('button', { type: 'button', class: 'sw-link', onclick: () => change(state, row.id, 'upgrades') }, upgrades.length > 2 ? `All ${upgrades.length}` : 'Details')),
      h('ul', {}, upgrades.slice(0, 2).map((item) => h('li', {},
        h('span', {}, item.name.replace(new RegExp(`\\s+at ${row.code}\\b`), ''), h('small', { title: item.assumed ? 'A guess until you set the real price' : item.source }, `${cash(item.price, results.economics.currency)}${item.assumed ? ', assumed' : ''}`)),
        h('button', { type: 'button', class: 'ag-btn is-small', disabled: state.busy, title: 'Runs the shift with it and puts the result in My configurations', onclick: () => actions.simWhatIf({ upgrades: [item.id] }) }, 'Try it'))))),
    h('footer', {},
      h('button', { type: 'button', class: 'ag-btn is-primary', onclick: () => change(state, row.id) }, icon('pencil-ruler', 15), 'Change it'),
      h('button', { type: 'button', class: 'ag-btn', title: `The 3D view, at ${row.code}'s longest stop`, onclick: () => see({ a: 'base', b: null, which: 'typical', moment: 'station', station: row.id }) }, icon('boxes', 15), 'Watch in 3D')));
}

/** Improve, on changing this station yourself. */
function change(state, id, part = null) {
  Object.assign(state, { simStation: id, simWay: 'change' });
  goTo('improve', { at: part === 'upgrades' ? 'im-upgrades' : null });
}

// ---------- why ----------

function why(state, sim, results, actions) {
  const charts = chartsOf(results, sim);
  const on = charts.find((chart) => chart.id === state.simWhy) ?? charts[0];
  return h('section', { class: 'lh-because', id: 'lh-why', 'aria-labelledby': 'lh-why-title' },
    h('h2', { id: 'lh-why-title' }, 'Why the line does as it does'),
    h('div', { class: 'wy' },
      h('div', { class: 'wy-tabs', role: 'group', 'aria-label': 'What to explain' }, charts.map((chart) => h('button', { type: 'button', class: `is-${chart.id}`, 'aria-pressed': String(chart === on), onclick: () => { state.simWhy = chart.id; actions.repaint(); } },
        icon(chart.icon, 18), h('span', {}, chart.name), h('b', {}, chart.figure)))),
      h('div', { class: `wy-panel is-${on.id}` },
        h('p', { class: 'lh-lede' }, on.lede),
        on.draw())));
}

// ---------- the rest, folded ----------

async function saveTrial(state, sim, actions) {
  const name = window.prompt('Name this trial', state.build?.title || 'Line');
  if (!name?.trim()) return;
  if (await actions.simTrial({ name })) toast(`Saved the trial "${name.trim()}" in results/trials`, 'ok');
}

function more(state, sim, results, actions) {
  const { overview, trials } = sim;
  const stale = overview.rev !== sim.rev;
  const assumed = assumedNames(sim);
  return h('section', { class: 'lh-more', 'aria-label': 'These results' },
    h('div', { class: 'lh-tools' },
      h('button', { type: 'button', class: 'ag-btn is-small', disabled: state.busy, title: 'Runs the line now, its investments and the line without breakdowns once more', onclick: () => actions.simExperiment() }, icon('refresh-ccw', 14), 'Run again'),
      h('button', { type: 'button', class: 'ag-btn is-small', disabled: state.busy || stale, title: stale ? 'Run the shift on the new settings first' : 'Keeps these results with everything needed to run them again, as a file in results/trials', onclick: () => saveTrial(state, sim, actions) }, icon('folder', 14), 'Save as trial'),
      h('span', {}, `${results.shift.lengthHours} h shift, ${num(results.shift.plannedSeconds / 60)} planned minutes, the average of ${results.runs} runs${overview.ms ? `, done in ${num(overview.ms / 1000, 1)} s` : ''}. ${sim.mode === 'local' ? 'The team\'s model, on this computer.' : 'The crew\'s model, in the sandbox.'}`),
      assumed.length > 0 && h('button', { type: 'button', class: 'sw-link is-warn', title: assumed.join(', '), onclick: () => goTo('settings') }, icon('triangle-alert', 13), `${assumed.length} number${assumed.length === 1 ? ' is a guess' : 's are guesses'}: set your own`)),
    whereFrom(overview.source, { result: 'overview', state, sim, actions }),
    trials?.length > 0 && h('details', { class: 'ag-origin' },
      h('summary', {}, icon('folder', 13), `Saved trials (${trials.length})`),
      h('ul', { class: 'ag-sim-trials' }, [...trials].reverse().map((trial) => h('li', {}, h('div', {}, h('b', {}, trial.name), h('span', {}, trial.outcome)), h('code', {}, trial.file))))));
}
