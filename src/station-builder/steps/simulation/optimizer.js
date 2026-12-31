// "Find the best settings", the Optimizer: you say what "best" means, what may change and what a change costs; plain code
// tries the configurations and checks the winner on runs it was not chosen on. It buys nothing:
// a machine is an upgrade (lab.js). What it shows is worked out in optimizer-model.js.
import { comparableUpgrades, grouped, machineAt } from '../../../sim/improvement-groups.js';
import { h, icon, toast } from '../../common/dom.js';
import { goalArt } from './art.js';
import { editLine } from './places.js';
import { cash, num } from './sim-model.js';
import {
  SHOWN, STAGES, buildBody, formOf, fourWay, freshRows, gainOf, leverGroups, progressOf, runnerRows, searchWords, splitOf, stagesOf, studyOf, verdictOf,
} from './optimizer-model.js';
import { changeLabel, whereFrom } from './sim-parts.js';

const VERDICT_ICON = { ok: 'circle-check', warn: 'triangle-alert', bad: 'circle-x' };

export function optimizerView(state, sim, results, actions) {
  const { optimizer } = sim;
  return h('section', { class: 'ag-opt', id: 'ag-sim-optimizer', 'aria-label': 'Find the best settings' },
    form(state, sim, optimizer, actions),
    h('div', { class: 'ag-opt-main' }, outcome(state, sim, results, optimizer.last, actions)));
}

// ---------- the form ----------

/** The form between repaints. It starts again from the kept settings when those change (a sentence was accepted). */
function draftOf(state, optimizer) {
  const kept = JSON.stringify([optimizer.settings, optimizer.starts.map((start) => [start.n, start.default, start.levers])]);
  if (state.simOptimizer?.kept !== kept) state.simOptimizer = { kept, form: formOf(optimizer), problem: null, open: state.simOptimizer?.open };
  return state.simOptimizer;
}

