// Settings: the shift (its length, breaks and target), the money, and every number of the line itself.
// Saving runs the shifts again on them; a number says where it came from until you set it.
import { h, icon } from '../../common/dom.js';
import { goTo } from './places.js';
import { num } from './sim-model.js';
import { sectionHead } from './sim-parts.js';
import { assumedNames } from './workspace-model.js';

/** The settings form's draft, from what the server uses now (kept across repaints). */
function draftOf(state, sim) {
  if (state.simForm?.rev === sim.rev && state.simForm.build === state.build.id) return state.simForm;
  const { operations: o, economics: e } = sim.effective;
  state.simForm = {
    rev: sim.rev, build: state.build.id,
    ops: { lengthHours: o.lengthHours, breaks: o.breaks.map((x) => ({ ...x })), shiftsPerWeek: o.shiftsPerWeek, start: o.start, target: sim.settings.operations?.target ?? (o.sources.target ? o.target : '') },
    money: { currency: e.currency, marginPerUnit: e.marginPerUnit, scrapCostPerUnit: e.scrapCostPerUnit, downtimeCostPerHour: e.downtimeCostPerHour, runningCostPerHour: e.runningCostPerHour, prices: sim.settings.economics?.prices ?? {} },
    line: {}, // the rows of the line's table you have typed in, by key, as typed
  };
  return state.simForm;
}

/** The shift as a bar: hours along it, each break a block where it falls. Redrawn as you type. */
function shiftTimeline(ops) {
  const length = Math.max(0.5, Number(ops.lengthHours) || 0);
  const breaks = ops.breaks.map((x) => ({ name: x.name, at: Number(x.afterHours) || 0, minutes: Number(x.minutes) || 0 }));
  const breakMinutes = breaks.reduce((sum, x) => sum + x.minutes, 0);
  const ticks = Array.from({ length: Math.floor(length) + 1 }, (_, i) => i);
  return [
    h('div', { class: 'ag-sim-tl-bar' },
      breaks.map((x) => h('span', { class: 'ag-sim-tl-break', style: { left: `${Math.min(100, (x.at / length) * 100)}%`, width: `${Math.min(100, (x.minutes / 60 / length) * 100)}%` }, title: `${x.name}: ${x.minutes} min after ${x.at} h` }, h('em', {}, x.name)))),
    h('div', { class: 'ag-sim-tl-axis' }, ticks.map((t) => h('span', { style: { left: `${(t / length) * 100}%` } }, `${t} h`))),
    h('p', { class: 'ag-sim-tl-sum' }, h('b', {}, num(Math.max(0, length * 60 - breakMinutes))), ' planned minutes', breaks.length ? `, ${num(breakMinutes)} min of breaks` : ', no breaks'),
  ];
}

