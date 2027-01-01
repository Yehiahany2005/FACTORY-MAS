// The good units of two configurations through one shift, against the target: where they part, and the
// gap at the minute under the pointer. The same shift for both (one seed), minute by minute.
import { h, icon } from '../../common/dom.js';
import { firstSplit } from '../../../sim/shiftStates.js';
import { num, pct, signed } from './sim-model.js';
import { shiftOf } from './shift-data.js';
import { clock } from './theatre-model.js';

const SVG = 'http://www.w3.org/2000/svg';
const [W, H] = [1000, 260];
const svg = (tag, attrs) => { const el = document.createElementNS(SVG, tag); Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v)); return el; };

/** Kept while the same two are looked at: a repaint of the page moves the drawing, it doesn't load it again. */
let kept = null;

export function outputChart({ run, a, b, seed, stations }) {
  const key = [run, a.id, b.id, seed].join('|');
  if (kept?.key === key) return kept.el;
  const el = h('div', { class: 'oc is-waiting', role: 'status' }, icon('loader-circle', 18), 'Playing the shift of both');
  kept = { key, el };
  const load = () => Promise.all([shiftOf(run, a.id, seed, stations), shiftOf(run, b.id, seed, stations)])
    .then(([sa, sb]) => { el.className = 'oc'; el.removeAttribute('role'); el.replaceChildren(...draw(sa, sb, a, b)); })
    .catch((error) => {
      el.className = 'oc is-waiting';
      el.replaceChildren(icon('circle-alert', 18), `The shift didn't load: ${error.message}`, h('button', { type: 'button', class: 'ag-btn is-small', onclick: () => { el.replaceChildren(icon('loader-circle', 18), 'Playing the shift of both'); load(); } }, 'Try again'));
    });
  load();
  return el;
}

function draw(sa, sb, a, b) {
  const [ta, tb] = [sa.timeline, sb.timeline];
  const span = Math.max(ta.end - ta.start, tb.end - tb.start);
  const top = Math.max(1, ta.series.good.at(-1), tb.series.good.at(-1), ta.series.targetPace.at(-1) ?? 0) * 1.06;
  const x = (t, timeline) => ((t - timeline.start) / span) * W;
  const y = (v) => H - (v / top) * H;
  const path = (timeline, values) => `M0 ${H}${values.map((v, k) => (v === null ? '' : `L${x(timeline.series.t[k], timeline).toFixed(1)} ${y(v).toFixed(1)}`)).join('')}`;
  const picture = svg('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', 'aria-hidden': 'true' });
  (ta.events ?? []).filter((event) => event.kind === 'break').forEach((event) => picture.append(svg('rect', { class: 'oc-break', x: x(event.start, ta), y: 0, width: x(event.end, ta) - x(event.start, ta), height: H })));
  [0.25, 0.5, 0.75].forEach((part) => picture.append(svg('line', { class: 'oc-grid', x1: 0, x2: W, y1: H * part, y2: H * part })));
  if (ta.target) picture.append(svg('path', { class: 'oc-target', d: path(ta, ta.series.targetPace) }));
  // The gap itself, as the surface between the two.
  const back = [...ta.series.good].map((v, k) => `L${x(ta.series.t[k], ta).toFixed(1)} ${y(v).toFixed(1)}`).reverse().join('');
  picture.append(svg('path', { class: 'oc-gap', d: `${path(tb, tb.series.good)}${back}Z` }));
  picture.append(svg('path', { class: 'oc-a', d: path(ta, ta.series.good) }), svg('path', { class: 'oc-b', d: path(tb, tb.series.good) }));

  const at = (timeline, share) => {
    const t = timeline.start + share * span;
    let k = Math.floor((t - timeline.start) / timeline.step + 1e-9) - 1;
    k = Math.min(timeline.series.t.length - 1, k);
    return k < 0 ? 0 : timeline.series.good[k];
  };
  const line = h('i', { class: 'oc-line', hidden: true });
  const said = h('p', { class: 'oc-said' });
  const split = firstSplit(sa.states, sb.states, ta.start);
  const say = (share) => {
    const [va, vb] = [at(ta, share), at(tb, share)];
    said.replaceChildren(h('time', {}, share >= 1 ? 'At the end' : `At ${clock(ta.start + share * span, ta.start).slice(0, 5)}`),
      h('span', { class: 'oc-big' }, h('b', {}, signed(vb - va, 0)), ' units, B against A'),
      h('span', { class: 'is-a' }, h('i'), 'A ', h('b', {}, num(va))), h('span', { class: 'is-b' }, h('i'), 'B ', h('b', {}, num(vb))),
      share >= 1 && split !== null ? h('span', { class: 'oc-part' }, `They part at ${clock(split, ta.start).slice(0, 5)}`) : '');
  };
  say(1);
  const plot = h('div', {
    class: 'oc-plot', tabindex: '0', role: 'slider', 'aria-label': 'Minute of the shift', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': '100',
  }, picture, line,
  h('span', { class: 'oc-top' }, num(top / 1.06)),
  h('span', { class: 'oc-end is-a', style: { bottom: `${(ta.series.good.at(-1) / top) * 100}%` } }, 'A'),
  h('span', { class: 'oc-end is-b', style: { bottom: `${(tb.series.good.at(-1) / top) * 100}%` } }, 'B'));
  let share = 1;
  const move = (next) => {
    share = Math.min(1, Math.max(0, next));
    line.hidden = share >= 1;
    line.style.left = `${share * 100}%`;
    plot.setAttribute('aria-valuenow', String(Math.round(share * 100)));
    say(share);
    plot.setAttribute('aria-valuetext', said.textContent);
  };
  plot.addEventListener('pointermove', (event) => { const box = plot.getBoundingClientRect(); move((event.clientX - box.left) / box.width); });
  plot.addEventListener('pointerleave', () => move(1));
  plot.addEventListener('keydown', (event) => {
    const step = { ArrowLeft: -1 / 48, ArrowRight: 1 / 48, Home: -1, End: 1 }[event.key];
    if (step) { event.preventDefault(); move(share + step); }
  });
  const hours = Math.round(span / 3600);
  return [
    h('div', { class: 'oc-key' }, h('span', { class: 'is-a' }, h('i'), `A  ${a.name}`), h('span', { class: 'is-b' }, h('i'), `B  ${b.name}`), ta.target && h('span', { class: 'is-target' }, h('i'), `Target ${num(ta.target)}`)),
    said,
    plot,
    h('div', { class: 'oc-hours', 'aria-hidden': 'true' }, Array.from({ length: hours + 1 }, (_, k) => h('span', { style: { left: pct((k * 3600) / span, 2).replace(' ', '') } }, `${k} h`))),
  ];
}
