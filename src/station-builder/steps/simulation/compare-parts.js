// What the parts of the Compare page share: the letters, how a difference is written, a part that folds
// and the bar that jumps between them.
import { h, icon } from '../../common/dom.js';

const ICON = { better: 'trending-up', worse: 'trending-down', same: 'equal', unclear: 'scale' };
const WORD = { better: 'better', worse: 'worse', same: '', unclear: 'may be luck' };
export const letter = (i) => 'ABCDE'[i];
/** The same, as the end of a class name. */
export const Q = ['a', 'b', 'c', 'd', 'e'];

export const diffMark = (d) => h('span', { class: `cv-diff is-${d.tone}` }, icon(ICON[d.tone], 14), h('b', {}, d.text), WORD[d.tone] && h('small', {}, WORD[d.tone]));

/** The parts that were opened, by id: closed until then, and they stay as they are through a repaint. */
const opened = new Set();
function fold(section, on) {
  if (on) opened.delete(section.id); else opened.add(section.id);
  section.classList.toggle('is-folded', on);
  section.querySelector('.cv-fold').setAttribute('aria-expanded', String(!on));
}

/** A part of the page; its head opens and closes it. `beside`: what stands at the right of the head. */
export function part(id, title, text, beside, ...body) {
  const closed = !opened.has(id);
  const section = h('section', { class: `cv-part${closed ? ' is-folded' : ''}`, id },
    h('div', { class: 'cv-part-head' },
      h('h3', {}, h('button', { type: 'button', class: 'cv-fold', 'aria-expanded': String(!closed), 'aria-controls': `${id}-body`, onclick: () => fold(section, opened.has(id)) },
        h('i', { 'aria-hidden': 'true' }, icon('chevron-down', 17)), h('span', {}, title, h('small', {}, text)))),
      beside && h('div', { class: 'cv-beside' }, beside)),
    h('div', { class: 'cv-part-body', id: `${id}-body` }, body));
  return section;
}

/** A part's two ways to be read: as a picture, or as a table. `state.cmpTable` keeps what was chosen. */
export function asTable({ state, actions }, part) {
  const on = Boolean(state.cmpTable?.[part]);
  const set = (next) => { state.cmpTable = { ...state.cmpTable, [part]: next }; actions.repaint(); };
  return [on, h('div', { class: 'sw-pick', role: 'group', 'aria-label': 'Show as' },
    h('button', { type: 'button', 'aria-pressed': String(!on), onclick: () => set(false) }, 'Picture'),
    h('button', { type: 'button', 'aria-pressed': String(on), onclick: () => set(true) }, 'Table'))];
}

/** Stays under the page's top bar and parts around the emblem; the part in view is lit. */
export function jumpBar(parts) {
  const links = parts.map(([id, name]) => h('button', {
    type: 'button', 'data-to': id,
    onclick: () => {
      const section = document.getElementById(id);
      if (!section) return;
      fold(section, false);
      section.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
    },
  }, name));
  const half = Math.ceil(links.length / 2);
  const nav = h('nav', { class: 'cv-jump', 'aria-label': 'Parts of this page' }, h('div', {}, links.slice(0, half)), h('i', { 'aria-hidden': 'true' }), h('div', {}, links.slice(half)));
  const light = () => {
    if (!nav.isConnected) { if (nav.dataset.seen) window.removeEventListener('scroll', light); return; }
    nav.dataset.seen = '1';
    nav.classList.toggle('is-stuck', nav.getBoundingClientRect().top <= parseFloat(getComputedStyle(nav).top) + 1);
    const line = innerHeight * 0.42;
    const atEnd = scrollY + innerHeight >= document.documentElement.scrollHeight - 4;
    const tops = links.map((link) => document.getElementById(link.dataset.to)?.getBoundingClientRect().top ?? Infinity);
    const now = atEnd ? links.length - 1 : tops.findLastIndex((top) => top < line);
    links.forEach((link, i) => (i === now ? link.setAttribute('aria-current', 'true') : link.removeAttribute('aria-current')));
  };
  window.addEventListener('scroll', light, { passive: true });
  requestAnimationFrame(light);
  return nav;
}
