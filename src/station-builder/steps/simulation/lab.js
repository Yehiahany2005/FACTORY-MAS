// The results half of the Analyst tab: "Try changes" (what-ifs without any AI, several changes at
// once), the one list that every result lands in, results side by side, and the upgrade catalogue.
// The Analyst itself (question, plan, report) is in sim-view.js; what it runs lands in this list too.
import { h, icon, toast } from '../../common/dom.js';
import { showInTheatre } from './sim-theatre.js';
import { MAX_PICKED, addChange, againOf, catalogueGroups, pickedOf, resultRows, sideBySide } from './lab-model.js';
import { cash, modeOf, num, shiftsWord, signed, signedCash } from './sim-model.js';
import { changeLabel, modeChip, sectionHead, whereFrom } from './sim-parts.js';
import { partOf, shown, typed } from './versions-model.js';

const VERDICT = { better: ['trending-up', 'Clear gain'], worse: ['trending-down', 'Clear loss'], same: ['equal', 'No clear change'] };
/** With no luck in the numbers a change is there or it isn't. */
const VERDICT_EXACT = { better: 'Gain', worse: 'Loss', same: 'No change' };
const BY = { you: ['flask-conical', 'Your what-if'], analyst: ['bot', 'The Analyst\'s'], overview: ['coins', 'Run with the overview'] };

export function labSection(state, sim, results, actions, { jumpTo }) {
  const rows = resultRows(sim, results);
  const { currency } = sim.effective.economics;
  const picked = pickedOf(rows, state.simPicked);
  return [
    h('section', { class: 'ag-sim-section', id: 'ag-sim-lab' },
      sectionHead('flask-conical', 'Try changes', sim.runMode === 'deterministic'
        ? 'Change one number or several and run the exact shift again, without any AI. There is no luck in it, so the bar is the change\'s whole effect.'
        : 'Change one number or several and run the same 30 shifts, without any AI. The bar is the gain\'s 95 % range: when it crosses zero, the change may be luck.',
      h('span', { class: 'ag-sim-shead-end' }, rows.length > 0 && h('span', { class: 'ag-sim-count' }, `${rows.length} result${rows.length === 1 ? '' : 's'}`), modeChip(sim.runMode))),
      h('div', { class: 'ag-sim-lab' },
        h('div', { class: 'ag-sim-lab-side' }, whatIfForm(state, sim, actions), savedList(state, sim, actions, jumpTo)),
        h('div', { class: 'ag-lab-main' },
          comparison(state, picked, sim, currency, actions),
          resultList(state, rows, picked, sim, currency, actions, jumpTo)))),
    catalogue(state, sim, results, currency, actions),
  ];
}

// ---------- the what-if form ----------

/** What the form holds between repaints: the change being typed, and those waiting to run with it. */
export const draftWhatIf = (state) => (state.simWhatIf ??= { target: null, field: null, value: '', changes: [], upgrades: [], problem: null });

/** A value nudged by a factor, kept on the field's step and inside its bounds. */
function nudged(field, factor, add = 0) {
  let v = add ? field.value + add : field.value * factor;
  if (field.min != null) v = Math.max(field.min, v);
  if (field.max != null) v = Math.min(field.max, v);
  const step = field.step / (field.scale ?? 1);
  return Number((Math.round(v / step) * step).toFixed(6));
}

