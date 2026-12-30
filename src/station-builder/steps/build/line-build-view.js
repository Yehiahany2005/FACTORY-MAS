// The Build step for a line (step 1.4 of the line builder, D44). A line is built one step at a time
// (agent/server/line-build.mjs): the product once, each station in line order, then the program
// joins them into the line and runs it once from start to end. Everything here is the build
// record's, as the server reports it. One floor (build-floor.js) for all of it: the line across the
// top, a place for each step, and a board about the step at work, or the one you choose:
//   Before     the steps, what each one does and how long it takes, and the button
//   During     what is being done now, from the Builder's transcript, and what it will hand on
//   After      each step in 3D pictures, what it came to, its pictures, criteria and notes; the line's
//              run to the end and its belts (the buffers for the simulation model)
// The visual review (step 1.6): each built station is reviewed right after its build, the whole
// line after its check. A step's board shows what it came to ("7 found, 6 fixed, 1 open") and
// its list of problems (problem-list.js), where you can answer, reopen and add your own words.
// The build waits for you after the product, and before the line when something is still open
// (record.waits); "without stopping" skips both.
// The simulation (simulation crew, batch 5): once the line passes, the build models it (record.sim:
// params.json, the 3D line's own run, the Sim modeller → Sim validator → Sim fixer loop). It has its
// own place at the end of the line: its phases while it runs, then the rounds,
// what the validator found, one shift's output, SimPy against the 3D line, the model and its notes.
// "Model again" runs it once more.
// While it runs, updates change the page in place (state.live): the bot's animation never restarts.
import { fileUrl, money } from '../../common/api.js';
import { botHead } from '../../common/bots.js';
import { h, icon } from '../../common/dom.js';
import { shotStrip } from '../../common/gallery.js';
import { BUILD_STAGES, buildNowText, buildProgress, buildStage, criteriaOf, finishedStage, lineBuildNow, lineBuildRows, lineRetryable, lineRetryPlan, lineRetryQuestion, lineReviewable, lineSimAgain, sandboxProblem, simOutcome } from '../../common/model.js';
import { arriving, buildFloor, mmss, works } from './build-floor.js';
import { problemList } from './problem-list.js';
import { openLook, syncLook } from '../look/look-room.js';
import { roleChip, roundCard } from './run-view.js';
import { placePicture, stagePicture } from './step-pictures.js';
import { playsNote, yourChanges } from './your-changes.js';

const MODEL_NAME = { sonnet: 'Sonnet 5.5', opus: 'Opus 5.5', haiku: 'Haiku 5.5' };
const TYPICAL = { product: 'about 15 min', station: '25–35 min, then its review', line: 'about 2 min, no model, then its review' };
const REVIEW_ICON = { running: 'scan-eye', accepted: 'shield-check', handedOver: 'triangle-alert', failed: 'circle-alert', stopped: 'circle-stop', skipped: 'minus' };
/** The simulation's phases, in order, as its live card lists them. */
const SIM_PHASES = [
  ['params', 'file-text', 'params.json', 'Plain code: every number of the model, from line.json and the approved specs'],
  ['recording', 'box', 'The 3D line\'s own run', 'The line runs once without drawing and records what it did, for the comparison. A long line takes several minutes'],
  ['modelling', 'chart-network', 'The Sim modeller', 'Writes model.py on the twinsim library'],
  ['validating', 'shield-check', 'The Sim validator', 'Plain code: the lint, five runs (one a whole shift), every log checked, SimPy against 3D'],
  ['fixing', 'bandage', 'The Sim fixer', 'Corrects model.py from the problems, at most 2 rounds'],
];

export function renderLineBuild(state, actions) {
  return state.build.build ? lineRun(state, actions) : lineLaunch(state, actions);
}

// ---------- before ----------

/** The steps before the build starts, as the server will run them (line-build.mjs lineSteps). */
function plannedSteps(b) {
  const line = b.spec.current;
  return [
    { key: 'product', code: 'Product', name: line.product.name, does: 'The product once, for every station: its parts, its stages and how it changes between them' },
    ...line.stations.map((entry) => ({ key: entry.id, code: entry.code, name: entry.name, does: entry.does })),
    { key: 'line', code: 'Line', name: `${line.meta.name}, joined`, does: 'The program joins the stations, with belts or what the document says, then the whole line runs one full run' },
  ];
}

/** How a line is built, a column for each of the four parts of the rail. */
const HOW = [
  ['package', 'The product', 'Every station imports it, so the build waits for you when it is ready: look at it, change it, and go on.'],
  ['hammer', 'Each station on its own', 'It sees the product but can\'t change it. Code measures its whole cycle, the visual reviewer looks once, and the fixer proves each fix.'],
  ['route', 'All stations, joined', 'Plain code places the stations and lays the belts from the specs, and the whole run must reach the end.'],
  ['chart-network', 'The simulation model', 'The Sim modeller writes the line\'s SimPy model. Plain code runs it five times against the specs and the 3D line; the Sim fixer mends what it finds, at most twice.'],
];
const SIM_NODE = { key: 'sim', code: 'Sim', name: 'SimPy model', kind: 'sim' };
const kindOf = (key) => (key === 'product' || key === 'line' ? key : 'station');
const stripOf = (list, at = null) => list.map(([ic, title, text], i) => ({ icon: ic, title, text, state: at === null ? 'fact' : i < at ? 'done' : i === at ? 'now' : 'next' }));
/**
 * What a step goes through, high level: built, checked, reviewed. `at` is the stage at work (null: a
 * plan, nothing lit). Without a review (reviews are off, or a saved run) the last one is left out.
 */
const stagesOf = (key, at = null, { review = true, doing = null } = {}) => stripOf(BUILD_STAGES[kindOf(key)].slice(0, review ? 3 : 2).map(([ic, title, text], i) => [ic, title, i === at && doing ? doing : text]), at);
const willReview = (record) => record.runsOn !== 'mock' && record.reviews?.on !== false;
/** What the user chose to look at on this build, or null: the floor follows the build then. */
const chosen = (state) => (state.floorPick?.build === state.build.id ? state.floorPick.key : null);

