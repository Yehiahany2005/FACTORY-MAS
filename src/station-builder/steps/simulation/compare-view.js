// Compare: configurations side by side, and the only place where a change is saved. Two stand on one board with
// what decides: good units, money, what it costs and the slowest station. Three or more stand in a ranking.
// Every other number is closed under it until it is asked for.
//
// Saving has two steps, both here: "Make it a new version" gives the changes to the Editor Agent, who builds and
// tests them; the finished version then stands on the same board, beside the line you have, with "Save".
import { ask } from '../../common/ask.js';
import { h, icon, toast } from '../../common/dom.js';
import { noteLooks, waitingLooks } from '../../common/waiting-looks.js';
import { placePicture } from '../build/step-pictures.js';
import { canRemove, removeResult, saveChanges, saveResult, versionButton } from './lab.js';
import { figuresTable } from './compare-figures.js';
import { Q, diffMark, letter, part } from './compare-parts.js';
import { stateBar, stateLegend } from './line-map.js';
import { editLine, goTo, see } from './places.js';
import { num } from './sim-model.js';
import { whereFrom } from './sim-parts.js';
import { compareRows, nameOf, nextOf } from './versions-model.js';
import {
  GROUPS, MOST, answerOf, comparedIds, configOf, draftAnswer, figureRows, mapRows, priceOf, shelfCards,
} from './workspace-model.js';

export function compareView(state, sim, results, rows, actions) {
  const draft = state.build.versions?.draft ?? null;
  const ready = nextOf(draft) === 'keep';
  // A finished version waits here for its answer, until other configurations are asked for.
  if (ready && !state.cmpOther) return h('div', { class: 'cv' }, draftBoard({ state, sim, rows, actions, draft }));
  const looks = waitingLooks(state.build.id);
  if (looks && !state.cmpOther) return h('div', { class: 'cv' }, looksBoard({ state, rows, actions, looks }));
  const waiting = (ready || looks) && h('p', { class: 'cv-wait', role: 'status' }, icon('history', 16), h('span', {}, ready ? `Version ${draft.n} is made and tested, but not saved yet.` : 'The new look you kept is not saved yet.'),
    h('button', { type: 'button', class: 'ag-btn is-small is-primary', onclick: () => { state.cmpOther = false; actions.repaint(); } }, 'Compare and save'));
  // Changes that were just sent here: their result is the newest of your own.
  const newest = state.cmpWait ? rows.find((entry) => entry.by === 'you') : null;
  if (newest?.status === 'running') return h('div', { class: 'cv-none', role: 'status' }, icon('loader-circle', 26), h('h2', {}, 'Running it beside the line now'), h('p', {}, `${newest.item.name}: the same shift, 30 times each.`));
  if (newest?.status === 'failed') {
    return h('div', { class: 'cv-none', role: 'alert' }, icon('circle-x', 26), h('h2', {}, 'It didn\'t run'), h('p', {}, newest.item.error || 'Try other values.'),
      h('button', { type: 'button', class: 'ag-btn is-primary', onclick: () => { state.cmpWait = false; goTo('improve'); } }, 'Back to Improve'));
  }
  state.cmpWait = false;
  const ids = comparedIds(state.simPicked, rows);
  const configs = ids.map((id) => configOf(id, rows, results)).filter(Boolean);
  if (configs.length < 2) {
    return [waiting, h('div', { class: 'cv-none' },
      h('h2', {}, 'Nothing to compare yet'),
      h('p', {}, 'Change something about the line first. Each change comes here, beside the line now, before you can save it.'),
      h('button', { type: 'button', class: 'ag-btn is-primary', onclick: () => { state.simWay = 'change'; goTo('improve'); } }, icon('plus', 15), 'Try a change'))];
  }
  const context = { state, sim, results, actions, rows, ids, configs, draft, currency: results.economics.currency, plannedSeconds: results.shift?.plannedSeconds };
  return h('div', { class: 'cv' }, waiting, configs.length === 2 ? pair(context) : many(context));
}

const pick = ({ state, ids, actions }, change) => { state.simPicked = change([...ids]); actions.repaint(); };

