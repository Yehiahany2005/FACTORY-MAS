// The line in four figures, each with its own small picture of where the number comes from: the 30 runs
// against the target, the three shares of the OEE, the week in shifts, the causes of the stops.
// Every card opens its chart under "Why the line does as it does" (line-home.js).
import { h, icon } from '../../common/dom.js';
import { drawing } from './art.js';
import { baseOf, cash, downtimeRows, num, pct, shiftStrip } from './sim-model.js';

export function kpiCards(results, sim, onOpen) {
  const k = baseOf(results).kpis;
  const { currency } = results.economics;
  const target = results.target?.perShift ?? null;
  const strip = shiftStrip(results);
  const range = (stats, write) => h('small', { class: 'kc-range', title: 'The real average is very likely in this range' }, `${write(stats.low)} to ${write(stats.high)}, 95 % range`);
  const short = target !== null && k.output.mean < target;
  const card = (id, iconName, name, value, picture, ...notes) => h('button', { type: 'button', class: `kc is-${id}`, onclick: () => onOpen(id) },
    h('span', { class: 'kc-name' }, icon(iconName, 16), name, h('em', {}, 'See why', icon('arrow-right', 13))),
    h('span', { class: 'kc-main' }, h('strong', {}, value), notes),
    picture);
  return h('div', { class: 'kcs', role: 'group', 'aria-label': 'The line in four figures' },
    card('lost', 'package', 'Good units a shift', num(k.output.mean, 1), runs(strip),
      h('small', { class: `kc-note${short ? ' is-bad' : ''}` }, short && icon('triangle-alert', 13), target === null ? 'No target set' : `${strip?.hits ?? 0} of ${strip?.points.length ?? 30} runs reach ${num(target)}`), range(k.output, (v) => num(v, 1))),
    card('oee', 'gauge', 'OEE at the bottleneck', pct(k.oee.mean), rings(k), range(k.oee, (v) => pct(v))),
    card('money', 'coins', 'Contribution a shift', cash(k.contribution.mean, currency), week(results.shiftsPerWeek),
      h('small', { class: 'kc-note' }, `${cash(results.week?.contribution?.mean, currency)} a week`), range(k.contribution, (v) => cash(v, currency))),
    card('stops', 'wrench', 'Lost to breakdowns', cash(results.breakdownCost?.moneyPerShift, currency), causes(results, sim.stations),
      h('small', { class: 'kc-note' }, `${cash(results.breakdownCost?.moneyPerWeek, currency)} a week`)));
}

/** The 30 runs, lowest first, against the target. */
function runs(strip) {
  if (!strip) return null;
  const span = strip.max - strip.min || 1;
  const at = (value) => `${((value - strip.min) / span) * 100}%`;
  return h('span', { class: 'kc-runs', 'aria-hidden': 'true' },
    strip.target !== null && h('u', { style: { bottom: at(strip.target) } }),
    [...strip.points].sort((a, b) => a.output - b.output).map((point, i) => h('i', { class: point.hit ? '' : 'is-miss', style: { height: at(point.output), '--i': i } })));
}

/** Three shares as three rings; multiplied they are the OEE. */
function rings(k) {
  const list = [['Runs', k.availability.mean, 41], ['Speed', k.performance.mean, 30], ['Good', k.quality.mean, 19]];
  return h('span', { class: 'kc-rings' },
    drawing('0 0 96 96', list.map(([, share, r], i) => {
      const round = 2 * Math.PI * r;
      return `<circle class="r-back" cx="48" cy="48" r="${r}"/><circle class="r-on is-${i}" cx="48" cy="48" r="${r}" transform="rotate(-90 48 48)" stroke-dasharray="${Math.max(0, Math.min(1, share)) * round} ${round}" style="--round:${round}"/>`;
    }).join('')),
    h('span', { class: 'kc-key' }, list.map(([name, share], i) => h('span', {}, h('i', { class: `is-${i}` }), name, h('b', {}, pct(share, 0))))));
}

/** One coin for each shift of the week, in piles. */
function week(shifts) {
  const count = Math.max(1, Math.round(shifts || 1));
  const high = Math.max(2, Math.ceil(count / 3));
  const piles = Math.ceil(count / high);
  const step = Math.min(9, 54 / high);
  const width = piles * 26 + 4;
  const coins = Array.from({ length: count }, (_, i) => {
    const [x, y] = [16 + Math.floor(i / high) * 26, 66 - (i % high) * step];
    return `<g class="k-coin" style="--i:${i}"><path d="M${x - 11} ${y}v${step - 2}c0 2.600 5 4.500 11 4.500s11-1.900 11-4.500v-${step - 2}"/><ellipse cx="${x}" cy="${y}" rx="11" ry="4.500"/></g>`;
  });
  return h('span', { class: 'kc-week' }, drawing(`0 0 ${width} 80`, coins.join('')), h('small', {}, `${count} shift${count === 1 ? '' : 's'} a week`));
}

/** The stopped minutes, split by cause. */
function causes(results, stations) {
  const rows = downtimeRows(results, stations).filter((row) => row.minutes > 0);
  if (!rows.length) return h('span', { class: 'kc-causes' }, h('small', {}, 'Nothing broke down.'));
  const shown = rows.length > 3 ? [...rows.slice(0, 2), { cause: `${rows.length - 2} more`, code: '', minutes: rows.slice(2).reduce((sum, row) => sum + row.minutes, 0) }] : rows;
  return h('span', { class: 'kc-causes' },
    h('span', { class: 'kc-split', 'aria-hidden': 'true' }, shown.map((row, i) => h('i', { class: `is-${i}`, style: { flexGrow: row.minutes } }))),
    shown.map((row, i) => h('span', {}, h('i', { class: `is-${i}` }), h('span', {}, `${row.code} ${row.cause}`.trim()), h('b', {}, `${num(row.minutes, row.minutes < 10 ? 1 : 0)} min`))));
}
