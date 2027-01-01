// My configurations: a control in the page's footer, and the tray it opens. The line now, everything that
// was tried and what is saved, each as a bar against the best of them; tick two or more to compare them.
// The letters are the ones the Compare page uses.
import { footSlot } from '../../common/foot-slot.js';
import { h, icon, toast } from '../../common/dom.js';
import { canRemove, removeResult } from './lab.js';
import { againOf } from './lab-model.js';
import { goTo } from './places.js';
import { num, signed } from './sim-model.js';
import { MOST, comparedIds, shelfCards } from './workspace-model.js';

const BY = { you: 'Yours', analyst: 'From the Analyst', overview: 'An upgrade' };
const letter = (i) => 'ABCDE'[i];

/** What the last repaint of the page brought; opening and closing the tray draws from it again. */
let last = null;
let open = false;
let listAt = 0;
/** Results already seen in the tray: a new one is counted on the control until it is opened. */
const known = new Set();
let begun = null;

export function clearDock() { last = null; open = false; footSlot.replaceChildren(); }

export function configDock(state, sim, results, rows, actions) {
  const cards = shelfCards(sim, results);
  if (begun !== state.build.id) { known.clear(); cards.forEach((card) => known.add(card.id)); begun = state.build.id; open = false; listAt = 0; }
  last = { state, actions, rows, cards };
  draw();
}

function toggle(on) { open = on; draw(true); footSlot.querySelector('.cd-open')?.focus({ preventScroll: true }); }

document.addEventListener('pointerdown', (event) => { if (open && !footSlot.contains(event.target)) { open = false; draw(); } });
document.addEventListener('keydown', (event) => { if (open && event.key === 'Escape') toggle(false); });