/** The name of a configuration, to change for another. */
function picker(context, i) {
  const { sim, results, rows, ids } = context;
  const cards = shelfCards(sim, results).filter((card) => card.id === 'base' || rows.some((entry) => entry.id === card.id && entry.comparable));
  return h('label', { class: `cv-pick is-${Q[i]}` }, h('b', {}, letter(i)),
    h('select', { 'aria-label': `Configuration ${letter(i)}`, onchange: (event) => pick(context, (list) => { const to = event.target.value; const other = list.indexOf(to); if (other >= 0) list[other] = list[i]; list[i] = to; return list; }) },
      cards.map((card) => h('option', { value: card.id, selected: card.id === ids[i] }, card.name))),
    icon('chevron-down', 15));
}

/** One more configuration, from those not compared yet. */
function addThird(context) {
  const { sim, results, rows, ids } = context;
  if (ids.length >= MOST) return null;
  const cards = shelfCards(sim, results).filter((card) => !ids.includes(card.id) && (card.id === 'base' || rows.some((entry) => entry.id === card.id && entry.comparable)));
  if (!cards.length) return null;
  return h('label', { class: 'cv-add' }, icon('plus', 15), h('select', { 'aria-label': 'Add a configuration', onchange: (event) => pick(context, (list) => [...list, event.target.value]) },
    h('option', { value: '', selected: true, disabled: true }, 'Add another'), cards.map((card) => h('option', { value: card.id }, card.name))));
}

// ---------- two ----------

function pair(context) {
  const { sim, configs: [a, b], currency } = context;
  const answer = answerOf(a, b, context);
  const figures = figureRows(a, b, context);
  const find = (key) => figures.find((row) => row.key === key);
  const money = [a, b].map((config) => priceOf(config, currency));
  const code = (config) => sim.stations.find((station) => station.id === config.bottleneck)?.code ?? null;
  return [
    h('header', { class: 'cv-head' },
      h('div', { class: `cv-answer is-${answer.tone}`, role: 'status' }, h('h2', {}, answer.text)),
      h('div', { class: 'cv-head-do' }, addThird(context))),
    h('section', { class: 'cv-match', 'aria-label': 'The figures that decide' },
      h('div', { class: 'cv-sides' }, picker(context, 0),
        h('button', { type: 'button', class: 'ag-icon-btn', title: 'Change sides', 'aria-label': 'Change sides', onclick: () => pick(context, (list) => list.reverse()) }, icon('arrow-left-right', 15)),
        picker(context, 1)),
      duel(find('output'), [a, b].map((config) => config.kpis.output.mean)),
      h('div', { class: 'cv-cells' },
        moved(find('contribution')),
        money.some(Boolean) ? costs(money) : moved(find('leadTimeMean')),
        slowest(code(a), code(b)))),
    saving(context),
    h('div', { class: 'cv-more' }, stationsPart(context),
      part('cv-figures', 'All figures', `${figures.length} numbers, each with its 95 % range.`, null,
        h('div', { class: 'cv-panel cv-scroll' }, figuresTable(figures)), keeping(context))),
  ];
}

/** The output of both, as two bars that grow apart from the middle. */
function duel({ name, a, b, difference }, values) {
  const most = Math.max(...values, 1e-9);
  const beam = (i) => h('span', { class: `cv-beam is-${Q[i]}`, 'aria-hidden': 'true' }, h('i', { style: { width: `${(values[i] / most) * 100}%` } }));
  return h('div', { class: 'cv-duel' },
    h('strong', { class: 'is-a' }, a),
    h('div', {}, h('span', {}, name), diffMark(difference)),
    h('strong', { class: 'is-b' }, b), beam(0), beam(1));
}

/** One figure's way from A to B. */
const moved = (row) => row && h('div', { class: 'cv-cell', title: row.difference.range ? `95 % range ${row.difference.range}` : null },
  h('span', {}, row.name), h('p', {}, h('b', { class: 'is-a' }, row.a), icon('arrow-right', 15), h('b', { class: 'is-b' }, row.b)), diffMark(row.difference));

const costs = (money) => h('div', { class: 'cv-cell' }, h('span', {}, 'What it costs'),
  money.map((one, i) => one && h('p', {}, money.every(Boolean) && h('i', { class: `cv-letter is-${Q[i]}` }, letter(i)), h('b', { class: 'is-b' }, one.price), h('em', {}, one.payback))),
  money.some((one) => one?.assumed) && h('small', {}, 'The price is a guess'));

const slowest = (a, b) => b && h('div', { class: 'cv-cell' }, h('span', {}, 'Slowest station'),
  h('p', {}, a && a !== b && [h('b', { class: 'is-a' }, a), icon('arrow-right', 15)], h('b', { class: 'is-b' }, b)),
  h('small', {}, a === b ? 'The same one limits both' : 'Another station limits the line now'));

