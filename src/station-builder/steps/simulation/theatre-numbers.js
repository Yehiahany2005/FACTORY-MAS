// The numbers beside the 3D, at this second of the shift: of one configuration, or of two with the difference.
// Each piece is built once and then written into ({ el, update }), so nothing under the pointer is replaced.
import { h, icon } from '../../common/dom.js';
import { collectedAt } from '../../../sim/shiftStates.js';
import { cash, num, pct, signed } from './sim-model.js';
import { clock, shiftTable, stationsAt } from './theatre-model.js';
import { STATE_WORDS, set } from './theatre-view.js';

const NAMES = { good: 'Good units', oee: 'OEE so far', contribution: 'Contribution', downMinutes: 'Minutes stopped', scrap: 'Scrapped' };
const ORDER = Object.keys(NAMES);
const rowsOf = (a, b, currency) => { const rows = shiftTable(a, b, currency); return ORDER.map((key) => rows.find((row) => row.key === key)); };

/** What a station does now, in words; one that packs says how far its next pack is while it waits. */
export function wordsNow(shift, i, t, state) {
  const pack = collectedAt(shift.states, i, t);
  return pack ? `Collecting ${pack.have} of ${pack.of}` : STATE_WORDS[state] ?? '';
}

/** One configuration: the output large, the others under it. */
export function liveFigures(currency) {
  const main = h('strong');
  const pace = h('span', { class: 'tr-pace' });
  const others = ORDER.slice(1).map((key) => ({ key, value: h('dd') }));
  const el = h('div', { class: 'tr-live' },
    h('p', { class: 'tr-good' }, main, h('span', {}, 'good units so far')), pace,
    h('dl', {}, others.map(({ key, value }) => h('div', {}, h('dt', {}, NAMES[key]), value))));
  return {
    el,
    update({ a }) {
      const rows = rowsOf(a.hud, null, currency);
      set(main, rows[0].a);
      set(pace, a.hud.ahead === null ? 'No target set' : Math.abs(a.hud.ahead) < 0.5 ? 'On the pace of the target' : `${num(Math.abs(a.hud.ahead))} ${a.hud.ahead > 0 ? 'ahead of' : 'behind'} the target's pace`);
      pace.dataset.tone = a.hud.ahead === null ? '' : a.hud.ahead > -0.5 ? 'good' : 'bad';
      others.forEach(({ key, value }) => set(value, rows.find((row) => row.key === key).a));
    },
  };
}

/** Two configurations: A, B and the difference at this second. */
export function liveDuel(names, currency) {
  const rows = ORDER.map((key) => ({ key, a: h('td'), b: h('td', { class: 'is-b' }), delta: h('td', { class: 'is-delta' }) }));
  const el = h('table', { class: 'tr-duel' },
    h('thead', {}, h('tr', {}, h('td'), h('th', { scope: 'col', title: names.a }, h('b', { class: 'is-a' }, 'A')), h('th', { scope: 'col', title: names.b }, h('b', { class: 'is-b' }, 'B')), h('th', { scope: 'col' }, 'Difference'))),
    h('tbody', {}, rows.map((row) => h('tr', { class: row.key === 'good' ? 'is-main' : '' }, h('th', { scope: 'row' }, NAMES[row.key]), row.a, row.b, row.delta))));
  return {
    el,
    update({ a, b }) {
      rowsOf(a.hud, b.hud, currency).forEach((row, i) => {
        set(rows[i].a, row.a);
        set(rows[i].b, row.b ?? '–');
        set(rows[i].delta, row.delta === null ? '–' : row.tone === 'same' ? 'same' : row.delta);
        rows[i].delta.dataset.tone = row.tone;
      });
    },
  };
}

/** Every station, one row each: what it does and what it made; of two, both. Select one for its details. */
export function stationRows(stations, { two, neck, onPick }) {
  const mark = (id) => {
    const of = ['a', 'b'].filter((s) => neck[s] === id);
    return of.length > 0 && h('em', { title: 'Holds the line back over the whole shift' }, icon('crosshair', 11), !two || of.length > 1 ? 'slowest' : `slowest in ${of[0].toUpperCase()}`);
  };
  const rows = stations.map((station, i) => {
    const side = () => ({ dot: h('i', { class: 'tr-dot' }), state: h('span', { class: 'tr-state' }), units: h('b', { class: 'tr-units' }) });
    const [a, b] = [side(), two ? side() : null];
    const delta = h('small', { class: 'tr-delta' });
    const el = h('button', { type: 'button', class: `tr-row${two ? ' is-two' : ''}`, onclick: () => onPick(i) },
      h('span', { class: 'tr-code' }, h('span', {}, h('b', {}, station.code ?? station.id), mark(station.id)), h('small', {}, station.name ?? '')),
      two ? [h('span', { class: 'tr-cell' }, a.dot, a.units, a.state), h('span', { class: 'tr-cell is-b' }, b.dot, b.units, b.state), delta] : [h('span', { class: 'tr-cell' }, a.dot, a.state), a.units]);
    return { el, a, b, delta };
  });
  return {
    el: h('div', { class: 'tr-stations' }, rows.map((row) => row.el)),
    update({ t, a, b }, picked) {
      const lists = [a, b].map((side) => side && stationsAt(side.shift.timeline, t));
      rows.forEach((row, i) => {
        row.el.classList.toggle('is-on', picked === i);
        [[row.a, a, lists[0]], [row.b, b, lists[1]]].forEach(([cells, side, list]) => {
          if (!cells || !side) return;
          const state = side.states[i] ?? 'idle';
          const { breakdown, units } = list[i];
          cells.dot.dataset.state = state;
          set(cells.state, two ? STATE_WORDS[state] : breakdown ? `${breakdown.name}, ${num(breakdown.left / 60, 1)} min left` : wordsNow(side.shift, i, t, state));
          set(cells.units, units === null ? '–' : num(units));
        });
        if (two && b) {
          const apart = lists[0][i].units === null || lists[1][i].units === null ? 0 : lists[1][i].units - lists[0][i].units;
          set(row.delta, apart ? signed(apart, 0) : '');
          row.delta.dataset.tone = apart > 0 ? 'better' : 'worse';
        }
      });
    },
  };
}

