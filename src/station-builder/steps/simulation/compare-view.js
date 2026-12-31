// Compare: configurations side by side, in numbers. Two get the whole story (the answer, the figures
// that decide, every figure, each station, the output through the shift); three or more share a table.
// The 3D is one click away and never needed to decide.
import { h, icon, toast } from '../../common/dom.js';
import { buildButton, saveChanges, saveResult } from './lab.js';
import { stateBar, stateLegend } from './line-map.js';
import { outputChart } from './output-chart.js';
import { goTo, see } from './places.js';
import { num } from './sim-model.js';
import { changeLabel, whereFrom } from './sim-parts.js';
import { runOf } from './shift-data.js';
import { pickSeed } from './theatre-model.js';
import {
  GROUPS, MOST, STATION_COLUMNS, answerOf, comparedIds, configOf, figureRows, mapRows, neckMove, priceOf, shelfCards, stationRowsOf,
} from './workspace-model.js';

const ICON = { better: 'trending-up', worse: 'trending-down', same: 'equal', unclear: 'scale' };
const WORD = { better: 'better', worse: 'worse', same: '', unclear: 'may be luck' };
const letter = (i) => 'ABCDE'[i];

export function compareView(state, sim, results, rows, actions) {
  const ids = comparedIds(state.simPicked, rows);
  const configs = ids.map((id) => configOf(id, rows, results)).filter(Boolean);
  if (configs.length < 2) {
    return h('div', { class: 'cv-none' },
      h('h2', {}, 'Nothing to compare yet'),
      h('p', {}, 'Change something about the line first. Each result becomes a configuration you can set beside the line now.'),
      h('button', { type: 'button', class: 'ag-btn is-primary', onclick: () => { state.simWay = 'change'; goTo('improve'); } }, icon('plus', 15), 'Try a change'));
  }
  const context = { state, sim, results, actions, rows, ids, configs, currency: results.economics.currency, plannedSeconds: results.shift?.plannedSeconds };
  return h('div', { class: 'cv' }, configs.length === 2 ? pair(context) : many(context));
}

const pick = ({ state, ids, actions }, change) => { state.simPicked = change([...ids]); actions.repaint(); };

/** The name of a configuration, to change for another. */
function picker(context, i) {
  const { sim, results, rows, ids } = context;
  const cards = shelfCards(sim, results).filter((card) => card.id === 'base' || rows.some((entry) => entry.id === card.id && entry.comparable));
  return h('label', { class: `cv-pick is-${letter(i).toLowerCase()}` }, h('b', {}, letter(i)),
    h('select', { 'aria-label': `Configuration ${letter(i)}`, onchange: (event) => pick(context, (list) => { const to = event.target.value; const other = list.indexOf(to); if (other >= 0) list[other] = list[i]; list[i] = to; return list; }) },
      cards.map((card) => h('option', { value: card.id, selected: card.id === ids[i] }, card.name))),
    icon('chevron-down', 15));
}

const difference = (d) => h('span', { class: `cv-diff is-${d.tone}` }, icon(ICON[d.tone], 14), h('b', {}, d.text), WORD[d.tone] && h('small', {}, WORD[d.tone]));

// ---------- two ----------