function whatIfForm(state, sim, actions) {
  const options = sim.whatIfOptions;
  const draft = draftWhatIf(state);
  const lastStation = options.filter((row) => row.kind === 'station').at(-1);
  const part = partOf(options, draft.target ?? lastStation?.target);
  const field = part.fields.find((item) => item.field === draft.field) ?? part.fields[0];
  Object.assign(draft, { target: part.target, field: field.field });
  draft.upgrades = draft.upgrades.filter((id) => sim.upgrades.some((item) => item.id === id && !item.problem));
  const pick = (patch) => { Object.assign(draft, { value: '', problem: null }, patch); actions.repaint(); };
  const waiting = draft.changes.length + draft.upgrades.length;
  const say = (problem) => { draft.problem = problem; actions.repaint(); };
  const written = (value) => (field.choices ? field.choices.find(([id]) => id === value)?.[1] : `${shown(field, value)}${field.unit ? ` ${field.unit}` : ''}`);
  /** The typed value as a change, or null after saying what is wrong with it. */
  const current = () => {
    const { to, problem } = typed(field, draft.value);
    if (problem) { say(problem); return null; }
    if (to === field.value) { say('That is what it is now: choose another value.'); return null; }
    return { target: part.target, field: field.field, to, text: `${part.kind === 'line' ? '' : `${part.code} `}${field.label}: ${written(field.value)} → ${written(to)}` };
  };
  const add = () => {
    const change = current();
    if (change) pick({ changes: addChange(draft.changes, change) });
  };
  const send = () => {
    let { changes } = draft;
    if (draft.value !== '' || !waiting) {
      const change = current();
      if (!change) return;
      changes = addChange(changes, change);
    }
    draft.problem = null;
    actions.simWhatIf({ changes: changes.map(({ target, field: key, to }) => ({ target, field: key, to })), upgrades: draft.upgrades })
      .then((done) => { if (done) pick({ changes: [], upgrades: [] }); });
  };
  const label = `New ${field.label} of ${part.code}`;
  const control = field.choices
    ? h('select', { class: 'ag-input', 'aria-label': label, onchange: (event) => { draft.value = event.target.value === field.value ? '' : event.target.value; } }, field.choices.map(([id, text]) => h('option', { value: id, selected: id === (draft.value || field.value) }, text)))
    : h('span', { class: 'ag-input-unit is-wide' }, h('input', { type: 'text', inputmode: 'decimal', value: String(draft.value), placeholder: String(shown(field)), 'aria-label': label, oninput: (event) => { draft.value = event.target.value; } }), field.unit && h('span', {}, field.unit));
  const nudges = field.choices ? [] : ['machines', 'capacity'].includes(field.field)
    ? [['−1', nudged(field, 1, -1)], ['+1', nudged(field, 1, 1)], ['+2', nudged(field, 1, 2)]]
    : [['−20 %', nudged(field, 0.8)], ['−10 %', nudged(field, 0.9)], ['+10 %', nudged(field, 1.1)], ['+20 %', nudged(field, 1.2)]];
  return h('form', { class: 'ag-sim-builder ag-ver-form', id: 'ag-sim-whatif', novalidate: true, onsubmit: (event) => { event.preventDefault(); if (!state.busy) send(); } },
    h('header', {},
      h('span', { class: 'ag-sim-builder-icon', 'aria-hidden': 'true' }, icon('flask-conical', 17)),
      h('div', {}, h('h3', {}, 'New what-if'), h('p', {}, 'One change, or several that run together.'))),
    h('div', { class: 'ag-ver-parts', role: 'group', 'aria-label': 'Part of the line to try' }, options.map((row) => h('button', { type: 'button', 'aria-pressed': String(row === part), class: `is-${row.kind}${row === part ? ' is-on' : ''}`, title: row.name, onclick: () => pick({ target: row.target, field: null }) }, row.code))),
    h('label', { class: 'ag-field' }, h('span', {}, part.kind === 'station' ? part.name : part.kind === 'belt' ? 'The belt between them' : 'The shift'),
      h('select', { class: 'ag-input', 'aria-label': 'What changes', onchange: (event) => pick({ field: event.target.value }) },
        part.fields.map((item) => h('option', { value: item.field, selected: item === field }, item.label)))),
    h('div', { class: 'ag-sim-builder-values' },
      h('div', { class: 'ag-sim-builder-now' }, h('span', {}, 'Now'), h('b', {}, field.choices ? written(field.value) : shown(field), !field.choices && field.unit && h('small', {}, field.unit))),
      h('span', { class: 'ag-sim-builder-arrow', 'aria-hidden': 'true' }, icon('arrow-right', 16)),
      h('label', { class: 'ag-field' }, h('span', {}, 'New value'), control)),
    nudges.length > 0 && h('div', { class: 'ag-sim-nudges', role: 'group', 'aria-label': 'Quick values' },
      nudges.map(([text, v]) => h('button', { type: 'button', disabled: v === field.value, title: `Set ${written(v)}`, onclick: () => { draft.value = String(shown(field, v)); draft.problem = null; actions.repaint(); } }, text))),
    field.hint && h('p', { class: 'ag-ver-hint' }, field.hint),
    draft.problem && h('p', { class: 'ag-sim-error', role: 'alert' }, draft.problem),
    waiting > 0 && h('div', { class: 'ag-lab-cart' },
      h('h4', {}, 'Runs together'),
      h('ul', {},
        draft.changes.map((change) => cartItem(change.text, () => pick({ changes: draft.changes.filter((item) => item !== change), value: draft.value }))),
        draft.upgrades.map((id) => cartItem(sim.upgrades.find((item) => item.id === id).name, () => pick({ upgrades: draft.upgrades.filter((item) => item !== id), value: draft.value }))))),
    h('button', { type: 'button', class: 'ag-btn is-small', onclick: add }, icon('plus', 14), 'Add another change'),
    h('button', { type: 'submit', class: 'ag-btn is-primary ag-sim-builder-run', disabled: state.busy }, icon('play', 15), `Run ${shiftsWord(sim.runMode)}`));
}

