// Small pieces the Simulation step's tabs share (sim-view.js, lab.js, edit-line.js).
import { h, icon } from '../../common/dom.js';
import { modeOf } from './sim-model.js';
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
