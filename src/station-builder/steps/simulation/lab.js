// "Change it myself": a workbench. Pick a part of the line on its own picture, change its numbers, count what
// that costs or leave it out, and run it all together. No AI. The result opens on Compare, the only place where a
// change is saved. Below the page part: what can be done with any result (make it a version, keep it as a trial,
// name its changes, delete it). What can be set is in bench-model.js, its sections in bench-values.js.
import { ask, askName } from '../../common/ask.js';
import { h, icon, toast } from '../../common/dom.js';
import { amountOf, buyOf, draftOf, leversOf, sectionsOf } from './bench-model.js';
import { sectionsView } from './bench-values.js';
import { resultRows } from './lab-model.js';
import { portrait, stateBar } from './line-map.js';
import { botMark } from './editor-hud.js';
import { editLine, goTo } from './places.js';
import { baseOf, cash, num, pct, signed } from './sim-model.js';
import { partOf, shown } from './versions-model.js';
import { mapRows, roleOf, roleSentence } from './workspace-model.js';

/** What is being put together, kept between repaints: the values typed (by part and field) and the upgrades whose price is counted. */
export const draftWhatIf = (state) => (state.simWhatIf ??= { target: null, typed: {}, upgrades: [], problem: null });

const partName = (part) => (part.kind === 'station' ? `${part.code} ${part.name}` : part.kind === 'belt' ? `Belt ${part.code}` : 'The shift');

export function changeView(state, sim, results, actions) {
  const options = sim.whatIfOptions;
  const draft = draftWhatIf(state);
  const chosen = state.simStation ? options.find((row) => row.kind === 'station' && sim.stations[row.index]?.id === state.simStation) : null;
  const neck = options.find((row) => row.kind === 'station' && sim.stations[row.index]?.id === results?.bottleneck);
  const part = partOf(options, draft.target ?? (chosen ?? neck ?? options[0])?.target);
  draft.target = part.target;
  draft.upgrades = draft.upgrades.filter((id) => sim.upgrades.some((item) => item.id === id && !item.problem));
  // Another part of the page can ask for the prices (sim-view.js go).
  if (state.simBenchAt === 'im-prices') state.simPricesOpen = true;
  state.simBenchAt = null;
  const levers = leversOf(options, sim.upgrades);
  const made = () => draftOf(draft, levers);

  // What follows a typed number without the page being drawn again: the ticket, the figures and the counts.
  const cart = h('aside', { class: 'im-cart', 'aria-label': 'This configuration' });
  const picture = h('div', { class: 'im-picture' });
  const counts = [];
  const counter = (target) => { const el = h('em', { class: 'im-count' }); counts.push((changes) => { const n = changes.filter((change) => change.target === target).length; el.hidden = !n; el.textContent = String(n); el.title = `${n} change${n === 1 ? '' : 's'}`; }); return el; };
  const pick = (target) => {
    draft.target = target;
    const row = options.find((item) => item.target === target);
    if (row?.kind === 'station') state.simStation = sim.stations[row.index].id;
    actions.repaint();
  };
  const at = (target, field) => { const lever = levers.get(`${target}|${field}`); return lever && (made().changes.find((change) => change.key === lever.key)?.to ?? lever.value); };
  const value = (field) => at(part.target, field);
  const { sections, refused } = sectionsOf(part, sim.upgrades);
  const wholeKey = sections[0].levers.find((lever) => lever.field.startsWith('phase:'))?.key;
  const pay = (lever, on) => { draft.upgrades = [...draft.upgrades.filter((id) => id !== lever.upgrade.id), ...(on ? [lever.upgrade.id] : [])]; };
  const bench = sectionsView(part, {
    sections, refused, made, value, typed: draft.typed, currency: sim.effective.economics.currency,
    whole: draft.typed[wholeKey] ? true : Boolean(state.simWhole),
    setWhole: (on) => {
      state.simWhole = on;
      // The one that is left is let go: both at once would count the same seconds twice.
      sections[0].levers.filter((lever) => (lever.key === wholeKey) !== on).forEach((lever) => { delete draft.typed[lever.key]; });
      actions.repaint();
    },
    seconds: () => Math.max(1, at('line', 'lengthHours') * 3600 - at('line', 'breakMinutes') * 60),
    take: (key, text) => { draft.typed[key] = text; draft.problem = null; refresh(); },
    leave: (key) => { delete draft.typed[key]; refresh(); },
    buy: (lever) => pay(lever, true),
    pay: (lever, on) => { pay(lever, on); refresh(); },
    isOpen: (lever) => state.simUpgradeOpen === lever.upgrade.id,
    openForm: (lever) => { Object.assign(state, { simUpgradeOpen: state.simUpgradeOpen === lever.upgrade.id ? null : lever.upgrade.id, simUpgradeForm: null }); actions.repaint(); },
    form: (lever, to) => priceForm(state, lever, to, sim, actions, () => pay(lever, true)),
  });
  const refresh = () => {
    const now = made();
    cart.replaceChildren(...cartOf(state, sim, results, now, actions).filter(Boolean));
    drawPart(picture, part, sim, value);
    counts.forEach((put) => put(now.changes));
    bench.update();
  };
  const view = h('div', { class: 'im-change' },
    partRail(sim, results, options, part, pick, counter),
    h('div', { class: 'im-main', role: 'region', 'aria-label': `Change ${partName(part)}` },
      h('div', { class: 'im-stage' }, picture, stageWords(sim, results, part)),
      bench.el,
      pricesOf(state, sim, levers, pick)),
    cart);
  refresh();
  // A long line runs out of a small window: the chosen part stays in sight.
  queueMicrotask(() => {
    const [line, on] = [view.querySelector('.rl-line'), view.querySelector('.rl-line [aria-pressed="true"]')];
    if (line && on && line.scrollWidth > line.clientWidth) line.scrollLeft = on.offsetLeft - (line.clientWidth - on.offsetWidth) / 2;
  });
  return view;
}