function lineLaunch(state, actions) {
  const b = state.build;
  const line = b.spec.current;
  const builder = roleChip(state.crew, 'builder');
  const problem = builder && !builder.mock ? sandboxProblem(state.health) : null;
  const steps = plannedSteps(b);
  const stations = line.stations.length;
  const sim = roleChip(state.crew, 'simModeller');
  const nodes = [...steps.map((step) => ({ key: step.key, code: step.code, name: step.key === 'line' ? 'All stations joined' : step.name, kind: kindOf(step.key), state: 'planned' })), { ...SIM_NODE, state: 'planned' }];
  const board = (key) => {
    const step = steps.find((one) => one.key === key);
    if (!step) {
      return { title: 'The line\'s SimPy model', sub: 'The simulation crew writes the line\'s simulation engine and proves it matches the specs and the 3D line', text: sim?.mock ? 'Under a minute on Saved Runs' : 'A few minutes, after the line', tone: 'sim', strip: stripOf(SIM_PHASES.map(([, ...one]) => one)) };
    }
    return { title: step.key === 'product' ? `The product: ${step.name}` : step.name, sub: step.does, text: builder?.mock ? null : TYPICAL[kindOf(key)], strip: stagesOf(key, null, { review: !builder?.mock }) };
  };
  const floor = buildFloor({ label: 'The steps of the build', onPick: (key) => { state.floorPick = { build: b.id, key }; draw(); } });
  const draw = () => {
    const picked = nodes.some(({ key }) => key === chosen(state)) ? chosen(state) : 'product';
    floor.update({
      nodes, picked,
      board: { key: picked, ...board(picked), picture: { key: picked, make: () => works({ machines: picked === 'line' || picked === 'sim' ? stations : 3, still: true }) } },
    });
  };
  draw();
  const who = (bot, name, text, chip) => h('div', { class: 'bf-who' }, h('div', { class: 'ag-launch-bot' }, botHead(bot)), h('div', {}, h('strong', {}, name), h('small', {}, text)), h('span', { class: `ag-chip ${chip.mock ? 'is-warn' : 'is-quiet'}` }, chip.text));
  return h('section', { class: 'ag-launch ag-lb' },
    h('header', { class: 'ag-step-head ag-launch-head' },
      h('div', {},
        h('h1', {}, 'Build the line'),
        h('p', { class: 'ag-lede' }, `The Builder writes the product once, then each of the ${stations} stations in order, each in its own sandbox run, checked with npm run verify. Then the program joins them with belts and runs the whole line once, from the first unit to the last.`)),
      h('div', { class: 'ag-launch-actions' },
        h('div', { class: 'ag-launch-buttons' },
          h('button', { type: 'button', class: 'ag-btn is-ghost', disabled: state.busy, onclick: actions.reset, title: 'Keep this build on the server and start a new one' }, icon('plus', 16), 'New build'),
          h('button', { type: 'button', class: 'ag-btn is-primary is-large', disabled: state.busy || Boolean(problem), onclick: () => actions.buildStart({ stops: true }) }, icon('hammer', 16), 'Build the line')),
        h('button', { type: 'button', class: 'ag-link ag-lb-nostop', disabled: state.busy || Boolean(problem), onclick: () => actions.buildStart({ stops: false }), title: 'For a demo or a night run: the build never waits for you' }, 'Or run without stopping'),
        h('small', {}, builder?.mock ? 'Replays a saved build for free, in about a minute.' : `On the subscription: about ${Math.round((15 + 30 * stations) / 60 * 10) / 10} hours for ${stations} stations, one run at a time.`))),
    problem && h('div', { class: 'ag-banner is-danger' }, icon('circle-alert', 16), h('p', {}, h('strong', {}, `${problem}. `), 'The Builder runs in the sandbox: agent/pilot/README.md has the one-time setup.')),
    builder?.mock && h('div', { class: 'ag-banner' }, icon('triangle-alert', 16), h('p', {}, h('strong', {}, 'The Builder is on Saved Runs.'), ' It replays the saved live build of this line, step by step: the product, each station and the line check, as they really ran, at speed and for $0. Choose New line in the Crew step to build a line for real.')),
    floor.el,
    h('section', { class: 'bf-how', 'aria-labelledby': 'bf-how-title' },
      h('h2', { id: 'bf-how-title' }, 'How a line is built'),
      h('ol', {}, HOW.map(([ic, title, text]) => h('li', {}, icon(ic, 18), h('strong', {}, title), h('p', {}, text))))),
    h('div', { class: 'bf-crew' },
      builder && who('scene', 'Builder', 'Claude Code in its sandbox, one step at a time', builder),
      sim && who('simulation', 'Simulation crew', sim.mock ? 'A saved model of this line, checked for real' : 'Sim modeller and Sim fixer in the sandbox; the model runs with no network', sim),
      h('a', { class: 'ag-link', href: '#/crew' }, 'Change the crew', icon('arrow-right', 14))));
}

// ---------- during and after ----------

function lineRun(state, actions) {
  const b = state.build;
  const record = b.build;
  const replay = record.runsOn === 'mock';
  const parts = {
    status: h('p', { class: 'ag-work-status' }),
    buttons: h('div', { class: 'ag-lb-buttons' }),
    edits: h('div', { class: 'ag-lb-edits' }),
    changes: h('div', {}),
  };
  parts.floor = buildFloor({
    label: 'The steps of the build',
    onPick: (key) => { state.floorPick = { build: b.id, key: key === followed(state.build.build) ? null : key }; update(); },
  });
  const view = h('section', { class: 'ag-work ag-lb is-building' },
    h('header', { class: 'ag-work-head ag-lb-head' },
      h('div', {},
        h('div', { class: 'ag-spec-meta' },
          h('span', { class: `ag-chip ${replay ? 'is-soon' : 'is-quiet'}` }, icon(replay ? 'flask-conical' : 'bot', 12), replay ? 'Replay of a saved build, $0' : `Built by the crew on ${MODEL_NAME[record.model] ?? record.model}`),
          ),
        h('h1', {}, b.spec.current.meta.name),
        parts.status),
      parts.buttons),
    parts.edits,
    parts.floor.el,
    parts.changes);
  const update = () => fill(parts, state, actions);
  update();
  state.live = update;
  const timer = setInterval(() => {
    if (!view.isConnected) return clearInterval(timer);
    view.querySelectorAll('[data-since]').forEach((el) => { el.textContent = mmss(Date.now() - Number(el.dataset.since)); });
    return null;
  }, 1000);
  return view;
}

