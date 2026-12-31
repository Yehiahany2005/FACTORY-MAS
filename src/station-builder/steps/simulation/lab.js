// "Change it myself": a workbench. Pick a part of the line on its own picture, change its numbers or buy
// something for it, and run it all together. No AI. The result lands in "My configurations". Below the page
// part: what can be done with any result (build it, keep it as a trial, name its changes), which Compare
// and the Analyst use too. The number controls are in bench-values.js.
import { IMPROVEMENTS, grouped, groupOf } from '../../../sim/improvement-groups.js';
import { h, icon, toast } from '../../common/dom.js';
import { drawing, robotArm } from './art.js';
import { kindsOf, valuesView, written } from './bench-values.js';
import { resultRows, stepOf } from './lab-model.js';
import { portrait, stateBar } from './line-map.js';
import { editLine, goTo } from './places.js';
import { baseOf, cash, num, pct, signed } from './sim-model.js';
import { changeLabel } from './sim-parts.js';
import { partOf, shown, typed } from './versions-model.js';
import { mapRows, roleOf, roleSentence } from './workspace-model.js';

/** What is being put together, kept between repaints: the values typed (by part and field) and the upgrades. */
export const draftWhatIf = (state) => (state.simWhatIf ??= { target: null, typed: {}, upgrades: [], problem: null });

/** The typed values as changes, and what is wrong with any of them. → { changes: [{ key, target, field, to, text }], problems: { key: text } } */
function changesOf(draft, options) {
  const changes = [];
  const problems = {};
  Object.entries(draft.typed).forEach(([key, text]) => {
    const [target, name] = key.split('|');
    const part = options.find((row) => row.target === target);
    const field = part?.fields.find((item) => item.field === name);
    if (!field || String(text).trim() === '') return;
    const { to, problem } = typed(field, text);
    if (problem) problems[key] = problem;
    else if (to !== field.value) changes.push({ key, target, field: name, to, text: `${part.kind === 'line' ? '' : `${part.code} `}${field.label}: ${written(field, field.value)} → ${written(field, to)}` });
  });
  return { changes, problems };
}

// ---------- the bench ----------

/** What can be done to a part, each with a colour of its own (improve.css). The last three are the groups of improvement-groups.js. */
const SECTIONS = [
  { id: 'values', name: 'Its numbers', icon: 'sliders-horizontal' },
  { id: 'tuning', name: 'Tuning', icon: 'settings-2' },
  { id: 'equipment', name: 'Better equipment', icon: 'sparkles' },
  { id: 'machine', name: 'Extra machine', icon: 'boxes' },
];
const partName = (part) => (part.kind === 'station' ? `${part.code} ${part.name}` : part.kind === 'belt' ? `Belt ${part.code}` : 'The shift');
/** The upgrades of a part: a station's own, or those of all the belts. */
const upgradesFor = (sim, part) => (part.kind === 'line' ? [] : sim.upgrades.filter((item) => (part.kind === 'belt' ? item.target.startsWith('belt:') : item.target === part.target)));