export function settingsSection(state, sim, actions) {
  const draft = draftOf(state, sim);
  const { operations: o, economics: e } = sim.effective;
  const timeline = h('div', { class: 'ag-sim-tl', 'aria-hidden': 'true' });
  const redraw = () => timeline.replaceChildren(...shiftTimeline(draft.ops));
  redraw();
  const set = (section, key, after) => (ev) => { draft[section][key] = ev.target.value; after?.(); };
  const input = (section, key, attrs = {}, after) => h('input', { class: 'ag-input', type: 'number', value: String(draft[section][key] ?? ''), oninput: set(section, key, after), ...attrs });
  const unit = (el, text) => h('span', { class: 'ag-input-unit is-wide' }, Object.assign(el, { className: '' }), h('span', {}, text));
  const save = (which) => {
    const body = {
      ...sim.settings,
      operations: which === 'ops' ? { ...draft.ops, lengthHours: Number(draft.ops.lengthHours), shiftsPerWeek: Number(draft.ops.shiftsPerWeek), target: draft.ops.target === '' ? null : Number(draft.ops.target), breaks: draft.ops.breaks.map((x) => ({ name: x.name, afterHours: Number(x.afterHours), minutes: Number(x.minutes) })) } : sim.settings.operations,
      economics: which === 'money' ? { ...draft.money, marginPerUnit: Number(draft.money.marginPerUnit), scrapCostPerUnit: Number(draft.money.scrapCostPerUnit), downtimeCostPerHour: Number(draft.money.downtimeCostPerHour), runningCostPerHour: Number(draft.money.runningCostPerHour) } : sim.settings.economics,
    };
    actions.simSettings(body);
  };
  const reset = (which) => actions.simSettings({ ...sim.settings, [which === 'ops' ? 'operations' : 'economics']: null });
  // How many of a form's numbers are still guesses, and under each field where its number came from.
  const mark = (names) => (names.length ? h('span', { class: 'ag-chip is-warn', title: `Assumed: ${names.join(', ')}` }, icon('triangle-alert', 11), `${names.length} assumed`) : h('span', { class: 'ag-chip is-soon' }, icon('check', 11), 'none assumed'));
  const from = (section, key) => {
    const said = section.sources[key];
    return sourceMark(said === 'you' ? 'you' : said ? 'document' : 'assumed', said === 'you' ? null : said);
  };
  const field = (label, section, key, control) => h('label', { class: 'ag-field' }, h('span', { class: 'ag-sim-field-name' }, label, from(section, key)), control);
  const cur = draft.money.currency || e.currency;
  return h('section', { class: 'ag-sim-section', id: 'ag-sim-settings' },
    sectionHead('settings-2', 'Simulation Settings', 'The shift, the money and the line\'s own numbers. Every result runs on them; saving runs the shifts again.'),
    o.problem && h('p', { class: 'ag-sim-assumed' }, icon('triangle-alert', 16), h('span', {}, h('b', {}, 'The target is out of reach. '), o.problem)),
    assumedNames(sim).length > 0 && h('p', { class: 'ag-sim-assumed' }, icon('triangle-alert', 16),
      h('span', {}, h('b', {}, 'Still guesses: '), `${assumedNames(sim).join(', ')}. No document says them, so the results mark them assumed until you set your own.`)),
    h('div', { class: 'ag-sim-settings-grid' },
      h('form', { class: `ag-sim-settings${o.assumedNames.length ? ' is-assumed' : ''}`, novalidate: true, onsubmit: (ev) => { ev.preventDefault(); save('ops'); } },
        h('header', {}, h('span', { class: 'ag-sim-settings-icon', 'aria-hidden': 'true' }, icon('clock', 17)), h('div', {}, h('h3', {}, 'The shift'), h('p', {}, 'Its length, breaks and target')), mark(o.assumedNames)),
        h('div', { class: 'ag-sim-fields' },
          field('Length and breaks', o, 'shift', unit(input('ops', 'lengthHours', { min: '1', max: '12', step: '0.5', 'aria-label': 'Shift length' }, redraw), 'hours')),
          field('Shifts a week', o, 'shiftsPerWeek', unit(input('ops', 'shiftsPerWeek', { min: '1', max: '21', step: '1', 'aria-label': 'Shifts a week' }), 'shifts')),
          field('Target a shift', o, 'target', unit(input('ops', 'target', { min: '1', max: String(o.most), step: '1', placeholder: o.targetAssumed ? `${o.target} (default)` : '', title: `At most ${num(o.most)}: what the slowest station could make with no stop, at its usual scrap`, 'aria-label': 'Target a shift' }), 'units')),
          h('label', { class: 'ag-field' }, h('span', {}, 'The line at the start'),
            h('select', { class: 'ag-input', 'aria-label': 'The line at the start', onchange: set('ops', 'start') }, [['empty', 'Empty (fills up first)'], ['running', 'Running (warmed up)']].map(([v, l]) => h('option', { value: v, selected: draft.ops.start === v }, l))))),
        timeline,
        h('div', { class: 'ag-sim-breaks' },
          draft.ops.breaks.map((x, i) => h('div', { class: 'ag-sim-break' },
            h('span', { class: 'ag-sim-break-icon', 'aria-hidden': 'true' }, icon('hourglass', 13)),
            h('input', { class: 'ag-input', value: x.name, 'aria-label': `Break ${i + 1} name`, oninput: (ev) => { x.name = ev.target.value; redraw(); } }),
            h('label', {}, h('span', {}, 'after'), h('span', { class: 'ag-input-unit' }, h('input', { type: 'number', step: '0.25', value: String(x.afterHours), 'aria-label': `Break ${i + 1} starts after (hours)`, oninput: (ev) => { x.afterHours = ev.target.value; redraw(); } }), h('span', {}, 'h'))),
            h('label', {}, h('span', {}, 'for'), h('span', { class: 'ag-input-unit' }, h('input', { type: 'number', step: '5', value: String(x.minutes), 'aria-label': `Break ${i + 1} minutes`, oninput: (ev) => { x.minutes = ev.target.value; redraw(); } }), h('span', {}, 'min'))),
            h('button', { type: 'button', class: 'ag-icon-btn is-small', 'aria-label': `Remove break ${i + 1}`, title: 'Remove this break', onclick: () => { draft.ops.breaks.splice(i, 1); actions.repaint(); } }, icon('x', 14)))),
          h('button', { type: 'button', class: 'ag-btn is-small is-ghost', onclick: () => { draft.ops.breaks.push({ name: `Break ${draft.ops.breaks.length + 1}`, afterHours: 2, minutes: 15 }); actions.repaint(); } }, icon('plus', 13), 'Add a break')),
        h('footer', {},
          sim.settings.operations && h('button', { type: 'button', class: 'ag-btn is-small is-ghost', disabled: state.busy, onclick: () => reset('ops') }, 'Undo my changes'),
          h('button', { type: 'submit', class: 'ag-btn is-primary is-small', disabled: state.busy }, icon('check', 14), 'Save the shift'))),
      h('form', { class: `ag-sim-settings${e.assumedNames.length ? ' is-assumed' : ''}`, novalidate: true, onsubmit: (ev) => { ev.preventDefault(); save('money'); } },
        h('header', {}, h('span', { class: 'ag-sim-settings-icon', 'aria-hidden': 'true' }, icon('coins', 17)), h('div', {}, h('h3', {}, 'The money'), h('p', {}, 'Margins and costs')), mark(e.assumedNames)),
        h('div', { class: 'ag-sim-fields' },
          h('label', { class: 'ag-field' }, h('span', {}, 'Currency'), h('input', { class: 'ag-input ag-sim-currency', value: draft.money.currency, maxlength: 3, 'aria-label': 'Currency', oninput: set('money', 'currency') })),
          field('Margin a good unit', e, 'marginPerUnit', unit(input('money', 'marginPerUnit', { min: '0', step: '0.01', 'aria-label': 'Margin a good unit' }), `${cur} / unit`)),
          field('Cost of a scrapped unit', e, 'scrapCostPerUnit', unit(input('money', 'scrapCostPerUnit', { min: '0', step: '0.01', 'aria-label': 'Cost of a scrapped unit' }), `${cur} / unit`)),
          field('Running cost an hour', e, 'runningCostPerHour', unit(input('money', 'runningCostPerHour', { min: '0', step: '1', title: 'People, energy and room for every planned hour, whether the line works or stands', 'aria-label': 'Running cost an hour' }), `${cur} / hour`)),
          field('Extra cost of an hour down', e, 'downtimeCostPerHour', unit(input('money', 'downtimeCostPerHour', { min: '0', step: '1', title: 'Only what a stop costs on top of the running cost, such as a repair crew: the running cost already counts that hour', 'aria-label': 'Extra cost of an hour down' }), `${cur} / hour`))),
        h('p', { class: 'ag-ver-hint' }, 'What a machine or an upgrade costs is set with the upgrades. ',
          h('button', { type: 'button', class: 'sw-link', onclick: () => { state.simWay = 'change'; goTo('improve', { at: 'im-upgrades' }); } }, 'Open the upgrades')),
        h('footer', {},
          sim.settings.economics && h('button', { type: 'button', class: 'ag-btn is-small is-ghost', disabled: state.busy, onclick: () => reset('money') }, 'Undo my changes'),
          h('button', { type: 'submit', class: 'ag-btn is-primary is-small', disabled: state.busy }, icon('check', 14), 'Save the money')))),
    lineForm(state, sim, draft, actions));
}