const sinceOf = (iso) => Date.parse(iso ?? '') || Date.now();
const atWork = (row) => row.status === 'running' || row.review?.status === 'running';

/** The step the board is about by itself: the one at work, the one that waits for you, else how it ended. */
function followed(record) {
  const now = lineBuildNow(record);
  if (now.simulating) return 'sim';
  if (record.status === 'running') return now.active?.key ?? record.steps.find((step) => step.status === 'waiting')?.key ?? 'line';
  if (record.status === 'waiting') return record.waits.key;
  const wrong = record.steps.find((step) => ['failed', 'stopped'].includes(step.status));
  return wrong?.key ?? (['needsAttention', 'failed'].includes(record.sim?.status) ? 'sim' : 'line');
}

/** Where the pictures come from: the line as it stands, with what you changed. */
function addressOf(state) {
  const { build: record, versions } = state.build;
  if (record.status === 'passed' && versions?.line) return `/src/station/generated/${versions.line}`;
  if (state.lookFolder?.startedAt === record.startedAt) return `/src/station/drafts/${state.lookFolder.folder}`;
  return `/src/station/generated/${record.edited ?? record.line}`;
}

function nodesOf(state, rows) {
  const { build: record } = state.build;
  const address = addressOf(state);
  const waits = record.status === 'waiting' ? record.waits.key : null;
  const nodes = rows.map((row) => ({
    key: row.key, code: row.code, name: row.key === 'line' ? 'All stations joined' : row.name, kind: kindOf(row.key),
    state: atWork(row) ? 'now' : waits === row.key ? 'yours' : row.status === 'passed' ? 'done' : row.status,
    note: waits === row.key ? null : row.took, since: row.status === 'running' ? sinceOf(row.startedAt) : row.review?.status === 'running' ? sinceOf(row.review.startedAt) : null,
    left: row.review?.status === 'running' ? 0 : row.review?.counts?.open ?? 0,
    ...(row.key === 'product' && row.status === 'passed' ? { from: address, picture: () => arriving(stagePicture(address, finishedStage(state.build.spec.current.product.stages)), { instead: icon('package', 26) }) } : {}),
  }));
  const { sim } = record;
  if (!simOutcome(sim)) return nodes;
  const simState = { running: 'now', accepted: 'done', needsAttention: 'failed' }[sim.status] ?? sim.status;
  return [...nodes, { ...SIM_NODE, state: simState, since: simState === 'now' ? sinceOf(sim.startedAt) : null, note: sim.startedAt && sim.finishedAt ? mmss(Date.parse(sim.finishedAt) - Date.parse(sim.startedAt)) : null }];
}

function fill(parts, state, actions) {
  const b = state.build;
  const record = b.build;
  const rows = lineBuildRows(record);
  const now = lineBuildNow(record);
  const running = record.status === 'running';
  const waiting = record.status === 'waiting';

  // (replaceChildren would write a false as text: the parts that aren't there are filtered out)
  parts.buttons.replaceChildren(...[
    (running || waiting) && h('button', { type: 'button', class: 'ag-btn is-ghost', disabled: state.sending, onclick: actions.buildStop }, icon('circle-stop', 16), 'Stop the build'),
    !running && !waiting && h('button', { type: 'button', class: 'ag-btn is-ghost', disabled: state.busy, onclick: actions.reset }, icon('plus', 16), 'New build'),
    !running && !waiting && record.status !== 'passed' && h('button', { type: 'button', class: 'ag-btn', disabled: state.busy, title: record.runsOn === 'mock' ? 'Replay the build again' : 'Build the product and every station again, from the start: a new paid run', onclick: () => rebuild(record, actions) }, icon('refresh-ccw', 16), 'Build again'),
    !running && !waiting && lineSimAgain(record) && h('button', { type: 'button', class: 'ag-btn', disabled: state.busy, title: 'The simulation crew writes and checks the line\'s SimPy model again', onclick: () => simAgain(record, actions) }, icon('chart-network', 16), 'Model again'),
  ].filter(Boolean));

  parts.edits.replaceChildren(...[playsNote(record)].filter(Boolean));

  const nodes = nodesOf(state, rows);
  const follow = followed(record);
  const picked = nodes.some(({ key }) => key === chosen(state)) ? chosen(state) : follow;

  parts.status.replaceChildren(...[
    running && h('span', { class: 'ag-live-dot' }),
    h('span', {}, waiting ? 'The build waits for you' : now.text),
    running
      ? h('span', { class: 'ag-clock', 'data-since': String(sinceOf(record.startedAt)) }, mmss(Date.now() - sinceOf(record.startedAt)))
      : record.finishedAt && h('span', { class: 'ag-clock' }, mmss(Date.parse(record.finishedAt) - sinceOf(record.startedAt))),
    record.runsOn !== 'mock' && h('span', { class: 'ag-lb-spent' }, `${money(record.costUsd ?? 0)} so far`),
    picked !== follow && (running || waiting) && h('button', { type: 'button', class: 'ag-link ag-lb-follow', onclick: () => { state.floorPick = null; fill(parts, state, actions); } }, running ? 'Back to the step at work' : 'Back to the step that waits', icon('arrow-right', 13)),
  ].filter(Boolean));

  const kept = keepPlace(parts);
  parts.changes.replaceChildren(...[yourChanges(state, actions)].filter(Boolean));
  parts.floor.update({
    nodes, picked,
    board: boardOf(picked, { state, actions, record, rows, now }),
  });
  kept();
  syncLook(state, actions);
}

/** What the user opened or was typing in, put back after the parts are drawn again. */
function keepPlace(parts) {
  const all = [parts.floor.body, parts.changes];
  const folds = new Set(all.flatMap((part) => [...part.querySelectorAll('details[open][data-keep]')]).map((el) => el.dataset.keep));
  const active = document.activeElement;
  const typing = active?.matches?.('textarea') && all.some((part) => part.contains(active)) ? { name: active.getAttribute('aria-label'), at: active.selectionStart } : null;
  return () => {
    all.forEach((part) => part.querySelectorAll('details[data-keep]').forEach((el) => { if (folds.has(el.dataset.keep)) el.open = true; }));
    const again = typing && all.flatMap((part) => [...part.querySelectorAll('textarea')]).find((el) => el.getAttribute('aria-label') === typing.name);
    if (!again || again === document.activeElement) return;
    again.focus({ preventScroll: true });
    again.setSelectionRange(typing.at, typing.at);
  };
}