/** One station: now, and over the whole of this shift; of two, side by side. */
export function stationDetail(at, i, { names, onBack, onLongest, onChange }) {
  const sides = [at.a, at.b].filter(Boolean);
  const station = at.a.shift.timeline.stations[i];
  const now = sides.map(() => h('dd'));
  const final = sides.map((side) => side.shift.timeline.final.stations[station.id]);
  const planned = sides.map((side) => side.shift.timeline.final.shift.plannedSeconds);
  const row = (name, cells) => h('div', {}, h('dt', {}, name), cells);
  const each = (write) => final.map((k, s) => h('dd', {}, write(k, planned[s])));
  const causes = [...new Set(final.flatMap((k) => Object.keys(k.downtime ?? {})))].sort((x, y) => (final[0].downtime?.[y]?.seconds ?? 0) - (final[0].downtime?.[x]?.seconds ?? 0));
  const el = h('section', { class: `tr-station${sides.length > 1 ? ' is-two' : ''}`, 'aria-label': `${station.code} ${station.name ?? ''}` },
    h('header', {}, h('button', { type: 'button', class: 'ag-icon-btn is-small', 'aria-label': 'Back to all stations', title: 'All stations (Esc)', onclick: onBack }, icon('arrow-left', 15)), h('h3', {}, h('b', {}, station.code), ` ${station.name ?? ''}`)),
    h('dl', {},
      sides.length > 1 && h('div', { class: 'is-head' }, h('dt'), h('dd', { title: names.a }, h('b', { class: 'is-a' }, 'A')), h('dd', { title: names.b }, h('b', { class: 'is-b' }, 'B'))),
      row('Now', now),
      h('div', { class: 'is-group' }, h('dt', {}, 'This whole shift')),
      row('Units', each((k) => num(k.units))), row('OEE', each((k) => pct(k.oee, 0))),
      row('Waited for units', each((k, whole) => pct(k.starved / whole, 0))), row('Blocked', each((k, whole) => pct(k.blocked / whole, 0))),
      row('Stopped', each((k) => `${num(k.down / 60, 1)} min, ${num(k.stops)}×`)),
      causes.map((cause) => h('div', { class: 'is-cause' }, h('dt', {}, cause), final.map((k) => h('dd', {}, k.downtime?.[cause] ? `${num(k.downtime[cause].seconds / 60, 1)} min` : '–'))))),
    h('footer', {},
      h('button', { type: 'button', class: 'ag-btn is-primary', onclick: () => onChange(i) }, icon('pencil-ruler', 15), 'Change it'),
      h('button', { type: 'button', class: 'ag-btn', onclick: () => onLongest(station.id) }, icon('skip-forward', 15), 'Its longest stop')));
  return {
    el,
    update(next) {
      [next.a, next.b].filter(Boolean).forEach((side, s) => {
        const state = side.states[i] ?? 'idle';
        const { breakdown } = stationsAt(side.shift.timeline, next.t)[i];
        if (now[s]) { now[s].dataset.state = state; set(now[s], breakdown ? `${breakdown.name}, ${num(breakdown.left / 60, 1)} min left` : wordsNow(side.shift, i, next.t, state)); }
      });
    },
  };
}

/** How the shift ends, and since when the two differ. */
export function shiftEnd({ a, b }, parts, currency) {
  const end = (shift) => shift.timeline.final;
  const { start } = a.timeline;
  if (!b) {
    const { good, target } = end(a).output;
    return h('p', { class: 'tr-end' }, 'This shift ends with ', h('b', {}, `${num(good)} good units`), target ? `, ${good >= target ? 'above' : 'below'} its target of ${num(target)}.` : '.');
  }
  const [ga, gb] = [end(a).output.good, end(b).output.good];
  const money = end(b).money.contribution - end(a).money.contribution;
  return h('p', { class: 'tr-end' }, 'This shift ends with ', h('b', {}, num(ga)), ' and ', h('b', {}, num(gb)), ` good units${Math.abs(money) >= 0.5 ? `, ${money > 0 ? '+' : '−'}${cash(Math.abs(money), currency)} for B` : ''}. `,
    parts === null ? 'They never differ.' : `They differ from ${clock(parts, start).slice(0, 5)} on.`);
}
