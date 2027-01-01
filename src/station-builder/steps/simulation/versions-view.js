// The Versions page: every version of the line as a card of its own, with a picture of what changed, what was
// asked and what it changed; which one is in use, and deleting one. A new version isn't made here: that is
// Improve or the Editor Agent, and then Compare, the only place that saves one. One being made stands first until then.
import { ask } from '../../common/ask.js';
import { h, icon, notice, toast } from '../../common/dom.js';
import { finishedStage } from '../../common/model.js';
import { placePicture, stagePicture } from '../build/step-pictures.js';
import { openLook } from '../look/look-room.js';
import { editLine, goTo } from './places.js';
import { changeLabel } from './sim-parts.js';
import { compareRows, nameOf, nextOf, sceneOf, splitChange } from './versions-model.js';
import './versions.css';

const when = (at) => (at ? new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
const capital = (text) => `${text[0].toUpperCase()}${text.slice(1)}`;
const KIND = { built: ['factory', 'As it was built'], looks: ['scan-eye', 'Changes how it looks'], edit: ['pencil-ruler', 'Changes the line itself'] };
const SHOWN = 3;

export function versionsSection(state, sim, actions) {
  const { versions } = state.build;
  if (!versions) return notice({ iconName: 'lock', title: 'The line has no versions yet', body: 'Versions are made of a line that was built and passed its check.' });
  // A draft with nothing in it yet is only the moment before its first change.
  const draft = versions.draft && (versions.draft.steps.length || versions.draft.status !== 'editing') ? versions.draft : null;
  const { list } = versions;
  const used = list.find((item) => item.n === versions.default);
  const ask = state.verAsk ??= {};
  const context = { state, actions, versions, list, ask, set: (next) => { state.verAsk = next; actions.repaint(); } };
  return h('section', { class: 'vs', 'aria-label': 'Versions of the line' },
    h('header', { class: 'vs-head' },
      h('div', {}, h('h2', {}, list.length === 1 ? 'Only the original so far' : `${list.length} versions of this line`),
        h('p', {}, h('b', {}, used?.name ?? 'The original'), ' is the default: the simulation, the 3D and the documents all show it.')),
      h('div', { class: 'vs-new' },
        h('button', { type: 'button', class: 'ag-btn', onclick: () => { state.simWay = 'change'; goTo('improve'); } }, icon('sliders-horizontal', 15), 'New one from Improve'),
        h('button', { type: 'button', class: 'ag-btn', onclick: () => editLine() }, icon('bot', 15), 'New one with the Editor Agent'))),
    draft && draftCard(context, draft),
    list.length > 1 && family(context),
    h('ol', { class: 'vs-list' }, [...list].reverse().map((item) => card(context, item))),
    past(context));
}

// ---------- where each came from ----------

/** The versions in the order they were made, an arc from each to the one it was made from. */
function family({ list, versions }) {
  const x = (i) => ((i + 0.5) / list.length) * 100;
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  Object.entries({ viewBox: '0 0 100 30', preserveAspectRatio: 'none', 'aria-hidden': 'true' }).forEach(([key, value]) => svg.setAttribute(key, value));
  // The way from the original to the one in use is lit.
  const lit = new Set();
  for (let at = list.find((item) => item.n === versions.default); at && !lit.has(at.n); at = list.find((item) => item.n === at.parent)) lit.add(at.n);
  list.forEach((item, i) => {
    const from = list.findIndex((other) => other.n === item.parent);
    if (from < 0) return;
    const path = document.createElementNS(NS, 'path');
    const next = i - from === 1;
    path.setAttribute('d', next ? `M${x(from)} 28H${x(i)}` : `M${x(from)} 28C${x(from)} ${Math.max(2, 20 - (i - from) * 7)} ${x(i)} ${Math.max(2, 20 - (i - from) * 7)} ${x(i)} 28`);
    if (lit.has(item.n)) path.setAttribute('class', 'is-lit');
    svg.append(path);
  });
  return h('nav', { class: 'vs-family', 'aria-label': 'Go to a version', style: { '--n': list.length } }, svg,
    h('ol', {}, list.map((item) => h('li', { class: item.n === versions.default ? 'is-used' : lit.has(item.n) ? 'is-lit' : '' },
      h('button', { type: 'button', title: item.parent ? `Made from ${nameOf(list, item.parent)}` : null, onclick: () => document.getElementById(`version-${item.n}`)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' }) },
        h('i', { 'aria-hidden': 'true' }), h('span', {}, item.name), h('small', {}, item.n === versions.default ? 'Default' : when(item.at).split(',')[0]))))));
}

// ---------- one version ----------

function card(context, item) {
  const { versions, list } = context;
  const used = item.n === versions.default;
  const original = item.n === 1;
  const [mark, kind] = KIND[item.kind] ?? KIND.edit;
  return h('li', { class: `vs-card${used ? ' is-used' : ''}`, id: `version-${item.n}` },
    picture(context, item),
    h('div', { class: 'vs-body' },
      h('header', {},
        h('span', { class: 'vs-n', 'aria-hidden': 'true' }, original ? icon('factory', 19) : item.n),
        h('div', {}, h('h3', {}, item.name), h('p', {}, [item.parent && `Made from ${nameOf(list, item.parent)}`, when(item.at)].filter(Boolean).join(', '))),
        used && h('span', { class: 'vs-used' }, icon('check', 13), 'Default')),
      h('div', { class: 'vs-what' },
        h('p', { class: 'vs-kind' }, icon(mark, 14), kind),
        original ? h('p', { class: 'vs-asked' }, 'The line the crew built. Every other version goes back to it.')
          : h('ul', { class: 'vs-asked' }, item.changes.map((change) => h('li', {}, capital(String(change))))),
        item.reason && h('p', { class: 'vs-why' }, `Kept because: ${item.reason}`)),
      item.documents?.length > 0 && changed(context, item),
      !original && effect(item, list),
      actionsOf(context, item, used)));
}

/** What its documents say now, and said before. */
function changed({ state, actions }, item) {
  const open = state.verOpen ??= {};
  const all = open[item.n] || item.documents.length <= SHOWN + 1;
  return h('div', { class: 'vs-changed' },
    h('h4', {}, 'What changed', h('small', {}, `${item.documents.length} ${item.documents.length === 1 ? 'line' : 'lines'} of its documents`)),
    h('ul', {}, item.documents.slice(0, all ? undefined : SHOWN).map((text) => {
      const { where, from, to } = splitChange(text);
      return h('li', { class: where && from.length + to.length < 40 ? 'is-short' : '' }, where && h('span', { class: 'vs-where' }, where), where && h('del', {}, from), where && icon('arrow-right', 13), h('ins', {}, to));
    })),
    item.documents.length > SHOWN + 1 && h('button', { type: 'button', class: 'sw-link', 'aria-expanded': String(Boolean(all)), onclick: () => { open[item.n] = !open[item.n]; actions.repaint(); } }, all ? 'Show fewer' : `Show all ${item.documents.length}`));
}

/** What it did to the shift, beside the version it was made from. */
function effect(item, list) {
  const before = nameOf(list, item.parent);
  if (item.kind === 'looks') return h('p', { class: 'vs-same' }, icon('equal', 14), `The numbers stay those of ${before}.`);
  const differ = (compareRows(item.test?.compare)?.rows ?? []).filter((row) => row.tone !== 'same');
  const { mismatches, compared, checks = [] } = item.test ?? {};
  return h('div', { class: 'vs-effect' },
    h('h4', {}, `A shift, beside ${before}`),
    differ.length ? h('ul', {}, differ.slice(0, 4).map((row) => h('li', { class: `is-${row.tone}` }, h('span', {}, row.name), h('b', {}, row.difference), h('small', {}, row.before, icon('arrow-right', 11), row.after))))
      : h('p', { class: 'vs-same' }, icon('equal', 14), `No clear difference from ${before}, over 30 runs.`),
    checks.length > 0 && h('p', { class: `vs-checks${checks.every((check) => check.ok) ? '' : ' is-bad'}`, title: checks.map((check) => `${check.name}: ${check.text ?? ''}`).join('\n') },
      icon(checks.every((check) => check.ok) ? 'shield-check' : 'triangle-alert', 14), `${checks.filter((check) => check.ok).length} of ${checks.length} checks passed`,
      compared > 0 && `. Documents, simulation and 3D: ${mismatches ? `${mismatches} of ${compared} values differ` : `all ${compared} values match`}`));
}

function actionsOf({ state, actions, versions, ask, set }, item, used) {
  const { n, name } = item;
  const off = Boolean(state.busy);
  if (ask.n === n && ask.what === 'use') {
    const use = (event) => {
      event.preventDefault();
      actions.versionDefault({ n, reason: ask.reason?.trim() || 'Chosen in Versions' }).then((done) => { if (done) { set({}); toast(`${name} is the default now`); } });
    };
    return h('form', { class: 'vs-ask', novalidate: true, onsubmit: use },
      h('label', {}, h('span', {}, `Make ${name} the default?`), h('input', { class: 'ag-input', value: ask.reason ?? '', maxlength: 300, placeholder: 'Why? (optional, kept with the date)', 'aria-label': `Why ${name}`, 'data-autofocus': true, oninput: (event) => { ask.reason = event.target.value; } })),
      h('button', { type: 'button', class: 'ag-btn', onclick: () => set({}) }, 'Cancel'),
      h('button', { type: 'submit', class: 'ag-btn is-primary', disabled: off }, icon('check', 15), 'Make default'));
  }
  if (ask.n === n && ask.what === 'delete') {
    return h('div', { class: 'vs-ask is-delete', role: 'alertdialog', 'aria-label': `Delete ${name}?` },
      h('p', {}, h('b', {}, `Delete ${name}?`), ' You can bring it back from the end of this page.'),
      h('button', { type: 'button', class: 'ag-btn', 'data-autofocus': true, onclick: () => set({}) }, 'Keep it'),
      h('button', { type: 'button', class: 'ag-btn vs-danger', disabled: off, onclick: () => actions.versionRemove(n).then((done) => { if (done) { set({}); toast(`${name} is deleted`); } }) }, icon('trash-2', 15), 'Delete'));
  }
  const cannot = !versions.deleted ? 'Restart the agent server once (npm run agent) to delete versions' : used ? 'It is the default. Make another version the default first' : versions.draft?.parent === n ? `Version ${versions.draft.n} is being made from it` : null;
  return h('footer', {},
    !used && h('button', { type: 'button', class: 'ag-btn is-primary', disabled: off, onclick: () => set({ n, what: 'use' }) }, icon('check', 15), 'Make default'),
    h('button', { type: 'button', class: 'ag-btn', onclick: () => openLook(state, actions, { at: 'line', version: n }) }, icon('boxes', 15), 'Open in 3D'),
    n > 1 && h('button', { type: 'button', class: 'ag-btn is-ghost vs-delete', disabled: off || Boolean(cannot), title: cannot, onclick: () => set({ n, what: 'delete' }) }, icon('trash-2', 15), 'Delete'));
}

// ---------- its picture ----------

/** Drawn from the version's own 3D files, where its change can be seen; the one before it on a click. */
function picture({ state, list }, item) {
  const parent = list.find((other) => other.n === item.parent);
  const scene = item.n === 1 ? 'line' : sceneOf(item);
  const stage = finishedStage(state.build.spec?.current?.product?.stages ?? []);
  const draw = async ({ line }) => {
    const address = `/src/station/generated/${line}`;
    return (scene === 'product' && stage ? await stagePicture(address, stage) : scene === 'product' ? null : await placePicture(address, scene)) ?? (scene === 'line' ? null : placePicture(address, 'line'));
  };
  const box = h('div', { class: 'vs-pic' }, h('span', { class: 'vs-wait' }, icon('factory', 30)));
  const seen = new Map();
  const add = (which, version) => draw(version).then((src) => {
    if (!src) return;
    const img = h('img', { src, alt: which === 'now' ? `${version.name} in 3D` : `${version.name}, before the change`, draggable: 'false', class: `is-${which}` });
    seen.set(which, img);
    box.querySelector('.vs-wait')?.remove();
    box.prepend(img);
  });
  add('now', item);
  const about = scene === 'line' ? null : h('small', { class: 'vs-scene' }, scene === 'product' ? 'The product' : scene.toUpperCase());
  if (!parent) return h('figure', { class: 'vs-figure' }, box, about);
  const flip = (before) => {
    if (before && !seen.has('before')) add('before', parent);
    box.classList.toggle('shows-before', before);
    buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(Boolean(i) !== before)));
  };
  const buttons = ['Before', 'After'].map((text, i) => h('button', { type: 'button', 'aria-pressed': String(Boolean(i)), onclick: () => flip(!i) }, text));
  return h('figure', { class: 'vs-figure' }, box, about, h('div', { class: 'vs-flip', role: 'group', 'aria-label': 'Picture' }, buttons));
}