/** Where a step is in the look room: 'product', its folder, or 'line'. */
const placeOf = (record, step) => (step.key === 'product' || step.key === 'line' ? step.key : record.steps.find((one) => one.key === step.key)?.folder);

/** A finished step opens in 3D (steps/look/look-room.js). */
const lookButton = (state, actions, at, label, more = '') => h('button', { type: 'button', class: `ag-btn ${more}`, onclick: () => openLook(state, actions, { at }) }, icon('box', more.includes('is-small') ? 14 : 16), label);

// ---------- the board: one step ----------

/** What the board says of a step, whatever it is at (build-floor.js). */
function boardOf(key, all) {
  const { state, record, rows, now } = all;
  if (key === 'sim') return record.sim.status === 'running' ? simAtWork(all) : simBoard(all);
  const row = rows.find((one) => one.key === key);
  if (record.status === 'waiting' && record.waits.key === key) return waitBoard(row, all);
  if (atWork(row)) return now.reviewing && row.status !== 'running' ? reviewing(row, all) : building(row, all);
  if (!row.result?.report) return notYet(row, all);
  return { ...doneBoard(row, all), actionsKey: JSON.stringify([key, row.status, row.review?.status, row.review?.counts, record.status, state.busy]) };
}

const titleOf = (step) => (step.key === 'product' ? `The product: ${step.name}` : step.key === 'line' ? 'All stations joined' : step.name);
const stationCount = (record) => record.steps.length - 2;

/** What a station takes in and hands on: the product at those two stages, once the product is there. */
function passing(step, { state, record }) {
  const { product, stations } = state.build.spec.current;
  const at = stations.findIndex(({ id }) => id === step.key);
  if (at < 0 || record.steps[0].status !== 'passed' || !stations[at].gives) return {};
  const takes = stations[at - 1]?.gives ?? product.stages[0]?.stage;
  return { takes: takes && stagePicture(addressOf(state), takes), gives: stagePicture(addressOf(state), stations[at].gives) };
}

/** The place where a step stands or will stand. */
const scaffold = (step, all, still = false) => ({
  key: `works:${step.key}:${still}`,
  make: () => works({ machines: step.key === 'line' ? stationCount(all.record) : 3, still, ...passing(step, all) }),
});

/** A finished step in 3D: a click opens it there. */
function finishedPicture(step, { state, actions, record }) {
  const at = placeOf(record, step);
  const address = addressOf(state);
  const { product } = state.build.spec.current;
  const last = finishedStage(product.stages);
  return {
    key: `done:${address}:${at}`,
    make: () => h('button', { type: 'button', class: `bf-open is-${kindOf(step.key)}`, title: 'Open in 3D', 'aria-label': `Open ${step.key === 'product' ? 'the product' : step.key === 'line' ? 'the line' : step.code} in 3D`, onclick: () => openLook(state, actions, { at }) },
      arriving(step.key === 'product' ? stagePicture(address, last) : placePicture(address, at), { instead: works({ machines: step.key === 'line' ? stationCount(record) : 3, still: true }) }),
      h('span', { class: 'bf-open-tip' }, icon('box', 14), step.key === 'product' ? 'Look at it and edit it in 3D' : 'Open in 3D')),
  };
}

/** The product, from raw to finished. */
const stagesStrip = ({ state }) => state.build.spec.current.product.stages.map(({ stage }) => ({ picture: arriving(stagePicture(addressOf(state), stage)), title: stage.replace(/-/g, ' ').replace(/^./, (letter) => letter.toUpperCase()) }));

/** The Builder in its sandbox, or the program joining the line, live. */
function building(step, all) {
  const { record } = all;
  if (step.key === 'line') {
    return { key: 'at:line', tone: 'live', bot: 'scene', title: 'Joining your stations', sub: 'Every station in its place, then one whole run', text: 'Placing the stations, then running the whole line…', since: sinceOf(step.startedAt), picture: scaffold(step, all), strip: stagesOf('line', 0, { review: willReview(record) }) };
  }
  const p = buildProgress(record.events ?? []);
  return {
    key: `at:${step.key}`, tone: 'live', bot: 'scene', title: titleOf(step), sub: record.runsOn === 'mock' ? 'Replaying a saved build' : `${MODEL_NAME[record.model] ?? record.model} in the sandbox`,
    text: buildNowText(p, step.key === 'product'), since: sinceOf(step.startedAt), picture: scaffold(step, all), strip: stagesOf(step.key, buildStage(p), { review: willReview(record) }),
  };
}

/** What the review does, in order; it names its phases itself (run-loop.sh, `now`). */
const PHASES = { pictures: 'Looking for problems', review: 'Looking for problems', confirm: 'Checking again that each problem is real', fix: 'Fixing what is real', recheck: 'Checking the fixes' };

/** A built step under review: what is being done now with its clock, and the list as it grows. */
function reviewing(step, all) {
  const { state, actions, record } = all;
  const { review } = step;
  const name = { sonnet: 'Sonnet', opus: 'Opus', haiku: 'Haiku' };
  const doing = review.now;
  return {
    key: `review:${step.key}`, tone: 'live', bot: 'simulation', title: step.key === 'line' ? 'Reviewing the whole line' : `Reviewing ${step.name}`,
    sub: `${name[review.reviewer] ?? review.reviewer} reviews, ${name[review.fixer] ?? review.fixer} fixes`,
    text: doing?.what ?? 'Starting…', since: Date.parse(doing?.at ?? review.startedAt ?? '') || sinceOf(step.finishedAt), limit: doing?.minutes ? `of ${doing.minutes} min at most` : null,
    picture: finishedPicture(step, all), strip: stagesOf(step.key, 2, { doing: PHASES[doing?.phase] }),
    actionsKey: JSON.stringify(['review', step.key, Boolean(review.byYou), state.sending]),
    actions: record.runsOn !== 'mock' && [h('button', { type: 'button', class: 'ag-btn is-small', disabled: state.sending || Boolean(review.byYou), title: 'The station is used as it is. A fix that isn’t proven yet is taken back; the checks by code still count.', onclick: () => actions.reviewSkip(step.key) }, icon('skip-forward', 14), review.byYou ? 'Skipping…' : 'Skip review')],
    body: {
      key: JSON.stringify(['review', step.key, review.problems, review.counts, review.rounds?.length, state.busy]),
      make: () => (review.problems?.length ? problemList({ step, review, record, state, actions }) : [...(review.rounds ?? [])].reverse().map((round) => roundCard(round, review))),
    },
  };
}

