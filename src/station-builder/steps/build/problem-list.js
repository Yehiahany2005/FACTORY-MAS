// A station's list of problems (docs/planning/Scene and Review Plan.md, part 1), as the page shows it:
// the questions only you can answer, what is still open with a box for your words, then (folded)
// what was fixed and what turned out not to be real, each with its proof. The list itself is
// written by the program (agent/review/problems.mjs); what you say here goes to the server.
//
//   problemList({ step, review, record, state, actions, onShow })
//     onShow(problem)   shows the problem in the 3D view (leave it out when there is none)
import { fileUrl } from '../../common/api.js';
import { h, icon } from '../../common/dom.js';
import { shotStrip } from '../../common/gallery.js';
import { problemCountsText, problemGroups, problemProof } from '../../common/model.js';

/** What is typed and not sent yet, by build, step and problem: the page redraws while a build runs. */
const drafts = new Map();

/** The reviewer names its pictures by file; here they stand under its words. */
const withoutFiles = (text) => String(text).replace(/\b[\w./-]+\.(?:png|jpe?g)\b/g, 'the picture').replace(/^the picture/, 'The picture');

const SOURCE = { contact: 'measured', check: 'checked by code', reviewer: 'seen by the reviewer', you: 'you saw it' };

export function problemList({ step, review, record, state, actions, onShow = null }) {
  const problems = review?.problems;
  if (!problems) return null;
  const { questions, open, fixed, closed, notShown } = problemGroups(problems);
  // Nothing can be said while the loop works on this list, or on a saved run (no fixer behind it).
  const quiet = review.status === 'running' || record.runsOn === 'mock';
  const with_ = { step, review, state, actions, onShow, quiet };
  return h('section', { class: 'ag-pl', 'aria-label': `Problems of ${step.code}` },
    h('h3', {}, icon('list-checks', 14), 'Problems', h('small', {}, problemCountsText(review.counts, review.status === 'running'))),
    questions.length > 0 && h('ul', { class: 'ag-pl-list' }, questions.map((one) => problemRow(one, with_))),
    open.length > 0 && h('ul', { class: 'ag-pl-list' }, open.map((one) => problemRow(one, with_))),
    fixed.length > 0 && folded('shield-check', `${fixed.length} fixed`, 'fixed', fixed, with_),
    closed.length > 0 && folded('eye-off', `${closed.length} checked and closed: not real`, 'closed', closed, with_),
    notShown.length > 0 && folded('scan-eye', `${notShown.length} not shown clearly`, 'notShown', notShown, with_),
    !quiet && addRow(with_));
}

function folded(ic, title, key, list, with_) {
  return h('details', { class: 'ag-station-notes', 'data-keep': `${with_.step.key}:${key}` },
    h('summary', {}, icon(ic, 14), title),
    h('ul', { class: 'ag-pl-list' }, list.map((one) => problemRow(one, with_))));
}