// ---------- the version being made ----------

const DOING = { writing: 'The document writer is working on it', building: 'Its stations are being built', testing: 'It is being tested' };
const WAITS = { decide: 'Its new documents wait for your yes', fix: 'Its documents don\'t fit together yet', build: 'A station has to be built for it', test: 'It has to be tested', keep: 'It passed its test. Compare it with your line to save it' };

function draftCard({ state, actions, list }, draft) {
  const next = nextOf(draft);
  const busy = next === 'busy';
  const discard = async () => { if (await ask({ title: `Throw version ${draft.n} away?`, text: 'Its changes are lost. Your line stays as it is.', yes: 'Throw away' })) actions.versionDiscard(); };
  return h('article', { class: 'vs-draft' },
    h('header', {}, h('span', { class: 'vs-n', 'aria-hidden': 'true' }, draft.n),
      h('div', {}, h('h3', {}, `Version ${draft.n} is not finished`), h('p', { role: 'status' }, busy && icon('loader-circle', 14), `Made from ${nameOf(list, draft.parent)}. ${busy ? DOING[draft.status] : WAITS[next] ?? 'It waits for a change'}.`))),
    draft.error && h('p', { class: 'ag-sim-error', role: 'alert' }, draft.error),
    draft.steps.length > 0 && h('ol', {}, draft.steps.map((step, i) => h('li', {}, h('span', {}, capital(step.text), step.why && h('small', {}, step.why)), changeLabel(step.label ?? 'scene'),
      i === draft.steps.length - 1 && h('button', { type: 'button', class: 'ag-btn is-small', disabled: state.busy || busy || next === 'decide', title: 'Takes this change out again', onclick: () => actions.versionUndo() }, icon('undo-2', 14), 'Undo')))),
    h('footer', {},
      next === 'keep' ? h('button', { type: 'button', class: 'ag-btn is-primary', onclick: () => { state.cmpOther = false; goTo('compare'); } }, icon('git-compare-arrows', 15), 'Compare and save')
        : h('button', { type: 'button', class: 'ag-btn is-primary', onclick: () => editLine() }, icon('bot', 15), 'Go on with it'),
      h('button', { type: 'button', class: 'ag-btn is-ghost', disabled: state.busy || busy, onclick: discard }, icon('trash-2', 15), 'Throw away')));
}

