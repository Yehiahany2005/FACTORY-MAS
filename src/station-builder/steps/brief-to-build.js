// Steps 2 to 4 of the wizard, on one station build of the agent server (agent/builds/<id>/).
// Brief: describe the station and answer the Clarifier's questions (each with a one-click default).
// Documents: the Spec writer's spec as cards, changed through chat as a before / after, approved
// there. Build: the Builder in its sandbox, the automatic checks, then the visual review loop.
// Simulation (a line whose SimPy model was accepted): KPIs over many shifts, what-ifs, the Analyst.
// The page moves to the next step by itself when one is done. Long steps run on the server; the
// page follows them through its events (and asks again every few seconds while one runs).
import { api, ApiUnavailable, follow } from '../common/api.js';
import { tell } from '../common/ask.js';
import { h, icon, notice, prose, toast } from '../common/dom.js';
import { renderSpec } from './documents/spec-cards.js';
import { writingView } from './documents/spec-writing.js';
import { renderLineDocs } from './documents/line-docs.js';
import { thread } from '../common/thread.js';
import { buildLaunch, renderRun } from './build/run-view.js';
import { renderLineBuild } from './build/line-build-view.js';
import { closeLineEdits } from './line-edits/line-room.js';
import { closeLook } from './look/look-room.js';
import { draftWhatIf } from './simulation/lab.js';
import { optimizerShape } from './simulation/optimizer-model.js';
import { goTo as goToPlace } from './simulation/places.js';
import { renderSim } from './simulation/sim-view.js';
import { closeLineStage } from './simulation/line-stage.js';
import { closeTheatre } from './simulation/theatre-room.js';
import { readingView, thinkingCard } from '../common/reading.js';
import { botHead } from '../common/bots.js';
import { briefBoard } from './brief/brief-board.js';
import { autopilotHeld, autopilotNext, autopilotOn, setAutopilotHeld } from '../common/autopilot.js';
import { answersMessage, clarifierThread, lastTurn, preparingNote, questionLimit, questionsOf, reachOf, replyIntro } from '../common/model.js';

const BUILD_KEY = 'twingen.agent.build';
const CONFIRM = 'Yes, that is right. Go ahead.';

const EXAMPLES = [
  'A six-axis arm places a ball bearing on an upright shaft and a hydraulic press pushes it 40 mm down, one shaft every 20 seconds.',
  'A carton labelling station: cartons come in on a belt, a label is applied on the side and checked by a camera, one every 12 seconds.',
  'A gantry picks screws from a feeder and screws a printer frame together on a pallet.',
];

let leave = () => {};
/** Stops following the build when the page moves to another step. */
export function leaveNew() {
  leave();
  leave = () => {};
}