/** The line itself to pick from: its stations, the belts between them, and the shift they all share. */
function partRail(sim, results, options, part, pick, counter) {
  const rows = results ? mapRows(baseOf(results), sim.stations, { bottleneck: results.bottleneck, plannedSeconds: results.shift?.plannedSeconds }) : [];
  const shift = options.find((row) => row.kind === 'line');
  const beltOf = (id) => options.find((row) => row.target === `belt:${id}`);
  const press = (option, cls, label, ...body) => h('button', { type: 'button', class: `rl-part ${cls}`, 'aria-pressed': String(option.target === part.target), 'aria-label': label, 'data-part': option.target, onclick: () => pick(option.target) }, body, counter(option.target));
  return h('div', { class: 'rl', role: 'group', 'aria-label': 'Pick a part of the line' },
    h('div', { class: 'rl-line' }, options.filter((row) => row.kind === 'station').map((option, i, all) => {
      const station = sim.stations[option.index];
      const row = rows.find((item) => item.id === station.id);
      const role = row && roleOf(row);
      const belt = beltOf(station.id);
      return [
        press(option, `is-station${role ? ` is-${role.id}` : ''}`, `${option.code} ${option.name}${role ? `: ${role.text}` : ''}`,
          role?.id === 'neck' && h('span', { class: 'rl-role' }, icon('crosshair', 12), 'Slowest'),
          portrait(sim.line, station, option.index),
          h('span', { class: 'rl-name' }, h('b', {}, option.code), h('span', {}, option.name)),
          row && stateBar(row)),
        belt ? press(belt, 'is-belt', `Belt ${belt.code}`, h('span', { class: 'rl-belt', 'aria-hidden': 'true' }, [0, 1].map((k) => h('i', { style: { '--k': k } }))), h('span', { class: 'rl-name' }, h('b', {}, 'Belt'), h('span', {}, `${belt.fields.find((field) => field.field === 'capacity')?.value ?? ''} places`))) : i < all.length - 1 && h('span', { class: 'rl-gap', 'aria-hidden': 'true' }),
      ];
    })),
    shift && press(shift, 'is-shift', 'The shift', h('span', { class: 'rl-clock', 'aria-hidden': 'true' }, icon('clock', 34)), h('span', { class: 'rl-name' }, h('b', {}, 'The shift'), h('span', {}, `${shift.fields.find((field) => field.field === 'lengthHours')?.value ?? ''} hours`))));
}