// ---------- what was ----------

function past({ state, actions, versions }) {
  const { history, deleted = [] } = versions;
  // Every version ever, for their names.
  const all = [...versions.list, ...deleted];
  if (!history.length && !deleted.length) return null;
  const open = state.verPast ??= {};
  const fold = (id, title, body) => h('details', { open: Boolean(open[id]), ontoggle: (event) => { open[id] = event.target.open; } }, h('summary', {}, icon('chevron-right', 15), title), body);
  return h('div', { class: 'vs-past' },
    deleted.length > 0 && fold('deleted', `Deleted versions (${deleted.length})`, h('ul', {}, deleted.map((item) => h('li', {},
      h('div', {}, h('b', {}, item.name), h('span', {}, item.changes.join('; ')), h('small', {}, `Deleted ${when(item.removedAt)}`)),
      h('button', { type: 'button', class: 'ag-btn is-small', disabled: state.busy, onclick: () => actions.versionBringBack(item.n).then((done) => { if (done) toast(`${item.name} is back`); }) }, icon('undo-2', 14), 'Bring back'))))),
    history.length > 0 && fold('history', `When the default changed (${history.length})`, h('ul', {}, [...history].reverse().map((entry) => h('li', {},
      h('div', {}, h('b', {}, `${capital(nameOf(all, entry.from))} to ${nameOf(all, entry.to)}`), h('span', {}, entry.reason), entry.dropped?.length > 0 && h('small', {}, `Left behind: ${entry.dropped.join('; ')}.`)), h('time', {}, when(entry.at)))))));
}
