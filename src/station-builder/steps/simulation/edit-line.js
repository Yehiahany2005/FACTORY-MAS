// The "Edit line" tab: change the built line, as a new version of it (agent/server/versions.mjs).
// A change comes from the form, from words, or from a what-if; each says what it affects (ready
// now, updates the scene, needs a station build). Then the version is built where it must be,
// tested beside the one it came from, and kept or thrown away. Every kept version is in the list
// below, where one is made the default (with a reason), and going back is the same button.
import { h, icon, notice } from '../../common/dom.js';
import { modeOf } from './sim-model.js';
import { changeLabel, whereFrom } from './sim-parts.js';
import { PICTURES, matchGroups, matchVerdict } from './source-model.js';
import { compareRows, nameOf, nextOf, partOf, shown, typed } from './versions-model.js';

const when = (at) => (at ? new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
const s = (n) => (n === 1 ? '' : 's');

export function editSection(state, sim, actions, { openTwin }) {
  const versions = state.build.versions;
  if (!versions) return notice({ iconName: 'lock', title: 'The line can\'t be edited yet', body: 'Versions are made of a line that was built and passed its check.' });
  // A draft with nothing in it yet is only the moment before its first change.
  const draft = versions.draft && (versions.draft.steps.length || versions.draft.thread.length || versions.draft.status !== 'editing') ? versions.draft : null;
  const next = nextOf(draft);
  const options = draft?.options ?? versions.options ?? [];
  const locked = state.busy || next === 'decide' || next === 'busy';
  return h('section', { class: 'ag-sim-section', id: 'ag-sim-edit' },
    h('header', { class: 'ag-sim-shead' },
      h('span', { class: 'ag-sim-shead-icon', 'aria-hidden': 'true' }, icon('pencil-ruler', 18)),
      h('div', {}, h('h2', {}, 'Edit line'), h('p', {}, 'Each set of changes becomes a new version, with its own documents, simulation and 3D. The version you change stays exactly as it is.')),
      h('span', { class: 'ag-sim-shead-end' }, h('span', { class: 'ag-chip is-quiet ag-ver-inuse' }, icon('layers', 12), `In use: ${nameOf(versions.list, versions.default)}`))),
    h('div', { class: 'ag-ver-grid' },
      h('div', { class: 'ag-ver-side' },
        changeForm(state, options, actions, locked),
        wordsForm(state, actions, locked),
        h('button', { type: 'button', class: 'ag-sim-next-card', onclick: openTwin }, icon('boxes', 16),
          h('span', {}, h('b', {}, 'Change how it looks'), h('small', {}, 'Click a machine in the 3D view. What you save there becomes a version too')))),
      draft ? draftCard(state, sim, versions, next, actions) : emptyCard(versions)),
    versionList(state, sim, versions, actions),
    matching(state, sim, actions));
}

function emptyCard(versions) {
  return h('div', { class: 'ag-sim-lab-empty ag-ver-empty' },
    h('span', { 'aria-hidden': 'true' }, icon('git-compare-arrows', 22)),
    h('strong', {}, 'No changes yet'),
    h('p', {}, `Your first change starts a new version of ${nameOf(versions.list, versions.default)}. You see what each change affects before anything is built.`));
}

// ---- Making a change ------------------------------------------------------------------------------

function changeForm(state, options, actions, locked) {
  const form = state.lineEdit ??= { target: options[0]?.target, field: null, value: '', add: false, words: '', added: '', reason: '', making: null };
  const part = partOf(options, form.target);
  if (!part) return null;
  const field = part.fields.find((item) => item.field === form.field) ?? part.fields[0];
  Object.assign(form, { target: part.target, field: field.field });
  const pick = (change) => { Object.assign(form, { value: '', add: false, problem: null }, change); actions.repaint(); };
  const send = () => {
    const { to, problem } = typed(field, form.value === '' && field.choices ? field.value : form.value);
    if (problem) { form.problem = problem; return actions.repaint(); }
    form.problem = null;
    return actions.versionEdit({ changes: [{ target: part.target, field: field.field, from: field.value ?? undefined, to, source: 'you' }] }).then((done) => { if (done) { form.value = ''; actions.repaint(); } });
  };
  const tab = (row) => h('button', { type: 'button', 'aria-pressed': String(row.target === part.target), class: `is-${row.kind}${row.target === part.target ? ' is-on' : ''}`, title: row.name, onclick: () => pick({ target: row.target, field: null }) }, row.code);
  const control = field.choices
    ? h('select', { class: 'ag-input', 'aria-label': `New ${field.label} of ${part.code}`, disabled: locked, onchange: (event) => { form.value = event.target.value; } }, field.choices.map(([id, text]) => h('option', { value: id, selected: id === (form.value || field.value) }, text)))
    : h('span', { class: 'ag-input-unit is-wide' }, h('input', { type: 'text', inputmode: 'decimal', value: form.value, placeholder: String(shown(field)) || 'not set', 'aria-label': `New ${field.label} of ${part.code}`, disabled: locked, oninput: (event) => { form.value = event.target.value; } }), field.unit && h('span', {}, field.unit));
  return h('form', { class: 'ag-sim-builder ag-ver-form', novalidate: true, onsubmit: (event) => { event.preventDefault(); if (!locked) send(); } },
    h('header', {}, h('span', { class: 'ag-sim-builder-icon', 'aria-hidden': 'true' }, icon('pencil-line', 17)), h('div', {}, h('h3', {}, 'Change something'), h('p', {}, 'Pick a part of the line, then what changes.'))),
    h('div', { class: 'ag-ver-parts', role: 'group', 'aria-label': 'Part of the line' }, options.map(tab)),
    h('label', { class: 'ag-field' }, h('span', {}, part.kind === 'station' ? part.name : part.kind === 'belt' ? 'The belt between them' : 'The whole line'),
      h('select', { class: 'ag-input', 'aria-label': 'What changes in the line', disabled: locked, onchange: (event) => pick({ target: part.target, field: event.target.value }) }, part.fields.map((item) => h('option', { value: item.field, selected: item === field }, item.label)))),
    h('div', { class: 'ag-sim-builder-values' },
      h('div', { class: 'ag-sim-builder-now' }, h('span', {}, 'Now'), h('b', {}, field.choices ? field.choices.find(([id]) => id === field.value)?.[1] : `${shown(field) === '' ? 'not set' : shown(field)}`, !field.choices && field.unit && h('small', {}, field.unit))),
      h('span', { class: 'ag-sim-builder-arrow', 'aria-hidden': 'true' }, icon('arrow-right', 16)),
      h('label', { class: 'ag-field' }, h('span', {}, 'New value'), control)),
    field.hint && h('p', { class: 'ag-ver-hint' }, field.hint),
    form.problem && h('p', { class: 'ag-sim-error', role: 'alert' }, form.problem),
    h('button', { type: 'submit', class: 'ag-btn is-primary ag-sim-builder-run', disabled: locked }, icon('check', 15), 'Make this change'),
    part.kind === 'station' && stationActions(form, part, actions, locked));
}

/** Taking a station out, or putting a new one after it. */
function stationActions(form, part, actions, locked) {
  const { remove } = part;
  const cannot = remove.refused && !remove.rebuild;
  const take = () => actions.versionEdit({ changes: [{ target: part.target, field: 'remove', to: remove.rebuild ? { rebuild: true } : null, source: 'you' }] });
  const add = () => {
    if (!form.added.trim()) return;
    actions.versionEdit({ changes: [{ target: 'line', field: 'add', to: { after: part.target, request: form.added.trim() }, source: 'you' }] }).then((done) => { if (done) { Object.assign(form, { add: false, added: '' }); actions.repaint(); } });
  };
  return h('div', { class: 'ag-ver-station' },
    h('div', { class: 'ag-ver-station-row' },
      h('button', { type: 'button', class: 'ag-btn is-small', disabled: locked || cannot, onclick: take }, icon('minus', 14), `Take ${part.code} out`), !cannot && changeLabel(remove.rebuild ? 'build' : remove.label)),
    remove.why && h('p', { class: 'ag-ver-hint' }, remove.why),
    h('div', { class: 'ag-ver-station-row' },
      h('button', { type: 'button', class: `ag-btn is-small${form.add ? ' is-on' : ''}`, 'aria-expanded': String(form.add), disabled: locked, onclick: () => { form.add = !form.add; actions.repaint(); } }, icon('plus', 14), `Add a station after ${part.code}`), changeLabel('build')),
    form.add && h('div', { class: 'ag-ver-add' },
      h('textarea', { class: 'ag-input', rows: 3, maxlength: 2000, value: form.added, placeholder: 'What it does, e.g. "a camera that checks every unit"', 'aria-label': 'What the new station does', oninput: (event) => { form.added = event.target.value; } }),
      h('button', { type: 'button', class: 'ag-btn is-small is-primary', disabled: locked, onclick: add }, 'Ask for it')));
}

function wordsForm(state, actions, locked) {
  const form = state.lineEdit;
  if (!form) return null;
  const send = () => {
    const text = form.words.trim();
    if (!text || locked) return;
    actions.versionRequest(text).then((done) => { if (done) { form.words = ''; actions.repaint(); } });
  };
  return h('form', { class: 'ag-sim-saved ag-ver-words', novalidate: true, onsubmit: (event) => { event.preventDefault(); send(); } },
    h('header', {}, h('h3', {}, icon('message-circle-question-mark', 14), 'Or say it in words')),
    h('textarea', { class: 'ag-input', rows: 2, maxlength: 4000, value: form.words, placeholder: 'e.g. "make the belt after ST1 hold 4 units"', 'aria-label': 'Your change in words', oninput: (event) => { form.words = event.target.value; }, onkeydown: (event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); send(); } } }),
    h('button', { type: 'submit', class: 'ag-btn is-small', disabled: locked }, icon('send', 13), 'Send'));
}