/** The part on the bench. It follows what is typed: more machines, more places on the belt, a longer shift. */
function drawPart(box, part, sim, value) {
  const now = part.kind === 'station' ? Math.max(Math.round(value('machines') ?? 1), 1) : part.kind === 'belt' ? Math.max(1, Math.round(value('capacity') ?? 1)) : `${value('lengthHours')}:${value('breakMinutes')}`;
  const key = `${part.target}|${now}`;
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  const own = part.fields.find((field) => ['machines', 'capacity'].includes(field.field))?.value ?? 1;
  if (part.kind === 'station') {
    const pieces = Math.min(4, now);
    box.replaceChildren(h('div', { class: 'im-machines', style: { '--n': pieces } }, Array.from({ length: pieces }, (_, i) => h('span', { class: i < own ? '' : 'is-new' }, portrait(sim.line, sim.stations[part.index], part.index)))));
  } else if (part.kind === 'belt') {
    box.replaceChildren(h('div', { class: 'im-belt' }, icon('unfold-horizontal', 34)));
  } else {
    box.replaceChildren(h('div', { class: 'im-belt' }, icon('clock', 34)));
  }
}

function stageWords(sim, results, part) {
  const title = h('h3', {}, part.kind === 'station' ? [h('span', {}, part.code), ` ${part.name}`] : part.kind === 'belt' ? 'The belt between them' : 'The shift');
  if (part.kind !== 'station' || !results) return h('div', {}, title, h('p', {}, part.kind === 'belt' ? `${part.code}. Its places let one station go on while the other stops.` : 'Every station works this long. A longer shift makes more, and costs more hours.'));
  const row = mapRows(baseOf(results), sim.stations, { bottleneck: results.bottleneck, plannedSeconds: results.shift?.plannedSeconds }).find((item) => item.id === sim.stations[part.index].id);
  return [h('div', {}, title, row && h('p', {}, roleSentence(row))), row && h('dl', {},
    [[pct(row.working, 0), 'working'], [`${num(row.downMinutes, 0)} min`, 'stopped'], [num(row.units, 0), 'units']].map(([value, name]) => h('div', {}, h('dd', {}, value), h('dt', {}, name))))];
}

// ---------- this configuration ----------