/** The build waits for the user: after the product, or before the line when something is still open. */
function waitBoard(step, all) {
  const { state, actions, record } = all;
  const { key, why, plan } = record.waits;
  const product = key === 'product';
  const ready = record.steps[0].status === 'passed';
  const left = product ? [] : record.steps.slice(1, -1).filter((one) => one.review?.counts && !one.review.counts.finished);
  return {
    key: `wait:${key}`, tone: 'yours', title: product ? 'Look at the product' : left.length ? 'Something is still open' : 'Ready to join the line', sub: why,
    actionsKey: JSON.stringify(['wait', key, plan, ready, left.length, state.busy]),
    actions: [
      product && ready && lookButton(state, actions, 'product', 'Look at it and edit it', 'is-primary'),
      h('button', { type: 'button', class: `ag-btn${product ? '' : ' is-primary'}`, disabled: state.busy || !ready, onclick: () => actions.buildGoOn() }, icon('arrow-right', 16), left.length ? 'Go on with it as it is' : 'Looks good, go on'),
      plan.length > 1 && h('button', { type: 'button', class: 'ag-btn is-ghost', disabled: state.busy || !ready, title: 'The build never waits for you again', onclick: () => actions.buildGoOn({ stops: false }) }, icon('chevrons-down', 16), 'Go on without stopping'),
    ],
    picture: product && ready ? finishedPicture(step, all) : scaffold(step, all, true),
    strip: product && ready ? stagesStrip(all) : stagesOf(key, null, { review: willReview(record) }),
    body: {
      key: JSON.stringify(['wait', key, left.map(({ review }) => [review.problems, review.counts]), state.busy]),
      make: () => left.map((one) => h('section', { class: 'ag-lb-review' }, h('h3', {}, `${one.code} · ${one.name}`), problemList({ step: one, review: one.review, record, state, actions, onShow: (problem) => openLook(state, actions, { at: placeOf(record, one), problem }) }))),
    },
  };
}

/** A step that didn't run, or stopped before it had a result. */
function notYet(row, all) {
  const { state, actions, record } = all;
  const { result = {} } = row;
  const waiting = row.status === 'waiting';
  return {
    key: `not:${row.key}:${row.status}`, tone: ['failed', 'stopped'].includes(row.status) ? 'wrong' : 'later', title: titleOf(row), sub: row.does,
    text: waiting ? `Waits its turn${record.runsOn === 'mock' ? '' : `: ${TYPICAL[kindOf(row.key)]}`}` : result?.why ?? row.outcome ?? (record.status === 'stopped' ? 'The build was stopped before it' : 'A step before it didn\'t finish'),
    actionsKey: JSON.stringify([row.key, row.status, state.busy]), actions: [lineRetryable(record, row.key) && retryButton(record, row, state, actions)],
    picture: scaffold(row, all, true), strip: stagesOf(row.key, null, { review: willReview(record) }),
  };
}

/** A finished step: what it came to, in 3D and in numbers, then all of its results. */
function doneBoard(row, all) {
  const { state, actions, record } = all;
  const { result } = row;
  const { report } = result;
  const ok = row.status === 'passed';
  const c = criteriaOf(report);
  const belts = result.data?.belts ?? [];
  const checks = row.key === 'line'
    ? { icon: ok ? 'shield-check' : 'triangle-alert', state: ok ? 'good' : 'bad', title: ok ? 'The whole run works' : 'The run has problems', text: ok && report.line?.finished ? `${report.line.completed} of ${report.line.runSize} done${report.line.rejected ? `, ${report.line.rejected} rejected` : ''}, within ${spanOf(report.line.seconds)}` : row.outcome }
    : { icon: ok ? 'shield-check' : 'triangle-alert', state: ok ? 'good' : 'bad', title: ok ? `All ${c.code.length} checks passed` : 'The checks found problems', text: ok ? 'Times, order, places and names, measured on a whole run' : row.outcome };
  const reviewed = row.reviewed && { icon: REVIEW_ICON[row.reviewed.status], state: row.reviewed.status === 'accepted' ? 'good' : row.reviewed.status === 'skipped' ? 'fact' : 'bad', title: row.reviewed.status === 'skipped' ? (row.review.byYou ? 'Accepted by you' : 'Not reviewed') : 'Visual review', text: row.reviewed.status === 'skipped' && record.runsOn === 'mock' ? 'This saved run has no review' : row.reviewed.text.replace(/^(?:Not reviewed|Accepted by you, not reviewed)(?:: |\. |$)/, '').replace(/^[a-z]/, (letter) => letter.toUpperCase()) };
  const time = row.took && { icon: 'timer', title: `Built in ${record.runsOn === 'mock' && result.summary?.minutes ? `${result.summary.minutes} min` : row.took}`, text: record.runsOn === 'mock' ? (result.recordedCostUsd ? `${money(result.recordedCostUsd)} when it was made. This replay is free` : 'A free replay of the saved run') : row.costUsd > 0 ? money(row.costUsd) : 'Free' };
  const between = belts.length > 0 && { icon: 'waypoints', title: `${belts.length} link${belts.length === 1 ? '' : 's'} between the stations`, text: `Room for ${belts.reduce((sum, belt) => sum + belt.capacity, 0)} units` };
  const strip = row.key === 'product' ? stagesStrip(all) : row.key === 'line' ? [checks, between, reviewed] : [checks, reviewed, time];
  return {
    key: `done:${row.key}:${row.status}`, tone: ok ? 'done' : 'wrong',
    title: row.key === 'line' ? (ok ? 'The line runs from the first unit to the last' : 'The line check found problems') : titleOf(row),
    sub: row.key === 'product' ? row.outcome : row.key === 'line' ? state.build.spec.current.meta.summary : state.build.spec.current.stations.find(({ id }) => id === row.key)?.does ?? row.does,
    actions: [
      ok && lookButton(state, actions, placeOf(record, row), row.key === 'product' ? 'Look at it and edit it' : 'Open in 3D', 'is-primary'),
      lineRetryable(record, row.key) && retryButton(record, row, state, actions),
      lineReviewable(record, row.key) && reviewAgainButton(record, row, state, actions),
    ],
    picture: ok ? finishedPicture(row, all) : scaffold(row, all, true),
    strip: strip.filter(Boolean),
    body: {
      key: JSON.stringify(['done', row.key, row.status, row.finishedAt, row.review, record.status, state.busy]),
      make: () => [
        ...(row.key === 'line' ? lineBody(result) : stepBody(row, c)),
        // The product has no review of its own.
        row.key !== 'product' && reviewSection(row, record, state, actions),
        ...(row.key === 'line' ? [] : [checkedFold(row, c)]),
      ],
    },
  };
}

