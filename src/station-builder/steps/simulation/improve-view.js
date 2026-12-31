// Improve: three ways to a better line, one open at a time. Whatever is run lands in "My configurations".
import { h } from '../../common/dom.js';
import { wayArt } from './art.js';
import { analystView } from './analyst-view.js';
import { changeView } from './lab.js';
import { optimizerView } from './optimizer.js';

export const WAYS = [
  ['change', 'Change it myself', 'Pick a part, turn its dials, add a machine'],
  ['analyst', 'Ask the Analyst', 'An agent that knows your line, ready for questions'],
  ['optimizer', 'Find the best settings', 'Name a goal and let the search get there'],
];

/** What waits behind a way: a plan to approve, a report, a search going on. */
function waits(sim) {
  const { analyst, optimizer } = sim;
  const searching = [optimizer.last, optimizer.last?.four].some((run) => run?.status === 'running');
  return {
    analyst: analyst?.status === 'planned' && !analyst.problems?.length ? 'Plan waits for your yes' : ['thinking', 'running', 'writing'].includes(analyst?.status) ? 'At work' : analyst?.status === 'reported' ? 'Report ready' : null,
    optimizer: searching ? 'Searching' : optimizer.words?.settings ? 'Waits for your yes' : optimizer.last?.status === 'done' ? 'Result ready' : null,
  };
}

/** The one thing on Improve that waits for you or works, for the place's own mark at the top. */
export function improveMark(sim) {
  const { analyst, optimizer } = waits(sim);
  return [analyst, optimizer].find((text) => /yes/.test(text ?? '')) ? 'wait' : [analyst, optimizer].some((text) => ['At work', 'Searching'].includes(text)) ? 'busy' : null;
}

export function improveView(state, sim, results, actions) {
  const way = WAYS.some(([id]) => id === state.simWay) ? state.simWay : 'change';
  const said = waits(sim);
  return h('div', { class: 'im' },
    h('div', { class: 'im-ways', role: 'group', 'aria-label': 'How to improve the line' }, WAYS.map(([id, label, text]) => h('button', { type: 'button', class: `is-${id}`, 'aria-pressed': String(id === way), onclick: () => { state.simWay = id; actions.repaint(); } },
      h('span', { class: 'im-way-art' }, wayArt(id)),
      h('span', { class: 'im-way-words' }, h('b', {}, label), h('small', {}, text), said[id] && h('em', { class: /yes/.test(said[id]) ? 'is-wait' : ['At work', 'Searching'].includes(said[id]) ? 'is-busy' : '' }, said[id]))))),
    way === 'change' ? changeView(state, sim, results, actions) : way === 'analyst' ? analystView(state, sim, results, actions) : optimizerView(state, sim, results, actions));
}
