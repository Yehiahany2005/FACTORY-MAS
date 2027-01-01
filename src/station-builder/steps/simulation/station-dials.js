// Station Analysis: the line as dials. Each station is a ring of ticks, and the ring is its whole shift: the
// percentage being read is filled in teal from the top, what is left of the shift is red. A line joins them in the order units go, and the one chosen has
// its details in the strip under it (line-home.js).
//
//   stationDials({ rows, selected, onPick })     rows: workspace-model.js mapRows; `pending` before the first results
//   stateSwitch(root)                            what the dials read out: one state at a time, in all of them
import { h, icon } from '../../common/dom.js';
import { drawing } from './art.js';
import { STATES } from './line-map.js';
import { pct } from './sim-model.js';
import { filledTicks, roleOf } from './workspace-model.js';

const TICKS = 72;
const WORDS = { working: 'working', waiting: 'waiting', blocked: 'blocked', down: 'stopped', idle: 'standing' };
/** The state being read, kept through repaints. */
let reading = 'working';

const ring = () => drawing('0 0 200 200', Array.from({ length: TICKS }, (_, i) => `<line x1="100" y1="5" x2="100" y2="20" transform="rotate(${((i + 0.5) * 360) / TICKS} 100 100)" style="--i:${i}"/>`).join(''), 'sd-ring');

export function stationDials({ rows, selected = null, onPick = () => {} }) {
  const el = h('div', { class: 'sd', role: 'group', 'aria-label': 'The stations of the line, in the order units go', style: { '--n': rows.length } },
    rows.map((row) => {
      const role = row.pending ? { id: 'pending', text: '' } : roleOf(row);
      const said = STATES.filter(([id]) => row[id] >= 0.005).map(([id]) => `${WORDS[id]} ${pct(row[id], 0)}`).join(', ');
      return h('button', {
        type: 'button', class: `sd-st is-${role.id}`, 'aria-pressed': String(row.id === selected), 'data-station': row.id, disabled: Boolean(row.pending),
        'aria-label': row.pending ? `${row.code} ${row.name}` : `${row.code} ${row.name}: ${role.text}. Of the shift: ${said}`, onclick: () => onPick(row.id),
      },
      h('span', { class: 'sd-row' },
        h('i', { class: 'sd-wire' }),
        h('span', { class: 'sd-dial' }, ring(), h('span', { class: 'sd-read' }, !row.pending && [h('b', {}), h('small', {})])),
        h('i', { class: 'sd-wire' })),
      h('span', { class: 'sd-name' }, h('b', {}, row.code), ' ', row.name),
      h('span', { class: 'sd-role' }, role.id === 'neck' && icon('crosshair', 13), role.text),
      !row.pending && h('span', { class: 'sd-pick' }, row.id === selected ? [icon('check', 14), 'Selected'] : 'See its numbers'));
    }));
  el.read = (state) => {
    rows.forEach((row, i) => {
      if (row.pending) return;
      const read = el.children[i].querySelector('.sd-read');
      read.firstChild.textContent = pct(row[state], 0);
      read.lastChild.textContent = WORDS[state];
      const filled = filledTicks(row[state], TICKS);
      el.children[i].querySelectorAll('.sd-ring line').forEach((line, k) => line.setAttribute('class', k < filled ? 'is-full' : 'is-rest'));
    });
  };
  el.read(reading);
  return el;
}

/** Choose a state, and every dial fills to that one's percentage. */
export function stateSwitch(dials) {
  const buttons = STATES.map(([id, name]) => h('button', { type: 'button', title: name, onclick: () => choose(id) }, name.split(/:| for /)[0]));
  const choose = (id) => {
    reading = id;
    buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(STATES[i][0] === id)));
    dials.read(id);
  };
  choose(reading);
  return h('div', { class: 'sd-switch', role: 'group', 'aria-label': 'What the dials show' }, buttons);
}