// ---- The version being edited -----------------------------------------------------------------------

const BUSY = { writing: 'The document writer is working on your change.', building: 'Building what this version needs.', testing: 'Testing it.' };
const PHASES = { files: 'Writing the line from its documents', scene: 'Comparing the document, SimPy and the 3D scene', model: 'Checking its simulation against the 3D line', compare: 'Running a shift of it and of the one it came from' };

function draftCard(state, sim, versions, next, actions) {
  const { draft, list } = versions;
  const last = draft.thread.at(-1);
  return h('article', { class: 'ag-ver-draft' },
    h('header', {},
      h('div', {}, h('small', {}, 'Being edited'), h('h3', {}, `Version ${draft.n}`), h('p', {}, `Made from ${nameOf(list, draft.parent)}. ${draft.stations.map((station) => station.code).join(' → ')}`)),
      draft.steps.length > 0 && changeLabel(draft.affects.label)),
    draft.error && h('p', { class: 'ag-sim-error', role: 'alert' }, draft.error),
    next === 'busy' && h('p', { class: 'ag-sim-now', role: 'status' }, icon('loader-circle', 14), draft.status === 'testing' ? `${PHASES[draft.test?.phase] ?? 'Testing it'}…` : BUSY[draft.status]),
    draft.proposal && proposalCard(draft.proposal, state, actions),
    !draft.proposal && last?.outcome === 'none' && h('div', { class: 'ag-ver-answer' }, icon('message-square-reply', 14), h('p', {}, last.message)),
    draft.steps.length > 0 && h('div', { class: 'ag-ver-block' },
      h('h4', {}, 'Your changes'),
      h('ol', { class: 'ag-ver-steps' }, draft.steps.map((step, i) => h('li', {},
        h('span', {}, step.text, step.why && h('small', {}, step.why)), changeLabel(step.label ?? 'scene'),
        i === draft.steps.length - 1 && h('button', { type: 'button', class: 'ag-icon-btn is-small', disabled: state.busy || next === 'decide', title: 'Undo this change', 'aria-label': 'Undo the last change', onclick: () => actions.versionUndo() }, icon('undo-2', 14)))))),
    draft.steps.length > 0 && affectsList(draft.affects.items),
    draft.problems.length > 0 && h('div', { class: 'ag-banner is-danger' }, icon('circle-alert', 16), h('div', {}, h('p', {}, h('strong', {}, 'The documents don\'t fit together yet:')), h('ul', {}, draft.problems.slice(0, 5).map((problem) => h('li', {}, problem))))),
    versions.run && !versions.run.test && runLines(versions.run),
    draft.test && testCard(draft, sim),
    draftActions(state, draft, next, actions));
}