const cartItem = (text, remove) => h('li', {}, h('span', {}, text), h('button', { type: 'button', class: 'ag-icon-btn is-small', title: 'Leave it out', 'aria-label': `Leave out ${text}`, onclick: remove }, icon('x', 13)));

// ---------- the results ----------

/** A gain on a scale centred on zero: its 95 % range (what makes a change real, not lucky), or for an exact shift a bar from zero to it. */
function rangeBar(row, maxAbs) {
  const at = (v) => `${50 + (v / maxAbs) * 50}%`;
  const [low, high] = row.exact ? [Math.min(0, row.gain), Math.max(0, row.gain)] : [row.low, row.high];
  return h('div', { class: `ag-sim-ci${row.exact ? ' is-exact' : ''}`, role: 'img', 'aria-label': row.exact ? `Gain ${signed(row.gain, 0)} units a shift` : `Gain ${signed(row.gain)} units a shift, 95 % range ${signed(row.low)} to ${signed(row.high)}` },
    h('span', { class: 'ag-sim-ci-zero' }),
    h('span', { class: 'ag-sim-ci-range', style: { left: at(low), width: `${row.exact ? '' : 'max(3px, '}${((high - low) / maxAbs) * 50}%${row.exact ? '' : ')'}` } }),
    h('span', { class: 'ag-sim-ci-mean', style: { left: at(row.gain) } }));
}

/** The money of a purchase: its price, when it is paid back, and whether that is soon enough. */
function moneyLine({ row, price, worth, assumed, notes }, currency, limit) {
  if (!row.contribution && !price && !notes.length) return null;
  return h('div', { class: 'ag-sim-sc-money' },
    row.contribution && h('span', {}, icon('wallet', 13), `${signedCash(row.contribution.mean, currency)} contribution a shift`),
    notes.map((text) => h('span', {}, icon('clock', 13), text)),
    price && h('span', { title: assumed ? 'The price is a guess: set the real one, with its source, in the upgrades below' : null }, icon('coins', 13), `${cash(price, currency)}${assumed ? ' (assumed)' : ''}`),
    price && row.payback?.shifts && h('span', {}, icon('timer', 13), `pays back in ${num(row.payback.shifts, 1)} shifts`),
    worth && h('span', { class: `ag-lab-worth is-${worth.id}`, title: `Worth it means paid back within ${num(limit)} shifts` }, worth.text));
}

function resultList(state, rows, picked, sim, currency, actions, jumpTo) {
  if (!rows.length) {
    return h('div', { class: 'ag-sim-lab-empty' },
      h('span', { 'aria-hidden': 'true' }, icon('git-compare-arrows', 22)),
      h('strong', {}, 'No results yet'),
      h('p', {}, 'Try a change, an upgrade, or ask the Analyst. Every result lands here with its gain and what it is worth.'));
  }
  const maxAbs = Math.max(1, ...rows.flatMap(({ row }) => (row ? [row.gain, row.low ?? 0, row.high ?? 0].map(Math.abs) : [])));
  return h('div', { class: 'ag-sim-sc-wrap ag-lab-results' },
    h('div', { class: 'ag-sim-sc-cols', 'aria-hidden': 'true' }, h('span', {}, 'Result'), h('span', {}, 'Units a shift'), h('span', { class: 'ag-sim-sc-axis' }, h('small', {}, signed(-maxAbs, 0)), h('small', {}, '0, no change'), h('small', {}, signed(maxAbs, 0)))),
    h('ul', { class: 'ag-sim-sc-list' }, rows.map((entry, i) => resultCard(state, entry, { picked, sim, currency, actions, jumpTo, maxAbs, i }))));
}

