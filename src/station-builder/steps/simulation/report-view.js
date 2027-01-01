// The Analyst's report, to be read at a glance: the answer beside its figure, each option it tried as a bar
// that opens on its money and on what the Analyst says of it, its other findings as cards, and what to keep
// in mind. The words are the Analyst's own; the drawings come from the same results (report-model.js).
import { h, icon } from '../../common/dom.js';
import { compareThese } from './lab.js';
import { resultRows } from './lab-model.js';
import { see } from './places.js';
import { firstSentence, headlineOf, leadOf, optionsOf, scaleOf, sortSections, textPieces, topicOf } from './report-model.js';
import { cash, num, numberCheckBadge, pct, signed } from './sim-model.js';
import { table, whereFrom } from './sim-parts.js';
import { MOST } from './workspace-model.js';
import './report.css';

const CLASS = { figure: 'ar-figure', aside: 'ar-aside' };
/** A text with its figures strong, its ranges quiet, and any number that isn't in the results marked. */
const rich = (text, unknown) => textPieces(text, unknown).map(({ kind, parts }) => {
  const inside = parts.map((part) => (part.unknown ? h('mark', { class: 'ag-sim-unknown', title: 'Not in the results' }, part.text) : part.text));
  return CLASS[kind] ? h('span', { class: CLASS[kind] }, inside) : inside;
});
/** A paragraph: its first sentence says it, the rest explains. */
function words(text, unknown) {
  const [first, rest] = firstSentence(text);
  return [h('p', { class: 'ar-first' }, rich(first, unknown)), rest && h('p', { class: 'ar-rest' }, rich(rest, unknown))];
}

export function reportCard(state, sim, results, analyst, actions) {
  const { report, compact, plan, unknown } = analyst;
  const options = compact ? optionsOf(compact, plan) : [];
  const lead = leadOf(options);
  const { byOption, rest } = compact ? sortSections(report.sections, compact, options) : { byOption: {}, rest: report.sections };
  // What the plan ran is in "My configurations": each can go straight to a version of the line.
  const listed = resultRows(sim, results);
  const entryOf = (id) => listed.find((entry) => entry.id === analyst.resultIds?.[id] && entry.status === 'done') ?? null;
  return h('article', { class: 'ar', 'aria-label': 'The Analyst\'s report' },
    answerOf(analyst, lead),
    options.length > 0 && optionsView(state, { analyst, options, lead, byOption, entryOf }),
    rest.length > 0 && findings(rest, { compact, unknown, title: options.length > 1 ? 'What else it found' : 'What it found', only: options.length === 1 ? options[0] : null }),
    report.caveats.length > 0 && h('section', { class: 'ar-mind' },
      h('h3', {}, icon('triangle-alert', 16), 'Keep in mind'),
      h('ul', {}, report.caveats.map((text) => h('li', {}, rich(text, unknown))))),
    compact && h('details', { class: 'an-more' },
      h('summary', {}, icon('layout-grid', 14), 'The numbers it was written from'), numbersTable(analyst)),
    whereFrom(analyst.source, { result: 'analyst', state, sim, actions }));
}

// ---------- the answer ----------

function answerOf(analyst, lead) {
  const { report, compact, plan, unknown } = analyst;
  const badge = numberCheckBadge(analyst);
  const top = compact && headlineOf(compact, plan, lead);
  const [first, rest] = firstSentence(report.answer);
  return h('header', { class: `ar-answer is-${top?.tone ?? 'plain'}` },
    plan?.question && h('p', { class: 'ar-question' }, icon('message-circle-question-mark', 15), h('span', {}, plan.question)),
    top && h('div', { class: 'ar-top' },
      h('strong', { class: top.words ? 'is-words' : null }, top.big), h('span', {}, top.caption),
      top.from && h('p', { 'aria-label': `From ${top.from} to ${top.to}` }, h('span', {}, top.from), icon('arrow-right', 14), h('b', {}, top.to)),
      lead && h('small', {}, lead.name)),
    h('div', { class: 'ar-says' }, h('p', { class: 'ar-lead' }, rich(first, unknown)), rest && h('p', { class: 'ar-rest' }, rich(rest, unknown))),
    h('p', { class: `ar-check is-${badge.ok ? 'ok' : 'bad'}` }, icon(badge.ok ? 'shield-check' : 'triangle-alert', 15), badge.text));
}