function draw(opening = false) {
  if (!last) return;
  const { state, actions, rows, cards } = last;
  const chosen = state.simPicked?.length || state.simTab === 'compare' ? comparedIds(state.simPicked, rows) : ['base'];
  const focused = footSlot.contains(document.activeElement) ? document.activeElement.dataset.key : null;
  const running = cards.some((card) => card.state === 'running');
  if (open) cards.forEach((card) => card.state !== 'running' && known.add(card.id));
  const fresh = cards.filter((card) => card.state !== 'running' && !known.has(card.id)).length;
  const compare = () => h('button', { type: 'button', class: 'ag-btn is-primary cd-compare', 'data-key': 'compare', disabled: chosen.length < 2, title: chosen.length < 2 ? 'Tick at least two' : null, onclick: () => { open = false; Object.assign(state, { cmpWait: false, cmpOther: true }); goTo('compare'); draw(); } }, icon('git-compare-arrows', 15), chosen.length > 1 ? `Compare ${chosen.length}` : 'Compare');
  footSlot.replaceChildren(...[
    h('button', {
      type: 'button', class: `cd-open${open ? ' is-open' : ''}${fresh ? ' is-fresh' : ''}`, 'data-key': 'open', 'aria-expanded': String(open), 'aria-controls': 'cd-tray', 'aria-label': `My configurations, ${chosen.length} of ${cards.length} chosen`, onclick: () => toggle(!open),
    },
    h('span', { class: `cd-tokens${chosen.length > 3 ? ' is-tight' : ''}`, 'aria-hidden': 'true' }, chosen.map((id, i) => h('b', { class: `cd-token is-${letter(i).toLowerCase()}` }, letter(i)))),
    h('span', { class: 'cd-words' }, h('strong', {}, 'My configurations'),
      h('small', {}, running ? [icon('loader-circle', 11), 'One is running'] : fresh ? `${fresh} new` : `${chosen.length} of ${cards.length} chosen`)),
    icon('chevron-down', 15)),
    open && tray({ state, actions, cards, chosen, compare, opening }),
  ].filter(Boolean));
  const list = footSlot.querySelector('.cd-list');
  if (list) { list.scrollTop = listAt; list.addEventListener('scroll', () => { listAt = list.scrollTop; }, { passive: true }); }
  if (focused) footSlot.querySelector(`[data-key="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
}

function tray({ state, actions, cards, chosen, compare, opening }) {
  const best = Math.max(1, ...cards.map((card) => card.output ?? 0));
  const tick = (id, on) => { state.simPicked = on ? [...chosen, id] : chosen.filter((one) => one !== id); actions.repaint(); };
  const base = cards.find((card) => card.state === 'now')?.output ?? null;
  return h('section', { class: `cd-tray${opening ? ' is-opening' : ''}`, id: 'cd-tray', 'aria-label': 'My configurations' },
    h('header', {}, h('div', {}, h('h2', {}, 'My configurations'), h('p', {}, cards.length > 1 ? `Tick two to ${['', '', 'two', 'three', 'four', 'five'][MOST]} to set them side by side.` : 'Try a change and its result lands here.')),
      h('button', { type: 'button', class: 'ag-icon-btn', 'data-key': 'close', 'aria-label': 'Close', onclick: () => toggle(false) }, icon('x', 15))),
    h('ul', { class: 'cd-list', style: { '--base': base === null ? null : `${(base / best) * 100}%` } }, cards.map((card) => row(card, { state, actions, best, tick, at: chosen.indexOf(card.id), full: chosen.length >= MOST }))),
    h('footer', {},
      h('button', { type: 'button', class: 'ag-btn', 'data-key': 'new', onclick: () => { open = false; state.simWay = 'change'; goTo('improve'); draw(); } }, icon('plus', 15), 'New configuration'),
      compare()));
}

function row(card, { state, actions, best, tick, at, full }) {
  const on = at >= 0;
  const name = h('strong', { title: card.name }, card.name);
  const link = (text, key, onclick) => h('button', { type: 'button', class: 'cd-link', 'data-key': `${key}-${card.id}`, 'aria-label': `${text}: ${card.name}`, disabled: state.busy, onclick }, text);
  const plain = (mark, note, ...links) => h('li', { class: `cd-row is-${card.state}`, 'aria-busy': card.state === 'running' ? 'true' : null }, h('span', { class: 'cd-mark' }, icon(mark, 15)), name, h('small', { title: note }, note), links.some(Boolean) && h('span', { class: 'cd-links' }, links));
  const remove = () => canRemove(card.entry) && link('Delete', 'delete', () => removeResult(actions, card.entry));
  if (card.state === 'running') return plain('loader-circle', 'Running now');
  if (card.state === 'failed') return plain('circle-x', card.error || 'It didn\'t run', remove());
  if (card.state === 'saved') {
    return plain('file-text', 'Saved, not run yet', link('Run it', 'run', () => actions.simWhatIf({ saved: card.id })),
      link('Forget', 'forget', () => actions.simForget(card.id).then((done) => { if (done) toast(`Forgot "${card.name}"`); })));
  }
  if (card.state === 'old') return plain('history', 'From older settings', card.by !== 'overview' && link('Run it again', 'again', () => actions.simWhatIf(againOf(card.entry.item))), remove());
  const gain = card.gain === null ? null : card.verdict !== 'same' ? signed(card.gain) : Math.abs(card.gain) < 0.05 ? 'no change' : `${signed(card.gain, 1)}, may be luck`;
  return h('li', { class: `cd-row is-${card.state}${on ? ' is-on' : ''}` },
    h('label', { title: !on && full ? `At most ${MOST} beside each other` : null },
      h('input', { type: 'checkbox', checked: on, disabled: !on && full, 'data-key': `tick-${card.id}`, 'aria-label': `Compare ${card.name}`, onchange: (event) => tick(card.id, event.target.checked) }),
      h('b', { class: `cd-token${on ? ` is-${letter(at).toLowerCase()}` : ' is-empty'}`, 'aria-hidden': 'true' }, on ? letter(at) : ''),
      name,
      h('small', {}, card.id === 'base' ? 'As it is today' : BY[card.by]),
      h('span', { class: 'cd-bar', 'aria-hidden': 'true' }, h('i', { style: { width: `${((card.output ?? 0) / best) * 100}%` } })),
      h('span', { class: 'cd-out' }, h('b', {}, num(card.output, 1)), ' units'),
      gain !== null && h('em', { class: `is-${card.verdict}` }, gain)),
    canRemove(card.entry) && h('button', { type: 'button', class: 'ag-icon-btn is-small cd-delete', 'data-key': `delete-${card.id}`, title: 'Delete it', 'aria-label': `Delete ${card.name}`, disabled: state.busy, onclick: () => removeResult(actions, card.entry) }, icon('trash-2', 14)));
}