function cartOf(state, sim, results, { changes, problems, body, price, unpriced }, actions) {
  const draft = draftWhatIf(state);
  const count = changes.length;
  const wrong = Object.keys(problems).length > 0;
  const { currency } = sim.effective.economics;
  const send = () => runAndCompare(state, actions, body, () => Object.assign(draft, { typed: {}, upgrades: [] }));
  const item = (kind, text, price, leave) => h('li', { class: `is-${kind}` }, h('span', {}, text, price && h('small', {}, price)), h('button', { type: 'button', class: 'ag-icon-btn is-small', title: 'Leave it out', 'aria-label': `Leave out ${text}`, onclick: leave }, icon('x', 13)));
  const last = lastOf(state, sim, results);
  return [
    h('header', {}, h('h3', {}, 'This configuration'), count > 0 && h('b', { title: `${count} change${count === 1 ? '' : 's'}` }, String(count))),
    count > 0
      ? h('ul', {}, changes.map((change) => item(change.lever.group ?? 'values', change.text, change.bought ? `${cash(change.price, currency)}${change.lever.upgrade.assumed ? ', assumed' : ''}` : null, () => { delete draft.typed[change.key]; actions.repaint(); })))
      : last ?? h('ol', { class: 'im-steps' }, [['Pick a part', 'a station, a belt or the shift'], ['Change it', 'move a slider or type a number'], ['Compare it', 'all your changes, run 30 times beside the line now']].map(([name, about]) => h('li', {}, h('span', {}, h('b', {}, name), h('small', {}, about))))),
    price > 0 && h('p', { class: 'im-cart-price' }, 'To buy', h('b', {}, cash(price, currency))),
    price > 0 && paybackOf(state, sim, actions),
    price > 0 && unpriced > 0 && h('p', { class: 'im-cart-note' }, icon('triangle-alert', 13), `${unpriced} more change${unpriced === 1 ? ' has' : 's have'} no price counted, so the payback will look too good.`),
    h('button', { type: 'button', class: 'ag-btn is-primary is-large', disabled: state.busy || !count || wrong, title: wrong ? 'One of the values isn\'t a number' : null, onclick: send }, icon('git-compare-arrows', 16), 'Run and compare'),
    count > 0 && last,
    savedOf(state, sim, actions),
  ];
}

/** Runs changes beside the line now and opens Compare on them, which waits for the result. */
export const runAndCompare = (state, actions, body, then = () => {}) => actions.simWhatIf(body).then((done) => {
  if (!done) return;
  then();
  Object.assign(state, { simPicked: null, simJustRan: true, cmpWait: true, cmpOther: true });
  goTo('compare');
});

/** Opens Compare on results there are already. */
export function compareThese(state, ids) {
  Object.assign(state, { simPicked: ['base', ...ids], cmpWait: false, cmpOther: true });
  goTo('compare');
}

/** The newest of your own results, once one was run from here: what it gave, and the way to Compare. */
function lastOf(state, sim, results) {
  if (!state.simJustRan) return null;
  const entry = resultRows(sim, results).find((row) => row.by === 'you');
  if (!entry) return null;
  if (entry.status === 'running') return h('div', { class: 'im-last', role: 'status' }, icon('loader-circle', 15), h('p', {}, 'Running it'));
  if (entry.status === 'failed') return h('div', { class: 'im-last is-worse', role: 'alert' }, icon('circle-x', 15), h('p', {}, entry.item.error || 'It didn\'t run.'));
  const { gain, verdict } = entry.row;
  const none = verdict === 'same' && Math.abs(gain) < 0.05;
  return h('div', { class: `im-last is-${verdict}`, role: 'status' },
    h('p', {}, h('strong', {}, none ? 'No change in units' : `${signed(gain)} units a shift`), h('span', {}, `${entry.item.name}${verdict === 'same' && !none ? '. It may be luck' : ''}`)),
    entry.comparable && h('button', { type: 'button', class: 'ag-btn is-small', onclick: () => compareThese(state, [entry.id]) }, icon('git-compare-arrows', 14), 'Compare and save'));
}

/** Changes kept under a name: to run again on today's settings, or to forget. */
function savedOf(state, sim, actions) {
  if (!sim.saved?.length) return null;
  const said = (item) => item.changes?.map((change) => change.text).filter(Boolean).join(', ') || `${Object.keys(item.set).length} value${Object.keys(item.set).length === 1 ? '' : 's'}`;
  return h('details', { class: 'im-saved', open: Boolean(state.simSavedOpen), ontoggle: (event) => { state.simSavedOpen = event.target.open; } },
    h('summary', {}, icon('folder', 13), `Saved changes (${sim.saved.length})`),
    h('ul', {}, sim.saved.map((item) => h('li', {},
      h('div', {}, h('b', {}, item.name), h('small', {}, said(item))),
      h('button', { type: 'button', class: 'ag-icon-btn is-small', disabled: state.busy, title: 'Run it', 'aria-label': `Run ${item.name}`, onclick: () => runAndCompare(state, actions, { saved: item.id }) }, icon('play', 13)),
      h('button', { type: 'button', class: 'ag-icon-btn is-small', disabled: state.busy, title: 'Forget it', 'aria-label': `Forget ${item.name}`, onclick: () => actions.simForget(item.id) }, icon('trash-2', 13))))));
}

