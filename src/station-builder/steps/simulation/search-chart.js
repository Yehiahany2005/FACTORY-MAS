// The two pictures of a search (their numbers: searchPicture and curveOf in optimizer-model.js).
//
//   searchChart(currency)  → { node, draw(picture) }   every configuration a dot, from dim (early) to bright (late), those
//                            outside the limits hollow, and the best so far as a line. draw() is called again for
//                            every generation: only the new dots move in
//   curveChart(curve, { currency, picked, onPick })    the trade-off curve, its points buttons
//
// Both are drawn at the width they get, again when it changes, so dots stay round and text its own size.
import { h } from '../../common/dom.js';
import { axisText, spanOf, ticksOf } from './optimizer-model.js';

const SVG = 'http://www.w3.org/2000/svg';
const s = (tag, attrs, ...children) => {
  const node = document.createElementNS(SVG, tag);
  Object.entries(attrs).forEach(([key, value]) => { if (value !== null && value !== undefined) node.setAttribute(key, value); });
  node.append(...children.filter((child) => child !== null));
  return node;
};
const HEIGHT = 300;
const PAD = { top: 14, right: 16, bottom: 30, left: 66 };

/** Draws again whenever the box gets another width. */
function fitted(box, draw) {
  let width = 0;
  const watch = new ResizeObserver(([entry]) => {
    const next = Math.round(entry.contentRect.width);
    if (next && next !== width) { width = next; draw(next); }
  });
  watch.observe(box);
  return () => { if (width) draw(width); };
}

function frame(width, { x, y, xKey, yKey, currency }) {
  const [right, bottom] = [width - PAD.right, HEIGHT - PAD.bottom];
  const at = { x: (value) => PAD.left + ((value - x[0]) / (x[1] - x[0])) * (right - PAD.left), y: (value) => bottom - ((value - y[0]) / (y[1] - y[0])) * (bottom - PAD.top) };
  const grid = s('g', { class: 'sc-grid' },
    ...ticksOf(y[0], y[1], 4).map((value) => s('g', {}, s('path', { d: `M${PAD.left} ${at.y(value)}H${right}` }), s('text', { x: PAD.left - 10, y: at.y(value) + 4, 'text-anchor': 'end' }, axisText(yKey, value, currency)))),
    ...ticksOf(x[0], x[1], width < 520 ? 3 : 6).filter((value) => value >= 0).map((value) => s('text', { x: at.x(value), y: bottom + 20, 'text-anchor': 'middle' }, axisText(xKey, value, currency))));
  return { at, grid, right, bottom };
}