export async function renderNew(root, { refreshSpend, step = 'brief', setReach = () => {}, goTo = () => {}, setTwin = () => {} }) {
  const state = { build: null, crew: null, health: null, answers: {}, sending: false, changing: false, autoWrite: null, autoDone: new Set(), autoStatus: null };
  let alive = true;
  let stopEvents = () => {};
  let poll = 0;
  // The footer's Stop and Resume (controls.js) hold or free autopilot: show it at once.
  const onControl = () => paint();
  window.addEventListener('twingen:control', onControl);
  leave = () => {
    alive = false;
    window.removeEventListener('twingen:control', onControl);
    document.body.classList.remove('ag-is-working');
    stopEvents();
    clearTimeout(poll);
    closeLook();
    closeLineEdits();
    closeTheatre();
    closeLineStage();
  };

  const saved = localStorage.getItem(BUILD_KEY);
  root.append(h('div', { class: 'ag-skel ag-skel-title' }));
  try {
    const [build, crew] = await Promise.all([
      saved ? api(`/builds/${encodeURIComponent(saved)}`).catch((error) => {
        if (error instanceof ApiUnavailable) throw error;
        localStorage.removeItem(BUILD_KEY);
        return null;
      }) : null,
      api('/crew'),
    ]);
    state.build = build;
    state.crew = crew;
  } catch (error) {
    return root.replaceChildren(unavailable(error));
  }
  if (!alive) return;

  // ---- talking to the server ----

  function watch() {
    stopEvents();
    if (!state.build) return;
    stopEvents = follow(state.build.id, {
      onBuild: (next) => { if (next) take(next); },
      onEvent: (message) => {
        // A version's builder is part of the versions (Line Edits).
        const record = message.stage === 'versionBuild' ? state.build?.versions?.run : state.build?.[message.stage];
        if (!record) return;
        record.events = [...(record.events ?? []), message.event].slice(-240);
        state.live?.();
      },
      onProgress: (message) => { state.progress = message.text; state.live?.(); },
    });
  }

  /** What changes the screen (anything else, such as a new builder event, updates in place). */
  const shape = (b) => JSON.stringify(b && [b.stage, b.busy?.label, Boolean(b.busy?.preparing), b.error, b.title, b.clarifier.log.length, b.clarifier.done,
    b.spec?.current?.meta?.revision, b.spec?.current?.meta?.status, Boolean(b.spec?.proposal), b.spec?.thread?.length, b.spec?.history?.length,
    b.build?.status, b.build?.waits?.at, b.build?.station, b.review?.status, b.review?.rounds?.length, b.review?.rounds?.map((r) => Boolean(r.fix)).join(),
    simShape(b.simulation), versionShape(b.versions), b.lineEdits && [b.lineEdits.log.length, b.lineEdits.turn?.at, b.lineEdits.turn?.status]]);
  const versionShape = (v) => v && [v.default, v.list.length, v.history.length, v.run?.status, v.run?.station, v.draft && [v.draft.n, v.draft.revision, v.draft.status, v.draft.steps.length, v.draft.thread.length, Boolean(v.draft.proposal), v.draft.waiting.length, v.draft.error, v.draft.test?.status, v.draft.test?.phase, v.draft.test?.checks.length]];
  /** The Simulation step's part of shape(): its record changes only when something finished or started. */
  const simShape = (s) => s && [s.ready, s.rev, s.trials?.length, s.overview?.status, s.overview?.at, (s.whatIfs ?? []).map((w) => `${w.id}:${w.status}`).join(), s.analyst?.status, s.analyst?.thread?.length, s.analyst?.runsOn, JSON.stringify(s.settings), (s.saved ?? []).map((x) => x.id).join(), optimizerShape(s.optimizer)];

  function take(next) {
    if (!alive) return;
    // An answer can come after the event that followed it: what is newer stays.
    if (state.build?.id === next.id && next.updatedAt < state.build.updatedAt) return;
    const before = shape(state.build);
    const wasError = state.build?.error;
    state.build = next;
    if (next.error && next.error !== wasError) toast(next.error, 'error');
    if (shape(next) !== before) {
      if (!next.busy) refreshSpend();
      paint();
    } else state.live?.();
    schedulePoll();
  }

  // A safety net under the events: while something runs, ask for the build every few seconds.
  function schedulePoll() {
    clearTimeout(poll);
    const b = state.build;
    if (!alive || !b || !(b.busy || b.build?.status === 'running' || b.review?.status === 'running')) return;
    poll = setTimeout(async () => {
      try { take(await api(`/builds/${b.id}`)); } catch { schedulePoll(); }
    }, 4000);
  }

  async function post(action, body = {}) {
    if (!state.build) return null;
    state.sending = true;
    paint();
    try {
      take(await api(`/builds/${state.build.id}/${action}`, { method: 'POST', body }));
      return true;
    } catch (error) {
      if (error instanceof ApiUnavailable) root.replaceChildren(unavailable(error));
      // The server doesn't know this action, or can't hide the line's own upgrade: it was started before that was written.
      else if ((error.status === 404 && error.message === 'Not found.') || (action === 'sim/remove' && !state.build.simulation?.hidden)) tell({ title: 'Restart the agent server first', text: 'It was started before this feature was added, so nothing was changed. Run this command in a terminal in the project folder, then refresh the page.', code: 'npm run agent:restart' });
      // Why a change can't be built is worth more than a moment.
      else if (action === 'version/edit') tell({ title: 'This can\'t be built yet', text: error.message, mark: 'info' });
      else toast(error.message, 'error');
      return null;
    } finally {
      state.sending = false;
      if (alive) paint();
    }
  }

  const actions = {
    start: async (message) => {
      state.pending = message;
      state.sending = true;
      paint();
      try {
        state.build = await api('/builds', { method: 'POST', body: { title: 'New station' } });
        localStorage.setItem(BUILD_KEY, state.build.id);
        watch();
        await post('clarifier/send', { text: message });
      } catch (error) {
        if (error instanceof ApiUnavailable) return root.replaceChildren(unavailable(error));
        toast(error.message, 'error');
      } finally {
        state.pending = null;
        state.sending = false;
        if (alive) paint();
      }
      return null;
    },
    say: (text) => { state.answers = {}; return post('clarifier/send', { text }); },
    confirm: () => post('clarifier/send', { text: CONFIRM }),
    /** One card's answer, kept until every open question has one; then they go as one message. */
    answer: (id, value) => {
      state.answers = { ...state.answers, [id]: value };
      const open = questionsOf(state.build.clarifier).filter((q) => !q.answered);
      if (open.every((q) => state.answers[q.id])) return actions.sendAnswers(open);
      return paint();
    },
    unanswer: (id) => {
      const { [id]: _, ...rest } = state.answers;
      state.answers = rest;
      paint();
    },
    sendAnswers: (questions) => {
      const text = answersMessage(questions, state.answers);
      if (!text) return toast('Answer a question first, or take its default', 'error');
      return actions.say(text);
    },
    takeDefaults: (open) => {
      state.answers = { ...Object.fromEntries(open.map((q) => [q.id, { byDefault: true }])), ...state.answers };
      return actions.sendAnswers(open);
    },
    specWrite: () => post('spec/write'),
    specChange: (request) => post('spec/change', { request }),
    specAccept: () => post('spec/accept'),
    specReject: () => post('spec/reject'),
    specRevert: (revision) => post('spec/revert', { revision }),
    specApprove: () => post('spec/approve'),
    /** `stops`: wait for you after the product, and before the line when something is still open. */
    buildStart: ({ stops = true } = {}) => post('build/start', { stops }),
    buildGoOn: ({ stops } = {}) => post('build/go-on', stops === undefined ? {} : { stops }),
    /** What you say about a station's problems: { step, do: words | reopen | fine | add, id, text, where, time }. */
    problemSay: (body) => post('build/problem', body),
    /** Ends the review that is running; the station is used as it is, its checks by code still count. */
    reviewSkip: (step) => post('build/skip-review', { step }),
    buildStop: () => post('build/stop'),
    /** The version of the line in use from now on; a saved run's next runs play with it too. */
    useVersion: async (n) => {
      const run = state.build?.build?.mock;
      if (!run) return post('version/default', { n, reason: 'Chosen in Your changes' });
      state.sending = true;
      paint();
      try {
        await api(`/saved-runs/${encodeURIComponent(run)}/version`, { method: 'POST', body: { n } });
        take(await api(`/builds/${state.build.id}`));
        return true;
      } catch (error) {
        toast(error.message, 'error');
        return null;
      } finally {
        state.sending = false;
        if (alive) paint();
      }
    },
    stepRetry: (step, { review = false } = {}) => post('build/retry', { step, review }),
    simAgain: () => post('build/sim-again'),
    simExperiment: () => post('sim/experiment'),
    simWhatIf: (body) => post('sim/what-if', body),
    simSettings: (body) => post('sim/settings', body),
    simAsk: (text) => { state.simAsk = ''; return post('sim/analyst/message', { text }); },
    simRun: () => post('sim/analyst/run'),
    simRestart: () => post('sim/analyst/restart'),
    simTrial: (body) => post('sim/trial', body),
    /** An upgrade's price, effect, power, equipment and source, or the payback limit. */
    simUpgrade: (body) => post('sim/upgrade', body),
    /** The Optimizer: a search with its settings, its stop, the four-way comparison. */
    simOptimize: (body) => post('sim/optimize', body),
    simOptimizeStop: () => post('sim/optimize/stop'),
    simOptimizePick: (body) => post('sim/optimize/pick', body),
    simOptimizeUpgrade: (body) => post('sim/optimize/upgrade', body),
    /** A result run again on what it ran on; the line in use compared at every stage. */
    simRecheck: (result) => post('sim/recheck', { result }),
    simSave: (body) => post('sim/save', body),
    simForget: (id) => post('sim/forget', { id }),
    simRemove: (id) => post('sim/remove', { id }),
    /** The line the twin shows: the Part editor's saved version of the built line, or null for the built one. */
    simTwinLine: (line) => post('sim/twin-line', { line }),
    /** "Try a what-if here" from the theatre's station panel: the form, on that station. */
    simTryStation: (index) => {
      const options = state.build?.simulation?.whatIfOptions ?? [];
      const station = options.find((o) => o.index === index) ?? options[0];
      if (!station) return;
      Object.assign(draftWhatIf(state), { target: station.target, problem: null });
      // Improve, on changing this station yourself (simulation/lab.js).
      Object.assign(state, { simStation: state.build.simulation.stations[station.index]?.id ?? null, simWay: 'change' });
      goToPlace('improve', { at: 'im-fields', focus: '#im-fields input' });
    },
    versionEdit: (body) => post('version/edit', body),
    versionRequest: (text) => post('version/request', { text }),
    versionDecide: (yes) => post(yes ? 'version/accept' : 'version/reject'),
    versionUndo: () => post('version/undo'),
    versionBuild: () => post('version/build'),
    versionStop: () => post('version/stop'),
    versionTest: () => post('version/test'),
    versionKeep: (reason) => post('version/keep', { reason }),
    versionDiscard: () => post('version/discard'),
    versionDefault: (body) => post('version/default', body),
    versionRemove: (n) => post('version/remove', { n }),
    versionBringBack: (n) => post('version/bring-back', { n }),
    /** Line Edits: a request, the answer to its plan and to its documents, and the version it made. */
    lineAsk: (body) => post('line/ask', body),
    lineYes: (body = {}) => post('line/yes', body),
    lineNo: () => post('line/no'),
    lineApprove: (accept) => post('line/approve', { accept }),
    lineCorrect: (text) => post('line/correct', { text }),
    lineAgain: (body = {}) => post('line/again', body),
    lineKeep: () => post('line/keep'),
    /** The looks kept in the Editor Agent, as a version of the line. */
    looksSave: async () => {
      state.sending = true;
      paint();
      try {
        await api(`/builds/${state.build.id}/look/save`, { method: 'POST', body: {} });
        take(await api(`/builds/${state.build.id}`));
        return true;
      } catch (error) {
        toast(error.message, 'error');
        return null;
      } finally {
        state.sending = false;
        if (alive) paint();
      }
    },
    lineDiscard: () => post('line/discard'),
    lineStop: () => post('line/stop'),
    reviewStart: () => post('review/start'),
    reviewStop: () => post('review/stop'),
    repaint: () => paint(),
    reset: () => {
      localStorage.removeItem(BUILD_KEY);
      stopEvents();
      Object.assign(state, { build: null, answers: {}, changing: false, autoWrite: null });
      reached = 2;
      setReach(2);
      setTwin(null);
      if (step !== 'brief') return goTo('brief');
      return paint();
    },
  };

  const STEP_OF = { 2: 'brief', 3: 'documents', 4: 'build', 5: 'simulation' };
  let reached = reachOf(state.build);
  setReach(reached);

  function paint() {
    if (!alive) return;
    const b = state.build;
    const y = window.scrollY;
    state.busy = Boolean(state.sending || b?.busy);
    // The top bar's emblem and its chip show that a crew is at work.
    document.body.classList.toggle('ag-is-working', Boolean(state.busy || b?.build?.status === 'running' || b?.review?.status === 'running'));
    // When the agent started on what you sent, for the clock in the working views.
    const started = Date.parse(b?.busy?.startedAt ?? '');
    if (state.busy) state.busySince = Number.isFinite(started) ? started : state.busySince ?? Date.now();
    else state.busySince = null;
    state.live = null;
    // A step just finished: open the next one and go there.
    const now = reachOf(b);
    // The notch carries the digital twin's name once the line's model is accepted.
    setTwin(now >= 5 ? b?.title || 'Production line' : null);
    if (now !== reached) {
      // The digital twin opens without taking you there: the Build step shows the model first, and
      // the Build pill flies into the notch (main.js).
      const moved = now > reached && now < 5 && STEP_OF[reached] === step;
      reached = now;
      setReach(now);
      if (moved) return goTo(STEP_OF[now]);
    }
    // The brief is confirmed: the Spec writer starts by itself (once; after a failure you retry).
    if (b?.clarifier.done && !b.spec && !b.busy && !b.error && state.autoWrite !== b.id && !state.sending) {
      state.autoWrite = b.id;
      queueMicrotask(() => actions.specWrite());
    }
    runAutopilot(b);
    let view;
    if (step === 'brief') {
      view = !b || !b.clarifier.log.length
        ? (state.busy && (state.pending || b) ? readingView(state.pending ?? b?.clarifier?.log?.[0]?.user ?? '', { since: state.busySince, who: clarifierWho(b, state.crew), ...preparingNote(b) }) : composerView(state, actions))
        : b.clarifier.done ? briefDoneView(state, actions) : clarifyView(state, actions);
    } else if (step === 'documents') {
      if (!b?.clarifier.done) view = stepEmpty('scroll-text', 'No documents yet', 'The Spec writer writes them once the brief is confirmed.', 'brief', 'Back to the brief');
      else if (!b.spec?.current) {
        view = b.error && !b.busy
          ? notice({ iconName: 'circle-alert', title: 'The Spec writer stopped', body: b.error, action: h('button', { type: 'button', class: 'ag-btn is-primary is-small ag-notice-action', disabled: state.busy, onclick: () => actions.specWrite() }, icon('refresh-ccw', 14), 'Try again') })
          : writingView(state, actions);
      } else view = b.spec.kind === 'line' ? renderLineDocs(state, actions) : renderSpec(state, actions);
    } else if (step === 'simulation') {
      view = renderSim(state, actions);
    } else if (b?.spec?.kind === 'line' && b.spec.current?.meta?.status === 'approved') {
      // A line: the product, each station, then the line the program joins (step 1.4).
      view = renderLineBuild(state, actions);
      if (!state.health) api('/health').then((r) => { state.health = r; paint(); }).catch(() => { state.health = {}; });
    } else if (b?.spec?.current?.meta?.status === 'approved') {
      view = b.build ? renderRun(state, actions) : buildLaunch(state, actions);
      if (!state.health) api('/health').then((r) => { state.health = r; paint(); }).catch(() => { state.health = {}; });
    } else {
      view = stepEmpty('hammer', 'Nothing to build yet', 'Approve the documents first: nothing is built before you do.', 'documents', 'Go to the documents');
    }
    const active = document.activeElement;
    const keep = active && root.contains(active) && active.matches('textarea, input') ? { name: active.getAttribute('aria-label'), at: active.selectionStart } : null;
    root.replaceChildren(...(autopilotOn() && state.autoStatus?.pause ? [autopilotPause(state.autoStatus, actions)] : []), view);
    // Typing goes on where it was after a repaint.
    const again = keep && [...root.querySelectorAll('textarea, input')].find((el) => el.getAttribute('aria-label') === keep.name);
    if (again) {
      again.focus({ preventScroll: true });
      if (keep.at != null) again.setSelectionRange?.(keep.at, keep.at);
    } else view.querySelector('[data-autofocus]')?.focus({ preventScroll: true });
    // The page is short for a moment while it is painted: it goes back to where you were reading.
    if (step === 'simulation' && window.scrollY !== y) window.scrollTo({ top: y, behavior: 'instant' });
  }

  /** Autopilot (autopilot.js): take the next step once, through the same actions as the buttons. */
  function runAutopilot(b) {
    state.autoStatus = null;
    if (!autopilotOn() || !b || state.sending) return;
    if (autopilotHeld()) {
      state.autoStatus = { pause: 'You stopped the crew. Nothing new starts until you resume.', held: true };
      return;
    }
    if (b.error && !b.busy) {
      state.autoStatus = { pause: b.error, retry: true };
      return;
    }
    const next = autopilotNext(b);
    if (!next) return;
    if (next.pause) {
      state.autoStatus = { pause: next.pause };
      return;
    }
    if (state.autoDone.has(next.key)) return;
    state.autoDone.add(next.key);
    queueMicrotask(() => actions[next.action](next.arg));
  }
  actions.autoResume = () => {
    setAutopilotHeld(false);
    state.autoDone.clear();
    window.dispatchEvent(new Event('twingen:control'));
  };
  actions.autoRetry = () => {
    state.autoDone.clear();
    paint();
  };

  watch();
  schedulePoll();
  paint();
}