function resultCard(state, entry, { picked, sim, currency, actions, jumpTo, maxAbs, i }) {
  const { item, row, by, status } = entry;
  if (status === 'running') return h('li', { class: 'ag-sim-sc is-running', 'aria-busy': 'true' }, h('div', { class: 'ag-sim-sc-info' }, h('span', { class: 'ag-sim-sc-kind is-whatif' }, icon('loader-circle', 12), `Running ${shiftsWord(sim.runMode)}`), h('strong', { class: 'ag-sim-sc-name' }, item.name)), h('i', { class: 'ag-sim-sc-skel' }), h('i', { class: 'ag-sim-sc-skel is-bar' }));
  if (status === 'failed') return h('li', { class: 'ag-sim-sc is-failed' }, h('div', { class: 'ag-sim-sc-info' }, h('span', { class: 'ag-sim-sc-kind is-failed' }, icon('circle-x', 12), 'Didn\'t run'), h('strong', { class: 'ag-sim-sc-name' }, item.name), h('p', { class: 'ag-sim-error' }, item.error)));
  const [byIcon, byText] = BY[by];
  const playable = sim.scenarios?.find((s) => s.id === entry.id)?.playable ?? item.playable;
  const on = picked.includes(entry);
  const full = !on && picked.length >= MAX_PICKED;
  const tick = (event) => { state.simPicked = event.target.checked ? [...picked.map((x) => x.id), entry.id] : picked.map((x) => x.id).filter((id) => id !== entry.id); actions.repaint(); };
  const text = (item.changes ?? []).map((change) => change.text).filter(Boolean).join(', ');
  return h('li', { class: `ag-sim-sc is-${row.verdict}${on ? ' is-picked' : ''}`, style: { '--i': i }, 'data-result': entry.id },
    h('div', { class: 'ag-sim-sc-info' },
      h('div', { class: 'ag-sim-sc-top' },
        h('span', { class: `ag-sim-sc-kind is-${by}` }, icon(byIcon, 12), byText),
        modeChip(row.exact ? 'deterministic' : 'seeds'),
        h('span', { class: 'ag-sim-sc-verdict' }, icon(VERDICT[row.verdict][0], 13), row.exact ? VERDICT_EXACT[row.verdict] : VERDICT[row.verdict][1]),
        entry.label && changeLabel(entry.label, entry.labelWhy)),
      h('strong', { class: 'ag-sim-sc-name' }, item.name),
      text && text !== item.name && h('p', { class: 'ag-lab-text' }, text),
      item.why && h('p', { class: 'ag-lab-why' }, h('b', {}, 'Why it was tried: '), item.why),
      entry.stale && h('p', { class: 'ag-sim-stale-note' }, icon('info', 12), 'Run on the settings before your last change.',
        by !== 'overview' && item.changes && h('button', { type: 'button', class: 'ag-ver-from', disabled: state.busy, onclick: () => actions.simWhatIf(againOf(item)) }, 'Run it again'))),
    h('div', { class: 'ag-sim-sc-delta', title: row.text },
      h('b', {}, signed(row.gain, row.exact ? 0 : 1)), !row.exact && h('span', {}, `${signed(row.low)} to ${signed(row.high)}`),
      row.change !== null && row.verdict !== 'same' && h('em', {}, `${signed(row.change)} %`)),
    rangeBar(row, maxAbs),
    moneyLine(entry, currency, sim.paybackLimit),
    h('footer', { class: 'ag-lab-actions' },
      h('label', { class: 'ag-lab-tick', title: !entry.comparable ? 'It ran on other settings: run it again to compare it' : full ? `At most ${MAX_PICKED} side by side` : 'Puts it in the table above, beside the base case' },
        h('input', { type: 'checkbox', checked: on, disabled: !entry.comparable || full, 'aria-label': `Compare ${item.name}`, onchange: tick }), 'Compare'),
      h('button', { type: 'button', class: 'ag-btn is-small', title: playable ? 'Plays the base case and this change on the same shift, one 3D view' : 'The 3D line can\'t show this change: it moves as the base case, and the colours, lanes and numbers are this result\'s', onclick: () => { jumpTo('ag-sim-twin'); showInTheatre({ a: 'base', b: entry.id, which: 'typical' }); } }, icon('scan-eye', 13), playable ? 'See in 3D' : 'Numbers in 3D'),
      by !== 'overview' && h('button', { type: 'button', class: 'ag-btn is-small', disabled: state.busy, title: 'Keeps this result with everything needed to run it again, as a file in results/trials', onclick: () => saveResult(actions, entry, sim) }, icon('folder', 13), 'Save as trial'),
      !item.saved && h('button', { type: 'button', class: 'ag-btn is-small', disabled: state.busy, title: 'Gives these changes a name, to run or compare them later', onclick: () => saveAs(actions, entry.id, item.name) }, icon('file-text', 13), 'Save the changes'),
      state.build.versions && buildButton(state, entry, actions, jumpTo)),
    entry.build.refused && state.build.versions && h('p', { class: 'ag-lab-refused' }, entry.build.refused),
    whereFrom(by === 'overview' ? null : item.source, { result: item.id, state, sim, actions, label: 'Where does this number come from?' }));
}