/** What the change is, and the way to save it. Of two changes, B. */
function saving(context) {
  const { configs, state, actions, draft } = context;
  const at = configs[1].isBase ? 0 : 1;
  const config = configs[at];
  const { entry } = config;
  const refused = entry.build.refused ?? (state.build.versions ? null : 'The line has to be built and pass its check before it can have versions.');
  const off = draft?.steps.length ? `Version ${draft.n} is not finished: save it or throw it away first.` : null;
  const texts = config.changes.length ? config.changes : [config.name];
  return h('section', { class: 'cv-save', 'aria-label': 'Save this change' },
    h('div', {},
      h('h3', {}, h('b', { class: `cv-letter is-${Q[at]}` }, letter(at)), 'What changes'),
      h('ul', {}, texts.map((text) => h('li', {}, text))),
      h('p', {}, refused ?? off ?? 'The Editor Agent builds and tests it first. Then it comes back here to be saved.')),
    h('footer', {},
      canRemove(entry) && h('button', { type: 'button', class: 'ag-btn cv-delete', disabled: state.busy, title: `Deletes "${config.name}"`, onclick: () => removeResult(actions, entry) }, icon('trash-2', 15), 'Delete'),
      h('button', { type: 'button', class: 'ag-btn', title: 'Both on the same shift', onclick: () => see({ a: configs[0].id, b: configs[1].id, which: 'typical' }) }, icon('boxes', 15), 'See it in 3D'),
      !refused && versionButton(state, entry, actions, { off })));
}

/** For later, not for the line: a name for the changes, a file with the result, and where its numbers come from. */
function keeping({ configs, state, sim, actions }) {
  return h('div', { class: 'cv-keep' }, configs.filter((config) => !config.isBase).map(({ entry, name }) => {
    const saved = entry.item.saved && sim.saved?.find((item) => item.id === entry.item.saved);
    const link = (text, title, onclick) => h('button', { type: 'button', class: 'sw-link', disabled: state.busy, title, onclick }, text);
    return h('div', {}, configs.every((config) => !config.isBase) && h('b', {}, name),
      entry.by !== 'overview' && link('Keep the result as a file', 'In results/trials, with everything needed to run it again', () => saveResult(actions, entry)),
      saved ? link('Forget its name', 'The result stays; only the name goes', () => actions.simForget(saved.id).then((done) => { if (done) toast(`Forgot "${saved.name}"`); }))
        : link('Name these changes', 'To run them again later; the line stays as it is', () => saveChanges(actions, entry.id, entry.item.name)),
      whereFrom(entry.by === 'overview' ? null : entry.item.source, { result: entry.id, state, sim, actions }));
  }));
}

function stationsPart({ configs, sim, plannedSeconds }) {
  return part('cv-stations', 'Station by station', 'What each station does with its shift.', stateLegend(),
    h('div', { class: 'cv-panel cv-stacks', style: { '--n': sim.stations.length } }, configs.map((config, i) => h('div', { class: 'cv-stack' },
      h('b', { class: `cv-letter is-${Q[i]}`, title: config.name }, letter(i)),
      mapRows(config.scenario, sim.stations, { bottleneck: config.bottleneck, plannedSeconds }).map((row) => h('div', { class: row.bottleneck ? 'is-neck' : '' }, h('span', {}, row.code, row.bottleneck && h('em', {}, icon('crosshair', 12), 'slowest')), stateBar(row)))))));
}

// ---------- a finished version, to be saved ----------