// ---------- the prices ----------

/** Every price of the line in one list, and how soon a purchase must pay back. A row goes to its number on the bench. */
function pricesOf(state, sim, levers, pick) {
  const { currency } = sim.effective.economics;
  const sold = [...levers.values()].filter((lever) => lever.upgrade);
  if (!sold.length) return null;
  const guesses = sold.filter((lever) => lever.upgrade.assumed).length;
  const open = ({ target, upgrade, key }) => {
    Object.assign(state, { simUpgradeOpen: upgrade.id, simUpgradeForm: null, simWhole: false });
    pick(target);
    document.querySelector(`[data-lever="${CSS.escape(key)}"]`)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'center' });
  };
  return h('details', { class: 'im-prices', id: 'im-prices', open: Boolean(state.simPricesOpen), ontoggle: (event) => { state.simPricesOpen = event.target.open; } },
    h('summary', {}, icon('coins', 17), h('b', {}, 'All prices of this line'), h('span', { class: guesses ? 'is-guess' : '' }, guesses ? `${guesses} of ${sold.length} are guesses` : `${sold.length} set by you`), icon('chevron-down', 16)),
    h('ul', {}, sold.map((lever) => h('li', {}, h('button', { type: 'button', onclick: () => open(lever) },
      h('span', {}, lever.upgrade.name), h('b', {}, cash(lever.upgrade.price, currency)), h('small', { class: lever.upgrade.assumed ? 'is-guess' : '' }, lever.upgrade.assumed ? 'assumed' : lever.upgrade.source), icon('pencil-line', 14))))));
}

/** How soon a purchase must pay back to be called worth it. */
const paybackOf = (state, sim, actions) => h('label', { class: 'im-limit', title: 'A purchase is worth it when what it earns pays its price within this many shifts' }, 'Worth it within',
  h('span', { class: 'ag-input-unit' }, h('input', { type: 'number', min: '1', step: '10', value: String(sim.paybackLimit), 'aria-label': 'Most shifts to pay back', disabled: state.busy, onchange: (event) => actions.simUpgrade({ paybackLimit: Number(event.target.value) }) }), h('span', {}, 'shifts')));

