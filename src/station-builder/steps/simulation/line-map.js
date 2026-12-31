// The line as one picture: its stations on the belt in the order units go, each with its own portrait
// (drawn once from its real 3D files) and what it did with the shift. The one that holds the line
// back stands in the light.
//
//   lineMap({ rows, line, selected, onPick })     rows: workspace-model.js mapRows
//   portrait(line, station, index)                one station's picture
//   stateBar(row)                                 the shift as one bar: working, waiting, blocked, stopped
import { h, icon } from '../../common/dom.js';
import { placePicture } from '../build/step-pictures.js';
import { num, pct } from './sim-model.js';
import { roleOf } from './workspace-model.js';

export const STATES = [
  ['working', 'Working'], ['waiting', 'Waiting for a unit'], ['blocked', 'Blocked: no room after it'], ['down', 'Stopped'], ['idle', 'Standing'],
];

/** Portraits already drawn, so that a repaint shows them at once. */
const drawn = new Map();

/** A station's own picture, drawn from its 3D files. */
export function portrait(line, row, index) {
  const place = /^st\d+$/i.test(row.code) ? row.code.toLowerCase() : `st${index + 1}`;
  const address = `/src/station/generated/${line}`;
  const key = `${address}/${place}`;
  const box = h('span', { class: 'lm-pic', 'aria-hidden': 'true' });
  const put = (src, fresh) => box.replaceChildren(h('img', { src, alt: '', decoding: 'async', draggable: 'false', class: fresh ? 'is-fresh' : '' }));
  if (drawn.has(key)) put(drawn.get(key), false);
  else {
    box.append(h('span', { class: 'lm-wait' }, icon('factory', 30)));
    placePicture(address, place).then((src) => { if (src) { drawn.set(key, src); put(src, true); } });
  }
  return box;
}

export function stateBar(row) {
  const said = STATES.filter(([id]) => row[id] >= 0.005).map(([id, name]) => `${name.split(':')[0]} ${pct(row[id], 0)}`).join(', ');
  return h('span', { class: 'lm-bar', role: 'img', 'aria-label': said, title: said },
    STATES.map(([id]) => row[id] >= 0.005 && h('i', { class: `is-${id}`, style: { flexGrow: row[id] } })));
}

export const stateLegend = () => h('ul', { class: 'lm-legend' }, STATES.map(([id, name]) => h('li', {}, h('i', { class: `is-${id}` }), name)));

export function lineMap({ rows, line, selected = null, onPick, small = false, marks = {} }) {
  const many = rows.length > 5; // narrow columns: shorter words, one under the other
  return h('div', { class: `lm${small ? ' is-small' : ''}${many ? ' is-many' : ''}`, style: { '--n': rows.length } },
    h('div', { class: 'lm-floor', role: 'group', 'aria-label': 'The stations of the line, in the order units go' },
      rows.map((row, i) => {
        const role = row.pending ? { id: 'pending', text: '' } : roleOf(row);
        const on = row.id === selected;
        return h('button', {
          type: 'button', class: `lm-st is-${role.id}${on ? ' is-on' : ''}`, 'aria-pressed': String(on), 'data-station': row.id,
          'aria-label': row.pending ? `${row.code} ${row.name}` : `${row.code} ${row.name}: ${role.text}, working ${pct(row.working, 0)} of the shift`, disabled: Boolean(row.pending), onclick: () => onPick(row.id),
        },
        h('span', { class: 'lm-role' }, role.id === 'neck' && icon('crosshair', 13), many && role.id === 'neck' ? 'Slowest' : role.text),
        portrait(line, row, i),
        h('span', { class: 'lm-belt', 'aria-hidden': 'true' }, [0, 1, 2].map((k) => h('i', { style: { '--k': k } }))),
        h('span', { class: 'lm-name' }, h('b', {}, row.code), h('span', {}, row.name), marks[row.id] && h('em', {}, marks[row.id])),
        stateBar(row),
        !small && !row.pending && h('span', { class: 'lm-num' }, h('b', {}, pct(row.working, 0)), ' working', row.downMinutes >= 0.5 && h('span', {}, `${num(row.downMinutes)} min stopped`)));
      })));
}
