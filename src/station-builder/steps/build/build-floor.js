// The floor of the Build step for a line: what gets built across the top, in four parts that each look
// their own way: the product, the stations on their belt, their assembly into the line, and the simulation
// model; under it a board about the place chosen. Before,
// during and after the build it is the same floor (line-build-view.js says what stands on it).
//
//   const floor = buildFloor({ label, onPick })      floor.el
//   floor.update({ nodes, picked, board })
//     nodes   [{ key, code, name, kind, state, note, since, left, picture (makes a small one) }]
//             state: 'planned', 'waiting', 'now', 'yours', 'done', 'failed', 'skipped', 'stopped'
//     board   { key, tone, title, sub, text, since, limit, actions, picture: { key, make }, strip, body: { key, make } }
//             strip: [{ icon, picture, title, text, state }]
// A part is drawn again only when it says something else, so what moves keeps moving.
import { botHead } from '../../common/bots.js';
import { h, icon } from '../../common/dom.js';
import { buildParts } from '../../common/model.js';
import './build-floor.css';

export const mmss = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const ticking = (since) => ({ 'data-since': String(since) });
const STATE_TEXT = { planned: '', waiting: 'Waiting', now: 'At work', yours: 'Waits for you', done: 'Done', failed: 'Has problems', skipped: 'Skipped', stopped: 'Stopped' };

/** A part of the page that is made again only when its key changes. */
export function slot(el) {
  let last;
  return (key, make) => {
    if (key === last) return false;
    last = key;
    el.replaceChildren(...[make()].flat(Infinity).filter(Boolean));
    return true;
  };
}

/** What stands for a place: the product itself, a station's code, the stations in one piece, a model of nodes. */
function face({ kind, code, picture, joins }) {
  if (kind === 'product') return picture?.() ?? icon('package', 26);
  if (kind === 'line') return h('span', { class: 'bf-joined' }, Array.from({ length: Math.min(joins, 4) }, () => h('i')));
  return kind === 'sim' ? icon('chart-network', 24) : h('b', {}, code);
}

/** One part of the rail: its name, how far it is, and its places (the Brief's rail is made of them too). */
export function part({ kind, title, places, state, count }, picked, onPick) {
  return h('div', { class: `bf-part is-${kind} is-${state}`, role: 'presentation', style: { '--places': places.length } },
    h('div', { class: 'bf-part-head', 'aria-hidden': 'true' }, h('span', {}, title), count && h('small', {}, count)),
    h('div', { class: 'bf-places', role: 'presentation' }, places.map((node) => place(node, picked, onPick))));
}

function place(node, picked, onPick) {
  const { key, code, name, state, note, since, left } = node;
  return h('div', { class: `bf-place is-${state}`, role: 'presentation' },
    h('button', {
      type: 'button', role: 'tab', id: `bf-tab-${key}`, 'data-node': key, 'aria-selected': String(picked === key), 'aria-controls': 'bf-board', tabindex: picked === key ? '0' : '-1',
      'aria-label': [code, name, STATE_TEXT[state], left > 0 && `${left} problems open`].filter(Boolean).join(', '), onclick: () => onPick(key),
    },
    h('span', { class: 'bf-disc' }, face(node),
      ['done', 'failed'].includes(state) && h('i', { class: 'bf-badge' }, icon(state === 'done' ? 'check' : 'triangle-alert', 11)),
      left > 0 && h('em', {}, String(left))),
    h('strong', {}, name),
    since ? h('time', ticking(since), mmss(Date.now() - since)) : h('small', {}, note ?? STATE_TEXT[state])));
}

const cell = ({ icon: name, picture, title, text, state = 'fact' }) => h('li', { class: `is-${state}` },
  picture ? h('span', { class: 'bf-cell-pic' }, picture) : h('span', { class: 'bf-cell-mark' }, icon(state === 'done' ? 'check' : name, 15)),
  h('div', {}, h('strong', {}, title), text && h('small', {}, text)));

/** The board about one thing: what it is, its picture, what it goes through, and what it came to. */
export function stepBoard() {
  const words = h('div', { class: 'bf-words' });
  const now = h('p', { class: 'bf-now', 'aria-live': 'polite' });
  const actions = h('div', { class: 'bf-actions' });
  const picture = h('div', { class: 'bf-picture' });
  const strip = h('ol', { class: 'bf-strip' });
  const body = h('div', { class: 'bf-body' });
  const el = h('div', { class: 'bf-board', id: 'bf-board', role: 'tabpanel' }, h('div', { class: 'bf-view' }, h('div', { class: 'bf-side' }, words, now, actions), picture), strip, body);
  const put = Object.fromEntries(Object.entries({ words, now, actions, picture, strip, body }).map(([name, node]) => [name, slot(node)]));
  let shown = null;
  return {
    el,
    body,
    update(picked, about) {
      const turned = shown !== null && shown !== picked;
      const fresh = turned || el.classList.contains('is-new');
      el.className = `bf-board${about.tone ? ` is-${about.tone}` : ''}`;
      el.setAttribute('aria-busy', String(Boolean(about.since)));
      if (turned) void el.offsetWidth; // it comes in again
      el.classList.toggle('is-new', fresh);
      shown = picked;
      put.words(JSON.stringify([about.key, about.title, about.sub, about.bot]), () => [
        about.bot && h('div', { class: 'bf-bot', 'aria-hidden': 'true' }, botHead(about.bot)),
        h('h2', {}, about.title), about.sub && h('p', { class: 'bf-sub' }, about.sub)]);
      now.hidden = !about.text;
      put.now(JSON.stringify([about.key, about.text, about.since, about.limit]), () => [about.since && h('span', { class: 'ag-live-dot' }), h('span', {}, about.text), about.since && h('span', { class: 'ag-clock', ...ticking(about.since) }, mmss(Date.now() - about.since)), about.limit && h('small', {}, about.limit)]);
      put.actions(about.actionsKey ?? about.key, () => about.actions ?? []);
      actions.hidden = !actions.childElementCount;
      put.picture(about.picture.key, about.picture.make);
      strip.hidden = !about.strip?.length;
      strip.style.setProperty('--n', String(about.strip?.length || 1));
      put.strip(JSON.stringify([about.key, (about.strip ?? []).map(({ title, text, state }) => [title, text, state])]), () => (about.strip ?? []).map(cell));
      const changed = put.body(about.body?.key ?? about.key, () => about.body?.make() ?? []);
      body.hidden = !body.childElementCount;
      return changed;
    },
  };
}