// ---------- what it tried ----------

function optionsView(state, { analyst, options, lead, byOption, entryOf }) {
  const { compact } = analyst;
  const at = scaleOf(options);
  const comparable = options.map((item) => entryOf(item.id)).filter((entry) => entry?.comparable).slice(0, MOST - 1);
  // Which one is open is kept through repaints, for this report only.
  const key = analyst.report.answer;
  if (state.simReport?.key !== key) state.simReport = { key, open: lead.id };
  return h('section', { class: 'ar-tried' },
    h('header', {},
      h('div', {}, h('h3', {}, options.length > 1 ? `The ${options.length} options it tried` : 'What it tried'),
        h('p', {}, `Change in ${options[0].main.name} over ${compact.runs} runs. `, h('span', { class: 'ar-key' }, h('i', { 'aria-hidden': 'true' }), '95 % range'))),
      comparable.length > 1 && h('button', { type: 'button', class: 'ag-btn is-small', onclick: () => compareThese(state, comparable.map((entry) => entry.id)) }, icon('git-compare-arrows', 14), 'Compare them')),
    h('div', { class: 'ar-options' }, options.map((item) => h('details', {
      class: `ar-option is-${item.main.verdict}`, name: 'ar-option', open: state.simReport.open === item.id,
      ontoggle: (event) => { if (event.target.open) state.simReport.open = item.id; else if (state.simReport.open === item.id) state.simReport.open = null; },
    },
    h('summary', {},
      h('span', { class: 'ar-name' }, h('b', {}, item.name), h('small', {}, item.price ? [`${cash(item.price, compact.currency)}`, h('em', { class: item.worth === 'Worth it' ? 'is-yes' : 'is-no' }, item.worth)] : 'No price: a what-if')),
      bar(item, at),
      h('strong', {}, item.main.verdict === 'same' ? 'No clear change' : item.main.text),
      icon('chevron-down', 16)),
    opened(state, item, { analyst, sections: byOption[item.id] ?? [], entry: entryOf(item.id) })))));
}

/** The gain as a bar from nothing, with its 95 % range as a thin line over it. */
function bar({ main }, at) {
  const [from, to] = [at(0), at(main.gain)].sort((a, b) => a - b);
  return h('span', { class: 'ar-bar', title: `95 % range: ${num(main.low, 1)} to ${num(main.high, 1)}`.replace(/-/g, '−'), 'aria-hidden': 'true', style: { '--zero': `${at(0)}%`, '--from': `${from}%`, '--size': `${to - from}%`, '--low': `${at(main.low)}%`, '--range': `${at(main.high) - at(main.low)}%` } }, h('i'), h('u'));
}

function opened(state, item, { analyst, sections, entry }) {
  const { unknown, compact } = analyst;
  const { main } = item;
  return h('div', { class: 'ar-open' },
    h('dl', { class: 'ar-facts' },
      h('div', {}, h('dt', {}, main.name), h('dd', {}, h('span', {}, main.from), icon('arrow-right', 14), h('b', {}, main.to))),
      item.others.slice(0, 3).map((other) => h('div', { class: `is-${other.verdict}` }, h('dt', {}, other.name), h('dd', {}, h('b', {}, other.verdict === 'same' ? 'No clear change' : other.text))))),
    item.price && payback(item, compact.currency),
    sections.map((section) => h('div', { class: 'ar-words' }, words(section.text, unknown))),
    item.changes.length > 0 && h('ul', { class: 'ar-changes', 'aria-label': 'What it changes' }, item.changes.map((text) => h('li', {}, text))),
    h('footer', {},
      entry?.comparable && h('button', { type: 'button', class: 'ag-btn is-small is-primary', onclick: () => compareThese(state, [entry.id]) }, icon('git-compare-arrows', 14), 'Compare and save'),
      entry && h('button', { type: 'button', class: 'ag-btn is-small', onclick: () => see({ a: 'base', b: entry.id, which: 'typical' }) }, icon('boxes', 14), 'See it in 3D'),
      entry?.build.refused && h('small', {}, entry.build.refused)));
}

