// The Editor Agent's side of Line Edits (docs/planning/Scene and Review Plan.md, part 5b): the dock at the
// right of the line. The quick looks are the PartEditor's own nodes, laid out as in the build
// (editor-hud.js); what is bigger is said here: the plan with its yes, the documents to approve, how
// far it is, and the version beside the line you have.
//
//   new LineChat({ host, editor, room, section })     room: line-room.js; section: 'product', 'stations' or 'line'
//   chat.draw()                              on every change of the build
import { h, icon } from '../../common/dom.js';
import { EditorHud, botMark } from '../simulation/editor-hud.js';
import { compareRows, nameOf } from '../simulation/versions-model.js';
import { closedBy, effort, hasLimit, limitFor, limitOf, progress, spentOn, turnOf } from './line-model.js';

const LINE = {
  id: 'line',
  title: 'Line Edits',
  line: 'Change anything: the product, the stations, the robots, the numbers.',
  hello: 'What should change?',
  greeting: 'A new look I show you at once. For anything bigger I write a plan first, and start only after your yes.',
  placeholder: 'What should change?',
  wait: '',
};
/** What it asks in each section. */
const HELLO = { product: 'What should change in the product?', stations: 'What should change here?', line: 'What should change?' };
/** The rows shown at once; the others are one click away. */
const FIRST = new Set(['output', 'oee', 'scrap', 'contribution']);

const say = (tone, ...body) => h('div', { class: 'ag-ed-msg is-bot' }, h('span', { class: 'ag-ed-mini' }, botMark(16)), h('div', { class: `ag-ed-bubble le-say${tone ? ` is-${tone}` : ''}` }, body));
const asked = (request, parts = []) => h('div', { class: 'ag-ed-msg is-user' }, h('div', { class: 'ag-ed-bubble' }, request, parts.length > 0 && h('small', {}, parts.length > 3 ? `${parts.slice(0, 3).join(', ')} and ${parts.length - 3} more` : parts.join(', '))));
const button = (label, onclick, { name, primary = false, disabled = false } = {}) => h('button', { type: 'button', class: `pe-button${primary ? ' is-primary' : ''}`, disabled, onclick }, name && icon(name, 14), label);

export class LineChat extends EditorHud {
  constructor({ host, editor, room, section = 'line' }) {
    super({ host, editor, place: { ...LINE, hello: HELLO[section] }, onClose: () => {}, docked: true });
    this.room = room;
    this.past = h('div', { class: 'le-past' });
    this.flow = h('div', { class: 'le-flow', 'aria-live': 'polite' });
    this.examples = h('div', { class: 'le-examples' });
    this.tips.replaceWith(this.examples);
    this.scroll.insertBefore(this.past, editor.panel);
    this.scroll.append(this.flow);
    // The chosen parts sit with the words about them, right above the box.
    this.composer.querySelector('.ag-ed-wait').remove();
    this.composer.prepend(this.card);
    this.hintLine = h('p', { class: 'le-hint' }, h('b', {}, 'Click'), ' a part, ', h('b', {}, 'Shift + click'), ' to add more, or just write.');
    this.composer.prepend(this.hintLine);
    // An answer that arrives or grows is what they wait for: down to it.
    this.grows = new ResizeObserver(() => { if (editor.job) this.scroll.scrollTo({ top: this.scroll.scrollHeight }); });
    this.grows.observe(editor.panel);
  }

  sync() {
    super.sync();
    if (!this.shown || !this.room) return;
    this.room.bigger();
    this.room.letGo();
    const { editor } = this;
    const chosen = editor.active && Boolean(editor.path);
    if (this.card.hidden === chosen) this.card.hidden = !chosen;
    this.hintLine.hidden = chosen || Boolean(editor.closed);
  }

  dispose() {
    this.grows.disconnect();
    super.dispose();
  }

  // ---- What is said ------------------------------------------------------------------------------