/** Every document line that changes, by station, with what it asks for. */
function affectsList(items) {
  if (!items.length) return null;
  return h('details', { class: 'ag-ver-block', open: items.length <= 5 },
    h('summary', {}, h('h4', {}, `What it changes in the documents (${items.length})`)),
    h('ul', { class: 'ag-ver-affects' }, items.map((item) => h('li', {}, h('b', {}, item.code), h('span', {}, item.text, item.why && h('small', {}, item.why)), changeLabel(item.label)))));
}

function proposalCard(proposal, state, actions) {
  const no = proposal.affects.label === 'no';
  return h('div', { class: 'ag-ver-proposal' },
    h('header', {}, h('h4', {}, 'The document writer proposes'), changeLabel(proposal.affects.label)),
    h('p', {}, proposal.message || proposal.request),
    affectsList(proposal.affects.items),
    proposal.problems.length > 0 && h('div', { class: 'ag-banner is-danger' }, icon('circle-alert', 16), h('ul', {}, proposal.problems.slice(0, 6).map((problem) => h('li', {}, problem)))),
    h('footer', {},
      h('button', { type: 'button', class: 'ag-btn is-small', disabled: state.busy, onclick: () => actions.versionDecide(false) }, icon('x', 14), 'Reject'),
      h('button', { type: 'button', class: 'ag-btn is-small is-primary', disabled: state.busy || no || proposal.problems.length > 0, title: no ? 'It would be another product' : null, onclick: () => actions.versionDecide(true) }, icon('check', 14), 'Accept')));
}