/** The new version beside the line it was made from, on the results of its test. */
function draftBoard({ state, sim, rows, actions, draft }) {
  const { test } = draft;
  const list = compareRows(test.compare).rows.map((row) => ({
    ...row, a: row.before, b: row.after,
    // Ranges that overlap show no real difference, only another average.
    difference: { text: row.difference, tone: row.tone === 'same' && row.difference !== 'the same' ? 'unclear' : row.tone },
  }));
  const find = (key) => list.find((row) => row.key === key);
  const before = nameOf(state.build.versions.list, draft.parent);
  const output = test.compare.rows.find((row) => row.key === 'output');
  const code = (id) => (draft.stations.find((station) => station.id === id) ?? sim.stations.find((station) => station.id === id))?.code ?? null;
  const [neckA, neckB] = test.compare.bottleneck.map(code);
  const answer = draftAnswer(`Version ${draft.n}`, before, find('output'));
  const discard = async () => { if (await ask({ title: `Throw version ${draft.n} away?`, text: 'Its changes are lost. Your line stays as it is.', yes: 'Throw away' })) actions.lineDiscard(); };
  const save = () => actions.lineKeep().then((done) => { if (done) { state.cmpOther = true; toast(`Version ${draft.n} is saved, and it is the line in use now`, 'ok'); goTo('line'); } });
  const side = (i, name) => h('span', { class: `cv-pick is-${Q[i]}` }, h('b', {}, letter(i)), h('strong', {}, name));
  return [
    h('header', { class: 'cv-head' },
      h('div', { class: `cv-answer is-${answer.tone}`, role: 'status' }, h('h2', {}, answer.text)),
      others(state, rows, actions)),
    h('section', { class: 'cv-match', 'aria-label': 'The figures that decide' },
      h('div', { class: 'cv-sides' }, side(0, `${before[0].toUpperCase()}${before.slice(1)}`), h('span'), side(1, `Version ${draft.n}, not saved yet`)),
      duel(find('output'), [output.before.mean, output.after.mean]),
      h('div', { class: 'cv-cells' }, moved(find('contribution')), moved(find('leadTimeMean')), slowest(neckA, neckB))),
    h('section', { class: 'cv-save is-ready', 'aria-label': 'Save this version' },
      h('div', {},
        h('h3', {}, h('b', { class: 'cv-letter is-b' }, 'B'), 'What changes'),
        h('ul', {}, draft.steps.map((step) => h('li', {}, step.text))),
        h('p', {}, icon('shield-check', 15), `Built, and all ${test.checks.length} checks passed. Saving makes it the line in use; the one you have stays in Versions.`)),
      h('footer', {},
        h('button', { type: 'button', class: 'ag-btn cv-delete', disabled: state.busy, onclick: discard }, icon('trash-2', 15), 'Throw away'),
        h('button', { type: 'button', class: 'ag-btn', onclick: () => editLine() }, icon('boxes', 15), 'See it in 3D'),
        h('button', { type: 'button', class: 'ag-btn is-primary', disabled: state.busy, onclick: save }, icon('check', 16), `Save version ${draft.n}`))),
    h('div', { class: 'cv-more' }, part('cv-figures', 'All figures', `The ${list.length} numbers of its test, over 30 runs each.`, null,
      h('div', { class: 'cv-panel cv-scroll' }, h('table', { class: 'cv-figures' },
        h('thead', {}, h('tr', {}, h('td', {}), ['A', 'B', 'Difference'].map((text) => h('th', { scope: 'col' }, text)))),
        h('tbody', {}, list.map((row) => h('tr', {}, h('th', { scope: 'row' }, row.name), h('td', {}, row.a), h('td', { class: 'is-b' }, row.b), h('td', {}, diffMark(row.difference))))))))),
  ];
}

const others = (state, rows, actions) => rows.some((entry) => entry.comparable) && h('div', { class: 'cv-head-do' }, h('button', { type: 'button', class: 'ag-btn', onclick: () => { state.cmpOther = true; actions.repaint(); } }, 'Other configurations'));

// ---------- a new look, to be saved ----------

/** Only how the line looks is different: its two pictures say it, no number does. */
function looksBoard({ state, rows, actions, looks }) {
  const picture = (i, name, address) => {
    const box = h('div', { class: 'cv-look' }, icon('loader-circle', 22));
    placePicture(address, looks.scene).then((src) => box.replaceChildren(src ? h('img', { src, alt: name, draggable: 'false' }) : 'No picture: see it in 3D'));
    return h('figure', {}, h('figcaption', { class: `cv-pick is-${Q[i]}` }, h('b', {}, letter(i)), h('strong', {}, name)), box);
  };
  const save = () => actions.looksSave().then((done) => { if (done) { noteLooks(state.build.id, null); state.cmpOther = true; toast('The new look is saved as a version, and it is the line in use now', 'ok'); goTo('line'); } });
  return [
    h('header', { class: 'cv-head' }, h('div', { class: 'cv-answer', role: 'status' }, h('h2', {}, 'Only the look changes. Every number of the line stays the same.')), others(state, rows, actions)),
    h('section', { class: 'cv-match cv-looks', 'aria-label': 'Before and after' }, picture(0, 'Line now', looks.before), picture(1, 'With the new look', looks.after)),
    h('section', { class: 'cv-save is-ready', 'aria-label': 'Save this look' },
      h('div', {}, h('h3', {}, h('b', { class: 'cv-letter is-b' }, 'B'), 'What changes'),
        h('ul', {}, looks.edits.map((text) => h('li', {}, text))),
        h('p', {}, 'Saving makes it the line in use; the one you have stays in Versions.')),
      h('footer', {},
        h('button', { type: 'button', class: 'ag-btn', onclick: () => editLine() }, icon('boxes', 15), 'See or undo it in 3D'),
        h('button', { type: 'button', class: 'ag-btn is-primary', disabled: state.busy, onclick: save }, icon('check', 16), 'Save the new look'))),
  ];
}