  draw() {
    const { build, busy, sending } = this.room.state;
    const now = turnOf(build);
    const { editor } = this;
    const closed = closedBy(now, build.busy);
    if (editor.closed !== closed) { editor.closed = closed; if (editor.active) editor.renderPanel(); }
    // A look that was answered is said here until the next request.
    const look = build.lineEdits?.turn;
    const log = [...build.lineEdits?.log ?? [], ...(look?.status === 'visual' && look.message && !editor.job ? [{ ...look, answer: look.message }] : [])];
    const key = JSON.stringify([now.turn, now.draft && [now.draft.revision, now.draft.status, now.draft.waiting, now.draft.test?.phase, now.draft.test?.status, now.draft.proposal?.message, now.draft.full?.phase, now.draft.full?.doing, now.draft.full?.limitUsd], build.versions?.run?.events?.length, log.length, log.at(-1)?.answer, busy, sending, this.room.state.build.simulation?.runMode, this.room.showing, editor.state?.edits?.length]);
    if (key === this.drawn) return;
    this.drawn = key;
    const atEnd = this.scroll.scrollHeight - this.scroll.scrollTop - this.scroll.clientHeight < 80;
    const open = [...this.flow.querySelectorAll('details')].map((node) => node.open);
    // Half a sentence is not lost because the line went on.
    const typed = this.flow.querySelector('[data-keep]');
    const kept = typed && { id: typed.dataset.keep, value: typed.value, focus: document.activeElement === typed };
    this.past.replaceChildren(...log.slice(-6).flatMap((one) => [asked(one.request, one.parts), one.answer && say('past', h('p', {}, one.answer))].filter(Boolean)));
    const nodes = now.turn ? this.nodesOf(now) : [];
    this.flow.replaceChildren(...nodes);
    [...this.flow.querySelectorAll('details')].forEach((node, i) => { if (open[i] !== undefined) node.open = open[i]; });
    const field = kept && this.flow.querySelector(`[data-keep="${kept.id}"]`);
    if (field) { field.value = kept.value; field.dispatchEvent(new Event('input')); if (kept.focus) field.focus({ preventScroll: true }); }
    this.el.classList.toggle('has-talk', Boolean(now.turn) || log.length > 0);
    this.examples.replaceChildren(...this.exampleList());
    if (nodes.length && (atEnd || this.saidFor !== now.turn.status)) {
      this.saidFor = now.turn.status;
      // A plan is read from its top.
      requestAnimationFrame(() => (nodes.at(-1).offsetHeight > this.scroll.clientHeight ? this.scroll.scrollTo({ top: nodes.at(-1).getBoundingClientRect().top - this.scroll.getBoundingClientRect().top + this.scroll.scrollTop - 14 }) : this.scroll.scrollTo({ top: this.scroll.scrollHeight })));
    }
  }

  /** Three things to try, in the words of what is open. */
  exampleList() {
    const { spec } = this.room.state.build;
    const { product, stations } = spec.current;
    const thing = product.name.split(' ').at(-1);
    const here = this.room.view?.stations.find(({ folder }) => folder === this.room.at);
    const part = this.room.view?.stations.flatMap((station) => station.spec.products.flatMap((one) => one.parts ?? [])).find(({ name }) => name && !/hole/i.test(name))?.name.toLowerCase();
    const machine = here?.spec.equipment[0]?.name?.toLowerCase();
    const list = this.room.at === 'product' ? [`Make the ${thing} dark blue`, part && `Make the ${part} thicker`, `Give the ${thing} rounded corners`]
      : here ? [machine && `Make the ${machine} orange`, `Make ${here.code} two seconds faster`, `Add a quality check after ${here.code}`]
        : [`Make the ${thing} dark blue`, `The belt after ${stations[0].code} holds 4`, `Add a quality check after ${stations[Math.min(1, stations.length - 1)].code}`];
    return list.filter(Boolean).map((text) => h('button', { type: 'button', onclick: () => this.write(text) }, text, icon('corner-down-left', 14)));
  }

  write(text) {
    const { request } = this.editor;
    if (request.disabled) return;
    request.value = text;
    this.editor.renderActions();
    request.focus({ preventScroll: true });
  }

  nodesOf({ turn, draft }) {
    const { room } = this;
    const { state, actions } = room;
    const off = Boolean(state.busy);
    const head = turn.request ? [asked(turn.request, turn.parts)] : [];
    const stop = button('Stop', () => actions.lineStop(), { name: 'circle-stop' });
    const drop = (label = 'Throw it away') => button(label, () => room.discard(), { disabled: off });
    switch (turn.status) {
      case 'reading': return [...head, say('', h('p', { class: 'le-working' }, 'Reading your request and looking through the line'), h('div', { class: 'le-buttons' }, stop))];
      case 'asks': return [...head, say('ask', h('p', {}, turn.message), turn.options.length > 0 && h('div', { class: 'le-options' }, turn.options.map((option) => button(option.label, () => room.pick(turn, option), { disabled: off }))))];
      case 'plan': return [...head, this.planCard(turn, off)];
      case 'approve': return [...head, this.documentsCard(turn, draft, off)];
      case 'making': return [...head, say('', this.steps(turn, draft), h('div', { class: 'le-buttons' }, stop))];
      case 'made': return [...head, this.madeCard(turn, draft, off)];
      case 'begun': return [say('', h('p', {}, `I have your ${draft.steps.length > 1 || draft.steps[0].text.includes('; ') ? 'changes' : 'change'} from the simulation: ${draft.steps.map(({ text }) => text).join('; ')}. Shall I make version ${draft.n} with ${draft.steps.length > 1 || draft.steps[0].text.includes('; ') ? 'them' : 'it'}? You see it in 3D, then compare it with your line before it is saved.`), h('div', { class: 'le-buttons' }, drop(), button('Make it', () => actions.lineAgain(), { primary: true, disabled: off })))];
      default: {
        const more = draft?.full && this.limitField(Math.min(15, Math.max(draft.full.limitUsd, Math.ceil(spentOn(draft) + 2))), 'more');
        const again = button('Try again', () => actions.lineAgain(more ? { limitUsd: more.value() } : {}), { disabled: off });
        more?.needs(again);
        return [...head, say(turn.status === 'failed' ? 'bad' : 'ask', h('p', {}, turn.message), draft?.steps.length > 0 && [this.steps(turn, draft), more && h('p', { class: 'le-spent' }, `Used so far: $${spentOn(draft).toFixed(2)}`), more?.node, h('div', { class: 'le-buttons' }, drop(), again)])];
      }
    }
  }