/** The builder's run for this version: its station and its last lines. */
function runLines(run) {
  const events = (run.events ?? []).slice(-3);
  return h('div', { class: 'ag-ver-run' }, h('b', {}, icon(run.status === 'running' ? 'loader-circle' : run.status === 'passed' ? 'circle-check' : 'circle-x', 14), `Builder on ${run.station}: ${run.status}`),
    events.length > 0 && h('ul', {}, events.map((event) => h('li', {}, event.text ?? event.title ?? event.kind))));
}

function testCard(draft, sim) {
  const { test } = draft;
  const stale = test.revision !== draft.revision;
  return h('div', { class: 'ag-ver-block' },
    h('h4', {}, 'The test'),
    test.checks.length > 0 && h('ul', { class: 'ag-ver-checks' }, test.checks.map((check) => h('li', { class: check.ok ? 'is-ok' : 'is-fail' }, icon(check.ok ? 'circle-check' : 'circle-x', 15), h('b', {}, check.name), h('span', {}, check.text)))),
    test.status === 'failed' && h('p', { class: 'ag-sim-error', role: 'alert' }, test.why),
    test.diff && matchTables(test.diff, test.diff.mismatches > 0),
    test.lostLooks?.length > 0 && h('p', { class: 'ag-sim-assumed' }, icon('triangle-alert', 16), h('span', {}, `${test.lostLooks.join(' and ')} ${test.lostLooks.length > 1 ? 'were' : 'was'} built again, so the look you saved for ${test.lostLooks.length > 1 ? 'them' : 'it'} in the Part editor is gone from this version.`)),
    !stale && compareTable(test.compare, sim.runMode));
}

