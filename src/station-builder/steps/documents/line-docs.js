// The documents of a line of several stations (step 1.3 of the line builder, D43): the line spec
// and one station spec per station, written by the line spec writer and approved together.
//   The header    the line's name, its revision, Undo and history, Change something, Approve:
//                 these act on every document at once (one revision for the whole line)
//   The set       the line's document across the top and a page for each station hanging from it (doc-set.js),
//                 the same as while they are written; one document shows at a time under it
//   Line          the line at a glance: its numbers, the whole line from above (line-sketch.js),
//                 the stations in order with the stage each
//                 takes and gives, the product's stages, and the line's own guesses
//   A station     its spec in the four tabs of spec-cards.js, read only here
import { h, icon } from '../../common/dom.js';
import { thread } from '../../common/thread.js';
import { changesOf, previousRevision, specThread } from '../../common/model.js';
import { docFacts, docSet } from './doc-set.js';
import { lineSketch } from './line-sketch.js';
import { checksNote, historyMenu, pendingCard, renderSpec } from './spec-cards.js';

const TEMPLATE_NAMES = { straight: 'Straight', L: 'L-shaped', U: 'U-shaped' };

export function renderLineDocs(state, actions) {
  const { versions } = state.build;
  // The documents of the version in use, once another one than the original is.
  const s = versions?.documents ? { ...state.build.spec, current: versions.documents[0].current, documents: versions.documents, problems: [], proposal: null } : state.build.spec;
  const line = s.current;
  const approved = line.meta.status === 'approved';
  const changing = state.changing ?? false;
  const back = previousRevision(s);
  const docs = s.documents ?? [];
  const doc = docs.find((d) => d.doc === state.lineDoc) ?? docs[0];
  const pick = (id) => { state.lineDoc = id; actions.repaint(); };
  const toggleChange = () => { state.changing = !changing; actions.repaint(); };

  return h('section', { class: `ag-spec ag-line-docs${approved ? ' is-approved' : ''}` },
    h('header', { class: 'ag-spec-head' },
      h('div', { class: 'ag-spec-title' },
        h('div', { class: 'ag-spec-meta' },
          h('span', { class: `ag-chip ${approved ? 'is-soon' : 'is-quiet'}` }, approved ? icon('lock', 12) : icon('route', 12), approved ? `Approved, revision ${line.meta.revision}` : `Draft, revision ${line.meta.revision}`),
          versions?.documents && h('span', { class: 'ag-chip is-quiet' }, icon('layers', 12), versions.list.find((item) => item.n === versions.default)?.name),
          h('code', {}, `Line · ${line.meta.id} · ${docs.length - 1} stations`)),
        h('h1', {}, line.meta.name),
        h('p', { class: 'ag-lede' }, line.meta.summary)),
      h('div', { class: 'ag-spec-actions' },
        !approved && h('div', { class: 'ag-history' },
          h('button', { type: 'button', class: 'ag-icon-btn', 'aria-label': 'Undo', title: back ? `Back to revision ${back}` : 'Nothing to undo', disabled: !back || state.busy || Boolean(s.proposal), onclick: () => actions.specRevert(back) }, icon('undo-2', 16)),
          historyMenu(s, state, actions, approved)),
        !approved && [
          h('button', { type: 'button', class: `ag-btn${changing ? ' is-on' : ''}`, 'aria-expanded': String(changing), onclick: toggleChange }, icon('pencil-line', 16), 'Change something'),
          h('button', { type: 'button', class: 'ag-btn is-primary', disabled: state.busy || !s.approvable, title: s.approvable ? 'Approve the line spec and every station spec together' : s.problems.length ? 'The checks still list problems' : 'Apply or discard the change shown first', onclick: actions.specApprove }, icon('check', 16), 'Approve the line'),
        ],
        approved && versions && h('button', { type: 'button', class: 'ag-btn', title: 'Change the documents: the change becomes a new version of the line', onclick: () => { sessionStorage.setItem('twingen.agent.simTab', 'line-edits'); location.hash = '#/simulation'; } }, icon('pencil-line', 16), 'Revise'))),

    approved && h('div', { class: 'ag-approved' }, icon('shield-check', 18),
      h('p', {}, h('strong', {}, 'The line is frozen. '), versions
        ? 'The line is built from these documents. Revise them to make a new version of it: the documents, the simulation and the 3D line change together.'
        : 'The line spec and every station spec are approved together. Next, build the line: the product first, then each station, then the line itself.')),

    s.problems.length > 0 && h('div', { class: 'ag-banner is-danger', role: 'alert' }, icon('circle-alert', 16),
      h('div', {}, h('p', {}, h('strong', {}, `The checks found ${s.problems.length} problem${s.problems.length === 1 ? '' : 's'}, so the line cannot be approved yet. `), 'Each names its document. Ask the Spec writer to fix them.'),
        h('ul', {}, s.problems.slice(0, 8).map((p) => h('li', {}, p)), s.problems.length > 8 && h('li', {}, `…and ${s.problems.length - 8} more, under each document.`)))),

    changedNote(changesOf(s), pick),

    checksNote(s.checked),

    s.proposal && pendingCard(s, state, actions),
    changing && !approved && h('div', { class: 'ag-change' }, thread(specThread(s).slice(-8), state, { placeholder: 'Say what to change, e.g. "make ST2 faster" or "turn the line into a U"', onSend: actions.specChange, typing: 'specWriter', draftKey: 'specDraft' })),

    docs.length > 0 && docSet({ line: itemOf(docs[0]), stations: docs.slice(1).map(itemOf), picked: doc?.doc, onPick: pick }),

    doc && (doc.doc === 'line'
      ? lineOverview(doc, docs, pick)
      : h('div', { class: 'ag-line-station' }, renderSpec(state, actions, { doc: { ...doc, history: [], proposal: null }, embedded: true }))));
}