/** "Build this version": the result's changes in the line's documents, waiting in Line Edits. */
export function buildButton(state, entry, actions, jumpTo) {
  const { body, refused } = entry.build;
  return h('button', {
    type: 'button', class: 'ag-btn is-small is-primary', disabled: state.busy || Boolean(refused), title: refused ?? 'Puts these changes in a new version of the line, to test beside the one you have',
    onclick: () => actions.versionEdit(body).then((done) => { if (done) jumpTo('ag-sim-edit'); }),
  }, icon('pencil-ruler', 13), 'Build this version');
}

async function saveResult(actions, entry, sim) {
  const name = window.prompt('Name this trial', `${entry.item.name}, ${modeOf(sim.runMode).short.toLowerCase()}`);
  if (!name?.trim()) return;
  if (await actions.simTrial({ name, result: entry.id })) toast(`Saved the trial "${name.trim()}" in results/trials`, 'ok');
}

/** Names a result's changes (a saved scenario: the 3D view, what-ifs, the Analyst). */
async function saveAs(actions, scenario, suggestion) {
  const name = window.prompt('Name these changes', suggestion.slice(0, 60));
  if (!name?.trim()) return;
  if (await actions.simSave({ name, scenario })) toast(`Saved "${name.trim()}"`, 'ok');
}

/** The ticked results in columns beside the base case. */
function comparison(state, picked, sim, currency, actions) {
  const side = sideBySide(picked, currency);
  if (!side) return null;
  return h('article', { class: 'ag-lab-compare', id: 'ag-sim-side' },
    h('header', {}, h('h3', {}, icon('git-compare-arrows', 15), 'Side by side'), modeChip(sim.runMode),
      h('button', { type: 'button', class: 'ag-btn is-small is-ghost', onclick: () => { state.simPicked = []; actions.repaint(); } }, 'Clear')),
    h('div', { class: 'ag-sim-table-scroll ag-ver-compare' }, h('table', { class: 'ag-sim-table' },
      h('thead', {}, h('tr', {}, ['', 'Base case', ...side.columns].map((text) => h('th', { scope: 'col' }, text)))),
      h('tbody', {}, side.rows.map((row) => h('tr', {}, h('th', { scope: 'row' }, row.name), h('td', {}, row.base),
        row.cells.map((cell) => h('td', { class: `is-${cell.tone}` }, h('span', {}, cell.text), cell.difference && h('small', {}, cell.difference)))))))),
    sim.runMode !== 'deterministic' && h('p', { class: 'ag-ver-hint' }, 'The same 30 shifts for each. A difference is coloured only when its 95 % range leaves out zero.'));
}