/** The price of one value of a number (`to`: what is typed, or null for the one it is sold at). It stays "assumed" until its source is written down. */
function priceForm(state, lever, to, sim, actions, onSaved) {
  const { upgrade: item, code } = lever;
  const { currency } = sim.effective.economics;
  // A price is for one value: another one starts empty, so that the old price is never taken for it.
  const other = to !== null && buyOf(lever, to) === 'other';
  if (state.simUpgradeForm?.other !== other) state.simUpgradeForm = { other, price: other ? '' : String(item.price), powerKw: item.powerKw === null ? '' : String(item.powerKw), equipment: item.equipment, source: other ? '' : item.source ?? '' };
  const form = state.simUpgradeForm;
  const close = (done) => { if (done) { Object.assign(state, { simUpgradeOpen: null, simUpgradeForm: null }); actions.repaint(); } };
  const save = () => {
    if (!(Number(form.price) > 0)) { toast('Write the price first', 'error'); return; }
    const amount = item.amountAbout ? { amount: other ? amountOf(lever, to) : item.amount } : {};
    actions.simUpgrade({ id: item.id, price: form.price, equipment: form.equipment, source: form.source, powerKw: form.powerKw, ...amount }).then((done) => { if (done && to !== null) onSaved(); close(done); });
  };
  const input = (key, name, unit, attrs = {}) => h('label', { class: 'ag-field' }, h('span', {}, name),
    h('span', { class: 'ag-input-unit is-wide' }, h('input', { type: 'text', inputmode: 'decimal', value: form[key], 'aria-label': `${name}: ${item.name}`, oninput: (event) => { form[key] = event.target.value; }, ...attrs }), unit && h('span', {}, unit)));
  const words = (key, name, placeholder) => h('label', { class: 'ag-field' }, h('span', {}, name), h('input', { class: 'ag-input', value: form[key], maxlength: 200, placeholder, 'aria-label': `${name}: ${item.name}`, oninput: (event) => { form[key] = event.target.value; } }));
  const powered = item.target.startsWith('belt:') || sim.inputs.flatMap((group) => (group.code === code ? group.rows : [])).some((row) => /powerKw$/.test(row.key) && row.value !== null);
  return h('form', { class: 'im-up-form', novalidate: true, onsubmit: (event) => { event.preventDefault(); save(); } },
    input('price', `Price for ${shown(lever, other ? to : lever.buyTo)}${lever.unit ? ` ${lever.unit}` : ''}`, currency),
    words('source', 'Where it comes from', 'Quote, catalogue or link'),
    words('equipment', 'Equipment', 'What you would buy'),
    input('powerKw', 'Added power', 'kW', { placeholder: 'not known', title: powered ? null : `${code}'s own power is not set, so added power can't be counted yet` }),
    h('footer', {},
      item.edited && h('button', { type: 'button', class: 'ag-btn is-small is-ghost', disabled: state.busy, onclick: () => actions.simUpgrade({ id: item.id, reset: true }).then(close) }, 'Back to the assumed price'),
      h('button', { type: 'submit', class: 'ag-btn is-small is-primary', disabled: state.busy }, icon('check', 14), 'Save')));
}

// ---------- what can be done with a result ----------

/** A result's changes in the line itself, by the Editor Agent, where they wait for your "Make it". Only Compare has this. */
export function versionButton(state, entry, actions, { off = null } = {}) {
  return h('button', {
    type: 'button', class: 'ag-btn is-primary', disabled: state.busy || Boolean(off), title: off,
    onclick: () => actions.versionEdit(entry.build.body).then((done) => { if (done) { state.cmpOther = false; editLine(); } }),
  }, botMark(17), 'Make it a new version');
}

/** Keeps a result with everything needed to run it again, as a file in results/trials. */
export async function saveResult(actions, entry) {
  const name = await askName({ title: 'Name this trial', text: 'Kept as a file in results/trials, with everything needed to run it again.', value: entry.item.name });
  if (!name) return;
  if (await actions.simTrial({ name, result: entry.id })) toast(`Saved the trial "${name}" in results/trials`, 'ok');
}

/** Deletes a result that isn't worth keeping. The line and the changes saved under a name stay. */
export async function removeResult(actions, entry) {
  if (!await ask({ title: `Delete "${entry.item.name}"?`, text: entry.by === 'overview' ? 'It won\'t come back when the line runs again. You can still try this machine yourself in Improve. Your line stays as it is.' : 'Its result goes for good. Your line stays as it is.', yes: 'Delete' })) return false;
  const done = await actions.simRemove(entry.id);
  if (done) toast(`Deleted "${entry.item.name}"`, 'ok');
  return done;
}

/** Whether a result can be deleted: any that isn't running. The upgrade that runs with the line itself is hidden from then on. */
export const canRemove = (entry) => Boolean(entry) && entry.status !== 'running';

/** Names a result's changes: the 3D view, the what-ifs and the Analyst know them by it. */
export async function saveChanges(actions, scenario, suggestion) {
  const name = await askName({ title: 'Name these changes', text: 'You can run or compare them later under this name.', value: suggestion.slice(0, 60) });
  if (!name) return;
  if (await actions.simSave({ name, scenario })) toast(`Saved "${name}"`, 'ok');
}