/** The line's own results: what the check found, what stands between the stations, its pictures. */
function lineBody(result) {
  const { report } = result;
  const belts = result.data?.belts ?? [];
  const stations = result.data?.stations ?? [];
  const kinds = belts.some(({ kind }) => kind);
  const name = (id) => stations.find((station) => station.id === id)?.code ?? id;
  return [
    (report.problems ?? []).length > 0 && h('ul', { class: 'ag-findings' }, report.problems.map((p) => h('li', { class: 'is-error' }, icon('circle-alert', 13), h('span', {}, p.message ?? String(p))))),
    belts.length > 0 && h('div', { class: 'ag-lb-belts' },
      h('h3', {}, kinds ? 'What stands between the stations' : 'The belts between the stations'),
      h('table', { class: 'ag-diff' },
        h('thead', {}, h('tr', {}, h('th', {}, 'From'), h('th', {}, 'To'), kinds && h('th', {}, 'What'), h('th', {}, 'Length'), h('th', {}, 'Holds'), h('th', {}, 'Travel'))),
        h('tbody', {}, belts.map((belt) => h('tr', {}, h('td', {}, name(belt.from)), h('td', {}, name(belt.to)), kinds && h('td', {}, JOIN_WORDS[belt.kind] ?? 'Belt'), h('td', {}, `${belt.length} m`), h('td', {}, `${belt.capacity} unit${belt.capacity === 1 ? '' : 's'}`), h('td', {}, `${belt.travelSeconds} s`)))))),
  ];
}

/** A finished step's own results: what isn't right. */
function stepBody(row, c) {
  const { result } = row;
  const { report } = result;
  if (row.key === 'product') return [report.problems.length > 0 && h('ul', { class: 'ag-findings' }, report.problems.map((p) => h('li', { class: 'is-error' }, icon('circle-alert', 13), h('span', {}, p))))];
  const wrong = c.code.filter(({ result: came }) => came !== 'pass');
  return [
    // What a check found beside its criteria, said once.
    wrong.length > 0 && h('section', { class: 'bf-wrong' }, h('h3', {}, 'What isn’t right yet'), checkList(wrong)),
    !wrong.length && (report.problems ?? []).length > 0 && h('ul', { class: 'ag-findings' }, report.problems.map((p) => h('li', { class: 'is-error' }, icon('circle-alert', 13), h('span', {}, p.message ?? String(p))))),
  ];
}

const checkList = (all) => h('ul', { class: 'bf-checks' }, all.map((one) => h('li', { class: `is-${one.result}` }, icon({ pass: 'check', fail: 'x' }[one.result] ?? 'scan-eye', 14), h('div', {}, h('span', {}, one.text), one.result === 'fail' && one.detail && h('small', {}, one.detail)))));

/** Everything that was measured and is right, folded. */
const checkedFold = (row, c) => row.key !== 'product' && c.passed > 0 && fold(row, 'criteria', 'list-checks', c.passed < c.code.length ? `What passed (${c.passed})` : `What was checked (${c.passed})`, checkList(c.code.filter(({ result }) => result === 'pass')));

const fold = ({ key }, id, ic, title, body) => h('details', { class: 'ag-station-notes', 'data-keep': `${key}:${id}` }, h('summary', {}, icon(ic, 14), title), body);

const SIDES = { top: 'from above', iso: 'from the corner', front: 'from the front', back: 'from behind', left: 'from the left', right: 'from the right', side: 'from the side' };
/** 95.3 → '95 s', 19512 → '5 h 25 min'. */
const spanOf = (seconds) => (seconds < 600 ? `${Math.round(seconds)} s` : seconds < 3600 ? `${Math.round(seconds / 60)} min` : `${Math.floor(seconds / 3600)} h ${Math.floor((seconds % 3600) / 60)} min`);
const seenFrom = ({ time, cam }) => [time != null && `At ${spanOf(time)}`, SIDES[cam] ?? 'close up'].filter(Boolean).join(', ');

/** A step's review, on its board: what it came to, and its rounds (folded), the newest first. */
function reviewSection(row, record, state, actions) {
  const review = row.review;
  const saw = review?.pictures ?? [];
  if (!row.reviewed || review.status === 'skipped' && !review.problems?.length || !(saw.length || review.problems || review.rounds?.length)) return null;
  return h('section', { class: 'ag-lb-review' },
    h('h3', {}, icon('scan-eye', 14), saw.length ? 'What the reviewer saw' : 'The visual review', !review.problems && h('small', {}, row.reviewed.text), saw.length > 0 && review.counts?.fixed > 0 && h('small', {}, 'before the fixes'), review.costUsd > 0 && h('small', {}, money(review.costUsd + (review.earlierCostUsd ?? 0)))),
    saw.length > 0 && h('div', { class: 'bf-saw' },
      shotStrip(saw.map((shot) => ({ src: fileUrl(shot.file), alt: shot.what ?? 'What the reviewer looked at', caption: seenFrom(shot) })))),
    review.problems && problemList({ step: row, review, record, state, actions, onShow: row.status === 'passed' && review.status !== 'running' ? (problem) => openLook(state, actions, { at: placeOf(record, row), problem }) : null }),
    // A review from before the list of problems: its rounds.
    !review.problems && (review.rounds ?? []).length > 0 && h('details', { class: 'ag-station-notes' },
      h('summary', {}, icon('scan-eye', 14), `${review.rounds.length} review round${review.rounds.length === 1 ? '' : 's'}, the newest first: what the reviewer found, with its screenshots, and the fixes`),
      h('div', { class: 'ag-lb-review-rounds' }, [...review.rounds].reverse().map((round) => roundCard(round, review)))));
}