function form(state, sim, optimizer, actions) {
  const draft = draftOf(state, optimizer);
  const { form: now } = draft;
  const start = optimizer.starts.find((item) => item.n === now.version);
  const { currency } = sim.effective.economics;
  const running = optimizer.last?.status === 'running' || optimizer.last?.four?.status === 'running';
  const set = (patch) => { Object.assign(now, patch); draft.problem = null; actions.repaint(); };
  const send = () => {
    const { body, problem } = studyOf(now, start);
    if (problem) { draft.problem = problem; actions.repaint(); return; }
    draft.problem = null;
    actions.simOptimize(body);
    // Under the form is where it shows how far it is, and then what it found.
    requestAnimationFrame(() => document.querySelector('.ag-opt-main')?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
  };
  const target = sim.effective.operations.target;
  const groups = leverGroups(start);
  const openTile = (id) => { draft.open = draft.open === id ? null : id; actions.repaint(); };
  const group = groups.find((item) => item.kind === draft.open);
  return h('form', { class: 'ag-opt-form', id: 'ag-opt-form', novalidate: true, onsubmit: (event) => { event.preventDefault(); if (!state.busy) send(); } },
    h('fieldset', { class: 'og' }, h('legend', {}, 'What should your line be best at?'),
      h('div', { class: 'og-cards' }, start.goals.map((goal) => h('label', { class: `og-card is-${goal.id}${now.goal === goal.id ? ' is-on' : ''}${goal.available ? '' : ' is-off'}` },
        h('input', { type: 'radio', name: 'ag-opt-goal', value: goal.id, checked: now.goal === goal.id, disabled: !goal.available, onchange: () => set({ goal: goal.id }) }),
        h('span', { class: 'og-art' }, goalArt(goal.id)),
        h('b', {}, goal.label), h('small', {}, goal.why ?? goal.about),
        h('i', { 'aria-hidden': 'true' }, icon(goal.available ? 'check' : 'lock', 15)))))),
    sentence(state, optimizer.words, actions),
    h('div', { class: 'ov' },
      h('h3', {}, 'What may it change?'), h('h3', { class: 'is-hold' }, 'What must hold?'),
      groups.map((item) => leverTile(item, now, draft.open === item.kind, set, () => openTile(item.kind))),
      h('div', { class: `ov-tile is-limits${draft.open === 'limits' ? ' is-open' : ''}` },
        h('button', { type: 'button', 'aria-expanded': String(draft.open === 'limits'), 'aria-controls': 'ov-panel', onclick: () => openTile('limits') },
          icon('lock', 20), h('b', {}, target ? `At least ${num(target)} units` : 'No target set'), h('small', {}, now.keepOutput ? 'and no fewer than now' : 'fewer than now is fine'), icon('chevron-down', 16))),
      draft.open && h('div', { class: `ov-panel is-${draft.open}`, id: 'ov-panel' },
        group ? [leverGroup(group, now, currency, set), h('p', { class: 'ag-ver-hint' }, 'The costs are round numbers to start from. Set your own: between results that are as good, the cheapest wins.')]
          : h('div', { class: 'ag-opt-limits' },
            h('p', {}, icon('lock', 13), target ? `At least the target, ${num(target)} good units a shift` : 'No target is set for this line'),
            h('label', { class: 'ag-lab-tick' }, h('input', { type: 'checkbox', checked: now.keepOutput, onchange: (event) => set({ keepOutput: event.target.checked }) }), 'And no fewer units than it makes now'),
            h('label', { class: 'ag-opt-inline' }, h('span', {}, 'Results count as equal within'), small(now, 'within', '%', 'Share that counts as equal')),
            start.goals.some((goal) => goal.id === 'energy' && goal.available) && h('label', { class: 'ag-opt-inline', title: 'A guess until you set your grid\'s own. CO₂ is only shown, never a goal' }, h('span', {}, 'CO₂ for a kWh (assumed)'), small(now, 'co2', 'kg', 'CO₂ for a kWh'))))),
    draft.problem && h('p', { class: 'ag-sim-error', role: 'alert' }, draft.problem),
    h('div', { class: 'og-go' },
      optimizer.starts.length > 1 && h('label', {}, h('span', {}, 'Start from'),
        h('select', { class: 'ag-input', onchange: (event) => { draft.form = { ...formOf(optimizer, Number(event.target.value)), goal: now.goal, keepOutput: now.keepOutput }; draft.problem = null; actions.repaint(); } },
          optimizer.starts.map((item) => h('option', { value: item.n, selected: item.n === now.version }, `${item.n === 1 ? 'Original' : `Version ${item.n}`}${item.n !== 1 && item.name && item.name !== `Version ${item.n}` ? `, ${item.name}` : ''}${item.default ? ' (default)' : ''}`)))),
      running
        ? h('button', { type: 'button', class: 'ag-btn is-large', disabled: state.sending, onclick: () => actions.simOptimizeStop() }, icon('circle-stop', 17), 'Stop the search')
        : h('button', { type: 'submit', class: 'ag-btn is-primary is-large', disabled: state.busy }, icon('crosshair', 18), 'Find the best settings'),
      h('p', {}, 'It only tunes what the line already has. Nothing is bought.')));
}

const LEVER_ICON = { buffer: 'unfold-horizontal', repair: 'wrench', stop: 'timer' };
/** One kind of thing the search may change: on or off as a whole, or opened to choose one by one. */
function leverTile(group, now, open, set, onOpen) {
  const on = group.levers.filter((lever) => now.levers[lever.id].on).length;
  return h('div', { class: `ov-tile is-${group.kind}${on ? ' is-on' : ''}${open ? ' is-open' : ''}` },
    h('button', { type: 'button', 'aria-expanded': String(open), 'aria-controls': 'ov-panel', onclick: onOpen },
      icon(LEVER_ICON[group.kind] ?? 'sliders-horizontal', 20), h('b', {}, group.name), h('small', {}, `${on} of ${group.levers.length} may change`), icon('chevron-down', 16)),
    h('input', { type: 'checkbox', role: 'switch', checked: on > 0, 'aria-label': `${group.name} may change`, title: on ? 'Leave all of these as they are' : 'Let the search change these', onchange: (event) => { group.levers.forEach((lever) => { now.levers[lever.id].on = event.target.checked; }); set({}); } }));
}

const small = (holder, key, unit, label, attrs = {}) => h('span', { class: 'ag-input-unit' },
  h('input', { type: 'text', inputmode: 'decimal', value: holder[key], 'aria-label': label, oninput: (event) => { holder[key] = event.target.value; }, ...attrs }), unit && h('span', {}, unit));

function leverGroup(group, now, currency, set) {
  const on = group.levers.filter((lever) => now.levers[lever.id].on).length;
  const all = on === group.levers.length;
  return h('section', { class: 'ag-opt-group', 'data-group': group.kind },
    h('header', {}, h('b', {}, group.name), h('small', {}, group.about),
      group.levers.length > 1 && h('button', { type: 'button', class: 'sw-link', onclick: () => { group.levers.forEach((lever) => { now.levers[lever.id].on = !all; }); set({}); } }, all ? 'None' : 'All')),
    h('ul', {}, group.levers.map((lever) => {
      const typed = now.levers[lever.id];
      const name = `${lever.code}, ${lever.name}`;
      return h('li', { class: typed.on ? 'is-on' : '', 'data-lever': lever.id },
        h('label', { class: 'ag-lab-tick', title: lever.hint }, h('input', { type: 'checkbox', checked: typed.on, 'aria-label': `${name} may change`, onchange: (event) => { typed.on = event.target.checked; set({}); } }),
          h('span', {}, h('b', {}, lever.code), ` ${lever.kind === 'buffer' ? '' : lever.name}`, h('small', {}, lever.kind === 'stop' ? 'now ' + (lever.now === 'due' ? 'planned, when it is due' : 'whenever it happens') : `now ${lever.now} ${lever.unit}`))),
        typed.on && h('div', { class: 'ag-opt-range' },
          lever.kind !== 'stop' && [
            h('label', {}, h('span', {}, lever.kind === 'buffer' ? 'from' : 'down to'), small(typed, 'min', lever.kind === 'buffer' ? null : lever.unit, `${name}: lowest`)),
            lever.kind === 'buffer' && h('label', {}, h('span', {}, 'to'), small(typed, 'max', null, `${name}: highest`)),
          ],
          h('label', { title: `The one-off cost ${lever.costOf}` }, h('span', {}, 'cost'), small(typed, 'cost', currency, `${name}: cost ${lever.costOf}`))),
        typed.on && lever.hint && h('p', { class: 'ag-ver-hint' }, lever.hint));
    })));
}

/** "Say it in a sentence": what was read is shown and waits for a yes; nothing changes before that. */
function sentence(state, words, actions) {
  const read = () => { const text = (state.simOptimizerWords ?? '').trim(); if (text) actions.simOptimizeWords({ text }).then((done) => { if (done) state.simOptimizerWords = ''; }); };
  return h('div', { class: 'ag-opt-words' },
    h('label', { class: 'ag-field' }, h('span', {}, icon('message-circle-question-mark', 17), 'Or say it in a sentence'),
      h('span', { class: 'ag-opt-say' },
        h('input', { class: 'ag-input', value: state.simOptimizerWords ?? '', maxlength: 1000, placeholder: 'Shortest lead time, only the belts', oninput: (event) => { state.simOptimizerWords = event.target.value; }, onkeydown: (event) => { if (event.key === 'Enter') { event.preventDefault(); if (!state.busy) read(); } } }),
        h('button', { type: 'button', class: 'ag-btn is-small', disabled: state.busy, onclick: read }, 'Read it'))),
    words && h('div', { class: `ag-opt-read${words.problem ? ' is-problem' : ''}`, role: 'status' },
      h('p', {}, h('q', {}, words.text)),
      words.message && h('p', {}, words.message),
      words.problem ? h('p', {}, words.problem) : h('ul', {}, words.says.map((text) => h('li', {}, text))),
      h('footer', {},
        words.settings && h('button', { type: 'button', class: 'ag-btn is-small is-primary', disabled: state.busy, onclick: () => actions.simOptimizeWords({ accept: true }) }, icon('check', 13), 'Use these'),
        !words.problem && h('button', { type: 'button', class: 'ag-btn is-small is-ghost', disabled: state.busy, onclick: () => actions.simOptimizeWords({ accept: false }) }, 'Leave the form as it is'))));
}

// ---------- the result ----------

function outcome(state, sim, results, last, actions) {
  if (!last) {
    return h('ol', { class: 'og-how', 'aria-label': 'How the search works' }, STAGES.map((stage, i) => h('li', {}, icon(['flask-conical', 'list-checks', 'shield-check'][i], 20), h('div', {}, h('b', {}, stage.name), h('small', {}, stage.about)))));
  }
  if (last.status === 'running') return progress(last, 'Looking for the best configuration');
  if (last.status === 'stopped') return h('div', { class: 'ag-sim-lab-empty' }, h('strong', {}, 'You stopped the search'), h('p', {}, 'Nothing was kept from it. Start it again whenever you like.'));
  if (last.status === 'failed') return h('p', { class: 'ag-sim-error', role: 'alert' }, `The search didn't finish: ${last.error}`);
  return [
    last.rev !== sim.rev && h('p', { class: 'ag-sim-stale' }, icon('info', 15), h('span', {}, 'The settings changed since this search: run it again before you use it.')),
    winnerCard(state, sim, last, actions),
    runners(last.result, sim, last.version.n),
    last.result.winner && fourSection(state, sim, results, last, actions),
  ];
}

function progress(run, title) {
  const { share, text } = progressOf(run);
  return h('article', { class: 'ag-opt-progress', 'aria-busy': 'true' },
    h('h3', {}, icon('loader-circle', 16), title),
    h('ol', {}, stagesOf(run).map((stage) => h('li', { class: `is-${stage.state}`, 'aria-current': stage.state === 'active' ? 'step' : null },
      h('span', { class: 'ag-opt-dot' }, stage.state === 'done' && icon('check', 12)), h('div', {}, h('b', {}, stage.name), h('small', {}, stage.about))))),
    h('div', { class: `ag-opt-bar${share === null ? ' is-open' : ''}`, role: 'progressbar', 'aria-label': text, 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': share === null ? null : String(Math.round(share * 100)) }, h('i', { style: { width: share === null ? null : `${Math.max(2, share * 100)}%` } })),
    h('p', { role: 'status' }, text));
}

function winnerCard(state, sim, last, actions) {
  const { result } = last;
  const { currency } = sim.effective.economics;
  const verdict = verdictOf(result, currency);
  const gain = gainOf(result, currency);
  const changes = result.winner?.texts ?? [];
  const goal = sim.optimizer.starts[0].goals.find((item) => item.id === result.goal);
  const rows = freshRows(result, currency, last.settings.co2PerKwh);
  const own = last.version.n === sim.version.n;
  const stale = last.rev !== sim.rev;
  const { body, refused } = buildBody(last);
  const notHere = !own ? `This search started from ${last.version.n === 1 ? 'the original' : `version ${last.version.n}`}. Make that the default first: a new version is made from the default one.` : stale ? 'The settings changed since: run the search again first.' : refused;
  const save = async () => {
    const name = window.prompt('Name this trial', `Optimized, ${goal.label.toLowerCase()}`);
    if (name?.trim() && await actions.simTrial({ name, optimizer: true })) toast(`Saved the trial "${name.trim()}" in results/trials`, 'ok');
  };
  return h('article', { class: `ag-opt-card is-${verdict.tone}`, id: 'ag-opt-result' },
    h('header', {},
      h('div', {}, h('h3', {}, changes.length ? 'Best configuration found within your choices and limits' : verdict.title), h('p', {}, `${goal.label}${sim.optimizer.starts.length > 1 ? `, from ${last.version.n === 1 ? 'the original' : `version ${last.version.n}`}` : ''}`)),
      changes.length > 0 && last.build && changeLabel(last.build.label, last.build.why)),
    changes.length > 0 && h('div', { class: 'ag-opt-win' },
      h('ul', {}, changes.map((text) => h('li', {}, icon('arrow-right', 13), text))),
      gain && h('div', { class: `ag-opt-gain is-${gain.tone}` }, h('span', {}, gain.name), h('b', {}, gain.text), h('small', {}, [gain.share, `95 % range ${gain.range}`].filter(Boolean).join(', ')), gain.afterCost && h('small', {}, `after the cost, spread over ${result.spread} shifts`)),
      h('div', { class: 'ag-opt-gain is-cost' }, h('span', {}, 'One-off cost'), h('b', {}, cash(result.winner.cost, currency)), h('small', {}, 'from the costs in the form'))),
    h('p', { class: 'ag-opt-verdict' }, icon(VERDICT_ICON[verdict.tone], 16), h('span', {}, h('b', {}, `${verdict.title}. `), verdict.text)),
    rows.length > 0 && h('div', { class: 'ag-sim-table-scroll ag-ver-compare' }, h('table', { class: 'ag-sim-table' },
      h('caption', {}, 'On 30 fresh runs, the same for both'),
      h('thead', {}, h('tr', {}, ['', 'Now', 'Optimized', 'Difference'].map((text) => h('th', { scope: 'col' }, text)))),
      h('tbody', {}, rows.map((row) => h('tr', { class: row.goal ? 'is-goal' : '' }, h('th', { scope: 'row' }, row.name, row.goal && h('em', {}, 'the goal')), h('td', {}, row.before), h('td', {}, row.after), h('td', { class: `is-${row.change.tone}` }, h('span', {}, row.change.text), row.change.range && h('small', {}, row.change.range))))))),
    changes.length > 0 && h('footer', { class: 'ag-lab-actions' },
      own && !stale && h('button', { type: 'button', class: 'ag-btn is-small', disabled: state.busy, title: 'The Analyst runs all the changes together and each alone, and says where the gain comes from', onclick: () => { state.simWay = 'analyst'; actions.simAsk('Explain the Optimizer\'s result: which of its changes makes the difference?'); } }, icon('bot', 13), 'Explain this result'),
      !stale && h('button', { type: 'button', class: 'ag-btn is-small', disabled: state.busy, title: 'Keeps the winner\'s fresh runs with everything needed to run them again, as a file in results/trials', onclick: save }, icon('folder', 13), 'Save as trial'),
      state.build.versions && h('button', { type: 'button', class: 'ag-btn is-small is-primary', disabled: state.busy || Boolean(notHere), title: notHere ?? 'Puts these settings in a new version of the line, to test beside the one you have', onclick: () => actions.versionEdit(body).then((done) => { if (done) editLine(); }) }, icon('pencil-ruler', 13), 'Build this version')),
    changes.length > 0 && notHere && h('p', { class: 'ag-lab-refused' }, notHere),
    whereFrom(last.source, { result: 'optimizer', state, sim, actions }));
}

function runners(result, sim, version) {
  const start = sim.optimizer.starts.find((item) => item.n === version) ?? sim.optimizer.starts[0];
  const all = runnerRows(result, sim.effective.economics.currency, start.levers);
  const [rows, rest] = [all.slice(0, SHOWN), all.slice(SHOWN)];
  const line = (row) => h('tr', { class: `is-${row.why}` }, h('th', { scope: 'row', title: row.full || null }, row.name), h('td', {}, row.goal), result.metric !== 'output' && h('td', {}, row.output), h('td', {}, row.cost), h('td', {}, row.why === 'winner' && icon('check', 13), row.reason));
  const head = () => h('thead', {}, h('tr', {}, ['Configuration', goal.label, ...(result.metric === 'output' ? [] : ['Units a shift']), 'Cost', 'Why'].map((text) => h('th', { scope: 'col' }, text))));
  const goal = sim.optimizer.starts[0].goals.find((item) => item.id === result.goal);
  return h('article', { class: 'ag-opt-card', id: 'ag-opt-runners' },
    h('header', {}, h('div', {}, h('h3', {}, 'The best ones, and why the others lost'), h('p', {}, searchWords(result)))),
    h('div', { class: 'ag-sim-table-scroll' }, h('table', { class: 'ag-sim-table ag-opt-runners' },
      head(), h('tbody', {}, rows.map(line)))),
    rest.length > 0 && h('details', { class: 'ag-opt-rest' }, h('summary', {}, `${rest.length} more that lost`),
      h('div', { class: 'ag-sim-table-scroll' }, h('table', { class: 'ag-sim-table ag-opt-runners' }, head(), h('tbody', {}, rest.map(line))))));
}

/** What tuning gains and what an extra machine adds to it, kept apart: the gain split, then the four lines behind it. */
function fourSection(state, sim, results, last, actions) {
  const { four, result } = last;
  const { currency } = sim.effective.economics;
  const upgrades = comparableUpgrades(sim.upgrades);
  if (!upgrades.length) return null;
  if (four?.status === 'running') return progress(four, `Tuning the line with: ${four.upgrade.name}`);
  const slowest = machineAt(upgrades, results?.bottleneck);
  const chosen = upgrades.find((item) => item.id === state.simFour) ?? upgrades.find((item) => item.id === four?.upgrade.id) ?? slowest ?? upgrades[0];
  const done = four?.status === 'done';
  const split = done && splitOf(four, result.metric, currency);
  const made = done && fourWay(four, result.metric, currency, sim.paybackLimit);
  const option = (item) => h('option', { value: item.id, selected: item === chosen }, `${item.name}, ${cash(item.price, currency)}${item.assumed ? ' (assumed)' : ''}${item === slowest && item.target === results?.bottleneck ? ', the slowest station' : ''}`);
  const sides = made && h('div', { class: 'ag-sim-table-scroll ag-ver-compare' }, h('table', { class: 'ag-sim-table' },
    h('caption', {}, `With: ${four.upgrade.name} `, changeLabel(four.label)),
    h('thead', {}, h('tr', {}, ['', ...made.columns].map((text) => h('th', { scope: 'col' }, text)))),
    h('tbody', {}, made.rows.map((row) => h('tr', {}, h('th', { scope: 'row' }, row.name), row.cells.map((cell) => h('td', { class: `is-${cell.tone}` }, h('span', {}, cell.text), cell.difference && h('small', {}, cell.difference))))))));
  return h('article', { class: 'ag-opt-card', id: 'ag-opt-four' },
    h('header', {}, h('div', {}, h('h3', {}, 'Tuning or an extra machine?'), h('p', {}, 'How much better settings give, and how much a machine adds after that. Both are tested on the same 30 fresh runs.'))),
    h('div', { class: 'ag-opt-pick' },
      h('select', { class: 'ag-input', 'aria-label': 'What to compare tuning with', onchange: (event) => { state.simFour = event.target.value; actions.repaint(); } }, grouped(upgrades).reverse().map((group) => h('optgroup', { label: group.name }, group.items.map(option)))),
      h('button', { type: 'button', class: 'ag-btn is-small', disabled: state.busy || last.rev !== sim.rev, onclick: () => actions.simOptimizeUpgrade({ id: chosen.id }) }, icon('git-compare-arrows', 14), done && four.upgrade.id === chosen.id ? 'Compare again' : 'Compare')),
    four?.status === 'failed' && h('p', { class: 'ag-sim-error', role: 'alert' }, `The comparison didn't finish: ${four.error}`),
    done && !split && h('p', { class: 'ag-ver-hint' }, 'This comparison is from before the gain was split. Compare again to see each part.'),
    split && splitChart(split, four),
    made && [
      split ? h('details', { class: 'ag-opt-rest' }, h('summary', {}, 'The four lines side by side'), sides) : sides,
      whereFrom(four.source, { result: 'four', state, sim, actions }),
    ]);
}

function splitChart(split, four) {
  const said = (row) => `${row.name}: ${row.change.text}, 95 % range ${row.change.range}`;
  return h('div', { class: 'ag-split' },
    h('p', { class: 'ag-split-words' }, h('b', {}, split.words), h('span', {}, `${split.goal}: ${split.before} now, ${split.after} with both.`)),
    h('div', { role: 'list', 'aria-label': 'Where the gain comes from' }, split.rows.map((row) => h('div', { role: 'listitem', class: `ag-split-row is-${row.id}`, title: said(row) },
      h('span', { class: 'ag-split-name' }, row.name, h('small', {}, row.about)),
      h('span', { class: 'ag-split-track', 'aria-hidden': 'true' }, h('u', { style: { left: `${split.zero * 100}%` } }), row.bars.map((bar) => bar.width > 0 && h('i', { class: `is-${bar.part}`, style: { left: `${bar.left * 100}%`, width: `${bar.width * 100}%` } }))),
      h('span', { class: `ag-split-value is-${row.change.tone}` }, h('b', {}, row.change.text), h('small', {}, row.change.range)),
      h('span', { class: 'ag-split-cost' }, h('b', {}, row.cost), row.net && h('small', { title: `Extra contribution a shift after the cost is spread, 95 % range ${row.net.range}` }, `${row.net.text} a shift after cost`))))),
    h('p', { class: 'ag-ver-hint' }, 'A longer bar to the right is better. Under each gain is its 95 % range.', four.upgrade.assumed && ' The price is a guess until you set your own.', four.label === 'sim' && ' The extra machine is only in the simulation: the 3D line has no place for it.'),
    split.again && h('p', { class: 'ag-ver-hint' }, split.again),
    split.overlap && h('p', { class: 'ag-ver-hint' }, split.overlap));
}
