// What the checks found in the documents, where the user reads it and answers it:
//   problemsNotice   under the title, above the documents: what can't work, in plain words, each with
//                    its step (a click opens it there), "Try to fix again" for all of them and "Tell
//                    it how" for one, in the user's own words. Both go to the Spec writer, whose
//                    answer comes back as a proposed change
//   changedNotice    what the Spec writer does another way than asked, to read before approving
//   stillWrong       in a proposed change: what it settles, and what the checks would still find
//   stepProblem      the same problem in the Process tab, at its step
// The sentences come from common/check-words.js; the check's own text is under "Technical details".
import { h, icon } from '../../common/dom.js';
import { fixRequest, problemWords, tellRequest } from '../../common/check-words.js';
import './check-notices.css';

/** How many show before "Show all". */
const FEW = 5;
/** What is typed and not sent yet, by build and problem: the page redraws while it is written. */
const drafts = new Map();

const things = (n, one, many) => (n === 1 ? one : many.replace('#', String(n)));

/** The mark, the title and its sentence, and what can be done, at the head of a notice. */
const head = (ic, title, text, actions = null) => h('header', { class: 'cn-head' },
  h('span', { class: 'cn-mark' }, icon(ic, 20)),
  h('div', { class: 'cn-words' }, h('h2', {}, title), h('p', {}, text)),
  actions && h('div', { class: 'cn-actions' }, actions));

const facts = (problem, { step = true } = {}) => [step && problem.step && `Step ${problem.step.n}${problem.step.name ? `: ${problem.step.name}` : ''}`, problem.place, ...problem.facts].filter(Boolean).join(' · ');

/** The check's own text, for who wants it. */
const technical = (problems) => h('details', { class: 'cn-more' },
  h('summary', {}, icon('chevron-down', 14), 'Technical details'),
  h('ul', {}, problems.map(({ raw }) => h('li', {}, raw))));

/**
 * `s` is the documents as they stand ({ problems, thread, runsOn }), `docs` what they can be about.
 * `onShow(problem)` opens a problem where it is.
 */
export function problemsNotice(s, state, actions, { docs, onShow = null }) {
  // A proposed change says itself what it settles; until it is accepted or not, nothing else is asked.
  if (!s.problems.length || s.proposal) return null;
  const problems = s.problems.map((raw) => problemWords(raw, docs));
  const line = docs.some(({ doc }) => doc === 'line');
  const saved = s.runsOn === 'mock';
  const shown = state.allProblems ? problems : problems.slice(0, FEW);
  const last = (s.thread ?? []).at(-1);
  const count = problems.length;

  return h('section', { class: 'cn is-wrong', 'aria-label': 'What the checks found', 'aria-busy': String(Boolean(state.busy)) },
    head('triangle-alert', things(count, 'One thing can’t work as written', '# things can’t work as written'),
      saved ? `Until ${things(count, 'it is', 'they are')} fixed, ${line ? 'the line' : 'the station'} can’t be approved. This is a saved run, so its Spec writer can’t fix anything new.`
        : `${things(count, 'It has', 'They have')} to be fixed before you approve. Let the Spec writer try again, or tell it how. You see every change before it counts.`,
      !saved && h('button', { type: 'button', class: 'ag-btn is-primary', disabled: state.busy, onclick: () => actions.specChange(fixRequest(s.problems)) }, icon('refresh-ccw', 16), 'Try to fix again')),
    state.busy
      ? h('p', { class: 'cn-said is-busy', role: 'status' }, h('span', { class: 'ag-wspin' }), 'The Spec writer is working on it. Its change comes back here for you to accept or discard.')
      : last?.outcome === 'none' && last.message && h('p', { class: 'cn-said', role: 'status' }, icon('message-square-reply', 15), h('span', {}, h('strong', {}, 'The Spec writer changed nothing: '), last.message)),
    h('ul', { class: 'cn-list' }, shown.map((problem) => problemRow(problem, { state, actions, saved, onShow }))),
    h('footer', { class: 'cn-foot' },
      count > shown.length && h('button', { type: 'button', class: 'ag-link-btn', onclick: () => { state.allProblems = true; actions.repaint(); } }, `Show all ${count}`),
      technical(problems)));
}