/** Side by side with the version it came from, in the mode the page is on. */
function compareTable(compare, mode) {
  const shownIn = compareRows(compare, mode);
  if (!shownIn) return null;
  return h('div', { class: 'ag-ver-compare' },
    h('p', {}, h('span', { class: 'ag-chip is-mode' }, icon(shownIn.exact ? 'target' : 'activity', 12), modeOf(mode).short),
      shownIn.exact ? 'One exact shift of each, on your shift and money settings.' : 'The same 30 random shifts of each. Differences inside the ranges can be luck and are not coloured.'),
    h('div', { class: 'ag-sim-table-scroll' }, h('table', { class: 'ag-sim-table' },
      h('thead', {}, h('tr', {}, ['', 'Before', 'This version', 'Difference'].map((head) => h('th', {}, head)))),
      h('tbody', {}, shownIn.rows.map((row) => h('tr', {}, h('th', { scope: 'row' }, row.name),
        h('td', {}, row.before, row.range && h('small', {}, row.range[0])), h('td', {}, row.after, row.range && h('small', {}, row.range[1])),
        h('td', { class: `is-${row.tone}` }, row.difference)))))),
    whereFrom(compare[mode]?.source));
}

/** The matching report: every comparison, group by group, what differs marked and first. */
function matchTables(report, open = false) {
  const groups = matchGroups(report);
  if (!groups.length) return null;
  return h('details', { class: 'ag-match-all', open }, h('summary', {}, `Every comparison (${report.rows.length})`),
    groups.map((group) => h('section', {}, h('h4', {}, group.name, group.bad > 0 ? h('em', { class: 'is-bad' }, `${group.bad} differ${group.bad === 1 ? 's' : ''}`) : h('em', {}, `${group.rows.length} match`)),
      h('div', { class: 'ag-sim-table-scroll' }, h('table', { class: 'ag-sim-table ag-match' },
        h('thead', {}, h('tr', {}, ['', ...PICTURES.map(([, name]) => name)].map((name) => h('th', { scope: 'col' }, name)))),
        h('tbody', {}, group.rows.map((row) => h('tr', { class: row.ok ? '' : 'is-bad' }, h('th', { scope: 'row' }, icon(row.ok ? 'check' : 'x', 12), row.what), row.cells.map((cell) => h('td', {}, cell || h('span', { class: 'ag-match-none', title: 'This stage doesn\'t say it' }, '–')))))))))));
}

/** The line in use at every stage: is it one line in its documents, parameters, simulation and 3D? */
function matching(state, sim, actions) {
  const report = sim.matching?.version.n === sim.version.n ? sim.matching : null;
  const verdict = matchVerdict(report);
  return h('div', { class: 'ag-ver-list', id: 'ag-sim-matching' },
    h('h3', {}, icon('git-compare-arrows', 15), 'Is it the same line at every stage?'),
    h('p', { class: 'ag-ver-hint' }, `Compares ${sim.version.name === 'Original' ? 'the line as built' : sim.version.name} in its documents, the simulation's parameters, a run of its model, and the 3D line: ids, links, capacities, units and counts.`),
    verdict && h('p', { class: `ag-match-verdict is-${verdict.ok ? 'ok' : 'bad'}`, role: 'status' }, icon(verdict.ok ? 'circle-check' : 'circle-x', 16), verdict.text),
    report && matchTables(report, report.mismatches > 0),
    h('button', { type: 'button', class: 'ag-btn is-small', disabled: state.busy, onclick: () => actions.simMatch() }, icon('play', 13), report ? 'Compare again' : 'Compare them'));
}