function autopilotPause(s, actions) {
  return h('div', { class: 'ag-autobar is-paused', role: 'status' },
    h('span', { class: 'ag-autobar-mark' }, icon(s.held ? 'pause' : 'circle-alert', 15)),
    h('p', {}, h('strong', {}, s.held ? 'Autopilot is paused. ' : 'Autopilot is waiting for you. '), s.pause),
    h('div', { class: 'ag-autobar-actions' },
      s?.held && h('button', { type: 'button', class: 'ag-btn is-small', onclick: actions.autoResume }, icon('play', 14), 'Resume'),
      s?.pause && s.retry && h('button', { type: 'button', class: 'ag-btn is-small', onclick: actions.autoRetry }, icon('rotate-ccw', 14), 'Try again'),
      s?.pause && /saved run/.test(s.pause) && h('a', { class: 'ag-btn is-small', href: '#/crew' }, 'Meet the crew')));
}

/** Who reads the description: the build's Clarifier once it exists, else the crew's choice. */
function clarifierWho(b, crew) {
  const choice = b?.clarifier?.runsOn ? b.clarifier : crew?.crew?.roles?.clarifier;
  if (!choice) return null;
  const sets = crew?.mockSets?.clarifier ?? [];
  const set = sets.find((x) => x.id === choice.mock) ?? sets[0];
  return {
    runsOn: choice.runsOn,
    modelName: crew?.prices?.models?.[choice.model]?.name ?? (choice.model ? choice.model[0].toUpperCase() + choice.model.slice(1) : null),
    mockName: set?.name?.split(/[,(:]/)[0].trim(),
  };
}

/** A step whose work is not there yet: say why, and link to the step that makes it. */
function stepEmpty(iconName, title, body, to, label) {
  return notice({ iconName, title, body, action: h('a', { class: 'ag-btn is-primary is-small ag-notice-action', href: `#/${to}` }, label, icon('arrow-right', 14)) });
}

function unavailable(error) {
  return notice({ iconName: 'cloud', title: 'The Station Builder needs the agent server', body: error.message });
}

/** The Clarifier's saved opening description when it is on Mock ({ text, name }), else null. */
function mockOpening(crew) {
  const choice = crew?.crew?.roles?.clarifier;
  if (choice?.runsOn !== 'mock') return null;
  const set = (crew.mockSets?.clarifier ?? []).find((s) => s.id === choice.mock) ?? crew.mockSets?.clarifier?.[0];
  return set?.opening ? { text: set.opening, name: set.name } : null;
}

/** Mock replays a saved conversation: say so where you write. */
function mockNote(crew, role, what) {
  const choice = crew?.crew?.roles?.[role];
  if (choice?.runsOn !== 'mock') return null;
  const set = (crew.mockSets[role] ?? []).find((s) => s.id === choice.mock) ?? crew.mockSets[role]?.[0];
  return h('div', { class: 'ag-banner' }, icon('triangle-alert', 16),
    h('p', {}, h('strong', {}, `The ${what} is on Saved Runs.`), ` It replays the saved run “${set?.name ?? 'saved run'}” whatever you write, for free. `, h('a', { class: 'ag-link', href: '#/crew' }, 'Choose what it runs on')));
}

/** The brief, once you confirmed it: its parts, one at a time. */
function briefDoneView(state, actions) {
  const c = state.build.clarifier;
  return h('section', { class: 'ag-brief-done' },
    h('header', { class: 'ag-clarify-head' },
      h('div', {},
        h('h1', {}, c.brief?.station ?? 'The brief'),
        h('p', { class: 'ag-lede' }, 'You confirmed this brief. The Spec writer turns it into the documents.')),
      h('div', { class: 'ag-head-actions' },
        h('button', { type: 'button', class: 'ag-btn is-ghost is-small', onclick: actions.reset }, icon('rotate-ccw', 14), 'Start over'),
        h('a', { class: 'ag-btn is-primary', href: '#/documents' }, 'See the documents', icon('arrow-right', 16)))),
    briefBoard(c, state));
}

/** Empty state: describe the station. */
function composerView(state, actions) {
  const input = h('textarea', { class: 'ag-compose-input', rows: 4, maxlength: 8000, placeholder: 'For example: a six-axis arm places a bearing on a shaft and a press pushes it down, one every 20 seconds…', 'aria-label': 'Describe the station', 'data-autofocus': true,
    onkeydown: (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) send(); } });
  // On Mock the Clarifier replays a saved conversation: its own opening description is filled in,
  // so the brief, the documents and the build all match that saved run.
  const opening = mockOpening(state.crew);
  if (opening) input.value = opening.text;
  const send = () => {
    const text = input.value.trim();
    if (!text) return input.focus();
    return actions.start(text);
  };
  return h('section', { class: 'ag-start' },
    h('div', { class: 'ag-start-copy' },
      h('h1', {}, 'Describe the station', h('br'), 'you need.'),
      h('p', { class: 'ag-lede' }, 'The Spec extraction crew asks only what matters, shows what it assumed, and writes a spec you approve.'),
      mockNote(state.crew, 'clarifier', 'Clarifier'),
      h('div', { class: `ag-compose${state.busy ? ' is-busy' : ''}` },
        input,
        h('div', { class: 'ag-compose-bar' },
          h('span', { class: 'ag-compose-hint' }, h('kbd', {}, '⌘'), h('kbd', {}, 'Enter'), 'to send'),
          h('button', { type: 'button', class: 'ag-btn is-primary', disabled: state.busy, onclick: send }, state.busy ? 'Reading…' : 'Start', icon('arrow-right', 16)))),
      opening
        ? h('p', { class: 'ag-compose-mock' }, icon('flask-conical', 13), `Filled in from the saved run “${opening.name}”: send it as it is, and every step replays that run.`)
        : h('div', { class: 'ag-examples' },
          h('span', {}, 'Try'),
          EXAMPLES.map((ex) => h('button', { type: 'button', class: 'ag-example', onclick: () => { input.value = ex; input.focus(); } }, ex)))),
    h('aside', { class: 'ag-start-crew', 'aria-label': 'Who works on this' },
      h('h2', {}, 'Spec extraction crew'),
      crewCard('message-circle-question-mark', 'Clarifier', 'Goes through the line and each of its stations with you. Asks at most 10 questions (3 more per extra station), each with a default, and marks what it assumed.'),
      crewCard('scroll-text', 'Spec writer', 'Writes the station spec from the brief, lists every guess, and shows each change you ask for as a before and after.'),
      autopilotOn()
        ? h('div', { class: 'ag-start-gate is-auto' }, h('span', { class: 'ag-gate-mark' }, icon('zap', 14)), h('p', {}, h('strong', {}, 'Autopilot is on.'), ' The crew takes its suggested answers, approves the spec once its checks pass, then builds and reviews the station.'))
        : h('div', { class: 'ag-start-gate' }, h('span', { class: 'ag-gate-mark' }, icon('lock', 14)), h('p', {}, h('strong', {}, 'Nothing is built before you approve.'), ' The Builder then works from the approved spec, in its sandbox.')),
      h('a', { class: 'ag-link', href: '#/crew' }, 'Choose what they run on', icon('arrow-right', 14))));
}

