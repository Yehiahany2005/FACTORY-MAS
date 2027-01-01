// Line: where the simulation opens. The line itself in 3D with its four figures over it (line-stage.js), then
// Station Analysis (a dial for each station, station-dials.js, and the chosen one's details) and Line Analysis
// (the charts of the whole line, why-charts.js).
import { askName } from '../../common/ask.js';
import { h, icon, toast } from '../../common/dom.js';
import { chartsOf } from './why-charts.js';
import { kpiCards } from './kpi-cards.js';
import { catalogueGroups } from './lab-model.js';
import { lineStage } from './line-stage.js';
import { goTo, see } from './places.js';
import { baseOf, cash, downtimeRows, num, pct } from './sim-model.js';
import { stateSwitch, stationDials } from './station-dials.js';
import { assumedNames, mapRows, roleSentence } from './workspace-model.js';

/** The station looked at: the one chosen, else the one that holds the line back. */
export function stationAt(state, sim, results) {
  const chosen = sim.stations.find((station) => station.id === state.simStation);
  return (chosen ?? sim.stations.find((station) => station.id === results.bottleneck) ?? sim.stations[0]).id;
}

export function lineHome(state, sim, results, actions) {
  const rows = mapRows(baseOf(results), sim.stations, { bottleneck: results.bottleneck, plannedSeconds: results.shift?.plannedSeconds });
  const selected = stationAt(state, sim, results);
  const pick = (id) => { state.simStation = id; actions.repaint(); };
  const analysis = lineAnalysis(state, sim, results);
  const figures = kpiCards(results, sim, (id) => { setOpen(analysis.el, true); analysis.show(id); analysis.el.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start' }); });
  return [
    lineStage(state, sim, results, { selected, onPick: pick, figures }),
    stationAnalysis(state, sim, results, { rows, selected, pick }, actions),
    analysis.el,
    more(state, sim, results, actions),
  ];
}

/** The sections that are closed, by id: they stay so through a repaint. */
const closed = new Set();

/** Opens or closes a section. What it shows comes in with a short move only when it was opened by hand. */
function setOpen(el, open) {
  if (open === !closed.has(el.id)) return;
  if (open) closed.delete(el.id); else closed.add(el.id);
  el.classList.toggle('is-closed', !open);
  el.classList.toggle('is-opened', open);
  const button = el.querySelector('.sx-fold');
  button.setAttribute('aria-expanded', String(open));
  el.querySelector('.sx-state').firstChild.textContent = open ? 'Close' : 'Open';
}

/** One of the page's two sections. A click anywhere on its head, but on its switch, opens and closes it. */
function section({ id, cls, iconName, title, text, end }, ...body) {
  const open = !closed.has(id);
  const el = h('section', { class: `sx ${cls}${open ? '' : ' is-closed'}`, id, 'aria-labelledby': `${id}-title` },
    h('header', { class: 'sx-head' },
      h('span', { class: 'sx-icon', 'aria-hidden': 'true' }, icon(iconName, 22)),
      h('div', { class: 'sx-name' },
        h('h2', { id: `${id}-title` }, h('button', { type: 'button', class: 'sx-fold', 'aria-expanded': String(open), 'aria-controls': `${id}-body`, onclick: () => setOpen(el, closed.has(id)) }, title)),
        h('p', {}, text)),
      end,
      h('span', { class: 'sx-state', 'aria-hidden': 'true' }, h('span', {}, open ? 'Close' : 'Open'), icon('chevron-down', 17))),
    h('div', { class: 'sx-body', id: `${id}-body` }, body));
  return el;
}

// ---------- Station Analysis ----------

/** The station whose details were last painted: another one's come in with a short move. */
let shown = null;

function stationAnalysis(state, sim, results, { rows, selected, pick }, actions) {
  const dials = stationDials({ rows, selected, onPick: pick });
  const at = rows.findIndex((row) => row.id === selected);
  const fresh = shown !== null && shown !== selected;
  shown = selected;
  return section({ id: 'lh-stations', cls: 'sa', iconName: 'gauge', title: 'Station Analysis', text: 'One station at a time. Click a station to see its numbers.', end: stateSwitch(dials) },
    dials,
    at >= 0 && stationDetails(state, sim, results, rows[at], fresh, actions));
}

/** The chosen station in one strip: what it is, its figures, why it stops and what it could get. */
function stationDetails(state, sim, results, row, fresh, actions) {
  const stops = downtimeRows(results, sim.stations).filter((item) => item.station === row.id);
  const most = Math.max(...stops.map((stop) => stop.minutes), 0.1);
  const upgrades = catalogueGroups(sim).find((group) => group.id === row.id)?.items.filter((item) => !item.problem) ?? [];
  const fact = (value, name) => h('div', {}, h('dd', {}, value), h('dt', {}, name));
  return h('div', { class: `sa-card${fresh ? ' is-fresh' : ''}`, role: 'group', 'aria-label': `${row.code} ${row.name}`, 'data-panel': row.id },
    h('div', { class: 'sa-who' },
      h('h3', {}, h('b', {}, row.code), ' ', row.name),
      h('p', {}, roleSentence(row)),
      h('footer', {},
        h('button', { type: 'button', class: 'ag-btn is-primary', onclick: () => change(state, row.id) }, icon('pencil-ruler', 15), 'Change it'),
        h('button', { type: 'button', class: 'ag-btn', title: `The 3D view, at ${row.code}'s longest stop`, onclick: () => see({ a: 'base', b: null, which: 'typical', moment: 'station', station: row.id }) }, icon('boxes', 15), 'Watch in 3D'))),
    h('dl', { class: 'sa-facts' },
      fact(num(row.units, 1), 'units a shift'), fact(pct(row.oee, 0), 'OEE'), fact(`${num(row.downMinutes, 0)} min`, 'stopped')),
    h('div', { class: 'sa-why' },
      h('h4', {}, 'Why it stops'),
      stops.length ? h('ul', {}, stops.slice(0, 3).map((stop) => h('li', {}, h('span', {}, stop.cause), h('b', {}, `${num(stop.minutes, stop.minutes < 10 ? 1 : 0)} min`), h('i', { style: { width: `${(stop.minutes / most) * 100}%` } })))) : h('p', {}, 'It didn\'t stop in any run.')),
    upgrades.length > 0 && h('div', { class: 'sa-up' },
      h('h4', {}, 'Upgrades it can take', h('button', { type: 'button', class: 'sw-link', onclick: () => change(state, row.id, 'upgrades') }, upgrades.length > 2 ? `All ${upgrades.length}` : 'Details')),
      h('ul', {}, upgrades.slice(0, 2).map((item) => h('li', {},
        h('span', {}, item.name.replace(new RegExp(`\\s+at ${row.code}\\b`), ''), h('small', { title: item.assumed ? 'A guess until you set the real price' : item.source }, `${cash(item.price, results.economics.currency)}${item.assumed ? ', assumed' : ''}`)),
        h('button', { type: 'button', class: 'ag-btn is-small', disabled: state.busy, title: 'Runs the shift with it and puts the result in My configurations', onclick: () => actions.simWhatIf({ upgrades: [item.id] }) }, 'Try it'))))));
}

/** Improve, on changing this station yourself. */
function change(state, id, part = null) {
  Object.assign(state, { simStation: id, simWay: 'change' });
  goTo('improve', { at: part === 'upgrades' ? 'im-fields' : null });
}

// ---------- Line Analysis ----------

/** One chart at a time. Another one opens in its place, without painting the page again: the page stays where it is. */
function lineAnalysis(state, sim, results) {
  const charts = chartsOf(results, sim);
  const panel = h('div', { class: 'bn-panel' });
  const pick = h('div', { class: 'bn-pick', role: 'group', 'aria-label': 'What to look at', style: { '--n': charts.length } },
    h('i', { 'aria-hidden': 'true' }), charts.map((chart) => h('button', { type: 'button', onclick: () => show(chart.id) }, chart.name)));
  const show = (id) => {
    const at = Math.max(0, charts.findIndex((chart) => chart.id === id));
    const on = charts[at];
    const y = window.scrollY;
    state.simWhy = on.id;
    // Where the light stands: in one row, and in rows of three on a phone.
    for (const [name, value] of [['--i', at], ['--col', at % 3], ['--row', Math.floor(at / 3)]]) pick.style.setProperty(name, String(value));
    pick.querySelectorAll('button').forEach((button, i) => button.setAttribute('aria-pressed', String(i === at)));
    panel.style.minHeight = '';
    panel.replaceChildren(h('header', {}, on.figure && h('b', {}, on.figure), h('p', {}, on.lede)), on.draw());
    // A shorter chart at the page's end would pull the page down: the panel keeps that much room.
    const lost = panel.isConnected ? y - window.scrollY : 0;
    if (lost > 0) {
      panel.style.minHeight = `${panel.offsetHeight + lost}px`;
      window.scrollTo({ top: y, behavior: 'instant' });
    }
  };
  show(state.simWhy);
  const el = section({ id: 'lh-why', cls: 'bn', iconName: 'chart-network', title: 'Line Analysis', text: 'All stations together: what the whole line makes, loses and earns.', end: pick }, panel);
  return { el, show };
}

// ---------- the rest, folded ----------

async function saveTrial(state, sim, actions) {
  const name = await askName({ title: 'Name this trial', text: 'Kept as a file in results/trials, with everything needed to run it again.', value: state.build?.title || 'Line' });
  if (!name) return;
  if (await actions.simTrial({ name })) toast(`Saved the trial "${name}" in results/trials`, 'ok');
}

function more(state, sim, results, actions) {
  const { overview, trials } = sim;
  const stale = overview.rev !== sim.rev;
  const assumed = assumedNames(sim);
  return h('section', { class: 'lh-more', 'aria-label': 'These results' },
    h('div', { class: 'lh-tools' },
      h('button', { type: 'button', class: 'ag-btn is-small', disabled: state.busy, title: 'Runs the line now, its investments and the line without breakdowns once more', onclick: () => actions.simExperiment() }, icon('refresh-ccw', 14), 'Run again'),
      h('button', { type: 'button', class: 'ag-btn is-small', disabled: state.busy || stale, title: stale ? 'Run the shift on the new settings first' : 'Keeps these results with everything needed to run them again, as a file in results/trials', onclick: () => saveTrial(state, sim, actions) }, icon('folder', 14), 'Save as trial'),
      assumed.length > 0 && h('button', { type: 'button', class: 'sw-link is-warn', title: assumed.join(', '), onclick: () => goTo('settings') }, icon('triangle-alert', 13), `${assumed.length} number${assumed.length === 1 ? ' is a guess' : 's are guesses'}: set your own`)),
    trials?.length > 0 && h('details', { class: 'ag-origin' },
      h('summary', {}, icon('folder', 13), `Saved trials (${trials.length})`),
      h('ul', { class: 'ag-sim-trials' }, [...trials].reverse().map((trial) => h('li', {}, h('div', {}, h('b', {}, trial.name), h('span', {}, trial.outcome)), h('code', {}, trial.file))))));
}