function savedList(state, sim, actions, jumpTo) {
  if (!sim.saved?.length) return null;
  const said = (item) => item.changes?.map((change) => change.text).filter(Boolean).join(', ') || Object.entries(item.set).map(([p, v]) => `${p.split('/').slice(-2).join('/')} = ${JSON.stringify(v)}`).join(', ');
  return h('div', { class: 'ag-sim-saved' },
    h('header', {}, h('h3', {}, icon('folder', 14), 'Saved changes'), h('span', {}, 'The Analyst knows them by name')),
    h('ul', {}, sim.saved.map((item) => h('li', {},
      h('div', { class: 'ag-sim-saved-name' }, h('b', {}, item.name), h('code', { title: said(item) }, said(item))),
      h('div', { class: 'ag-sim-saved-actions' },
        h('button', { type: 'button', class: 'ag-icon-btn is-small', title: 'Compare it with the base case in 3D', 'aria-label': `Compare ${item.name} in 3D`, onclick: () => { jumpTo('ag-sim-twin'); showInTheatre({ a: 'base', b: item.id, which: 'typical' }); } }, icon('scan-eye', 14)),
        h('button', { type: 'button', class: 'ag-icon-btn is-small', disabled: state.busy, title: sim.runMode === 'deterministic' ? 'Run the exact shift with it, against the base case' : 'Run it over the same 30 shifts as the base case', 'aria-label': `Run ${item.name}`, onclick: () => actions.simWhatIf({ saved: item.id }) }, icon('play', 14)),
        h('button', { type: 'button', class: 'ag-icon-btn is-small is-danger', disabled: state.busy, 'aria-label': `Forget ${item.name}`, title: 'Forget it', onclick: () => actions.simForget(item.id) }, icon('trash-2', 14)))))));
}

// ---------- the upgrades ----------

function catalogue(state, sim, results, currency, actions) {
  const groups = catalogueGroups(sim, results?.bottleneck);
  if (!groups.length) return null;
  const assumed = sim.upgrades.filter((item) => item.assumed).length;
  const limit = h('input', { type: 'number', min: '1', step: '10', value: String(sim.paybackLimit), 'aria-label': 'Most shifts to pay back', disabled: state.busy, onchange: (event) => actions.simUpgrade({ paybackLimit: Number(event.target.value) }) });
  return h('section', { class: 'ag-sim-section', id: 'ag-sim-upgrades' },
    sectionHead('zap', 'Upgrades this line can take', 'Only what fits the equipment each station has. Each shows its effect and its price; try one to see what it gains and when it pays back.',
      h('label', { class: 'ag-lab-limit', title: 'An upgrade is "worth it" when its extra contribution pays its price within this many shifts' }, h('span', {}, 'Worth it within'), h('span', { class: 'ag-input-unit' }, limit, h('span', {}, 'shifts')))),
    assumed > 0 && h('p', { class: 'ag-sim-assumed' }, icon('triangle-alert', 16), h('span', {}, h('b', {}, `${assumed} of ${sim.upgrades.length} are assumed. `), 'Their price and effect are guesses until you say where they come from: open one and add its source.')),
    h('div', { class: 'ag-lab-groups' }, groups.map((group) => h('section', { class: group.limits ? 'is-neck' : '' },
      h('h3', {}, h('b', {}, group.code), group.name, group.limits && h('em', {}, 'limits the line now')),
      h('ul', {}, group.items.map((item) => upgradeRow(state, item, sim, currency, actions)))))));
}