/** What stands between two stations, in the page's words (src/spec/lineJoins.js). */
const JOIN_WORDS = { rollers: 'Rollers', overhead: 'Overhead rail with hooks', carried: 'Shuttle, one at a time', direct: 'Nothing: the next station takes it itself' };

// ---------- the simulation ----------

const simPicture = (record, still) => ({ key: `sim:${still}`, make: () => works({ machines: stationCount(record), still }) });

/** The simulation at work: its phases, and the rounds so far. */
function simAtWork({ record }) {
  const { sim } = record;
  const at = SIM_PHASES.findIndex(([phase]) => phase === sim.phase);
  const name = { sonnet: 'Sonnet', opus: 'Opus', haiku: 'Haiku' };
  return {
    key: 'at:sim', tone: 'sim', bot: 'simulation', title: 'Modelling the line in SimPy',
    sub: sim.runsOn === 'mock' ? `Replaying the saved set ${sim.mock ?? ''} (team-made); every check is real` : `${name[sim.modeller] ?? sim.modeller} models, ${name[sim.fixer] ?? sim.fixer} fixes`,
    text: simOutcome(sim).text, since: sinceOf(sim.startedAt), picture: simPicture(record, false),
    // Checking comes back after a fix: then the fix is done and the check is what is at work.
    strip: SIM_PHASES.map(([phase, ic, title, text], i) => ({
      icon: ic, title, text,
      state: phase === 'fixing' ? (sim.phase === 'fixing' ? 'now' : sim.rounds.length > 1 ? 'done' : 'next') : i < at || (phase === 'validating' && sim.phase === 'fixing') ? 'done' : i === at ? 'now' : 'next',
    })),
    body: { key: `simrounds:${sim.rounds?.length ?? 0}`, make: () => [...(sim.rounds ?? [])].reverse().map((round) => simRoundCard(round)) },
  };
}

/** One round of the loop: who wrote the model, what the validator found, the notes. */
function simRoundCard(round, open = true) {
  const who = round.role === 'simModeller' ? 'The Sim modeller wrote model.py' : `The Sim fixer corrected it (fix round ${round.n})`;
  return h('details', { class: `ag-card ag-lb-step ag-lb-simround is-${round.ok ? 'passed' : 'failed'}`, open },
    h('summary', {},
      h('span', { class: 'ag-wstep-code' }, `Round ${round.n}`),
      h('strong', {}, who),
      h('span', { class: `ag-verdict is-${round.ok ? 'pass' : 'fail'}` }, round.ok ? 'Accepted' : `${round.problems.length} problem${round.problems.length === 1 ? '' : 's'}`),
      round.costUsd > 0 && h('small', {}, money(round.costUsd)),
      icon('chevron-down', 16)),
    round.problems.length > 0 && h('ul', { class: 'ag-findings' }, round.problems.map((p) => h('li', { class: 'is-error' }, icon('circle-alert', 13), h('span', {}, h('code', {}, p.check), ` ${p.where === p.check ? '' : `${p.where}: `}${p.message}`)))),
    round.notes.length > 0 && h('ul', { class: 'ag-lb-simnotes' }, round.notes.map((note) => h('li', {}, note))));
}

/** "Model again": the simulation once more; on a model it is a paid run, asked first. */
function simAgain(record, actions) {
  const sim = record.sim ?? {};
  if (sim.runsOn !== 'mock') {
    const spent = (sim.costUsd ?? 0) + (sim.earlierCostUsd ?? 0);
    const ask = `Model the line again? The Sim modeller writes a new model.py and the Sim fixer corrects it if the Sim validator finds problems (at most 2 rounds), paid.${spent ? ` The simulation so far cost $${spent.toFixed(2)}.` : ''}`;
    if (!window.confirm(ask)) return;
  }
  actions.simAgain();
}


