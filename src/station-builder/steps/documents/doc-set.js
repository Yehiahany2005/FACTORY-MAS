// The documents of a line as one set, while they are written and after: the line's document lies across the
// top like a drawing sheet, with its stations drawn in order; each station's own document hangs from its
// place in it as a page. One look tells what is about the whole line and what about one station.
//
//   docSet({ line, stations, picked, onPick })
//     line, stations[i]   { key, code, name, state ('waiting', 'busy', 'done'), note, since, facts, open (can be read) }
//                         facts: [[value, what]], what a finished document is known by; `problems`: left in it
//   livePage(row, ...)    the page being written, large
import { h, icon } from '../../common/dom.js';
import { mmss } from '../build/build-floor.js';
import './doc-set.css';

const LAYOUTS = { straight: 'Straight', L: 'L-shaped', U: 'U-shaped' };

/** The few numbers a finished document is known by. */
export function docFacts({ doc, current, assumptions }) {
  const guesses = [String((assumptions ?? []).filter((a) => !a.change).length), 'guesses'];
  if (doc === 'line') return [[LAYOUTS[current.layout?.template] ?? '–', 'layout'], [`${current.belt?.height ?? '–'} m`, 'belt height'], [String(current.product?.stages?.length ?? '–'), 'product stages'], guesses];
  const cycle = (current.acceptance ?? []).find((c) => c.check?.kind === 'unitInterval')?.check?.target;
  return [[cycle ? `${cycle} s` : '–', 'a unit'], [String(current.equipment?.length ?? '–'), 'machines'], guesses];
}

const facts = (list) => h('span', { class: 'ds-facts' }, list.map(([value, what]) => h('span', {}, h('b', {}, value), ` ${what}`)));
const mark = ({ state, problems, note, since }) => h('span', { class: `ds-mark${problems ? ' is-warn' : ''}` },
  state === 'done' && icon(problems ? 'triangle-alert' : 'check', 13),
  (problems || note) && h('span', { class: state !== 'waiting' && !problems ? 'is-said' : null }, problems ? `${problems} problem${problems === 1 ? '' : 's'}` : note),
  since && h('time', { 'data-since': String(since) }, mmss(Date.now() - since)));
const inked = () => h('span', { class: 'ds-lines', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'));

function sheet(item, kind, picked, onPick, inside, i = 0) {
  const { key, code, name, state, note, problems } = item;
  return h('button', {
    type: 'button', class: `ds-${kind} is-${state}`, 'data-doc': key, 'aria-pressed': String(picked === key), style: { '--i': i },
    'aria-label': [kind === 'sheet' ? `The line's document, ${name}` : `${code}'s document, ${name}`, problems ? `${problems} problems` : note].filter(Boolean).join(', '), onclick: () => onPick(key),
  }, inside);
}

export function docSet({ line, stations, picked, onPick }) {
  return h('nav', { class: 'ds', 'aria-label': 'The line\'s documents', style: { '--n': stations.length } },
    h('div', { class: 'ds-in' },
      sheet(line, 'sheet', picked, onPick, [
        h('span', { class: 'ds-sheet-top' },
          h('span', { class: 'ds-badge' }, icon('route', 20)),
          h('span', { class: 'ds-name' }, h('strong', {}, 'The whole line'), h('small', {}, line.state === 'done' ? line.name : 'The product and its stages, the stations in order, the layout and the belt')),
          line.facts ? facts(line.facts) : inked(),
          mark(line)),
        h('span', { class: 'ds-route', 'aria-hidden': 'true' }, stations.map((one) => h('span', { class: `is-${one.state}` }, h('i')))),
      ]),
      h('div', { class: 'ds-pages' }, stations.map((one, i) => h('div', { class: `ds-hang is-${one.state}` },
        sheet(one, 'page', picked, onPick, [
          h('span', { class: 'ds-page-top' }, h('b', { class: 'ds-code' }, one.code), mark(one)),
          h('strong', {}, one.name),
          one.facts ? facts(one.facts) : inked(),
        ], i))))));
}

/** A row of the live page: its heading, and lines still to come or the words known already. */
const entry = (title, words) => h('div', { class: 'dp-entry' }, h('b', {}, title), words ? h('p', {}, words) : [h('i'), h('i')]);

/**
 * The page at work. `known`: [[title, words or null]], what it will say; what the line's document says about a
 * station already stands on it. `behind`: how many finished documents lie under it. `state`: the row's status.
 */
export function livePage({ code, name, known, behind = 0, state, line = null }) {
  return h('div', { class: `dp is-${state}${line ? ' is-line' : ''}`, 'aria-hidden': 'true' },
    Array.from({ length: Math.min(behind, 3) }, (_, i) => h('span', { class: 'dp-under', style: { '--i': i + 1 } })),
    h('div', { class: 'dp-page' },
      h('header', {}, h('b', {}, code), h('strong', {}, name)),
      line && h('div', { class: 'dp-route' }, line.map((one) => h('span', {}, one))),
      h('div', { class: 'dp-body' }, known.map(([title, words]) => entry(title, words))),
      state === 'checking' && h('span', { class: 'dp-scan' })));
}