/** The price against the time it may take to come back. */
function payback(item, currency) {
  const guess = item.assumed ? ' The price is a guess.' : '';
  if (item.payback === null || !item.limit) return h('p', { class: 'ar-pay' }, `${cash(item.price, currency)}. ${item.worth ?? 'Never pays back'}.${guess}`);
  const late = item.payback > item.limit;
  return h('div', { class: `ar-pay${late ? ' is-late' : ''}` },
    h('p', {}, late ? 'Pays back after ' : 'Pays back in ', h('b', {}, `${num(item.payback)} shifts`), `. Your limit is ${num(item.limit)}.${guess}`),
    h('span', { class: 'ar-track', 'aria-hidden': 'true' }, h('i', { style: { width: `${Math.min(100, (item.payback / item.limit) * 100)}%` } })));
}

// ---------- its other findings ----------

function findings(sections, { compact, unknown, title, only }) {
  const drawn = new Set();
  return h('section', { class: 'ar-found' },
    h('h3', {}, title),
    h('div', {}, sections.map((section) => {
      const topic = topicOf(section.heading);
      // One drawing of a kind is enough.
      const drawing = compact && !drawn.has(topic.id) ? drawingOf(topic.id, compact, only) : null;
      if (drawing) drawn.add(topic.id);
      return h('section', { class: 'ar-card' },
        h('h4', {}, h('span', { 'aria-hidden': 'true' }, icon(topic.icon, 16)), section.heading || 'Finding'),
        drawing, h('div', { class: 'ar-words' }, words(section.text, unknown)));
    })));
}

function drawingOf(topic, compact, only) {
  if (topic === 'limits' && compact.stations?.length > 1) return stationBars(compact);
  if (topic === 'stops') return lostBar(compact);
  const key = { output: 'output', money: 'contribution', flow: 'leadTimeMean' }[topic];
  const moved = only && [only.main, ...only.others].find((item) => item.key === key);
  return moved ? h('p', { class: `ar-pair is-${moved.verdict}` }, h('span', {}, h('small', {}, 'Now'), moved.from), icon('arrow-right', 15), h('span', {}, h('small', {}, 'With it'), h('b', {}, moved.to)), h('em', {}, moved.verdict === 'same' ? 'No clear change' : moved.text)) : null;
}

/** How busy each station is: the one that limits the line stands out. */
const stationBars = (compact) => h('ul', { class: 'ar-stations', 'aria-label': 'How much of the shift each station works' }, compact.stations.map((item) => h('li', { class: item.code === compact.bottleneck ? 'is-neck' : null },
  h('b', {}, item.code), h('span', { 'aria-hidden': 'true' }, h('i', { style: { width: `${item.utilisation * 100}%` } })), h('em', {}, pct(item.utilisation, 0)))));

/** What the line makes and what breakdowns take from it. */
function lostBar(compact) {
  const made = compact.scenarios[0]?.kpis.output?.mean;
  const lost = compact.breakdownCost?.unitsPerShift?.mean;
  if (!(made > 0) || !(lost > 0)) return null;
  return h('div', { class: 'ar-lost' },
    h('span', { 'aria-hidden': 'true' }, h('i', { style: { flexGrow: made } }), h('u', { style: { flexGrow: lost } })),
    h('p', {}, h('span', {}, h('b', {}, num(made, 1)), ' made'), h('span', {}, h('b', {}, num(lost, 1)), ' lost to stops')));
}

// ---------- the numbers ----------

function numbersTable({ compact, resultIds }) {
  return h('div', { class: 'ag-sim-table-scroll' }, table(['', 'Good a shift', '95 % range', 'Against the line now', 'Contribution', 'Payback', ''], compact.scenarios.map((s) => [
    s.name, num(s.kpis.output?.mean, 1), `${num(s.kpis.output?.low, 1)} to ${num(s.kpis.output?.high, 1)}`,
    s.vsBase?.output ? `${signed(s.vsBase.output.mean)} (${signed(s.vsBase.output.changePercent)} %)` : '–',
    s.kpis.contribution ? cash(s.kpis.contribution.mean, compact.currency, 1) : '–',
    !s.price ? '–' : s.payback?.shifts ? `${num(s.payback.shifts, 1)} shifts` : 'never',
    s.kind === 'base' || s.kind === 'reference' ? '' : h('button', { type: 'button', class: 'wc-see', title: `See ${s.name} in 3D`, 'aria-label': `See ${s.name} in 3D`, onclick: () => see({ a: 'base', b: resultIds?.[s.id] ?? s.id, which: 'typical' }) }, icon('boxes', 14)),
  ])));
}