/** The stations where something is done another way than asked; each station's page says what and why. */
function changedNote(changes, pick) {
  if (!changes.length) return null;
  const docs = [...new Map(changes.map((c) => [c.doc, c])).values()];
  const decide = changes.some((c) => c.decide);
  return h('div', { class: `ag-banner ag-changed-note${decide ? ' is-decide' : ''}` }, icon('git-compare-arrows', 16),
    h('div', {},
      h('p', {}, h('strong', {}, changes.length === 1 ? 'One thing is done another way than you asked. ' : `${changes.length} things are done another way than you asked. `),
        decide ? 'What you asked can’t physically work, and for some of it the result is different. Read this before you approve.' : 'What you asked can’t physically work that way; the result stays the same. Read this before you approve.'),
      h('p', { class: 'ag-changed-links' }, docs.map((c) => h('button', { type: 'button', class: 'ag-link-btn', onclick: () => pick(c.doc) }, `Read it in ${c.code}`)))));
}

const itemOf = (d) => ({ key: d.doc, code: d.code, name: d.name, state: 'done', note: null, problems: d.problems.length, facts: docFacts(d) });

/** The line spec at a glance. */
export function lineOverview(doc, docs, pick) {
  const line = doc.current;
  const stations = line.stations ?? [];
  const stages = line.product?.stages ?? [];
  const r2 = (v) => Math.round(v * 100) / 100;
  return h('div', { class: 'ag-line-overview' },
    doc.problems.length > 0 && h('div', { class: 'ag-banner is-danger' }, icon('circle-alert', 16), h('div', {}, h('p', {}, h('strong', {}, 'Problems in the line spec:')), h('ul', {}, doc.problems.map((p) => h('li', {}, p))))),
    h('div', { class: 'ag-numbers' },
      number('Stations', String(stations.length), stations.map((x) => x.code).join(' → ')),
      number('Layout', TEMPLATE_NAMES[line.layout?.template] ?? line.layout?.template ?? '–', line.layout?.floor ? `Floor ${line.layout.floor[0]} × ${line.layout.floor[1]} m` : 'No floor limit'),
      number('Belt', h('span', {}, String(r2(line.belt?.height ?? 0)), h('small', {}, ' m high')), `${r2(line.belt?.speed ?? 0)} m/s, ${r2(line.layout?.gap ?? 0)} m between stations`),
      number('Run size', String(line.runSize ?? '–'), `${line.product?.name ?? 'units'} per run`),
      line.production && productionNumber(line.production)),

    lineSketch(line, docs, pick),

    h('article', { class: 'ag-card ag-line-flow' },
      h('header', {}, h('h2', {}, icon('route', 16), 'The stations, in flow order'), h('span', { class: 'ag-card-sub' }, 'Open one to read its spec')),
      h('ol', {}, stations.map((station, i) => {
        const d = docs.find((x) => x.doc === station.id);
        return h('li', { style: { '--i': i } },
          h('button', { type: 'button', class: 'ag-line-stop', onclick: () => pick(station.id) },
            h('span', { class: 'ag-part-badge' }, h('b', {}, station.code)),
            h('span', { class: 'ag-line-stop-text' }, h('strong', {}, station.name), h('span', {}, station.does),
              h('small', {}, h('code', {}, station.takes), ' → ', h('code', {}, station.gives), d?.problems.length ? h('em', {}, ` · ${d.problems.length} problem${d.problems.length === 1 ? '' : 's'}`) : null)),
            icon('arrow-right', 16)));
      }))),

    h('article', { class: 'ag-card ag-line-product' },
      h('header', {}, h('h2', {}, icon('box', 16), line.product?.name ?? 'The product'), h('span', { class: 'ag-card-sub' }, line.product?.size ? `${line.product.size.map(r2).join(' × ')} m` : '')),
      h('p', { class: 'ag-muted' }, line.product?.description),
      h('ol', { class: 'ag-line-stages' }, stages.map((stage, i) => h('li', { style: { '--i': i } }, h('code', {}, stage.stage), h('span', {}, stage.description))))),

    (doc.assumptions ?? []).length > 0 && h('article', { class: 'ag-card ag-line-guesses' },
      h('header', {}, h('h2', {}, icon('lightbulb', 16), 'What the Spec writer guessed for the line'), h('span', { class: 'ag-card-sub' }, `${doc.assumptions.length} to check`)),
      h('ul', {}, doc.assumptions.map((g) => h('li', {}, h('p', {}, g.text), (g.refLabels ?? []).length > 0 && h('small', {}, g.refLabels.join(' · ')))))),

    doc.warnings?.length > 0 && h('div', { class: 'ag-notes' }, icon('info', 14), h('div', {}, doc.warnings.map((w) => h('p', {}, w)))));
}

/** What the user said about the shift and the money, when they did. */
function productionNumber(p) {
  const money = (value, what) => value !== undefined && `${value} ${p.currency ?? ''} ${what}`.replace(/\s+/g, ' ');
  const words = [
    p.lengthHours !== undefined && `${p.lengthHours} h shift`, p.breakMinutes !== undefined && `${p.breakMinutes} min break`,
    money(p.marginPerUnit, 'a good unit'), money(p.scrapCostPerUnit, 'a scrapped one'), money(p.runningCostPerHour, 'an hour running'), money(p.downtimeCostPerHour, 'an hour down'),
  ].filter(Boolean);
  return number('Target a shift', p.targetPerShift !== undefined ? String(p.targetPerShift) : '–', words.join(', ') || 'As you gave it');
}

const number = (label, value, sub) => h('div', { class: 'ag-number' }, h('span', { class: 'ag-number-label' }, label), h('div', { class: 'ag-number-value' }, value), sub && h('span', { class: 'ag-number-sub' }, sub));