function upgradeRow(state, item, sim, currency, actions) {
  const draft = draftWhatIf(state);
  const chosen = draft.upgrades.includes(item.id);
  const open = state.simUpgradeOpen === item.id;
  const code = item.target.startsWith('belt:') ? null : item.code;
  return h('li', { class: `ag-lab-up${item.problem ? ' is-refused' : ''}${open ? ' is-open' : ''}`, 'data-upgrade': item.id },
    h('div', { class: 'ag-lab-up-main' },
      h('strong', {}, item.name),
      h('span', {}, item.problem ?? item.text),
      h('small', {}, [item.equipment, item.powerKw !== null && `+${num(item.powerKw, 2)} kW`].filter(Boolean).join(', '))),
    changeLabel(item.label, item.why),
    h('div', { class: 'ag-lab-up-price' }, h('b', {}, cash(item.price, currency)),
      h('em', { class: `ag-sim-src ${item.assumed ? 'is-guess' : 'is-you'}`, title: item.source ?? 'No source yet' }, item.assumed ? 'assumed' : item.source)),
    h('div', { class: 'ag-lab-up-actions' },
      h('button', { type: 'button', class: 'ag-btn is-small', disabled: state.busy || Boolean(item.problem), onclick: () => { document.getElementById('ag-sim-lab')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); actions.simWhatIf({ upgrades: [item.id] }); } }, icon('play', 13), 'Try it'),
      h('button', { type: 'button', class: `ag-btn is-small is-ghost${chosen ? ' is-on' : ''}`, 'aria-pressed': String(chosen), disabled: Boolean(item.problem), title: 'Runs it together with the other changes of the what-if form', onclick: () => { draft.upgrades = chosen ? draft.upgrades.filter((id) => id !== item.id) : [...draft.upgrades, item.id]; actions.repaint(); } }, icon(chosen ? 'check' : 'plus', 13), chosen ? 'In the what-if' : 'Combine'),
      h('button', { type: 'button', class: 'ag-icon-btn is-small', 'aria-expanded': String(open), 'aria-label': `Change the numbers of ${item.name}`, title: 'Price, effect, power, equipment and source', onclick: () => { Object.assign(state, { simUpgradeOpen: open ? null : item.id, simUpgradeForm: null }); actions.repaint(); } }, icon('pencil-line', 14))),
    open && upgradeForm(state, item, sim, code, currency, actions));
}

/** The numbers behind one upgrade. It stays "assumed" until its source is written down. */
function upgradeForm(state, item, sim, code, currency, actions) {
  const form = state.simUpgradeForm ??= { price: String(item.price), amount: item.amount === null ? '' : String(shown(item.amountAbout, item.amount)), powerKw: item.powerKw === null ? '' : String(item.powerKw), equipment: item.equipment, source: item.source ?? '' };
  const close = (done) => { if (done) { Object.assign(state, { simUpgradeOpen: null, simUpgradeForm: null }); actions.repaint(); } };
  const save = () => actions.simUpgrade({
    id: item.id, price: form.price, equipment: form.equipment, source: form.source, powerKw: form.powerKw,
    ...(item.amountAbout ? { amount: form.amount === '' ? '' : Number(form.amount) / (item.amountAbout.scale ?? 1) } : {}),
  }).then(close);
  const input = (key, name, unit, attrs = {}) => h('label', { class: 'ag-field' }, h('span', {}, name),
    h('span', { class: 'ag-input-unit is-wide' }, h('input', { type: 'text', inputmode: 'decimal', value: form[key], 'aria-label': `${name}: ${item.name}`, oninput: (event) => { form[key] = event.target.value; }, ...attrs }), unit && h('span', {}, unit)));
  const words = (key, name, placeholder) => h('label', { class: 'ag-field' }, h('span', {}, name), h('input', { class: 'ag-input', value: form[key], maxlength: 200, placeholder, 'aria-label': `${name}: ${item.name}`, oninput: (event) => { form[key] = event.target.value; } }));
  const powered = !code || sim.inputs.flatMap((group) => (group.code === code ? group.rows : [])).some((row) => /powerKw$/.test(row.key) && row.value !== null);
  return h('form', { class: 'ag-lab-up-form', novalidate: true, onsubmit: (event) => { event.preventDefault(); save(); } },
    input('price', 'Price', currency),
    item.amountAbout && input('amount', item.amountAbout.label, item.amountAbout.unit),
    input('powerKw', 'Added power', 'kW', { placeholder: 'not known', title: powered ? null : `${code}'s own power is not set, so added power can't be counted yet` }),
    words('equipment', 'Equipment', 'What you would buy'),
    words('source', 'Source', 'Quote, catalogue or link'),
    h('footer', {},
      item.edited && h('button', { type: 'button', class: 'ag-btn is-small is-ghost', disabled: state.busy, onclick: () => actions.simUpgrade({ id: item.id, reset: true }).then(close) }, 'Back to the assumed numbers'),
      h('button', { type: 'submit', class: 'ag-btn is-small is-primary', disabled: state.busy }, icon('check', 14), 'Save')));
}