function pair(context) {
  const { sim, results, configs: [a, b], currency, state } = context;
  const answer = answerOf(a, b, context);
  const move = neckMove(a, b, sim.stations);
  const figures = figureRows(a, b, context);
  const money = [a, b].map((config) => priceOf(config, currency));
  const deciding = ['output', 'contribution', 'oee'].map((key) => figures.find((row) => row.key === key)).filter(Boolean);
  const [three, seed] = [see3d(context), pickSeed(results, 'base', 'typical')];
  return [
    h('header', { class: 'cv-head' },
      h('div', { class: `cv-answer is-${answer.tone}`, role: 'status' }, h('h2', {}, answer.text), move && h('p', {}, move)),
      h('div', { class: 'cv-head-do' }, three, addThird(context))),
    h('section', { class: 'cv-match', 'aria-label': 'The figures that decide' },
      h('div', { class: 'cv-sides' }, picker(context, 0),
        h('button', { type: 'button', class: 'ag-icon-btn', title: 'Change sides', 'aria-label': 'Change sides', onclick: () => pick(context, (list) => list.reverse()) }, icon('arrow-left-right', 15)),
        picker(context, 1)),
      deciding.map((row) => h('div', { class: 'cv-duel' },
        h('strong', { class: 'is-a' }, row.a),
        h('div', {}, h('span', {}, row.name), difference(row.difference), row.difference.range && h('small', {}, `95 % range ${row.difference.range}`)),
        h('strong', { class: 'is-b' }, row.b))),
      money.some(Boolean) && h('div', { class: 'cv-duel is-money' }, priceSide(money[0]), h('div', {}, h('span', {}, 'What it costs')), priceSide(money[1]))),
    !a.isBase && !b.isBase && h('p', { class: 'cv-note' }, icon('info', 14), 'What is luck and what isn\'t is worked out against the line now. Between two changes only the averages are compared.'),
    stationsTable(context),
    h('section', { class: 'cv-part' }, h('h3', {}, 'Good units through the shift'), h('p', {}, `Run ${seed}, the one closest to the average, the same luck for both.`),
      outputChart({ run: runOf(state.build, sim), a, b, seed, stations: sim.stations })),
    figuresTable(figures),
    h('section', { class: 'cv-part' }, h('h3', {}, 'What changed, and what next'),
      h('div', { class: 'cv-configs' }, [a, b].map((config, i) => configCard(context, config, i)))),
  ];
}

const priceSide = (money) => h('div', { class: 'cv-price' }, money
  ? [h('b', {}, money.price), h('small', {}, `${money.payback}${money.assumed ? '. The price is a guess' : ''}`)]
  : [h('b', {}, '–'), h('small', {}, 'Nothing to buy')]);

const see3d = ({ configs: [a, b] }) => h('button', { type: 'button', class: 'ag-btn', title: 'Both on the same shift, with their numbers beside the 3D', onclick: () => see({ a: a.id, b: b.id, which: 'typical' }) }, icon('boxes', 15), 'See it in 3D');

/** One more configuration, from those not compared yet. */
function addThird(context) {
  const { sim, results, rows, ids } = context;
  if (ids.length >= MOST) return null;
  const cards = shelfCards(sim, results).filter((card) => !ids.includes(card.id) && (card.id === 'base' || rows.some((entry) => entry.id === card.id && entry.comparable)));
  if (!cards.length) return null;
  return h('label', { class: 'cv-add' }, icon('plus', 15), h('select', { 'aria-label': 'Add a configuration', onchange: (event) => pick(context, (list) => [...list, event.target.value]) },
    h('option', { value: '', selected: true, disabled: true }, 'Add another'), cards.map((card) => h('option', { value: card.id }, card.name))));
}

/** Every station in both: the two shifts as bars, then the figures behind them. */
function stationsTable(context) {
  const { sim, configs: [a, b], plannedSeconds } = context;
  const rows = stationRowsOf(a, b, sim.stations, context);
  const maps = [a, b].map((config) => mapRows(config.scenario, sim.stations, { bottleneck: config.bottleneck, plannedSeconds }));
  const neck = h('em', {}, icon('crosshair', 12), 'holds the line back');
  return h('section', { class: 'cv-part' },
    h('div', { class: 'cv-part-head' }, h('h3', {}, 'Station by station'), stateLegend()),
    h('div', { class: 'cv-scroll' }, h('table', { class: 'cv-stations' },
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Station'), h('td', {}), h('th', { scope: 'col', class: 'is-bar' }, 'Its shift'), STATION_COLUMNS.map((column) => h('th', { scope: 'col' }, column.name)), h('td', {}))),
      rows.map((row) => {
        const line = (i) => h('tr', { class: `is-${letter(i).toLowerCase()}` },
          i === 0 && h('th', { scope: 'rowgroup', rowspan: '2' }, h('b', {}, row.code), h('span', {}, row.name)),
          h('td', { class: 'cv-side' }, letter(i)),
          h('td', { class: 'is-bar' }, stateBar(maps[i].find((one) => one.id === row.id)), (i ? row.neckB : row.neckA) && neck.cloneNode(true)),
          row.cells.map((cell) => h('td', { class: i && cell.most ? 'is-most' : '' }, i ? [cell.b, cell.text && h('small', { class: `is-${cell.tone}` }, cell.text)] : cell.a)),
          i === 0 && h('td', { rowspan: '2' }, h('button', { type: 'button', class: 'wc-see', title: `See ${row.code} in 3D`, 'aria-label': `See ${row.code} ${row.name} in 3D`, onclick: () => see({ a: a.id, b: b.id, which: 'typical', moment: 'station', station: row.id }) }, icon('boxes', 14))));
        return h('tbody', {}, line(0), line(1));
      }))));
}