function draftActions(state, draft, next, actions) {
  const form = state.lineEdit ?? {};
  const main = {
    build: ['hammer', `Build ${draft.waiting.map((id) => draft.stations.find((station) => station.id === id)?.code).join(' and ')}`, () => actions.versionBuild()],
    test: ['play', draft.test ? 'Test it again' : 'Test this version', () => actions.versionTest()],
    keep: ['check', `Keep version ${draft.n}`, () => actions.versionKeep(form.keepReason ?? '').then((done) => { if (done) form.keepReason = ''; })],
  }[next];
  const discard = () => { if (!draft.steps.length || window.confirm(`Throw version ${draft.n} away? Its changes are lost; the line you have now is not touched.`)) actions.versionDiscard(); };
  return h('footer', { class: 'ag-ver-actions' },
    next === 'keep' && h('input', { class: 'ag-input', value: form.keepReason ?? '', maxlength: 300, placeholder: 'What this version is for (optional)', 'aria-label': 'What this version is for', oninput: (event) => { form.keepReason = event.target.value; } }),
    draft.status === 'building' && h('button', { type: 'button', class: 'ag-btn is-small', onclick: () => actions.versionStop() }, icon('circle-stop', 14), 'Stop'),
    h('button', { type: 'button', class: 'ag-btn is-small is-ghost', disabled: state.busy, onclick: discard }, icon('trash-2', 14), 'Throw away'),
    main && h('button', { type: 'button', class: 'ag-btn is-primary', disabled: state.busy, onclick: main[2] }, icon(main[0], 15), main[1]));
}

// ---- The versions --------------------------------------------------------------------------------------

function versionList(state, sim, versions, actions) {
  const form = state.lineEdit ??= {};
  const { list, history } = versions;
  const last = history.at(-1);
  const make = (n) => {
    if (!form.reason?.trim()) return;
    actions.versionDefault({ n, reason: form.reason.trim() }).then((done) => { if (done) { Object.assign(form, { making: null, reason: '', target: null }); actions.repaint(); } });
  };
  return h('div', { class: 'ag-ver-list' },
    h('h3', {}, icon('history', 15), 'Versions'),
    h('ul', {}, [...list].reverse().map((item) => {
      const inUse = item.n === versions.default;
      return h('li', { class: inUse ? 'is-default' : '' },
        h('div', { class: 'ag-ver-item' },
          h('div', {},
            h('strong', {}, item.name, inUse && h('span', { class: 'ag-chip is-soon' }, icon('check', 11), 'In use')),
            h('small', {}, [item.parent && `from ${nameOf(list, item.parent)}`, when(item.at), item.test && `${item.test.mismatches} mismatch${item.test.mismatches === 1 ? '' : 'es'} in ${item.test.compared} comparisons`].filter(Boolean).join(', ')),
            item.reason && h('p', {}, item.reason),
            h('p', { class: 'ag-ver-changes' }, item.changes.length ? item.changes.join('; ') : 'The line as it was built')),
          !inUse && h('button', { type: 'button', class: 'ag-btn is-small', disabled: state.busy, onclick: () => { form.making = form.making === item.n ? null : item.n; actions.repaint(); } }, item.n === 1 ? 'Go back to it' : 'Make default')),
        form.making === item.n && h('form', { class: 'ag-ver-reason', novalidate: true, onsubmit: (event) => { event.preventDefault(); make(item.n); } },
          h('input', { class: 'ag-input', value: form.reason ?? '', maxlength: 300, placeholder: 'Why? It is kept with the date', 'aria-label': 'Why this version', 'data-autofocus': true, oninput: (event) => { form.reason = event.target.value; } }),
          h('button', { type: 'submit', class: 'ag-btn is-small is-primary', disabled: state.busy }, 'Make it the default')),
        item.test?.compare && h('details', {}, h('summary', {}, `Beside ${nameOf(list, item.parent)}`), compareTable(item.test.compare, sim.runMode)));
    })),
    last && h('details', { class: 'ag-ver-history' }, h('summary', {}, `The default changed ${history.length} time${s(history.length)}`),
      h('ol', {}, [...history].reverse().map((entry) => h('li', {}, h('b', {}, `${when(entry.at)}: ${nameOf(list, entry.from)} to ${nameOf(list, entry.to)}`), h('span', {}, entry.reason), entry.dropped?.length > 0 && h('small', {}, `Left behind: ${entry.dropped.join('; ')}.`))))));
}