const crewCard = (iconName, name, text) => h('div', { class: 'ag-mini-member' }, h('span', { class: 'ag-role-icon' }, icon(iconName, 18)), h('div', {}, h('strong', {}, name), h('p', {}, text)));

/**
 * Clarify: the Clarifier's few words and its questions as cards, those about the whole line apart from
 * those about its stations. Once it has what it needs: the brief to confirm, one part at a time.
 */
function clarifyView(state, actions) {
  const c = state.build.clarifier;
  const last = lastTurn(c);
  const summary = last?.kind === 'summary';
  const isLine = (c.brief?.stations?.length ?? 0) > 1;
  const waiting = preparingNote(state.build);
  const thinking = state.busy && thinkingCard({ since: state.busySince, title: waiting?.title ?? (summary ? 'The Clarifier is reading your change' : 'The Clarifier is reading your answers'), lines: waiting?.lines });
  const asked = `${c.questionsAsked ?? 0} of at most ${c.questionLimit ?? questionLimit(c.brief)} questions asked so far.`;
  const confirm = () => h('button', { type: 'button', class: 'ag-btn is-primary', disabled: state.busy, onclick: actions.confirm }, icon('check', 16), 'Confirm the brief');
  return h('section', { class: `ag-clarify bq${state.busy ? ' is-busy' : ''}` },
    h('header', { class: 'ag-clarify-head' },
      h('div', {},
        h('h1', {}, summary ? `Is this the ${isLine ? 'line' : 'station'}?` : 'A few questions'),
        h('p', { class: 'ag-lede' }, summary ? 'Confirm the brief, or say what to change. Nothing is built before you approve the documents.' : `Every question has a suggested answer you can take in one click. ${asked}`)),
      h('div', { class: 'ag-head-actions' },
        h('button', { type: 'button', class: 'ag-btn is-ghost is-small', onclick: actions.reset }, icon('rotate-ccw', 14), 'Start over'),
        summary && confirm())),
    mockNote(state.crew, 'clarifier', 'Clarifier'),
    thinking,
    summary ? briefBoard(c, state) : questionsView(state, actions, { isLine, said: !thinking && replyIntro(last?.reply) }),
    h('footer', { class: 'bq-end' },
      state.showThread
        ? thread(clarifierThread(c), state, { placeholder: summary ? 'Say what to change…' : 'Ask about the station, or add something…', onSend: actions.say, suggestion: c.suggestion })
        : threadComposer(state, summary ? 'Something not right? Say what to change…' : 'Add something, or ask a question…', actions.say),
      h('button', { type: 'button', class: 'bq-talk', 'aria-expanded': String(Boolean(state.showThread)), onclick: () => { state.showThread = !state.showThread; actions.repaint(); } },
        icon('message-circle-question-mark', 15), state.showThread ? 'Hide the conversation' : 'The whole conversation')));
}