function figuresTable(figures) {
  const most = Math.max(5, ...figures.map((row) => Math.abs(row.difference.percent ?? 0)));
  return h('section', { class: 'cv-part' },
    h('h3', {}, 'Every figure'),
    h('div', { class: 'cv-scroll' }, h('table', { class: 'cv-figures' },
      h('thead', {}, h('tr', {}, h('td', {}), h('th', { scope: 'col' }, 'A'), h('th', { scope: 'col' }, 'B'), h('th', { scope: 'col' }, 'Difference'), h('td', { class: 'is-track' }))),
      GROUPS.map((group) => {
        const rows = figures.filter((row) => row.group === group);
        return rows.length > 0 && h('tbody', {}, h('tr', { class: 'is-group' }, h('th', { scope: 'rowgroup', colspan: '5' }, group)), rows.map(({ name, a, b, difference: d }) => h('tr', {},
          h('th', { scope: 'row' }, name), h('td', {}, a), h('td', { class: 'is-b' }, b), h('td', {}, difference(d), d.range && h('small', { class: 'cv-range' }, d.range)),
          h('td', { class: 'is-track', 'aria-hidden': 'true' }, h('span', {}, d.percent ? h('i', { class: `is-${d.tone}`, style: { width: `${Math.max(0.8, (Math.abs(d.percent) / most) * 50)}%`, [d.percent > 0 ? 'left' : 'right']: '50%' } }) : null)))));
      }))));
}

/** What a configuration is, and what can be done with it. */
function configCard(context, config, i) {
  const { state, sim, actions, currency } = context;
  const { entry } = config;
  const money = priceOf(config, currency);
  const head = h('header', {}, h('b', { class: `cv-letter is-${letter(i).toLowerCase()}` }, letter(i)), h('h4', {}, config.name), entry?.label && changeLabel(entry.label, entry.labelWhy));
  if (config.isBase) return h('article', { class: 'cv-config' }, head, h('p', {}, `The line as it is, version "${sim.version.name}".`), whereFrom(sim.overview.source, { result: 'overview', state, sim, actions }));
  const overview = entry.by === 'overview';
  const saved = entry.item.saved && sim.saved?.find((item) => item.id === entry.item.saved);
  const texts = config.changes.filter((text) => text !== config.name);
  return h('article', { class: 'cv-config' }, head,
    texts.length > 0 && h('ul', {}, texts.map((text) => h('li', {}, text))),
    entry.item.why && h('p', {}, entry.item.why),
    config.notes.length > 0 && h('p', {}, `${config.notes.join(', ')}.`),
    money && h('p', {}, `${money.price}${money.assumed ? ', a guess' : ''}. ${money.payback}.`, money.worth && ` ${money.worth.text}, with a limit of ${num(sim.paybackLimit)} shifts.`,
      money.assumed && h('button', { type: 'button', class: 'sw-link', onclick: () => { state.simWay = 'change'; goTo('improve', { at: 'im-upgrades' }); } }, 'Set the real price')),
    h('footer', {},
      state.build.versions && buildButton(state, entry, actions),
      !overview && h('button', { type: 'button', class: 'ag-btn is-small', disabled: state.busy, title: 'Keeps this result with everything needed to run it again, as a file in results/trials', onclick: () => saveResult(actions, entry) }, icon('folder', 13), 'Save as trial'),
      !entry.item.saved && h('button', { type: 'button', class: 'ag-btn is-small', disabled: state.busy, title: 'Gives these changes a name, to run or compare them later', onclick: () => saveChanges(actions, entry.id, entry.item.name) }, icon('file-text', 13), 'Save the changes'),
      saved && h('button', { type: 'button', class: 'ag-btn is-small is-ghost', disabled: state.busy, title: 'The result stays; only the saved name goes', onclick: () => actions.simForget(saved.id).then((done) => { if (done) toast(`Forgot "${saved.name}"`); }) }, icon('trash-2', 13), 'Forget the saved name')),
    entry.build.refused && state.build.versions && h('p', { class: 'cv-refused' }, icon('info', 13), entry.build.refused),
    whereFrom(overview ? null : entry.item.source, { result: entry.id, state, sim, actions, label: 'Where does this number come from?' }));
}

