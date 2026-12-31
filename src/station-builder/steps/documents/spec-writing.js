// The Documents step while the Spec writer writes (D35; a line: step 1.3, D43). Everything on it is real,
// from the server's progress record (pipeline.mjs writingProgress):
//   The set      a line's documents (doc-set.js): the whole line's across the top, a page for each station
//                hanging from it; which are written, which one is at work, which wait
//   The board    the document at work: who has it now (the model, plain code, or the model again with the
//                problems the checks found), since when, and its page
//   Reading      a finished document chosen from the set is read under it while the rest are written
// The set is the same one the finished documents have (line-docs.js), so nothing moves when they are done.
// Updates arrive several times a minute; they change the page in place (state.live).
import { h, icon } from '../../common/dom.js';
import { problemWords } from '../../common/check-words.js';
import { preparingNote, writingNow, writingRows } from '../../common/model.js';
import { mmss, slot, stepBoard } from '../build/build-floor.js';
import { docFacts, docSet, livePage } from './doc-set.js';
import { lineOverview } from './line-docs.js';
import { lineDrawing } from './line-sketch.js';
import { renderSpec } from './spec-cards.js';

const BUSY = ['writing', 'checking', 'repairing'];
const DOING = { writing: 'Writing', checking: 'Checking', repairing: 'Fixing' };
const NOTE = { waiting: 'Waiting', writing: 'Being written', checking: 'Being checked', repairing: 'Being fixed', done: 'Written and checked' };
const STATION_SAYS = ['Machines', 'Steps and their times', 'What the checks will test'];
const LINE_SAYS = ['The product and its stages', 'The stations in order', 'The layout', 'The belt'];
const sinceOf = (iso) => Date.parse(iso ?? '') || Date.now();
const capital = (text) => text.replace(/^./, (letter) => letter.toUpperCase());

export function writingView(state, actions) {
  const b = state.build;
  const waiting = preparingNote(b);
  const isLine = (b.spec?.progress?.items?.length ?? 1) > 1;
  const board = stepBoard();
  const parts = {
    isLine, board,
    status: h('p', { class: 'ag-work-status' }),
    set: h('div', {}),
    desk: h('div', { class: 'bf' }, board.el),
    reading: h('div', {}),
  };
  parts.putSet = slot(parts.set);
  parts.putReading = slot(parts.reading);
  const view = h('section', { class: 'ag-work ag-lb is-spec', 'aria-busy': 'true' },
    h('header', { class: 'ag-work-head ag-lb-head' },
      h('div', {},
        h('h1', {}, waiting?.title ?? (isLine ? 'Writing the line\'s documents' : 'Writing the station\'s document')),
        waiting && h('p', { class: 'ag-lede' }, waiting.lede),
        parts.status)),
    h('article', { class: 'dw' }, parts.set, parts.desk),
    parts.reading);

  const update = () => fill(parts, state, actions);
  update();
  state.live = update;
  // The clocks tick between updates.
  const timer = setInterval(() => {
    if (!view.isConnected) {
      if (Date.now() - (state.busySince ?? 0) > 2000) clearInterval(timer);
      return;
    }
    view.querySelectorAll('[data-since]').forEach((el) => { el.textContent = mmss(Date.now() - Number(el.dataset.since)); });
  }, 1000);
  return view;
}

/** Puts the latest progress into the view, in place. */
function fill(parts, state, actions) {
  const b = state.build;
  const progress = b.spec?.progress;
  const rows = writingRows(progress);
  const now = writingNow(progress);
  const docs = b.spec?.partial ?? [];
  const docOf = (row) => docs.find(({ code }) => code === row?.code);
  const started = sinceOf(progress?.startedAt ?? b.busy?.startedAt);
  const runsOn = b.spec?.runsOn === 'mock' ? 'a saved run' : `${b.spec?.model ? capital(b.spec.model) : 'Claude'}${b.spec?.runsOn === 'subscription' ? ', on your plan' : ''}`;

  parts.status.replaceChildren(...[h('span', { class: 'ag-live-dot' }), h('span', {}, now.text),
    h('span', { class: 'ag-clock', 'data-since': String(started) }, mmss(Date.now() - started)),
    h('span', { class: 'dw-money' }, `$${(progress?.spentUsd ?? 0).toFixed(2)} so far, ${runsOn}`)].filter(Boolean));

  // What the board is about: the document at work, or a waiting one you chose; a finished one is read instead.
  const active = now.active ?? rows.find(({ status }) => status !== 'done') ?? rows.at(-1);
  const chosen = rows.find(({ key }) => key === state.writingDoc && key !== active?.key);
  const read = docOf(chosen);
  const row = chosen && !read ? chosen : active;
  const pick = (key) => {
    state.writingDoc = key === active?.key ? null : key;
    state.lineDoc = docOf(rows.find((one) => one.key === key))?.doc ?? null; // still open when all are written
    fill(parts, state, actions);
  };

  if (parts.isLine) {
    const item = (one) => {
      const doc = docOf(one);
      const busy = BUSY.includes(one.status);
      return { key: one.key, code: one.code, name: doc?.current.meta?.name ?? one.name, state: busy ? 'busy' : one.status, note: NOTE[one.status], since: busy ? sinceOf(one.startedAt) : null, problems: one.status === 'done' ? one.problems : 0, facts: doc ? docFacts(doc) : null };
    };
    const line = rows.find(({ key }) => key === 'Line');
    const set = { line: item(line), stations: rows.filter(({ key }) => !['Line', 'Layout'].includes(key)).map(item), picked: read ? chosen.key : row?.key };
    const focused = parts.set.contains(document.activeElement) ? document.activeElement.dataset.doc : null;
    const scrolled = parts.set.firstElementChild?.scrollLeft ?? 0;
    if (parts.putSet(JSON.stringify(set), () => docSet({ ...set, onPick: pick }))) {
      const box = parts.set.firstElementChild;
      box.scrollLeft = scrolled;
      const page = parts.at !== set.picked && box.querySelector('.ds-page[aria-pressed="true"]');
      if (page) box.scrollLeft += Math.max(0, page.getBoundingClientRect().right + 22 - box.getBoundingClientRect().right) + Math.min(0, page.getBoundingClientRect().left - 22 - box.getBoundingClientRect().left);
      parts.at = set.picked;
      if (focused) parts.set.querySelector(`[data-doc="${focused}"]`)?.focus({ preventScroll: true });
    }
  }

  parts.desk.hidden = Boolean(read);
  if (row) parts.board.update(row.key, boardOf(row, { rows, docs, now, isLine: parts.isLine, pick }));
  showReading(parts, read, state, actions, { docs, pick, back: () => pick(active.key) });
}

