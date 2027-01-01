// Station by station, for two configurations: the line drawn once with both shifts under each station and
// the way the bottleneck took, then what changed at the station that is picked.
import { h, icon } from '../../common/dom.js';
import { Q, asTable, letter, part } from './compare-parts.js';
import { portrait, stateBar, stateLegend } from './line-map.js';
import { see } from './places.js';
import { pct } from './sim-model.js';
import { STATION_COLUMNS, mapRows, roleOf, stationRowsOf } from './workspace-model.js';

const SHARES = ['oee', 'working', 'waiting', 'blocked'];
const NAMES = { units: 'Units made', oee: 'OEE', working: 'Working', waiting: 'Waiting for a unit', blocked: 'Blocked, no room after it', downMinutes: 'Minutes stopped', stops: 'Stops' };

export function stationsSection(context) {
  const { state, sim, configs: [a, b], plannedSeconds } = context;
  const rows = stationRowsOf(a, b, sim.stations, context);
  const maps = [a, b].map((config) => mapRows(config.scenario, sim.stations, { bottleneck: config.bottleneck, plannedSeconds }));
  const [table, choice] = asTable(context, 'stations');
  const weight = (row) => Math.max(...row.cells.filter((cell) => ['working', 'waiting', 'blocked'].includes(cell.key)).map((cell) => cell.weight));
  const most = rows.reduce((x, y) => (weight(y) > weight(x) ? y : x), rows[0]);
  const at = rows.find((row) => row.id === state.cmpStation) ?? most;
  return part('cv-stations', 'Station by station', table ? 'Every station\'s own numbers in both.' : 'Each station\'s shift in both. Pick one to see what changed there.', choice,
    table ? h('div', { class: 'cv-panel cv-scroll' }, stationsTable(a, b, rows, maps)) : h('div', { class: 'cv-panel ct' },
      line(context, rows, maps, at), stateLegend(), detail(a, b, at, maps)));
}

function line({ state, sim, actions }, rows, maps, at) {
  const n = rows.length;
  const [from, to] = ['neckA', 'neckB'].map((key) => rows.findIndex((row) => row[key]));
  const moved = from >= 0 && to >= 0 && from !== to;
  const middle = (i) => `${((i + 0.5) / n) * 100}%`;
  return h('div', { class: 'ct-scroll' }, h('div', { class: `ct-line${n > 5 ? ' is-many' : ''}`, style: { '--n': n } },
    h('div', { class: 'ct-rail', 'aria-hidden': 'true' },
      moved && h('i', { class: `ct-path${to < from ? ' is-back' : ''}`, style: { left: middle(Math.min(from, to)), width: `${(Math.abs(to - from) / n) * 100}%` } }),
      rows.map((row, i) => h('i', { class: `ct-node${row.neckA ? ' is-a' : ''}${row.neckB ? ' is-b' : ''}`, style: { left: middle(i) } })),
      moved && h('em', { style: { left: `${((from + to + 1) / 2 / n) * 100}%` } }, 'the bottleneck moves')),
    rows.map((row, i) => {
      const units = row.cells.find((cell) => cell.key === 'units');
      const neck = row.neckA && row.neckB ? 'Slowest in both' : row.neckA ? 'Slowest in A' : row.neckB ? 'Slowest in B' : '';
      return h('button', {
        type: 'button', class: `ct-st${row === at ? ' is-on' : ''}`, 'aria-pressed': String(row === at), onclick: () => { state.cmpStation = row.id; actions.repaint(); },
      },
      h('span', { class: `ct-neck${row.neckB ? ' is-b' : ''}` }, neck && [icon('crosshair', 12), neck]),
      portrait(sim.line, row, i),
      h('span', { class: 'ct-name' }, h('b', {}, row.code), ' ', row.name),
      h('span', { class: `ct-gain${units.text ? '' : ' is-same'}` }, h('b', {}, units.text || 'No change'), units.text && ' units'),
      maps.map((map, k) => { const one = map.find((item) => item.id === row.id); return h('span', { class: 'ct-shift' }, h('i', { class: `cv-letter is-${Q[k]}` }, letter(k)), stateBar(one), h('small', { title: 'Working' }, pct(one.working, 0))); }));
    })));
}

/** One station's figures, each as the way from A to B. */
function detail(a, b, row, maps) {
  const [from, to] = maps.map((map) => map.find((one) => one.id === row.id));
  const roles = [from, to].map((one) => roleOf(one).text.toLowerCase());
  return h('div', { class: 'ct-detail', 'aria-live': 'polite' },
    h('header', {}, h('div', {}, h('h4', {}, `${row.code} ${row.name}`), h('p', {}, roles[0] === roles[1] ? `In both: ${roles[0]}.` : ['In A: ', h('span', {}, roles[0]), '. In B: ', h('span', { class: 'is-b' }, roles[1]), '.'])),
      h('button', { type: 'button', class: 'ag-btn is-small', onclick: () => see({ a: a.id, b: b.id, which: 'typical', moment: 'station', station: row.id }) }, icon('boxes', 14), `See ${row.code} in 3D`)),
    h('ul', {}, row.cells.map((cell) => {
      const values = [from[cell.key], to[cell.key]].map((value) => value ?? 0);
      const top = SHARES.includes(cell.key) ? 1 : Math.max(...values, 1e-9) * 1.12;
      const [x, y] = values.map((value) => Math.min(100, Math.max(0, (value / top) * 100)));
      return h('li', { class: cell.most ? 'is-most' : cell.text ? '' : 'is-same' },
        h('span', {}, NAMES[cell.key]),
        h('span', { class: 'ct-way', 'aria-hidden': 'true' }, h('i', { class: 'is-way', style: { left: `${Math.min(x, y)}%`, width: `${Math.abs(y - x)}%` } }), h('i', { class: 'is-a', style: { left: `${x}%` } }), h('i', { class: 'is-b', style: { left: `${y}%` } })),
        h('span', { class: 'ct-from' }, h('span', {}, cell.a), icon('arrow-right', 12), h('b', {}, cell.b)),
        h('em', {}, cell.text ? `${cell.text}${SHARES.includes(cell.key) ? ' points' : ''}` : 'the same'));
    })));
}

function stationsTable(a, b, rows, maps) {
  const neck = h('em', {}, icon('crosshair', 12), 'holds the line back');
  return h('table', { class: 'cv-stations' },
    h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Station'), h('td', {}), h('th', { scope: 'col', class: 'is-bar' }, 'Its shift'), STATION_COLUMNS.map((column) => h('th', { scope: 'col' }, column.name)), h('td', {}))),
    rows.map((row) => {
      const one = (i) => h('tr', { class: `is-${Q[i]}` },
        i === 0 && h('th', { scope: 'rowgroup', rowspan: '2' }, h('b', {}, row.code), h('span', {}, row.name)),
        h('td', { class: 'cv-side' }, letter(i)),
        h('td', { class: 'is-bar' }, stateBar(maps[i].find((item) => item.id === row.id)), (i ? row.neckB : row.neckA) && neck.cloneNode(true)),
        row.cells.map((cell) => h('td', { class: i && cell.most ? 'is-most' : '' }, i ? [cell.b, cell.text && h('small', {}, cell.text)] : cell.a)),
        i === 0 && h('td', { rowspan: '2' }, h('button', { type: 'button', class: 'wc-see', title: `See ${row.code} in 3D`, 'aria-label': `See ${row.code} ${row.name} in 3D`, onclick: () => see({ a: a.id, b: b.id, which: 'typical', moment: 'station', station: row.id }) }, icon('boxes', 14))));
      return h('tbody', {}, one(0), one(1));
    }));
}