export function changeView(state, sim, results, actions) {
  const options = sim.whatIfOptions;
  const draft = draftWhatIf(state);
  const chosen = state.simStation ? options.find((row) => row.kind === 'station' && sim.stations[row.index]?.id === state.simStation) : null;
  const neck = options.find((row) => row.kind === 'station' && sim.stations[row.index]?.id === results?.bottleneck);
  const part = partOf(options, draft.target ?? (chosen ?? neck ?? options[0])?.target);
  draft.target = part.target;
  draft.upgrades = draft.upgrades.filter((id) => sim.upgrades.some((item) => item.id === id && !item.problem));
  // Another part of the page can ask for the numbers or for the upgrades (sim-view.js go).
  const asked = state.simBenchAt;
  state.simBenchAt = null;
  if (asked === 'im-fields') state.simBench = 'values';
  if (asked === 'im-upgrades' && (state.simBench ?? 'values') === 'values') state.simBench = grouped(upgradesFor(sim, part))[0]?.id ?? 'equipment';
  const section = SECTIONS.find((item) => item.id === state.simBench) ?? SECTIONS[0];

  // What follows a typed number without the page being drawn again: the ticket, the picture and the counts.
  const cart = h('aside', { class: 'im-cart', 'aria-label': 'This configuration' });
  const picture = h('div', { class: 'im-picture' });
  const counts = [];
  const counter = (count) => { const el = h('em', { class: 'im-count' }); counts.push(() => { const n = count(); el.hidden = !n; el.textContent = String(n); el.title = `${n} change${n === 1 ? '' : 's'}`; }); return el; };
  const changesNow = () => changesOf(draft, options);
  const refresh = () => { cart.replaceChildren(...cartOf(state, sim, results, actions).filter(Boolean)); drawPart(picture, part, sim, draft, section.id); counts.forEach((put) => put()); };
  const picked = () => draft.upgrades.map((id) => sim.upgrades.find((item) => item.id === id)).filter(Boolean);
  const pick = (target) => {
    draft.target = target;
    const row = options.find((item) => item.target === target);
    if (row?.kind === 'station') state.simStation = sim.stations[row.index].id;
    actions.repaint();
  };
  const view = h('div', { class: 'im-change' },
    partRail(sim, results, options, part, pick, (target) => counter(() => changesNow().changes.filter((change) => change.target === target).length + picked().filter((item) => item.target === target).length)),
    h('div', { class: 'im-main' },
      h('section', { class: `im-bench is-${section.id}`, 'aria-label': `Change ${partName(part)}` },
        h('div', { class: 'im-tiles', role: 'group', 'aria-label': 'What to change' }, SECTIONS.map((item) => tile(state, sim, part, item, item === section, actions, counter(() => (item.id === 'values' ? changesNow().changes.filter((change) => change.target === part.target).length : picked().filter((upgrade) => groupOf(upgrade.kind) === item.id).length))))),
        h('div', { class: 'im-bench-body' },
          h('div', { class: 'im-stage' }, picture, stageWords(sim, results, part)),
          section.id === 'values' ? valuesOf(state, part, draft, changesNow, refresh, actions) : upgradesOf(state, sim, part, section, actions)))),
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

function tile(state, sim, part, item, on, actions, count) {
  const own = upgradesFor(sim, part).filter((upgrade) => groupOf(upgrade.kind) === item.id);
  const all = sim.upgrades.filter((upgrade) => groupOf(upgrade.kind) === item.id);
  const { currency } = sim.effective.economics;
  const about = item.id === 'values' ? `${part.fields.length} you can set yourself`
    : own.length ? `${own.length} option${own.length === 1 ? '' : 's'} from ${cash(Math.min(...own.map((upgrade) => upgrade.price)), currency)}`
      : all.length ? 'Only for other parts' : 'None for this line';
  return h('button', { type: 'button', class: `im-tile is-${item.id}`, 'aria-pressed': String(on), disabled: item.id !== 'values' && !all.length, onclick: () => { state.simBench = item.id; actions.repaint(); } },
    h('span', { class: 'im-tile-icon' }, icon(item.icon, 20)), h('span', {}, h('b', {}, item.name), h('small', {}, about)), count);
}

/** The part on the bench. It follows what is typed: more machines, more places on the belt, a longer shift. */
function drawPart(box, part, sim, draft, section) {
  const field = (name) => part.fields.find((item) => item.field === name);
  const now = (name) => { const item = field(name); const text = draft.typed[`${part.target}|${name}`]; if (!item || text === undefined || String(text).trim() === '') return item?.value; return typed(item, text).to ?? item.value; };
  const second = part.kind === 'station' ? sim.upgrades.find((item) => item.kind === 'machine' && item.target === part.target && !item.problem) : null;
  const added = Boolean(second) && draft.upgrades.includes(second.id);
  // Under "Extra machine" the second one is already there as a shadow; adding it makes it real.
  const extra = added || (Boolean(second) && section === 'machine');
  const count = part.kind === 'station' ? Math.max(Math.round(now('machines') ?? 1), 1) : 0;
  const key = [part.target, part.kind === 'station' ? `${count}:${extra}:${added}` : part.kind === 'belt' ? now('capacity') : `${now('lengthHours')}:${now('breakMinutes')}`].join('|');
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  if (part.kind === 'station') {
    const pieces = Math.min(4, count + (extra && count === (field('machines')?.value ?? 1) ? 1 : 0));
    const own = field('machines')?.value ?? 1;
    box.replaceChildren(h('div', { class: 'im-machines', style: { '--n': pieces } }, Array.from({ length: pieces }, (_, i) => h('span', { class: i < own ? '' : added || count > own ? 'is-new' : 'is-new is-ghost' }, portrait(sim.line, sim.stations[part.index], part.index), i >= own && h('em', {}, icon('plus', 13), 'one more')))));
  } else if (part.kind === 'belt') {
    const places = Math.max(1, Math.round(now('capacity') ?? 1));
    const own = field('capacity')?.value ?? places;
    box.replaceChildren(h('div', { class: 'im-belt', style: { '--n': Math.min(places, 40) } }, Array.from({ length: Math.min(places, 40) }, (_, i) => h('i', { class: i >= own ? 'is-new' : '' }))));
  } else {
    const [hours, rest] = [now('lengthHours') ?? 0, (now('breakMinutes') ?? 0) / 60];
    const round = 2 * Math.PI * 62;
    const share = Math.min(1, hours / 12);
    const work = Math.max(0, hours - rest);
    box.replaceChildren(h('div', { class: 'im-clock' }, drawing('0 0 160 160', `<circle class="c-back" cx="80" cy="80" r="62"/><circle class="c-on" cx="80" cy="80" r="62" transform="rotate(-90 80 80)" stroke-dasharray="${share * round} ${round}"/>${Array.from({ length: 12 }, (_, i) => `<path class="c-tick" transform="rotate(${i * 30} 80 80)" d="M80 34v6"/>`).join('')}`), h('span', {}, h('b', {}, `${num(work, work % 1 ? 1 : 0)} h`), h('small', {}, 'of work'))));
  }
}

function stageWords(sim, results, part) {
  const title = h('h3', {}, part.kind === 'station' ? [h('span', {}, part.code), ` ${part.name}`] : part.kind === 'belt' ? 'The belt between them' : 'The shift');
  if (part.kind !== 'station' || !results) return [title, h('p', {}, part.kind === 'belt' ? `${part.code}. Its places let one station go on while the other stops.` : 'Every station works this long. A longer shift makes more, and costs more hours.')];
  const row = mapRows(baseOf(results), sim.stations, { bottleneck: results.bottleneck, plannedSeconds: results.shift?.plannedSeconds }).find((item) => item.id === sim.stations[part.index].id);
  return [title, row && h('p', {}, roleSentence(row)), row && h('dl', {},
    [[pct(row.working, 0), 'working'], [`${num(row.downMinutes, 0)} min`, 'stopped'], [num(row.units, 0), 'units']].map(([value, name]) => h('div', {}, h('dd', {}, value), h('dt', {}, name))))];
}

/** The numbers of the chosen part, one kind at a time. */
function valuesOf(state, part, draft, changesNow, refresh, actions) {
  const kinds = kindsOf(part);
  const on = kinds.find((kind) => kind.id === state.simKind) ?? kinds[0];
  const { changes } = changesNow();
  const hints = [...new Set(on.fields.filter((field) => !/^(mtbf|mttr):/.test(field.field)).map((field) => field.hint).filter(Boolean))];
  const ctx = {
    typed: draft.typed, changesOf: changesNow,
    take: (key, text) => { draft.typed[key] = text; draft.problem = null; refresh(); },
    leave: (key) => { delete draft.typed[key]; refresh(); },
  };
  return h('div', { class: 'im-work im-fields', id: 'im-fields' },
    kinds.length > 1 && h('div', { class: 'im-kinds', role: 'group', 'aria-label': 'Which numbers' }, kinds.map((kind) => h('button', { type: 'button', 'aria-pressed': String(kind === on), onclick: () => { state.simKind = kind.id; actions.repaint(); } },
      icon(kind.icon, 16), kind.name, kind.fields.some((field) => changes.some((change) => change.key === `${part.target}|${field.field}`)) && h('i', { title: 'Changed' })))),
    h('p', { class: 'im-about' }, `${on.about}.${hints.length ? ` ${hints.join('. ')}.` : ''}`),
    valuesView(part, on, ctx));
}

// ---------- this configuration ----------

function cartOf(state, sim, results, actions) {
  const draft = draftWhatIf(state);
  const { changes, problems } = changesOf(draft, sim.whatIfOptions);
  const upgrades = draft.upgrades.map((id) => sim.upgrades.find((item) => item.id === id)).filter(Boolean);
  const count = changes.length + upgrades.length;
  const wrong = Object.keys(problems).length > 0;
  const { currency } = sim.effective.economics;
  const price = upgrades.reduce((sum, item) => sum + item.price, 0);
  const send = () => actions.simWhatIf({ changes: changes.map(({ target, field, to }) => ({ target, field, to })), upgrades: draft.upgrades })
    .then((done) => { if (done) { Object.assign(draft, { typed: {}, upgrades: [] }); state.simJustRan = true; actions.repaint(); } });
  const item = (kind, text, price, leave) => h('li', { class: `is-${kind}` }, h('span', {}, text, price && h('small', {}, price)), h('button', { type: 'button', class: 'ag-icon-btn is-small', title: 'Leave it out', 'aria-label': `Leave out ${text}`, onclick: leave }, icon('x', 13)));
  const last = lastOf(state, sim, results, actions);
  return [
    h('header', {}, h('h3', {}, 'This configuration'), count > 0 && h('b', { title: `${count} change${count === 1 ? '' : 's'}` }, String(count))),
    count > 0
      ? h('ul', {}, changes.map((change) => item('values', change.text, null, () => { delete draft.typed[change.key]; actions.repaint(); })),
        upgrades.map((upgrade) => item(groupOf(upgrade.kind), upgrade.name, `${cash(upgrade.price, currency)}${upgrade.assumed ? ', assumed' : ''}`, () => { draft.upgrades = draft.upgrades.filter((id) => id !== upgrade.id); actions.repaint(); })))
      : last ?? h('ol', { class: 'im-steps' }, [['Pick a part', 'a station, a belt or the shift'], ['Change it', 'a number, or something to buy'], ['Run it', 'all your changes together, 30 times']].map(([name, about]) => h('li', {}, h('span', {}, h('b', {}, name), h('small', {}, about))))),
    price > 0 && h('p', { class: 'im-cart-price' }, 'To buy', h('b', {}, cash(price, currency))),
    h('button', { type: 'button', class: 'ag-btn is-primary is-large', disabled: state.busy || !count || wrong, title: wrong ? 'One of the values isn\'t a number' : null, onclick: send }, icon('play', 16), 'Run it'),
    count > 0 && last,
    savedOf(state, sim, actions),
  ];
}

/** The newest of your own results, once one was run from here: what it gave, and the way to Compare. */
function lastOf(state, sim, results, actions) {
  if (!state.simJustRan) return null;
  const entry = resultRows(sim, results).find((row) => row.by === 'you');
  if (!entry) return null;
  if (entry.status === 'running') return h('div', { class: 'im-last', role: 'status' }, icon('loader-circle', 15), h('p', {}, 'Running it'));
  if (entry.status === 'failed') return h('div', { class: 'im-last is-worse', role: 'alert' }, icon('circle-x', 15), h('p', {}, entry.item.error || 'It didn\'t run.'));
  const { gain, verdict } = entry.row;
  const none = verdict === 'same' && Math.abs(gain) < 0.05;
  return h('div', { class: `im-last is-${verdict}`, role: 'status' },
    h('p', {}, h('strong', {}, none ? 'No change in units' : `${signed(gain)} units a shift`), h('span', {}, `${entry.item.name}${verdict === 'same' && !none ? '. It may be luck' : ''}`)),
    entry.comparable && h('button', { type: 'button', class: 'ag-btn is-small', onclick: () => { state.simPicked = ['base', entry.id]; actions.repaint(); goTo('compare'); } }, icon('git-compare-arrows', 14), 'Compare with the line now'));
}

/** Changes kept under a name: to run again on today's settings, or to forget. */
function savedOf(state, sim, actions) {
  if (!sim.saved?.length) return null;
  const said = (item) => item.changes?.map((change) => change.text).filter(Boolean).join(', ') || `${Object.keys(item.set).length} value${Object.keys(item.set).length === 1 ? '' : 's'}`;
  return h('details', { class: 'im-saved', open: Boolean(state.simSavedOpen), ontoggle: (event) => { state.simSavedOpen = event.target.open; } },
    h('summary', {}, icon('folder', 13), `Saved changes (${sim.saved.length})`),
    h('ul', {}, sim.saved.map((item) => h('li', {},
      h('div', {}, h('b', {}, item.name), h('small', {}, said(item))),
      h('button', { type: 'button', class: 'ag-icon-btn is-small', disabled: state.busy, title: 'Run it', 'aria-label': `Run ${item.name}`, onclick: () => { state.simJustRan = true; actions.simWhatIf({ saved: item.id }); } }, icon('play', 13)),
      h('button', { type: 'button', class: 'ag-icon-btn is-small', disabled: state.busy, title: 'Forget it', 'aria-label': `Forget ${item.name}`, onclick: () => actions.simForget(item.id) }, icon('trash-2', 13))))));
}

// ---------- the upgrades ----------

/** One group of upgrades for the chosen part, as cards; the other parts' are one press away. */
function upgradesOf(state, sim, part, section, actions) {
  const { currency } = sim.effective.economics;
  const items = sim.upgrades.filter((item) => groupOf(item.kind) === section.id);
  const own = upgradesFor(sim, part).filter((item) => items.includes(item));
  const all = state.simAllUpgrades || !own.length;
  const guesses = sim.upgrades.filter((item) => item.assumed).length;
  return h('div', { class: 'im-work im-ups', id: 'im-upgrades' },
    h('header', {},
      h('p', { class: 'im-about' }, `${IMPROVEMENTS.find((group) => group.id === section.id).about}.`),
      own.length > 0 && items.length > own.length && h('div', { class: 'sw-pick', role: 'group', 'aria-label': 'Which upgrades' }, [[false, part.kind === 'station' ? `For ${part.code}` : 'For the belts'], [true, 'Whole line']].map(([value, text]) => h('button', { type: 'button', 'aria-pressed': String(Boolean(all) === value), onclick: () => { state.simAllUpgrades = value; actions.repaint(); } }, text))),
      h('label', { class: 'im-limit', title: 'An upgrade is worth it when its extra contribution pays its price within this many shifts' }, 'Worth it within',
        h('span', { class: 'ag-input-unit' }, h('input', { type: 'number', min: '1', step: '10', value: String(sim.paybackLimit), 'aria-label': 'Most shifts to pay back', disabled: state.busy, onchange: (event) => actions.simUpgrade({ paybackLimit: Number(event.target.value) }) }), h('span', {}, 'shifts')))),
    h('ul', { class: 'up-cards' }, (all ? items : own).map((item) => upgradeCard(state, item, sim, currency, actions))),
    guesses > 0 && h('p', { class: 'sw-guess' }, icon('triangle-alert', 14), `${guesses} of ${sim.upgrades.length} prices are guesses until you set your own.`));
}

const KIND = {
  robot: [null, 'Time a unit'], camera: ['camera', 'Time a unit'], reliable: ['shield-check', 'Between two stops'], tooling: ['hammer', 'Scrapped'],
  repair: ['wrench', 'Each stop lasts'], buffer: ['unfold-horizontal', 'Places on the belt'], machine: ['factory', 'Machines'],
};

function upgradeCard(state, item, sim, currency, actions) {
  const draft = draftWhatIf(state);
  const chosen = draft.upgrades.includes(item.id);
  const open = state.simUpgradeOpen === item.id;
  const code = item.target.startsWith('belt:') ? null : item.code;
  const [iconName, about] = KIND[item.kind] ?? ['sparkles', 'What changes'];
  const step = stepOf(item.text);
  const most = step?.share ? Math.max(1, step.share) : 1;
  const bar = (name, value, share, cls) => h('div', { class: cls }, h('span', {}, name), h('i', { style: { '--w': share } }), h('b', {}, value));
  return h('li', { class: `up${item.problem ? ' is-refused' : ''}${chosen ? ' is-on' : ''}${open ? ' is-open' : ''}`, 'data-upgrade': item.id },
    h('header', {}, h('span', { class: 'up-icon', 'aria-hidden': 'true' }, iconName ? icon(iconName, 20) : robotArm()), changeLabel(item.label, item.why)),
    h('h4', {}, item.name),
    item.problem ? h('p', {}, item.problem)
      : step?.share ? h('div', { class: 'up-step', title: item.text }, h('small', {}, about), bar('now', step.before, 1 / most, ''), bar('with it', step.after, step.share / most, 'is-after'))
        : h('p', {}, item.text),
    h('small', { class: 'up-more' }, [item.equipment, item.powerKw !== null && `+${num(item.powerKw, 2)} kW`].filter(Boolean).join(', ')),
    h('footer', {},
      h('div', { class: 'up-price' }, h('b', {}, cash(item.price, currency)), h('small', { class: item.assumed ? 'is-guess' : '', title: item.source ?? 'No source yet' }, item.assumed ? 'assumed' : item.source)),
      h('button', { type: 'button', class: 'ag-icon-btn', 'aria-expanded': String(open), 'aria-label': `Change the numbers of ${item.name}`, title: 'Price, effect, power, equipment and source', onclick: () => { Object.assign(state, { simUpgradeOpen: open ? null : item.id, simUpgradeForm: null }); actions.repaint(); } }, icon('pencil-line', 15)),
      h('button', { type: 'button', class: `ag-btn${chosen ? ' is-on' : ''}`, 'aria-pressed': String(chosen), 'aria-label': `${chosen ? 'Take out' : 'Add'} ${item.name}`, disabled: Boolean(item.problem), onclick: () => { draft.upgrades = chosen ? draft.upgrades.filter((id) => id !== item.id) : [...draft.upgrades, item.id]; actions.repaint(); } }, icon(chosen ? 'check' : 'plus', 15), chosen ? 'Added' : 'Add')),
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
  return h('form', { class: 'im-up-form', novalidate: true, onsubmit: (event) => { event.preventDefault(); save(); } },
    input('price', 'Price', currency),
    item.amountAbout && input('amount', item.amountAbout.label, item.amountAbout.unit),
    input('powerKw', 'Added power', 'kW', { placeholder: 'not known', title: powered ? null : `${code}'s own power is not set, so added power can't be counted yet` }),
    words('equipment', 'Equipment', 'What you would buy'),
    words('source', 'Source', 'Quote, catalogue or link'),
    h('footer', {},
      item.edited && h('button', { type: 'button', class: 'ag-btn is-small is-ghost', disabled: state.busy, onclick: () => actions.simUpgrade({ id: item.id, reset: true }).then(close) }, 'Back to the assumed numbers'),
      h('button', { type: 'submit', class: 'ag-btn is-small is-primary', disabled: state.busy }, icon('check', 14), 'Save')));
}

// ---------- what can be done with a result ----------

/** "Build this version": the result's changes in the line's documents, waiting in Line Edits. */
export function buildButton(state, entry, actions) {
  const { body, refused } = entry.build;
  return h('button', {
    type: 'button', class: 'ag-btn is-small is-primary', disabled: state.busy || Boolean(refused), title: refused ?? 'Puts these changes in a new version of the line, to test beside the one you have',
    onclick: () => actions.versionEdit(body).then((done) => { if (done) editLine(); }),
  }, icon('pencil-ruler', 13), 'Build this version');
}

/** Keeps a result with everything needed to run it again, as a file in results/trials. */
export async function saveResult(actions, entry) {
  const name = window.prompt('Name this trial', entry.item.name);
  if (!name?.trim()) return;
  if (await actions.simTrial({ name, result: entry.id })) toast(`Saved the trial "${name.trim()}" in results/trials`, 'ok');
}

/** Names a result's changes: the 3D view, the what-ifs and the Analyst know them by it. */
export async function saveChanges(actions, scenario, suggestion) {
  const name = window.prompt('Name these changes', suggestion.slice(0, 60));
  if (!name?.trim()) return;
  if (await actions.simSave({ name, scenario })) toast(`Saved "${name.trim()}"`, 'ok');
}