// ---------- three or more ----------

function many(context) {
  const { sim, configs, plannedSeconds } = context;
  const [first, ...others] = configs;
  const columns = others.map((config) => figureRows(first, config, context));
  const best = [...configs].sort((x, y) => y.kpis.output.mean - x.kpis.output.mean)[0];
  const keys = columns[0].filter((row) => columns.every((list) => list.some((one) => one.key === row.key)));
  const remove = (i) => pick(context, (list) => list.filter((_, k) => k !== i));
  const prices = configs.map((config) => priceOf(config, context.currency));
  return [
    h('header', { class: 'cv-head' },
      h('div', { class: 'cv-answer', role: 'status' }, h('h2', {}, `${best.isBase ? 'The line now' : best.name} makes the most: ${num(best.kpis.output.mean, 1)} good units a shift on average.`), h('p', {}, `Every difference is against ${first.isBase ? 'the line now' : first.name}. Leave two to see them in full.`)),
      h('div', { class: 'cv-head-do' }, addThird(context))),
    h('div', { class: 'cv-scroll' }, h('table', { class: 'cv-many' },
      h('thead', {}, h('tr', {}, h('td', {}), configs.map((config, i) => h('th', { scope: 'col' }, picker(context, i), h('button', { type: 'button', class: 'ag-icon-btn is-small', title: 'Take it out', 'aria-label': `Take ${config.name} out`, onclick: () => remove(i) }, icon('x', 13)))))),
      GROUPS.map((group) => {
        const rows = keys.filter((row) => row.group === group);
        return rows.length > 0 && h('tbody', {}, h('tr', { class: 'is-group' }, h('th', { scope: 'rowgroup', colspan: String(configs.length + 1) }, group)), rows.map((row) => h('tr', {}, h('th', { scope: 'row' }, row.name), h('td', {}, h('b', {}, row.a)),
          columns.map((list) => { const one = list.find((item) => item.key === row.key); return h('td', {}, h('b', {}, one.b), difference(one.difference)); }))));
      }),
      prices.some(Boolean) && h('tbody', {}, h('tr', {}, h('th', { scope: 'row' }, 'What it costs'), prices.map((money) => h('td', {}, h('b', {}, money?.price ?? '–'), money && h('small', {}, `${money.payback}${money.assumed ? ', price a guess' : ''}`))))))),
    h('section', { class: 'cv-part' },
      h('div', { class: 'cv-part-head' }, h('h3', {}, 'Station by station'), stateLegend()),
      h('div', { class: 'cv-stacks', style: { '--n': sim.stations.length } }, configs.map((config, i) => h('div', { class: 'cv-stack' },
        h('b', { class: 'cv-letter' }, letter(i)),
        mapRows(config.scenario, sim.stations, { bottleneck: config.bottleneck, plannedSeconds }).map((row) => h('div', { class: row.bottleneck ? 'is-neck' : '' }, h('span', {}, row.code, row.bottleneck && h('em', {}, icon('crosshair', 12), 'slowest')), stateBar(row))))))),
    h('section', { class: 'cv-part' }, h('h3', {}, 'What changed, and what next'),
      h('div', { class: 'cv-configs' }, configs.map((config, i) => !config.isBase && configCard(context, config, i)))),
    h('p', { class: 'cv-note' }, icon('info', 14), 'A difference that may be luck is marked so.'),
  ];
}