const SOURCE = {
  you: ['is-you', 'you set this'], document: ['is-doc', 'from the documents'], assumed: ['is-guess', 'assumed'], missing: ['is-missing', 'not known'],
};
/** Where a number came from, with the words it was read from (or why it was guessed) on hover. */
function sourceMark(source, why = null) {
  const [cls, text] = SOURCE[source];
  return h('em', { class: `ag-sim-src ${cls}`, title: why }, text);
}

/** The line's own numbers: every station's times, stops, scrap and power, and the belts, to change. */
function lineForm(state, sim, draft, actions) {
  const typed = draft.line;
  const shown = (row, v) => (v === null || v === undefined ? '' : row.type === 'choice' ? v : String(Math.round(v * (row.scale ?? 1) * 1e4) / 1e4));
  const rows = sim.inputs.flatMap((group) => group.rows);
  const save = () => {
    const line = { ...sim.settings.line };
    Object.entries(typed).forEach(([key, text]) => {
      const row = rows.find((item) => item.key === key);
      if (row) line[key] = row.type === 'choice' ? text : text === '' ? null : Math.round((Number(text) / (row.scale ?? 1)) * 1e6) / 1e6;
    });
    actions.simSettings({ ...sim.settings, line });
  };
  const control = (row) => {
    const now = typed[row.key] ?? shown(row, row.value);
    const label = `${row.group} ${row.label}`;
    if (row.type === 'choice') return h('select', { class: 'ag-input', 'aria-label': label, onchange: (ev) => { typed[row.key] = ev.target.value; } }, row.choices.map(([id, text]) => h('option', { value: id, selected: id === now }, text)));
    const scale = row.scale ?? 1;
    return h('span', { class: 'ag-input-unit' },
      h('input', { type: 'number', value: now, step: row.whole ? '1' : 'any', min: String(row.min * scale), max: row.max === undefined ? null : String(row.max * scale), placeholder: row.optional ? 'not set' : '', 'aria-label': label, oninput: (ev) => { typed[row.key] = ev.target.value; } }),
      row.unit && h('span', {}, row.unit));
  };
  const yours = rows.filter((row) => row.source === 'you').length;
  // One part of the line at a time; what is typed in the others stays and is saved with it.
  const belts = sim.inputs.filter((group) => group.kind !== 'station');
  const at = [...sim.inputs.map((group) => group.code), 'belts'].includes(state.simLinePart) ? state.simLinePart : sim.inputs[0]?.code;
  return h('form', { class: 'ag-sim-settings ag-sim-line', novalidate: true, onsubmit: (ev) => { ev.preventDefault(); save(); } },
    h('header', {},
      h('span', { class: 'ag-sim-settings-icon', 'aria-hidden': 'true' }, icon('factory', 17)),
      h('div', {}, h('h3', {}, 'The line\'s own numbers'), h('p', {}, 'Times, stops, scrap, power and belts. The approved documents stay as they are; these only change what is simulated.')),
      yours > 0 && h('span', { class: 'ag-chip is-soon' }, icon('check', 11), `${yours} set by you`)),
    h('div', { class: 'sw-pick', role: 'group', 'aria-label': 'Which part of the line' }, [...sim.inputs.filter((group) => group.kind === 'station').map((group) => [group.code, group.code, group.name]), ...(belts.length ? [['belts', 'Belts', 'Between the stations']] : [])].map(([id, name, title]) => h('button', { type: 'button', title, 'aria-pressed': String(id === at), onclick: () => { state.simLinePart = id; actions.repaint(); } }, name))),
    h('div', {}, (at === 'belts' ? belts : sim.inputs.filter((group) => group.code === at)).map((group) => h('section', { class: `ag-sim-line-group is-${group.kind}` },
      h('h4', {}, h('b', {}, group.code), group.name),
      h('table', {}, h('tbody', {}, group.rows.map((row) => h('tr', {},
        h('th', { scope: 'row', title: row.hint ?? null }, row.label),
        h('td', {}, control({ ...row, group: group.code })),
        h('td', {}, sourceMark(row.source, row.why),
          row.source === 'you' && h('button', { type: 'button', class: 'ag-icon-btn is-small', disabled: state.busy, title: `Back to ${shown(row, row.was) || 'not set'}${row.unit ? ` ${row.unit}` : ''}`, 'aria-label': `Undo ${group.code} ${row.label}`, onclick: () => { const line = { ...sim.settings.line }; delete line[row.key]; actions.simSettings({ ...sim.settings, line }); } }, icon('rotate-ccw', 12))))))))),
    ),
    h('footer', {},
      yours > 0 && h('button', { type: 'button', class: 'ag-btn is-small is-ghost', disabled: state.busy, onclick: () => actions.simSettings({ ...sim.settings, line: null }) }, 'Undo my changes'),
      h('button', { type: 'submit', class: 'ag-btn is-primary is-small', disabled: state.busy }, icon('check', 14), 'Save the numbers')));
}
