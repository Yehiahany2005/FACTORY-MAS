// Small pieces the Simulation step's tabs share (sim-view.js, lab.js, edit-line.js).
import { h, icon } from '../../common/dom.js';
import { modeOf } from './sim-model.js';
import { recheckText, sourceRows } from './source-model.js';
import { LABELS } from './versions-model.js';

/** Says how a result was run: every result carries it, since the two modes are never compared. */
export function modeChip(mode) {
  const { id, short, hint } = modeOf(mode);
  return h('span', { class: `ag-chip is-mode is-${id}`, title: hint }, icon(id === 'deterministic' ? 'target' : 'activity', 12), short);
}

/** A section's head: its title over one line of what it is for. */
export const sectionHead = (iconName, title, lede, end = null) => h('header', { class: 'ag-sim-shead' },
  h('span', { class: 'ag-sim-shead-icon', 'aria-hidden': 'true' }, icon(iconName, 18)),
  h('div', {}, h('h2', {}, title), lede && h('p', {}, lede)),
  end);

export const table = (heads, rows) => h('table', { class: 'ag-sim-table' },
  h('thead', {}, h('tr', {}, heads.map((x) => h('th', {}, x)))),
  h('tbody', {}, rows.map((r) => h('tr', {}, r.map((x) => h('td', {}, x))))));

/** What a change asks of the line: ready now, updates the scene, needs a build, simulation only. */
export function changeLabel(id, why = null) {
  const { text, icon: name, hint } = LABELS[id] ?? LABELS.no;
  return h('span', { class: `ag-ver-label is-${id}`, title: why ?? hint }, icon(name, 12), text);
}

/** Kept open through repaints: the sources the user is reading. */
const openSources = new Set();

/**
 * "Where does this number come from?" under a result: its line version, configuration, mode, seeds,
 * shift, run, model and commit, and a button that runs it again and compares every number. `result`:
 * what the server knows it by (Simulation.recheck); without it there is only the record.
 */
export function whereFrom(source, { result = null, state = null, sim = null, actions = null, label = 'Where do these numbers come from?' } = {}) {
  if (!source) return null;
  const key = `${result ?? ''}:${source.run}`;
  const checked = recheckText(sim?.checked?.[source.run]);
  return h('details', { class: 'ag-origin', open: openSources.has(key), 'data-source': source.run, ontoggle: (event) => (event.target.open ? openSources.add(key) : openSources.delete(key)) },
    h('summary', {}, icon('info', 13), label, h('code', {}, source.run)),
    h('dl', {}, sourceRows(source).map(([name, text]) => h('div', {}, h('dt', {}, name), h('dd', {}, name === 'Run' || name === 'Kept in' ? h('code', {}, text) : text)))),
    result && h('footer', {},
      h('button', { type: 'button', class: 'ag-btn is-small', disabled: state.busy, title: 'Runs the same model on the same numbers once more and compares every number', onclick: () => actions.simRecheck(result) }, icon('refresh-ccw', 13), 'Run it again and compare'),
      checked && h('span', { class: checked.ok ? 'is-ok' : 'is-bad', role: 'status' }, icon(checked.ok ? 'circle-check' : 'circle-x', 14), checked.text)));
}