// ---------- three or more ----------

function many(context) {
  const { configs } = context;
  const [first, ...others] = configs;
  const columns = others.map((config) => figureRows(first, config, context));
  const best = [...configs].sort((x, y) => y.kpis.output.mean - x.kpis.output.mean)[0];
  const keys = columns[0].filter((row) => columns.every((list) => list.some((one) => one.key === row.key)));
  const remove = (i) => pick(context, (list) => list.filter((_, k) => k !== i));
  const prices = configs.map((config) => priceOf(config, context.currency));
  const top = Math.max(best.kpis.output.mean, 1e-9);
  return [
    h('header', { class: 'cv-head' },
      h('div', { class: 'cv-answer', role: 'status' }, h('h2', {}, `${best.isBase ? 'The line now' : best.name} makes the most: ${num(best.kpis.output.mean, 1)} good units a shift on average.`), h('p', {}, `Every difference is against ${first.isBase ? 'the line now' : first.name}. Look closer at one to save it.`)),
      h('div', { class: 'cv-head-do' }, addThird(context))),
    h('section', { class: 'cv-match cv-rank', 'aria-label': 'Good units a shift' }, configs.map((config, i) => {
      const one = i > 0 && columns[i - 1].find((row) => row.key === 'output');
      return h('div', { class: `cv-lane${config === best ? ' is-best' : ''}` }, picker(context, i),
        h('span', { class: `cv-beam is-${Q[i]}`, 'aria-hidden': 'true' }, h('i', { style: { width: `${(config.kpis.output.mean / top) * 100}%` } })),
        h('strong', {}, num(config.kpis.output.mean, 1)),
        h('small', { class: 'cv-lane-cost' }, prices[i] ? `${prices[i].price}. ${prices[i].payback}` : ''),
        one ? diffMark(one.difference) : h('small', {}, 'the others are against this'),
        config.isBase ? h('span') : h('button', { type: 'button', class: 'ag-btn is-small', onclick: () => pick(context, () => ['base', config.id]) }, 'Look closer'),
        h('button', { type: 'button', class: 'ag-icon-btn is-small', title: 'Take it out', 'aria-label': `Take ${config.name} out`, onclick: () => remove(i) }, icon('x', 13)));
    })),
    h('div', { class: 'cv-more' }, stationsPart(context),
    part('cv-figures', 'All figures', 'A difference that may be luck is marked so.', null,
      h('div', { class: 'cv-panel cv-scroll' }, h('table', { class: 'cv-many' },
        h('thead', {}, h('tr', {}, h('td', {}), configs.map((config, i) => h('th', { scope: 'col' }, h('b', { class: `cv-letter is-${Q[i]}` }, letter(i)), h('span', { title: config.name }, config.name))))),
        GROUPS.map((group) => {
          const rows = keys.filter((row) => row.group === group);
          return rows.length > 0 && h('tbody', {}, h('tr', { class: 'is-group' }, h('th', { scope: 'rowgroup', colspan: String(configs.length + 1) }, group)), rows.map((row) => h('tr', {}, h('th', { scope: 'row' }, row.name), h('td', {}, h('b', {}, row.a)),
            columns.map((list) => { const one = list.find((item) => item.key === row.key); return h('td', {}, h('b', {}, one.b), diffMark(one.difference)); }))));
        }),
        prices.some(Boolean) && h('tbody', {}, h('tr', {}, h('th', { scope: 'row' }, 'What it costs'), prices.map((money) => h('td', {}, h('b', {}, money?.price ?? '–'), money && h('small', {}, `${money.payback}${money.assumed ? ', price a guess' : ''}`))))))))),
  ];
}