/** What the Clarifier said, and its questions as cards. */
function questionsView(state, actions, { isLine, said }) {
  const c = state.build.clarifier;
  const questions = questionsOf(c);
  const open = questions.filter((q) => !q.answered);
  const ready = open.filter((q) => state.answers[q.id]);
  // The cards animate in when a new turn brings them, not on every repaint.
  const turnKey = `${state.build.id}:${c.log.length}`;
  const fresh = state.lastTurn !== turnKey;
  state.lastTurn = turnKey;
  // A long message shows its opening; the rest opens in place.
  const [opening, ...rest] = said ? said.before : [];
  const more = h('div', { hidden: !state.saidOpen }, rest.length > 0 && prose(rest.join('\n\n')));
  const group = (title, note, name, list) => list.length > 0 && h('section', { class: 'bq-group' },
    h('h2', {}, icon(name, 20), title, note && h('small', {}, note)),
    h('ol', { class: `ag-qlist${fresh ? ' is-fresh' : ''}` }, list.map((q) => questionCard(q, questions.indexOf(q), state, actions))));
  const line = questions.filter((q) => !q.station);
  const stations = questions.filter((q) => q.station);
  return [
    opening && h('article', { class: 'bq-said' }, botHead('spec'), h('div', {}, prose(opening), more,
      rest.length > 0 && h('button', { type: 'button', class: 'ag-link-btn', 'aria-expanded': String(Boolean(state.saidOpen)), onclick: (e) => {
        state.saidOpen = !state.saidOpen;
        more.hidden = !state.saidOpen;
        e.currentTarget.setAttribute('aria-expanded', String(state.saidOpen));
        e.currentTarget.textContent = state.saidOpen ? 'Show less' : 'Read all it said';
      } }, state.saidOpen ? 'Show less' : 'Read all it said'))),
    isLine
      ? [group('The whole line', 'What all stations share', 'route', line), group('Single stations', 'Each about one place on the line', 'factory', stations)]
      : group('The station', null, 'factory', questions),
    open.length > 0 && h('div', { class: 'ag-q-actions' },
      ready.length > 0 && ready.length < open.length && h('button', { type: 'button', class: 'ag-btn is-primary', disabled: state.busy, onclick: () => actions.sendAnswers(open) },
        icon('send', 15), `Send ${ready.length} answer${ready.length === 1 ? '' : 's'} now`),
      open.length - ready.length > 1 && h('button', { type: 'button', class: 'ag-btn', disabled: state.busy, onclick: () => actions.takeDefaults(open) },
        icon('zap', 15), `Take the suggested answer for the ${open.length - ready.length} left`)),
    said && said.after.length > 0 && h('p', { class: 'ag-said-after' }, icon('info', 14), said.after.join(' ')),
  ];
}