  /** The most a change may cost: { node, value(), needs(button) }. The button waits for a limit that can be used. */
  limitField(value, id) {
    const input = h('input', { type: 'text', inputmode: 'decimal', value: String(value), 'data-keep': id, 'aria-label': 'The most it may cost, in dollars', size: 4 });
    const wrong = h('small', { hidden: true }, 'From $0.50 to $15');
    const buttons = [];
    const check = () => { const ok = limitOf(input.value) !== null; wrong.hidden = ok; buttons.forEach(([node, off]) => { node.disabled = off || !ok; }); };
    input.addEventListener('input', check);
    return { node: h('label', { class: 'le-limit' }, h('span', {}, 'Stop at'), h('span', { class: 'le-money' }, '$', input), wrong), value: () => limitOf(input.value), needs: (node) => { buttons.push([node, node.disabled]); check(); } };
  }

  planCard({ plan }, off) {
    const { actions, unsaved } = this.room;
    const limit = hasLimit(plan) ? this.limitField(limitFor(plan), 'limit') : null;
    const yes = plan.ready && !unsaved && button('Yes, make it', () => actions.lineYes(limit ? { limitUsd: limit.value() } : {}), { primary: true, name: 'check', disabled: off });
    if (yes) limit?.needs(yes);
    return h('article', { class: 'le-card le-plan' },
      h('header', {}, h('span', {}, 'The plan'), h('h3', {}, plan.title)),
      plan.message && h('p', { class: 'le-lede' }, plan.message),
      // One change alone is the title already.
      !(plan.where.length === 1 && plan.where[0].items.length === 1 && plan.where[0].items[0] === plan.title) && h('dl', { class: 'le-where' }, plan.where.map(({ code, items }) => [h('dt', {}, code), h('dd', {}, items.map((text) => h('span', {}, text)))])),
      plan.pace.length > 0 && h('ul', { class: 'le-pace' }, plan.pace.map(({ code, before, after }) => h('li', {}, h('b', {}, code), h('span', {}, `${before} s`), icon('arrow-right', 13), h('strong', {}, `${after} s`), h('em', {}, 'a unit')))),
      plan.more.length > 0 && h('p', { class: 'le-more' }, h('b', {}, 'Also needed: '), plan.more.join(', ')),
      plan.documents.length > 0 && h('details', {}, h('summary', {}, `${plan.documents.length} ${plan.documents.length === 1 ? 'place' : 'places'} in the documents`), h('dl', { class: 'le-where' }, plan.documents.map(({ code, text }) => [h('dt', {}, code), h('dd', {}, h('span', {}, text))]))),
      h('details', {}, h('summary', {}, 'Who does it'), h('ul', { class: 'le-who' }, plan.who.map((text) => h('li', {}, text)))),
      h('p', { class: 'le-effort' }, icon('hourglass', 15), effort(plan)),
      yes && limit?.node,
      plan.ready && unsaved > 0 && h('p', { class: 'le-notyet' }, icon('info', 15), h('span', {}, `Save the ${unsaved === 1 ? 'look' : `${unsaved} looks`} you kept first. This change is made from the line that is saved.`)),
      !plan.ready && h('p', { class: 'le-notyet' }, icon('info', 15), h('span', {}, plan.why)),
      h('footer', { class: 'le-buttons' }, button(plan.ready ? 'No, leave it' : 'Close the plan', () => actions.lineNo(), { disabled: off }), yes, plan.ready && unsaved > 0 && button('Compare and save', () => this.room.compare(), { primary: true, name: 'git-compare-arrows', disabled: off })));
  }

