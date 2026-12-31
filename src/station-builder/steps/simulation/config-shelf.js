// My configurations: the shelf at the foot of the page. The line now, everything that was tried and
// what is saved; tick two or more and compare them.
import { h, icon, toast } from '../../common/dom.js';
import { againOf } from './lab-model.js';
import { goTo } from './places.js';
import { num, signed } from './sim-model.js';
import { MOST, comparedIds, shelfCards } from './workspace-model.js';

const BY = { you: 'Yours', analyst: 'The Analyst\'s', overview: 'An upgrade' };
const VERDICT = { better: 'better', worse: 'worse', same: 'unclear' };

/** Cards already on the shelf: a new one lands, the others stay as they are. */
const known = new Set();
let begun = null;

export function configShelf(state, sim, results, rows, actions) {
  const cards = shelfCards(sim, results);
  const picked = comparedIds(state.simPicked, rows);
  const chosen = new Set(state.simPicked?.length || state.simTab === 'compare' ? picked : ['base']);
  const { id: build } = state.build;
  if (begun !== build) { known.clear(); cards.forEach((card) => known.add(card.id)); begun = build; }
  const tick = (id, on) => { state.simPicked = on ? [...chosen, id] : [...chosen].filter((one) => one !== id); actions.repaint(); };
  const count = chosen.size;
  const list = h('ul', { class: 'cs-list' }, cards.map((card) => {
    const fresh = !known.has(card.id);
    known.add(card.id);
    return cardOf(card, { state, actions, fresh, on: chosen.has(card.id), full: count >= MOST, tick });
  }));
  // A repaint must not throw the shelf back to its start.
  list.scrollLeft = state.simShelfAt ?? 0;
  list.addEventListener('scroll', () => { state.simShelfAt = list.scrollLeft; }, { passive: true });
  queueMicrotask(() => { list.scrollLeft = state.simShelfAt ?? 0; });
  return h('section', { class: 'cs', 'aria-label': 'My configurations' },
    h('div', { class: 'cs-head' }, h('h2', {}, 'My configurations'), h('p', {}, count > 1 ? `${count} chosen` : cards.length > 1 ? 'Tick the ones to compare' : `Try a change: it lands here`)),
    list,
    h('div', { class: 'cs-do' },
      h('button', { type: 'button', class: 'ag-btn', onclick: () => { state.simWay = 'change'; goTo('improve'); } }, icon('plus', 15), 'New'),
      h('button', { type: 'button', class: 'ag-btn is-primary', disabled: count < 2, title: count < 2 ? 'Tick at least two' : null, onclick: () => goTo('compare') }, icon('git-compare-arrows', 15), 'Compare')));
}

function cardOf(card, { state, actions, fresh, on, full, tick }) {
  const cls = `cs-card is-${card.state}${on ? ' is-on' : ''}${fresh ? ' is-fresh' : ''}`;
  const name = h('strong', { title: card.name }, card.name);
  if (card.state === 'running') return h('li', { class: cls, 'aria-busy': 'true' }, name, h('span', { class: 'cs-note' }, icon('loader-circle', 13), 'Running'));
  if (card.state === 'failed') return h('li', { class: cls, title: card.error }, name, h('span', { class: 'cs-note is-bad' }, icon('circle-x', 13), card.error || 'It didn\'t run'));
  if (card.state === 'saved') {
    return h('li', { class: cls }, name,
      h('span', { class: 'cs-note' }, 'Saved, not run yet',
        h('button', { type: 'button', class: 'sw-link', disabled: state.busy, onclick: () => actions.simWhatIf({ saved: card.id }) }, 'Run it'),
        forget(card, state, actions)));
  }
  const again = card.state === 'old' && (card.by === 'overview' ? null : h('button', { type: 'button', class: 'sw-link', disabled: state.busy, onclick: () => actions.simWhatIf(againOf(card.entry.item)) }, 'Run it again'));
  if (card.state === 'old') return h('li', { class: cls }, name, h('span', { class: 'cs-note' }, 'From older settings', again));
  return h('li', { class: cls },
    h('label', { title: !on && full ? `At most ${MOST} beside each other` : card.id === 'base' ? 'The line as it is now' : BY[card.by] },
      h('input', { type: 'checkbox', checked: on, disabled: !on && full, 'aria-label': `Compare ${card.name}`, onchange: (event) => tick(card.id, event.target.checked) }),
      h('i', { 'aria-hidden': 'true' }, icon('check', 12)),
      name,
      h('span', { class: 'cs-out' }, h('b', {}, num(card.output, 1)), ' units'),
      card.gain !== null && h('em', { class: `is-${card.verdict}` }, card.verdict !== 'same' ? signed(card.gain) : Math.abs(card.gain) < 0.05 ? 'no change' : `${signed(card.gain, 1)}, ${VERDICT.same}`)));
}

const forget = (card, state, actions) => h('button', {
  type: 'button', class: 'sw-link', disabled: state.busy, 'aria-label': `Forget ${card.name}`,
  onclick: () => actions.simForget(card.id).then((done) => { if (done) toast(`Forgot "${card.name}"`); }),
}, 'Forget');