function problemRow(problem, { state, actions, saved, onShow }) {
  const telling = !saved && state.telling === problem.key;
  const toggle = () => { state.telling = telling ? null : problem.key; actions.repaint(); if (!telling) document.querySelector('.cn-tell textarea')?.focus(); };
  return h('li', { class: `cn-item${telling ? ' is-telling' : ''}` },
    problem.code && h('span', { class: 'cn-code' }, problem.code),
    h('div', { class: 'cn-what' },
      h('strong', {}, problem.title),
      h('span', {}, facts(problem))),
    h('div', { class: 'cn-do' },
      onShow && problem.doc && h('button', { type: 'button', class: 'ag-btn is-small is-ghost', onclick: () => onShow(problem) }, problem.step ? 'Show the step' : 'Show it'),
      !saved && h('button', { type: 'button', class: `ag-btn is-small${telling ? ' is-on' : ''}`, 'aria-expanded': String(telling), disabled: state.busy, onclick: toggle }, icon('pencil-line', 14), 'Tell it how')),
    telling && tellForm(problem, state, actions));
}

/** The user's own words for one problem. */
function tellForm(problem, state, actions) {
  const key = `${state.build?.id}/${problem.key}`;
  const box = h('textarea', { rows: 2, maxlength: '1500', 'aria-label': 'How the Spec writer should fix it', placeholder: 'For example: open the door before the arm goes in' });
  box.value = drafts.get(key) ?? '';
  const send = h('button', { type: 'submit', class: 'ag-btn is-small is-primary', disabled: state.busy || !box.value.trim() }, icon('send', 13), 'Send to the Spec writer');
  const typed = () => { drafts.set(key, box.value); send.disabled = state.busy || !box.value.trim(); };
  const go = async (event) => {
    event?.preventDefault();
    const text = box.value.trim();
    if (!text || state.busy) return;
    if (await actions.specChange(tellRequest(problem, text))) { drafts.delete(key); state.telling = null; actions.repaint(); }
  };
  box.addEventListener('input', typed);
  box.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') { state.telling = null; actions.repaint(); }
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) go(event);
  });
  return h('form', { class: 'cn-tell', onsubmit: go },
    h('label', {}, 'How should it be fixed? ', h('span', {}, 'Use your own words.')),
    box,
    h('div', { class: 'cn-tell-foot' },
      problem.idea && h('button', { type: 'button', class: 'cn-idea', title: 'Puts this in the box, to send or to change', onclick: () => { box.value = problem.idea; typed(); box.focus(); } }, icon('lightbulb', 14), h('span', {}, h('b', {}, 'An idea: '), problem.idea)),
      send));
}

/** What is done another way than asked, by document. */
export function changedNotice(changes, pick) {
  if (!changes.length) return null;
  const docs = [...new Map(changes.map((change) => [change.doc, change])).values()];
  const decide = changes.some((change) => change.decide);
  return h('section', { class: 'cn is-changed', 'aria-label': 'Done another way than you asked' },
    head('git-compare-arrows', things(changes.length, 'One thing is done another way than you asked', '# things are done another way than you asked'),
      decide ? 'What you asked can’t physically work, and for some of it the result is different. Read it before you approve.' : 'What you asked can’t physically work that way. The result stays the same.',
      docs.map(({ doc, code }) => h('button', { type: 'button', class: 'ag-btn is-small', onclick: () => pick(doc) }, `Read it in ${code}`, icon('arrow-right', 14)))));
}

/** In a proposed change: how many of the problems it settles, and what it would leave. */
export function stillWrong(proposal, before, docs) {
  const left = proposal.problems ?? [];
  if (!left.length) return before ? h('p', { class: 'cn-settled' }, icon('shield-check', 16), things(before, 'This change fixes what the checks found.', 'This change fixes all # things the checks found.')) : null;
  const problems = left.map((raw) => problemWords(raw, docs));
  return h('div', { class: 'cn is-wrong is-inside' },
    head('triangle-alert', things(left.length, 'With this change, one thing still can’t work', 'With this change, # things still can’t work'), 'You can apply it and go on from there, or discard it and say what to do instead.'),
    h('ul', { class: 'cn-list' }, problems.slice(0, FEW).map((problem) => h('li', { class: 'cn-item' }, problem.code && h('span', { class: 'cn-code' }, problem.code),
      h('div', { class: 'cn-what' }, h('strong', {}, problem.title), h('span', {}, facts(problem)))))),
    h('footer', { class: 'cn-foot' }, left.length > FEW && h('span', {}, `and ${left.length - FEW} more`), technical(problems)));
}

/** At its step in the Process tab. */
export const stepProblem = (problem) => h('p', { class: 'cn-at' }, icon('triangle-alert', 14), h('span', {}, `${problem.title}.`, problem.facts.length > 0 && h('small', {}, ` ${upperFirst(problem.facts.join(' · '))}`)));
const upperFirst = (text) => text.replace(/^[a-z]/, (letter) => letter.toUpperCase());