  steps(turn, draft) {
    const { run } = this.room.state.build.versions ?? {};
    const mark = { done: 'check', now: 'loader-circle', next: null, bad: 'x' };
    return h('ol', { class: 'le-steps' }, progress({ turn, draft, run }).map(({ name, state, text }) => h('li', { class: `is-${state}` }, h('i', { 'aria-hidden': 'true' }, mark[state] && icon(mark[state], 13)), h('div', {}, h('b', {}, name), h('span', {}, text)))));
  }

  documentsCard(turn, draft, off) {
    const { proposal } = draft;
    const never = proposal.affects.label === 'no' || proposal.problems.length > 0;
    const words = draft.full && h('textarea', { rows: 2, 'data-keep': 'correct', placeholder: 'Not quite? Say what should be different.', 'aria-label': 'What should be different in the documents' });
    const send = words && button('Correct them', () => this.room.actions.lineCorrect(words.value.trim()), { disabled: true });
    words?.addEventListener('input', () => { send.disabled = off || !words.value.trim(); });
    const differs = proposal.differs ?? [];
    return h('article', { class: 'le-card' },
      differs.length > 0 && h('div', { class: 'le-differs', role: 'alert' }, icon('circle-alert', 17), h('div', {}, h('b', {}, 'This is not what you asked for'), differs.map((text) => h('p', {}, text)))),
      h('header', {}, h('span', {}, 'Documents to approve'), h('h3', {}, turn.plan?.title ?? proposal.request)),
      proposal.message && h('p', { class: 'le-lede' }, proposal.message),
      h('dl', { class: 'le-where is-documents' }, proposal.affects.items.map(({ code, text, why }) => [h('dt', {}, code), h('dd', {}, h('span', {}, text), why && h('small', {}, why))])),
      proposal.problems.length > 0 && h('p', { class: 'le-notyet is-bad' }, icon('circle-alert', 15), h('span', {}, proposal.problems[0])),
      words && h('div', { class: 'le-correct' }, words, send),
      h('footer', { class: 'le-buttons' }, button('Reject', () => this.room.actions.lineApprove(false), { disabled: off, primary: differs.length > 0 }), button(differs.length ? 'Approve it anyway' : 'Approve and go on', () => this.room.actions.lineApprove(true), { primary: !differs.length, name: 'check', disabled: off || never })));
  }

  madeCard(turn, draft, off) {
    const { room } = this;
    const { build } = room.state;
    const result = compareRows(draft.test.compare);
    const table = (rows) => h('table', { class: 'le-table' }, h('tbody', {}, rows.map((row) => h('tr', {}, h('th', { scope: 'row' }, row.name), h('td', {}, row.before), h('td', {}, row.after), h('td', { class: `is-${row.tone}` }, row.difference)))));
    const [first, rest] = [true, false].map((want) => result.rows.filter(({ key }) => FIRST.has(key) === want));
    const side = (id, label) => h('button', { type: 'button', 'aria-pressed': String(room.showing === id), disabled: off || !room.view?.draft, onclick: () => room.show(id) }, label);
    return h('article', { class: 'le-card is-made' },
      h('header', {}, h('span', {}, `Version ${draft.n}, all ${draft.test.checks.length} checks passed`), h('h3', {}, turn.plan?.title ?? draft.steps.map(({ text }) => text).join('; '))),
      draft.full?.message && h('p', { class: 'le-lede' }, draft.full.message),
      draft.full?.review && h('div', { class: 'le-review' }, h('p', {}, h('b', {}, draft.full.review.seen ? 'Visual reviewer: ' : ''), draft.full.review.message), draft.full.review.findings.length > 0 && h('ul', {}, draft.full.review.findings.map(({ what, repaired }) => h('li', {}, what, repaired && h('em', {}, ' Repaired.'))))),
      h('div', { class: 'le-sides', role: 'group', 'aria-label': 'In 3D' }, side('now', 'The line you have'), side('draft', `Version ${draft.n}`)),
      h('p', { class: 'le-lede' }, `The same shift, run 30 times: ${nameOf(build.versions.list, draft.parent)}, then version ${draft.n}.`),
      table(first),
      rest.length > 0 && h('details', {}, h('summary', {}, 'The other numbers'), table(rest)),
      draft.full && h('p', { class: 'le-spent' }, `It cost $${spentOn(draft).toFixed(2)}`),
      h('footer', { class: 'le-buttons' }, button('Throw it away', () => room.discard(), { disabled: off }), button('Compare and save', () => room.compare(), { primary: true, name: 'git-compare-arrows', disabled: off })));
  }
}
