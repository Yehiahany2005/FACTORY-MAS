// "Your changes", the last part of the Build step (docs/planning/Scene and Review Plan.md, part 5):
// every version saved on this line, newest first, each with what was asked, what it changed in the
// documents, its checks and its result beside the version before it. Any of them, and the original,
// opens in 3D and can be used again; going back removes nothing.
//
//   yourChanges(state, actions)      the whole part, or null while the line isn't finished
//   playsNote(record)                one line at the top: which version a saved run plays with
import { h, icon } from '../../common/dom.js';
import { openLook } from '../look/look-room.js';
import { compareRows, nameOf } from '../simulation/versions-model.js';
import './your-changes.css';

const when = (at) => (at ? new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
const capital = (text) => `${text[0].toUpperCase()}${text.slice(1)}`;

/** What a saved run plays with, when that is a version of yours. */
export function playsNote(record) {
  const saved = record.savedEdits;
  const used = saved?.versions.find((version) => version.n === saved.current);
  if (!used || used.n === 1) return null;
  return h('div', { class: 'ag-banner is-saved' }, icon('check', 16),
    h('p', {}, h('strong', {}, `Plays with your version ${used.n}. `), 'The recorded steps, their pictures and their documents are the original\'s. All your versions are at the end of this page.'));
}

/** The result beside the version it was made from: what really differs, or that nothing does. */
function result(item, list) {
  const before = nameOf(list, item.parent);
  if (item.kind === 'looks') return h('p', { class: 'yc-same' }, `The numbers stay those of ${before}: only how it looks changed.`);
  const mode = item.test?.compare?.seeds ? 'seeds' : 'deterministic';
  const rows = compareRows(item.test?.compare, mode)?.rows ?? [];
  if (!rows.length) return null;
  const differ = rows.filter((row) => row.tone !== 'same');
  if (!differ.length) return h('p', { class: 'yc-same' }, `One shift gives the same as ${before}${mode === 'seeds' ? ', over 30 random shifts' : ''}.`);
  return h('table', { class: 'yc-result' },
    h('caption', {}, `A shift, beside ${before}`),
    h('tbody', {}, differ.slice(0, 5).map((row) => h('tr', {}, h('th', { scope: 'row' }, row.name), h('td', {}, row.before), h('td', {}, row.after), h('td', { class: `is-${row.tone}` }, row.difference)))));
}

function checks(item) {
  const all = item.test?.checks ?? [];
  if (!all.length) return null;
  const good = all.filter((check) => check.ok).length;
  return h('details', { class: 'yc-checks', 'data-keep': `yc-${item.n}` },
    h('summary', {}, icon(good === all.length ? 'shield-check' : 'triangle-alert', 14), good === all.length ? `All ${all.length} checks passed` : `${good} of ${all.length} checks passed`),
    h('ul', {}, all.map((check) => h('li', { class: check.ok ? '' : 'is-bad' }, icon(check.ok ? 'check' : 'x', 13), h('span', {}, check.name, check.text && h('small', {}, check.text))))));
}

function row(item, versions, state, actions) {
  const { list } = versions;
  const used = item.n === versions.default;
  const original = item.n === 1;
  return h('li', { class: `yc-row${used ? ' is-used' : ''}` },
    h('div', { class: 'yc-mark', 'aria-hidden': 'true' }, original ? icon('factory', 18) : String(item.n)),
    h('div', { class: 'yc-body' },
      h('header', {},
        h('h3', {}, original ? 'The original' : item.name),
        used && h('span', { class: 'yc-used' }, 'In use'),
        h('time', {}, when(item.at))),
      original
        ? h('p', {}, 'The line as the crew built it. The steps, pictures and documents above are its own.')
        : h('ul', { class: 'yc-asked' }, item.changes.map((change) => h('li', {}, capital(String(change))))),
      !original && item.documents?.length > 0 && h('div', { class: 'yc-documents' }, h('strong', {}, 'In the documents'), h('ul', {}, item.documents.map((text) => h('li', {}, text)))),
      !original && result(item, list),
      checks(item)),
    h('div', { class: 'yc-actions' },
      h('button', { type: 'button', class: 'ag-btn is-small', onclick: () => openLook(state, actions, { at: 'line', version: item.n }) }, icon('box', 14), 'Open in 3D'),
      !used && h('button', { type: 'button', class: 'ag-btn is-small', disabled: state.busy || state.sending, onclick: () => actions.useVersion(item.n) }, icon(original ? 'rotate-ccw' : 'check', 14), original ? 'Go back to it' : 'Use this one')));
}

export function yourChanges(state, actions) {
  const { versions, build: record } = state.build;
  if (!versions || record.status !== 'passed') return null;
  const mine = versions.list.length - 1;
  return h('section', { class: 'yc', id: 'your-changes', 'aria-labelledby': 'yc-title' },
    h('header', { class: 'yc-head' },
      h('div', {},
        h('h2', { id: 'yc-title' }, 'Your changes'),
        h('p', {}, mine
          ? `The line is ${nameOf(versions.list, versions.default)} now${record.mock ? ', and this saved run plays with it from here on, also after Start over' : ''}. Going back to another one removes nothing.`
          : 'Nothing changed yet. The look of the product is changed here. The stations, the line and its numbers are changed in Line Edits, in the simulation.')),
      !mine && h('button', { type: 'button', class: 'ag-btn is-primary', onclick: () => openLook(state, actions, { at: 'product', editing: true }) }, icon('pencil-ruler', 16), 'Edit the product')),
    mine > 0 && h('ol', { class: 'yc-list' }, [...versions.list].sort((a, b) => b.n - a.n).map((item) => row(item, versions, state, actions))));
}