export function searchChart(currency) {
  const tip = h('span', { class: 'sc-tip', hidden: true });
  const plot = h('div', { class: 'sc-plot' });
  const heads = [h('b', {}), h('small', {})];
  const across = h('p', { class: 'sc-across' });
  const best = h('span', { class: 'sc-key is-best' }, 'Best so far');
  const early = h('span', { class: 'sc-key is-dots' }, 'Early to late');
  const node = h('figure', { class: 'sc' },
    h('figcaption', {}, h('span', {}, heads), h('span', { class: 'sc-keys' }, early, h('span', { class: 'sc-key is-out' }, 'Outside your limits'), best, h('span', { class: 'sc-key is-today' }, 'Now'))),
    plot, across);
  let picture = null;
  let known = 0;
  let spots = [];
  const again = fitted(plot, (width) => {
    if (!picture) return;
    const { at, grid, right } = frame(width, { ...picture, xKey: picture.second, yKey: picture.metric, currency });
    spots = picture.dots.map((dot) => ({ ...dot, left: at.x(dot.x), top: at.y(dot.y) }));
    const steps = picture.best.reduce((path, { x, y }, i) => `${path}${i ? `H${at.x(x)}V${at.y(y)}` : `M${at.x(x)} ${at.y(y)}`}`, '');
    const end = Math.max(...picture.dots.map((dot) => dot.x));
    const mark = (dot, i) => s('circle', { class: `${dot.ok ? 'is-in' : 'is-out'}${i >= known ? ' is-new' : ''}`, cx: dot.left, cy: dot.top, r: dot.ok ? 4 : 3, style: dot.ok ? `--late:${Math.round(dot.share * 100)}%` : null });
    const all = spots.map((dot, i) => [dot, i]);
    plot.replaceChildren(s('svg', { width, height: HEIGHT, viewBox: `0 0 ${width} ${HEIGHT}`, role: 'img', 'aria-label': `${picture.yName} of ${picture.dots.length} configurations. ${picture.best.length ? `Best ${axisText(picture.metric, picture.best.at(-1).y, currency)}` : ''}` },
      grid, s('path', { class: 'sc-today', d: `M${PAD.left} ${at.y(picture.today.y)}H${right}` }),
      s('g', { class: 'sc-dots' }, ...all.filter(([dot]) => !dot.ok).map(([dot, i]) => mark(dot, i)), ...all.filter(([dot]) => dot.ok).map(([dot, i]) => mark(dot, i))),
      steps ? s('path', { class: 'sc-best', d: `${steps}H${at.x(end)}` }) : null), tip);
    known = picture.dots.length;
  });
  plot.addEventListener('pointermove', (event) => {
    const box = plot.getBoundingClientRect();
    const [left, top] = [event.clientX - box.left, event.clientY - box.top];
    const near = spots.reduce((a, b) => (!a || Math.hypot(b.left - left, b.top - top) < Math.hypot(a.left - left, a.top - top) ? b : a), null);
    tip.hidden = !near || Math.hypot(near.left - left, near.top - top) > 26;
    if (tip.hidden) return;
    tip.textContent = near.said;
    tip.style.top = `${near.top}px`;
    tip.style.left = `${Math.min(Math.max(near.left, tip.offsetWidth / 2), box.width - tip.offsetWidth / 2)}px`;
  });
  plot.addEventListener('pointerleave', () => { tip.hidden = true; });
  return {
    node,
    draw(next) {
      picture = next;
      node.hidden = !next;
      if (!next) return;
      heads[0].textContent = next.yName;
      heads[1].textContent = next.better > 0 ? 'higher is better' : 'lower is better';
      across.textContent = next.second ? `${next.xName}, ${next.second === 'cost' || next.second !== 'output' && next.second !== 'profit' ? 'lower' : 'higher'} is better` : next.xName;
      best.hidden = !next.best.length;
      early.hidden = !next.dots.some((dot) => dot.generation > 0);
      again();
    },
  };
}

export function curveChart(curve, { currency, picked, onPick, better }) {
  const plot = h('div', { class: 'sc-plot', role: 'radiogroup', 'aria-label': 'The points of the trade-off curve' });
  const all = [curve.today, ...curve.points];
  const y = spanOf(all.map((point) => point.y), 0.16);
  const x = spanOf(all.map((point) => point.x), 0.1);
  const buttons = curve.points.map((point, i) => h('button', {
    type: 'button', role: 'radio', class: `sc-point is-${point.tone}${point.suggested ? ' is-suggested' : ''}`, 'aria-checked': String(point.id === picked), tabindex: point.id === picked ? '0' : '-1', title: point.said,
    'aria-label': `Point ${i + 1}${point.suggested ? ', suggested' : ''}: ${point.said}${point.tone === 'ok' ? '' : ', not confirmed'}`, onclick: () => onPick(point.id),
    onkeydown: (event) => {
      const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key];
      if (!step) return;
      event.preventDefault();
      onPick(curve.points[(i + step + curve.points.length) % curve.points.length].id, true);
    },
  }, `${i + 1}`));
  fitted(plot, (width) => {
    const { at, grid } = frame(width, { x, y, xKey: curve.second, yKey: curve.metric, currency });
    const today = [at.x(curve.today.x), at.y(curve.today.y)];
    buttons.forEach((button, i) => { button.style.left = `${at.x(curve.points[i].x)}px`; button.style.top = `${at.y(curve.points[i].y)}px`; });
    const right = today[0] > width - 90;
    plot.replaceChildren(s('svg', { width, height: HEIGHT, viewBox: `0 0 ${width} ${HEIGHT}`, 'aria-hidden': 'true' }, grid,
      s('path', { class: 'sc-curve', d: curve.points.map((point, i) => `${i ? 'L' : 'M'}${at.x(point.x)} ${at.y(point.y)}`).join('') }),
      s('g', { class: 'sc-now' }, s('path', { d: `M${today[0]} ${today[1] - 7}l7 7-7 7-7-7z` }), s('text', { x: today[0] + (right ? -13 : 13), y: today[1] + 4, 'text-anchor': right ? 'end' : 'start' }, 'Now'))), ...buttons);
  });
  return h('figure', { class: 'sc is-curve' },
    h('figcaption', {}, h('span', {}, h('b', {}, better.y.name), h('small', {}, better.y.text))), plot, h('p', { class: 'sc-across' }, `${better.x.name}, ${better.x.text}`));
}