/** The board about one document: who has it now, its page, and what it still goes through. */
function boardOf(row, { rows, docs, now, isLine, pick }) {
  const { key, status, found } = row;
  const line = docs.find(({ doc }) => doc === 'line')?.current;
  const entry = line?.stations?.find(({ code }) => code === row.code);
  const layout = key === 'Layout';
  const name = key === 'Line' ? 'the line\'s document' : layout ? 'all stations on the floor' : row.name;
  const busy = BUSY.includes(status);
  const before = rows[rows.indexOf(row) - 1];
  // Fixing shows only once the checks found something; after it the document is checked again.
  const fixes = status === 'repairing' || row.rounds > 0;
  const at = ['writing', 'checking', fixes && 'repairing', 'done'].filter(Boolean);
  const stages = [
    ['pencil-line', 'Writing it', key === 'Line' ? 'The whole line, from what you asked for' : 'The station, step by step'],
    ['shield-check', 'Checking it', 'Can it really work this way?'],
    fixes && ['wrench', 'Fixing it', 'What the check found is put right'],
    ['book-open', 'Ready for you', isLine ? 'You approve them all together' : 'Read it, change it, approve it'],
  ].filter(Boolean);
  const stateOf = (i) => (i === at.indexOf(status) ? 'now' : i < at.indexOf(status) || (at[i] === 'repairing' && status === 'checking') ? 'done' : 'next');
  return {
    key: `${key}:${busy ? status : 'still'}`, tone: status === 'repairing' ? 'wrong' : null, bot: busy ? 'spec' : null,
    title: busy ? `${DOING[status]} ${name}` : capital(name),
    sub: entry?.does ?? (layout ? 'Each station where the line\'s document puts it: do they fit, and do any overlap?' : row.does),
    text: busy ? { writing: 'The Spec writer is writing', checking: 'Checking that it can work', repairing: 'The Spec writer is correcting it' }[status] : status === 'done' ? 'Done' : before ? `Its turn comes after ${before.key === 'Line' ? 'the line\'s document' : before.code}` : 'It starts in a moment',
    since: busy ? sinceOf(row.startedAt) : null, limit: busy && !layout ? now.typical : null,
    picture: layout && line
      ? { key: 'layout', make: () => h('div', { class: 'dw-drawing' }, lineDrawing(line, docs, (id) => pick(docs.find(({ doc }) => doc === id)?.code))) }
      : { key: `${key}:${status}:${docs.length}:${Boolean(entry)}`, make: () => pageOf(row, { rows, docs, entry }) },
    strip: layout ? [] : stages.map(([ic, title, text], i) => ({ icon: ic, title, text, state: stateOf(i) })),
    body: { key: JSON.stringify([key, status, found]), make: () => (status === 'repairing' && found.length ? [h('ul', { class: 'dw-found' }, found.map((text) => problemWords(text, [{ doc: key, code: null, current: docs.find(({ code }) => code === row.code)?.current ?? null }])).map((one) => h('li', {}, icon('triangle-alert', 14), h('span', {}, `${one.title}.`, one.step?.name && h('small', {}, ` ${one.step.name}`)))))] : []) },
  };
}

function pageOf(row, { rows, docs, entry }) {
  const line = row.key === 'Line';
  const known = line ? LINE_SAYS.map((title) => [title, null]) : [...(entry ? [['Takes in, and hands on', `${entry.takes}, then ${entry.gives}`]] : []), ...STATION_SAYS.map((title) => [title, null])];
  return livePage({ code: row.code, name: line ? 'The whole line' : row.name, known, behind: docs.length, state: row.status, line: line ? rows.filter(({ key }) => !['Line', 'Layout'].includes(key)).map(({ code }) => code) : null });
}

/** A finished document, read only, while the others are written. */
function showReading(parts, doc, state, actions, { docs, pick, back }) {
  parts.putReading(JSON.stringify(doc ? [doc.code, doc.current.meta?.revision, state.specTab, docs.length] : null), () => {
    if (!doc) return [];
    const again = { ...actions, repaint: () => showReading(parts, doc, state, actions, { docs, pick, back }) };
    return [
      h('div', { class: 'dw-reading' }, h('span', {}, 'You can read it now. Changes and approval come when all are written.'), h('button', { type: 'button', class: 'ag-btn is-small', onclick: back }, icon('pencil-line', 14), 'Back to what is being written')),
      doc.doc === 'line'
        ? lineOverview(doc, docs, (id) => { const next = docs.find((one) => one.doc === id); if (next) pick(next.code); })
        : renderSpec(state, again, { doc: { ...doc, history: [], proposal: null }, embedded: true }),
    ];
  });
}
