// What the pages show of a station: its portrait (drawn once from its real 3D files) and what it did with the
// shift, as one bar. The Line page shows the stations as dials (station-dials.js).
//
//   portrait(line, station, index)                one station's picture
//   stateBar(row)                                 the shift as one bar: working, waiting, blocked, stopped
import { h, icon } from '../../common/dom.js';
import { placePicture } from '../build/step-pictures.js';
import { pct } from './sim-model.js';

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