/** The composer alone, for when the conversation is folded away. */
function threadComposer(state, placeholder, onSend) {
  const input = h('textarea', { rows: 1, maxlength: 4000, placeholder, 'aria-label': placeholder, value: state.draft ?? '',
    oninput: (e) => { state.draft = e.target.value; },
    onkeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } } });
  const send = () => {
    const text = input.value.trim();
    if (!text || state.busy) return;
    state.draft = '';
    onSend(text);
  };
  return h('div', { class: 'ag-thread-compose' }, input, h('button', { type: 'button', class: 'ag-icon-btn', 'aria-label': 'Send', disabled: state.busy, onclick: send }, icon('send', 16)));
}

/** One question: the suggested answer to take in one click, or your own. Answers go together, as one message. */
function questionCard(q, index, state, actions) {
  const num = h('span', { class: 'ag-q-num' }, String(index + 1).padStart(2, '0'));
  if (q.answered) {
    return h('li', { class: 'ag-q is-answered', style: { '--i': index } },
      h('span', { class: 'ag-q-check' }, icon('check', 13)),
      h('div', {}, h('small', { class: 'ag-q-topic' }, q.title), h('p', { class: 'ag-q-text' }, q.text),
        h('p', { class: 'ag-q-answer' }, q.answer, q.by === 'default' && h('span', { class: 'ag-src is-accepted' }, 'Default'))));
  }
  const given = state.answers[q.id];
  if (given) {
    return h('li', { class: 'ag-q is-answered is-pending', style: { '--i': index } },
      h('span', { class: 'ag-q-check' }, icon('corner-down-left', 13)),
      h('div', {}, h('small', { class: 'ag-q-topic' }, q.title), h('p', { class: 'ag-q-text' }, q.text),
        h('p', { class: 'ag-q-answer' }, given.byDefault ? q.defaultLabel : given.text, given.byDefault && h('span', { class: 'ag-src is-accepted' }, 'Suggested'),
          h('button', { type: 'button', class: 'ag-link-btn', disabled: state.busy, onclick: () => actions.unanswer(q.id) }, icon('undo-2', 13), 'Change'))));
  }
  const input = h('input', { type: 'text', class: 'ag-input', 'aria-label': q.text, placeholder: 'Or write your own answer', maxlength: 1000,
    onkeydown: (e) => { if (e.key === 'Enter') send(); } });
  const send = () => {
    const text = input.value.trim();
    if (!text) return toast('Type an answer first, or take the suggested one', 'error');
    return actions.answer(q.id, { text });
  };
  return h('li', { class: 'ag-q', style: { '--i': index } },
    h('div', { class: 'ag-q-head' }, num, h('div', {}, h('small', { class: 'ag-q-topic' }, q.title), h('p', { class: 'ag-q-text' }, q.text))),
    h('button', { type: 'button', class: 'ag-suggested', disabled: state.busy, onclick: () => actions.answer(q.id, { byDefault: true }) },
      h('span', { class: 'ag-suggested-label' }, icon('sparkles', 13), 'Suggested'),
      h('span', { class: 'ag-suggested-text' }, q.defaultLabel),
      h('span', { class: 'ag-suggested-take' }, icon('check', 14), 'Use this')),
    h('div', { class: 'ag-q-row' }, input, h('button', { type: 'button', class: 'ag-btn is-small', disabled: state.busy, onclick: send }, 'Answer')));
}