export function buildFloor({ label, onPick }) {
  const rail = h('div', { class: 'bf-rail', role: 'tablist', 'aria-label': label });
  const board = stepBoard();
  const el = h('article', { class: 'bf' }, h('div', { class: 'bf-belt' }, rail), board.el);
  const put = slot(rail);
  let shown = null;

  rail.addEventListener('keydown', (event) => {
    const all = [...rail.querySelectorAll('button')];
    const at = all.indexOf(document.activeElement);
    const next = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: all.length - 1 }[event.key];
    if (at < 0 || next === undefined) return;
    event.preventDefault();
    const { node } = all[(next + all.length) % all.length].dataset;
    onPick(node);
    rail.querySelector(`[data-node="${node}"]`)?.focus();
  });

  return {
    el,
    body: board.body,
    update({ nodes, picked, board: about }) {
      const focused = rail.contains(document.activeElement);
      if (put(JSON.stringify([nodes, picked]), () => buildParts(nodes).map((one) => part(one, picked, onPick)))) {
        const at = rail.querySelector(`[data-node="${picked}"]`);
        if (focused) at?.focus({ preventScroll: true });
        if (shown !== picked && at) {
          const box = rail.parentElement;
          const [a, b] = [at.getBoundingClientRect(), box.getBoundingClientRect()];
          box.scrollTo({ left: box.scrollLeft + a.left - b.left - (b.width - a.width) / 2, behavior: shown ? 'smooth' : 'auto' });
        }
      }
      board.el.setAttribute('aria-labelledby', `bf-tab-${picked}`);
      shown = picked;
      return board.update(picked, about);
    },
  };
}

// ---------- the pictures ----------

/** A picture that arrives later, over what stands there until then. */
export function arriving(promise, { alt = '', instead = null, className = '' } = {}) {
  const el = h('span', { class: `bf-arriving ${className}` }, instead);
  promise.then((src) => {
    if (!src) return;
    const img = h('img', { src, alt, decoding: 'async' });
    img.decode().catch(() => {}).then(() => { el.replaceChildren(img); el.classList.add('is-here'); });
  });
  return el;
}

/** The machines of the drawing: a gantry, a robot arm, a cabinet with its door. 120 by 150, standing on the floor. */
const MACHINES = [
  ['M12 150V34M108 150V34', 'M4 22H116V38H4Z', 'M48 16H76V46H48Z', 'M62 46V88M54 88H70V100H54Z', 'M2 150H24M96 150H118', 'M12 66L30 38M108 66L90 38'],
  ['M34 150V132H86V150Z', 'M44 132L48 112H72L76 132', 'M60 112m-11 0a11 11 0 1 0 22 0a11 11 0 1 0-22 0', 'M52 104L34 58M68 106L50 52', 'M42 52m-11 0a11 11 0 1 0 22 0a11 11 0 1 0-22 0', 'M46 42L92 30M48 62L94 44', 'M98 37m-9 0a9 9 0 1 0 18 0a9 9 0 1 0-18 0', 'M98 46V62M90 62H106M90 62V74M106 62V74'],
  ['M10 150V42H110V150', 'M22 54H98V108H22Z', 'M10 42L26 24H94L110 42', 'M74 24V8H88V24', 'M22 122H60M22 134H48', 'M84 122m-7 0a7 7 0 1 0 14 0a7 7 0 1 0-14 0', 'M34 96L58 66M50 96L66 76'],
];
const SVG = 'http://www.w3.org/2000/svg';
function machine(i) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', '0 0 120 151');
  svg.style.setProperty('--i', String(i));
  svg.append(...MACHINES[i % MACHINES.length].map((d, n) => {
    const path = document.createElementNS(SVG, 'path');
    path.setAttribute('d', d);
    path.setAttribute('pathLength', '1');
    path.style.setProperty('--p', String(n));
    return path;
  }));
  return svg;
}

/**
 * A place being built: its machines drawn line by line over the belt. What it takes in rides to it, and what it hands on
 * waits behind it, when their pictures are known. `still`: nothing is built here now.
 */
export function works({ machines = 3, takes = null, gives = null, still = false }) {
  const count = Math.max(1, Math.min(machines, 7));
  return h('div', { class: `bf-works${still ? ' is-still' : ''}`, 'aria-hidden': 'true', style: { '--n': count } },
    h('div', { class: 'bf-frames' }, Array.from({ length: count }, (_, i) => machine(i))),
    h('div', { class: 'bf-floor' }),
    takes && h('div', { class: 'bf-unit is-in' }, arriving(takes)),
    gives && h('div', { class: 'bf-unit is-out' }, arriving(gives)),
    !still && h('div', { class: 'bf-scan' }));
}