/** The simulation once it is over (or before it): what it came to, one shift's output, SimPy against 3D, the model. */
function simBoard({ record }) {
  const { sim } = record;
  const outcome = simOutcome(sim);
  if (sim.status === 'waiting') return { key: 'sim:waiting', tone: 'sim', title: 'The line\'s SimPy model', sub: 'The simulation crew: Sim modeller, Sim validator, Sim fixer', text: outcome.text, picture: simPicture(record, true), strip: stripOf(SIM_PHASES.map(([, ...one]) => one)) };
  const ok = sim.status === 'accepted';
  const runs = sim.validation?.runs ?? {};
  const nominal = runs.nominal;
  const shift = outcome.shift;
  const target = shift?.target;
  const code = (id) => sim.params?.stations?.find((st) => st.id === id)?.code ?? id ?? 'none';
  const secs = (value) => `${Math.round(value * 10) / 10} s`;
  const facts = [
    shift && ['chart-column', `${shift.out.toLocaleString()} good units a shift`, `${shift.hours} h, seed 7, ${shift.rejected} rejected${target ? `: ${shift.out >= target ? 'meets' : 'below'} the target of ${target.toLocaleString()} (assumed)` : ''}`],
    nominal && ['git-compare-arrows', `Nominal run: ${secs(nominal.makespan)}`, `${nominal.exited} out${sim.twin?.recorded ? `; the 3D line took ${secs(sim.twin.makespan)}` : ''}`],
    runs['seed A'] && ['activity', `With variation: ${secs(runs['seed A'].makespan)}`, `${runs['seed A'].exited} out, ${runs['seed A'].rejected} rejected; bottleneck ${code(runs['seed A'].bottleneck)}`],
    sim.params && ['timer', 'Ideal cycles', sim.params.stations.map((st) => `${st.code} ${st.idealCycle} s`).join(', ')],
  ].filter(Boolean);
  const mock = sim.runsOn === 'mock';
  const rounds = outcome.rounds ? `${outcome.rounds} round${outcome.rounds === 1 ? '' : 's'}${sim.costUsd > 0 ? `, ${money(sim.costUsd)}` : ''}` : null;
  return {
    key: `sim:${sim.status}:${sim.finishedAt}`, tone: ok ? 'sim' : 'wrong', title: ok ? 'The line has a SimPy model that matches it' : sim.status === 'needsAttention' ? 'The SimPy model needs attention' : 'The line wasn\'t modelled',
    sub: `${[outcome.text, rounds].filter(Boolean).join('. ')}.${mock ? ` The saved run "${sim.mock}" gives the model, no Claude; the Sim validator, the runs and the comparison with the 3D line are real.` : ''}`,
    actions: [ok && h('a', { class: 'ag-btn is-primary', href: '#/simulation' }, icon('chart-network', 16), 'Open the simulation')],
    picture: simPicture(record, true), strip: stripOf(facts),
    body: { key: `simbody:${sim.finishedAt}`, make: () => [
    sim.status === 'needsAttention' && outcome.problems.length > 0 && h('ul', { class: 'ag-findings' }, outcome.problems.map((p) => h('li', { class: 'is-error' }, icon('circle-alert', 13), `${p.check} · ${p.where}: ${p.message}`))),
    h('div', { class: 'ag-lb-simmore' },
      outcome.conformance && h('details', { class: 'ag-station-notes' },
        h('summary', {}, icon('git-compare-arrows', 14), `SimPy against the 3D line: ${outcome.conformance.filter((row) => row.ok).length} of ${outcome.conformance.length} within 2 % or 0.6 s`),
        h('table', { class: 'ag-diff' },
          h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', {}, 'Measure'), h('th', {}, 'SimPy'), h('th', {}, '3D'))),
          h('tbody', {}, outcome.conformance.map((row) => h('tr', { class: row.ok ? '' : 'is-fail' }, h('td', {}, h('span', { class: `ag-verdict is-${row.ok ? 'pass' : 'fail'}` }, row.ok ? 'ok' : 'off')), h('td', {}, row.measure), h('td', {}, String(row.simpy)), h('td', {}, String(row.twin))))))),
      outcome.warnings.length > 0 && h('details', { class: 'ag-station-notes' },
        h('summary', {}, icon('info', 14), `${outcome.warnings.length} warning${outcome.warnings.length === 1 ? '' : 's'} from the Sim validator`),
        h('ul', { class: 'ag-findings' }, outcome.warnings.map((p) => h('li', {}, icon('info', 13), `${p.check} · ${p.where}: ${p.message}`)))),
      (sim.rounds ?? []).length > 0 && h('details', { class: 'ag-station-notes' },
        h('summary', {}, icon('list-checks', 14), `The ${sim.rounds.length} round${sim.rounds.length === 1 ? '' : 's'}: what the validator found and what the crew noted`),
        h('div', { class: 'ag-lb-review-rounds' }, sim.rounds.map((round) => simRoundCard(round, false)))),
      sim.model && h('details', { class: 'ag-station-notes' },
        h('summary', {}, icon('code-xml', 14), ok ? 'model.py, the accepted model' : 'model.py, the last one tried: not accepted'),
        h('pre', { class: 'ag-json ag-notes-text' }, sim.model)),
      (sim.folder || sim.saved) && h('p', { class: 'ag-muted ag-lb-run' }, icon('folder', 12), h('code', {}, sim.saved ?? sim.folder), sim.saved ? ' (npm run sim finds it here)' : mock ? ' (a saved run writes nothing beside the line)' : ''))] },
  };
}

/** "Try again" on a failed step; a paid try (a Builder run) is asked about first. */
function retryButton(record, row, state, actions) {
  const free = !lineRetryPlan(record, row.key).paid.length;
  const onclick = () => {
    const question = lineRetryQuestion(record, row.key);
    if (question && !window.confirm(question)) return;
    actions.stepRetry(row.key);
  };
  return h('button', {
    type: 'button', class: 'ag-btn is-small ag-lb-retry', disabled: state.busy,
    title: free ? 'Write the line again and run the whole line once more on this computer. Free: the product and the stations stay as they are.' : 'Build this step again in the sandbox (a new Builder run, paid), then check the line again',
    onclick,
  }, icon('refresh-ccw', 14), row.key === 'line' ? 'Check the line again' : `Try ${row.code === 'Product' ? 'the product' : row.code} again`);
}

/**
 * On a built step whose review isn't finished: another try at what is open on its list (with your
 * words), or a review again when there is no list. Paid, asked first.
 */
function reviewAgainButton(record, row, state, actions) {
  const what = row.key === 'line' ? 'the line' : row.code;
  const open = row.review?.counts?.open ?? 0;
  const reviewed = row.review?.status !== 'skipped';
  const onclick = () => {
    const spent = (row.review?.costUsd ?? 0) + (row.review?.earlierCostUsd ?? 0);
    const ask = `${open ? `Fix the ${open} open problem${open === 1 ? '' : 's'} of ${what}? The fixer works on ${open === 1 ? 'it' : 'them'} in the sandbox, with your words, and each fix is measured again.` : `Review ${what}${reviewed ? ' again' : ''}? Pictures and measurements, the visual reviewer, then the fixer for what is confirmed.`} It goes on while problems get fewer, 15 minutes at most, paid.${spent ? ` Its review so far cost $${spent.toFixed(2)}.` : ''}`
      + (row.key === 'line' ? '' : ' If something changes, the line is checked again (free).');
    if (!window.confirm(ask)) return;
    actions.stepRetry(row.key, { review: true });
  };
  return h('button', { type: 'button', class: 'ag-btn is-small ag-lb-retry', disabled: state.busy, onclick }, icon(open ? 'wrench' : 'scan-eye', 14), open ? `Fix what is open in ${what}` : `Review ${what}${reviewed ? ' again' : ''}`);
}

/** "Build again" on a live line builds everything again, a new paid run: asked first. */
function rebuild(record, actions) {
  if (record.runsOn !== 'mock') {
    const spent = record.costUsd ? ` (this build cost $${record.costUsd.toFixed(2)})` : '';
    const ask = `Build the product and all ${record.steps.length - 2} stations again from the start? It is a new paid run of about the same time and cost${spent}.`
      + (record.steps.some((step) => lineRetryable(record, step.key)) ? '\n\nTo build only a failed step again, choose it above and use "Try again".' : '');
    if (!window.confirm(ask)) return;
  }
  actions.buildStart();
}