function problemRow(problem, { step, review, state, actions, onShow, quiet }) {
  const { before, after, tries } = problemProof(problem);
  const say = (what, more = {}) => actions.problemSay({ step: step.key, do: what, id: problem.id, ...more });
  // Not confirmed yet: while the loop works it is still being checked, then it is your question.
  const checking = problem.state === 'found' && review.status === 'running' && !problem.ask;
  const question = problem.state === 'found' && !checking;
  const small = (label, iconName, onclick, title) => h('button', { type: 'button', class: 'ag-btn is-small', disabled: state.busy, title, onclick }, icon(iconName, 13), label);
  const pictures = [...(before?.shots ?? []), ...(after?.shots ?? [])];
  return h('li', { class: `ag-pl-item is-${question ? 'question' : checking ? 'checking' : problem.state}` },
    h('div', { class: 'ag-pl-top' },
      icon(question ? 'message-circle-question-mark' : checking ? 'scan-eye' : problem.state === 'fixed' ? 'check' : problem.state === 'notReal' ? 'eye-off' : 'triangle-alert', 14),
      h('strong', {}, problem.what),
      onShow && problem.time != null && h('button', { type: 'button', class: 'ag-link ag-pl-show', onclick: () => onShow(problem) }, icon('crosshair', 13), 'Show in 3D')),
    h('p', { class: 'ag-pl-meta' }, [SOURCE[problem.source], problem.time != null && `at ${problem.time} s`, problem.size === 'small' && 'small', problem.product && 'in the product itself', checking && 'being checked a second time'].filter(Boolean).join(' · ')),
    question && h('p', {}, problem.ask === 'document' ? 'The scene and the document disagree, and the document looks wrong. Which one is right?' : 'This was seen once and not checked a second time. Is it a problem?'),
    before?.text && before.text !== problem.what && h('p', { class: 'ag-pl-proof' }, withoutFiles(before.text)),
    problem.state === 'notShown' && h('p', { class: 'ag-pl-proof' }, 'No picture shows this clearly, even from other sides, so it counts as no problem. Look yourself if you like.'),
    problem.state === 'notReal' && problem.closed?.text && h('p', { class: 'ag-pl-proof' }, 'Closed: ', withoutFiles(problem.closed.text)),
    tries.length > 0 && h('p', { class: 'ag-pl-proof' }, `${tries.length === 1 ? 'Tried once' : `Tried ${tries.length} times`}: ${tries.at(-1).did.replace(/[.\s]*$/, '')}.`, after?.text && ` ${problem.state === 'fixed' ? 'Proof' : 'Result'}: ${withoutFiles(after.text)}`),
    (problem.words ?? []).length > 0 && h('p', { class: 'ag-pl-proof' }, 'Your words: ', problem.words.map(({ text }) => `“${text}”`).join(' ')),
    pictures.length > 0 && review.loop && shotStrip(pictures.map((shot) => ({ src: fileUrl(`${review.loop}/${shot}`), alt: problem.what })), { small: true }),
    !quiet && question && h('div', { class: 'ag-pl-actions' },
      small('Yes, fix it', 'wrench', () => say('reopen'), 'It joins the problems the fixer works on'),
      small('No, it is fine', 'check', () => say('fine'), 'It is closed')),
    !quiet && ['fixed', 'notReal', 'notShown'].includes(problem.state) && h('div', { class: 'ag-pl-actions' }, small(problem.state === 'notShown' ? 'It is a problem' : 'This is still a problem', 'rotate-ccw', () => say('reopen'), 'Opens it again for the fixer')),
    !quiet && ['open', 'real'].includes(problem.state) && wordsBox({ step, state, id: problem.id, label: `What should change: ${problem.what}`, placeholder: 'Say it in your words, for the next try', send: 'Add', onSend: (text) => say('words', { text }), more: small('It is fine', 'check', () => say('fine'), 'Closes it: you looked, and it is no problem') }));
}

/** Something you saw yourself. It joins the same list, and needs no confirming. */
const addRow = ({ step, state, actions }) => wordsBox({
  step, state, id: 'new', label: `Something else is wrong in ${step.code}`, placeholder: 'You see something else? Also a movement or a time: “the arm should wait less”', send: 'Add to the list',
  onSend: (text) => actions.problemSay({ step: step.key, do: 'add', text }),
});

function wordsBox({ step, state, id, label, placeholder, send, onSend, more = null }) {
  const key = `${state.build.id}/${step.key}/${id}`;
  const box = h('textarea', { rows: 1, maxlength: '1000', 'aria-label': label, placeholder });
  box.value = drafts.get(key) ?? '';
  const button = h('button', { type: 'button', class: 'ag-btn is-small', disabled: state.busy || !box.value.trim() }, icon('send', 13), send);
  const go = async () => {
    const text = box.value.trim();
    if (!text || state.busy) return;
    if (await onSend(text)) { drafts.delete(key); state.live?.(); }
  };
  box.addEventListener('input', () => {
    drafts.set(key, box.value);
    button.disabled = state.busy || !box.value.trim();
  });
  box.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
    event.preventDefault();
    go();
  });
  button.addEventListener('click', go);
  return h('div', { class: 'ag-pl-words' }, box, button, more);
}
