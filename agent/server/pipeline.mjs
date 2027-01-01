/*
 * The pipeline behind the Station Builder page (agent.html): clarify → spec → approve → build → review, one station build
 * at a time per build record, each step on the model and "runs on" the crew settings give it
 * when the step starts (D17, D18). The order is decided by the orchestrator's LangGraph graph
 * (graph.mjs, D22, D51): it calls these methods as its steps; this file does each step's work.
 *
 *   clarifier: agent/clarifier (Conversation + the checklist rules) on the chat sandbox or a mock
 *   spec:      agent/spec-writer (SpecWriter + the five check layers) on the sandbox or a mock;
 *              a line of several stations: LineSpecWriter (line-writer.mjs), a line spec plus one
 *              station spec per station, approved together (step 1.3, D43)
 *   build:     agent/pilot/run-pilot.sh --spec (the builder in its sandbox, D28) or a replay;
 *              a line: the product, each station and the program-written line, one after
 *              another (line-build.mjs, step 1.4, D44)
 *   review:    agent/review/run-loop.sh (screens, visual review, fixes; D32) or a replay
 *   sim:       a line that passed: the simulation crew models it (Sim modeller → Sim validator →
 *              Sim fixer, agent/sim/modeller.mjs, inside line-build.mjs; batch 5, D46)
 *   simulation the Simulation step on the accepted model: settings, the overview experiment,
 *              what-ifs, the Analyst's plan → run → report, a run to play in 3D (simulation.mjs;
 *              batches 6 and 7, D48)
 *
 * Every agent call goes into the build's ledger (who, which model and effort, runs on, cost).
 */
import { spawn, spawnSync } from 'node:child_process';
import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { Conversation, clarifierPrompt, turnSchema } from '../clarifier/conversation.mjs';
import { TOPIC_TITLES, stationBrief, upgradeBrief, upgradeTurn } from '../clarifier/brief.mjs';
import { maxQuestions } from '../clarifier/checklist.mjs';
import { attemptText, countAttempts } from '../spec-writer/attempts.mjs';
import { checkSpec } from '../spec-writer/checks.mjs';
import { describeChanges, diffSpecs, labelFor, parsePointer } from '../spec-writer/patch.mjs';
import { LineSpecWriter } from '../spec-writer/line-writer.mjs';
import { existingStations, lineSpecWriterPrompt, specWriterPrompt } from '../spec-writer/prompt.mjs';
import { SpecWriter, ownFields } from '../spec-writer/writer.mjs';
import { MODEL_IDS } from './crew.mjs';
import { GENERATED } from '../sim/params.mjs';
import { BuildVersions } from './build-look.mjs';
import { counts, readList } from '../review/problems.mjs';
import { LineBuild, reviewSettings, simSettings } from './line-build.mjs';
import { MockSpecWriter, mockClarifierEngine, mockClarifierSuggestion, mockLineCalls, mockSet, mockSets, mockSpecSuggestion, wait } from './mock.mjs';
import { compactReport, firstProblem, readLoopLine, readSummary, reviewEnding, runProblem, stoppedEarly } from './records.mjs';
import { REPO, sandboxCall, sandboxChatEngine } from './sandbox.mjs';
import { activeVersion } from './active-version.mjs';
import { addLook, baseOf, merge, noVersions, restore, snapshot, summaryOf } from './saved-edits.mjs';
import { Simulation, settleSimulation, simulationRefusal, simulationView } from './simulation.mjs';
import { readLine } from './transcript.mjs';
import { Versions, settleVersions, versionsView } from './versions.mjs';

const rel = (file) => path.relative(REPO, file);
const readJson = (file) => {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; }
};
const readText = (file) => {
  try { return readFileSync(file, 'utf8'); } catch { return null; }
};
const MAX_EVENTS = 240;
/** Records kept of how a build's documents got through the checks. */
const MAX_ATTEMPTS = 80;

export class BusyError extends Error {}

export class Pipeline {
  /**
   * `savedEdits` (saved-edits.mjs): what was saved on the saved runs. `liveChanges`: a change to a line
   * of a saved run is made by live agents (changeConfig). The tests leave both out.
   */
  constructor({ store, hub, pool, crew, savedEdits = null, liveChanges = false }) {
    this.savedEdits = savedEdits;
    this.liveChanges = liveChanges;
    this.store = store;
    this.hub = hub;
    this.pool = pool;
    this.crew = crew;
    this.children = new Map();
    this.searches = new Map(); // build id → the Optimizer's running search, for "Stop"
  }

  // ---- Shared ------------------------------------------------------------------------------

  publish(build) {
    this.store.save(build);
    this.hub.emit({ type: 'build', id: build.id, build: view(build) });
  }

  progress(build, text) {
    this.hub.emit({ type: 'progress', id: build.id, text, at: new Date().toISOString() });
  }

  config(role) {
    const choice = this.crew().roles[role];
    return { runsOn: choice.runsOn, model: choice.model, effort: choice.effort, mock: choice.mock };
  }

  /** For the sandbox: marks the step as waiting for the sandbox image (busy.preparing), so the page can say so. */
  preparing(build) {
    return (on) => {
      if (!build.busy) return;
      build.busy.preparing = on || undefined;
      this.publish(build);
    };
  }

  ledger(build, entry) {
    build.ledger.push({ at: new Date().toISOString(), ...entry, costUsd: Math.round((entry.costUsd ?? 0) * 1e6) / 1e6 });
  }

  /** Runs one step of a build in the background; the page follows it through the events. */
  job(build, role, label, task) {
    if (build.busy) throw new BusyError(`${build.busy.label}: wait for it to finish.`);
    build.busy = { role, label, startedAt: new Date().toISOString() };
    build.error = null;
    this.publish(build);
    const run = (async () => {
      try {
        await task();
      } catch (error) {
        build.error = String(error?.message ?? error);
        for (const stage of ['build', 'review']) {
          if (build[stage]?.status === 'running') {
            build[stage].status = 'failed';
            build[stage].finishedAt = new Date().toISOString();
          }
        }
        // A line build: the step that was running failed with it, and so did its simulation.
        build.build?.steps?.forEach((step) => {
          if (step.status === 'running') Object.assign(step, { status: 'failed', finishedAt: new Date().toISOString(), result: step.result ?? { why: build.error } });
        });
        const sim = build.build?.sim;
        if (sim?.status === 'running') Object.assign(sim, { status: 'failed', phase: null, why: build.error, finishedAt: new Date().toISOString() });
        settleSimulation(build, build.error);
        settleVersions(build, build.error);
      } finally {
        build.busy = null;
        this.publish(build);
      }
    })();
    return run;
  }

  // ---- Clarifier (D33) ---------------------------------------------------------------------

  conversation(build) {
    const record = build.clarifier;
    if (!record.runsOn) Object.assign(record, this.config('clarifier'), { generation: 1 });
    const onSnapshot = (snapshot) => { record.engine = snapshot; };
    const engine = record.runsOn === 'mock'
      ? mockClarifierEngine({ setId: record.mock, cursor: record.engine?.cursor ?? 0, onSnapshot })
      : sandboxChatEngine({ pool: this.pool, buildId: build.id, key: `clarifier-${record.generation}`, model: record.model, system: clarifierPrompt(), schema: turnSchema(), effort: record.effort, resume: record.engine, onSnapshot, onPreparing: this.preparing(build) });
    if (record.runsOn === 'mock') record.mock = engine.setId;
    const conversation = new Conversation({
      engine,
      onEvent: (event) => {
        if (event.type === 'repair') this.progress(build, `The checker sent the reply back (${event.problems.length} problem${event.problems.length === 1 ? '' : 's'}); asking again.`);
      },
    });
    if (record.state) conversation.state = record.state;
    return conversation;
  }

  clarifierSend(build, text) {
    const message = String(text ?? '').trim();
    if (!message) throw new Error('Write a message first.');
    if (message.length > 8000) throw new Error('That message is too long (8,000 characters at most).');
    if (build.clarifier.done) throw new Error('The brief is confirmed. Change the spec instead.');
    return this.job(build, 'clarifier', 'The clarifier is replying', async () => {
      const conversation = this.conversation(build);
      const entry = await conversation.send(message);
      const record = build.clarifier;
      record.log.push({ at: new Date().toISOString(), user: entry.user, turn: entry.turn, problems: entry.problems, repairs: entry.repairs.length, costUsd: entry.costUsd, ms: entry.ms });
      record.state = conversation.state;
      record.done = conversation.done;
      record.costUsd += entry.costUsd;
      this.ledger(build, { role: 'clarifier', what: `turn ${record.log.length} (${entry.turn.kind})`, model: record.runsOn === 'mock' ? `mock:${record.mock}` : record.model, effort: record.effort, runsOn: record.runsOn, costUsd: entry.costUsd, ms: entry.ms });
      const station = conversation.brief?.station;
      if (station && (build.title === 'New station' || build.titleFromBrief)) {
        build.title = station.charAt(0).toUpperCase() + station.slice(1);
        build.titleFromBrief = true;
      }
    });
  }

  clarifierRestart(build) {
    if (build.spec) throw new Error('A spec is already written from this brief.');
    if (build.busy) throw new BusyError(`${build.busy.label}: wait for it to finish.`);
    const generation = (build.clarifier.generation ?? 1) + 1;
    build.clarifier = { runsOn: null, model: null, effort: null, mock: null, log: [], state: null, done: false, engine: null, costUsd: 0 };
    // A new session key, so the sandbox starts a fresh conversation.
    Object.assign(build.clarifier, this.config('clarifier'), { generation });
    this.publish(build);
  }

  // ---- Spec writer (D35) -------------------------------------------------------------------

  /**
   * Is this brief a line of several stations? Those go to the line spec writer (step 1.3): a line
   * spec plus one station spec per station. A line of one stays on the station path until the
   * builder builds lines (step 1.4), so its Mock recordings and its build keep working.
   */
  isLine(build) {
    return (upgradeBrief(build.clarifier.state?.brief)?.stations?.length ?? 0) > 1;
  }

  /** The brief the station spec writer reads for a line of one: its 17-topic station brief (brief.mjs stationBrief). */
  specBrief(build) {
    const brief = upgradeBrief(build.clarifier.state?.brief);
    if (!brief) return null;
    if (brief.stations.length !== 1) throw new Error(`This brief describes a line of ${brief.stations.length} stations; the line spec writer writes it.`);
    return stationBrief(brief, brief.stations[0].id);
  }

  /**
   * The line spec writer for a line of several stations, going on from the build record, or from
   * another `record` of its kind (a version's draft). `calls`: what answers instead of a model.
   */
  lineWriter(build, record = build.spec, calls = null) {
    const brief = upgradeBrief(build.clarifier.state?.brief);
    const call = (system) => sandboxCall({ pool: this.pool, buildId: build.id, model: record.model, system, effort: record.effort, onPreparing: this.preparing(build) });
    // On Mock: the saved line run answers the model's calls (mock.mjs mockLineCalls); the rest is real.
    const mock = calls ?? (record.runsOn === 'mock' ? mockLineCalls({ setId: record.mock }) : null);
    if (mock?.setId) record.mock = mock.setId;
    return LineSpecWriter.fromRecord(record.kind === 'line' ? record : null, {
      call: mock?.call ?? call(specWriterPrompt()),
      callLine: mock?.callLine ?? call(lineSpecWriterPrompt()),
      brief,
      stations: existingStations(),
      // A saved run's documents are from before they had to say how the product moves.
      movement: !mock,
      onEvent: (event) => {
        if (event.type === 'station') this.progress(build, `Writing ${event.code} ${event.name}'s spec (${event.index + 1} of ${brief.stations.length}).`);
        if (event.type === 'repair') this.progress(build, `The checks found ${event.problems.length} problem${event.problems.length === 1 ? '' : 's'} in ${event.doc === 'line' ? 'the line spec' : `${event.code}'s spec`}; fixing ${event.problems.length === 1 ? 'it' : 'them'}.`);
        this.writingProgress(build, event);
      },
    });
  }

  writer(build) {
    const record = build.spec;
    if (this.isLine(build)) return this.lineWriter(build);
    const brief = this.specBrief(build);
    const options = { brief, stations: existingStations(), onEvent: (event) => {
      if (event.type === 'repair') this.progress(build, `The checks found ${event.problems.length} problem${event.problems.length === 1 ? '' : 's'}; the spec writer is fixing ${event.problems.length === 1 ? 'it' : 'them'}.`);
      this.writingProgress(build, { ...event, code: event.code ?? 'station' });
    } };
    const writer = record.runsOn === 'mock'
      ? new MockSpecWriter({ ...options, setId: record.mock, cursor: record.mockCursor ?? 0 })
      : new SpecWriter({ ...options, call: sandboxCall({ pool: this.pool, buildId: build.id, model: record.model, system: specWriterPrompt(), effort: record.effort, onPreparing: this.preparing(build) }) });
    if (record.runsOn === 'mock') record.mock = writer.setId;
    if (record.current) {
      writer.spec = record.current;
      writer.problems = record.problems ?? [];
      writer.warnings = record.warnings ?? [];
      writer.history = record.history ?? [];
      writer.proposal = record.proposal ?? null;
    }
    return writer;
  }

  /** The calls a writer made since `from`, into the ledger. */
  ledgerCalls(build, writer, from, record = build.spec) {
    // How each document got through the checks, kept for the page and for step 6.4.
    record.attempts = [...(record.attempts ?? []), ...writer.attempts.splice(0)].slice(-MAX_ATTEMPTS);
    writer.log.slice(from).forEach((call) => {
      record.costUsd += call.costUsd ?? 0;
      this.ledger(build, { role: 'specWriter', what: call.purpose, model: record.runsOn === 'mock' ? `mock:${record.mock ?? 'rules'}` : record.model, effort: record.effort, runsOn: record.runsOn, costUsd: call.costUsd ?? 0, ms: call.ms ?? 0 });
    });
  }

  saveWriter(build, writer) {
    const record = build.spec;
    if (writer instanceof LineSpecWriter) {
      Object.assign(record, writer.toRecord());
      return;
    }
    record.current = writer.spec;
    record.problems = writer.problems;
    record.warnings = writer.warnings;
    record.history = writer.history.map((entry) => ({ at: entry.at ?? new Date().toISOString(), ...entry }));
    record.proposal = writer.proposal;
    if (writer.cursor != null) record.mockCursor = writer.cursor;
  }

  assertIdle(build) {
    if (build.busy) throw new BusyError(`${build.busy.label}: wait for it to finish.`);
  }

  specWrite(build) {
    this.assertIdle(build);
    if (!build.clarifier.done) throw new Error('Confirm the brief with the clarifier first.');
    if (build.spec?.current) throw new Error('The spec is already written.');
    build.spec = { ...this.config('specWriter'), current: null, problems: [], warnings: [], history: [], proposal: null, thread: [], message: null, costUsd: 0, approvedAt: null, progress: writingPlan(build, this.isLine(build)), partial: null };
    return this.job(build, 'specWriter', 'The spec writer is writing the spec', async () => {
      const writer = this.writer(build);
      if (!this.isLine(build)) this.writingProgress(build, { type: 'doc', code: 'station', status: 'writing' });
      const written = await writer.write();
      this.saveWriter(build, writer);
      this.writingProgress(build, { type: 'finished' });
      build.spec.message = written.message;
      build.spec.repairs = typeof written.repairs === 'number' ? written.repairs : written.repairs.length;
      this.ledgerCalls(build, writer, 0);
    });
  }

  /**
   * The writing screen's progress (real, from the writers' events): which document is being
   * written, checked or fixed, since when, with which problems, and the documents already done,
   * which the page shows while the others are written. Each event publishes the build.
   */
  writingProgress(build, event) {
    const record = build.spec;
    const progress = record?.progress;
    if (!progress || record.current) return;
    const now = new Date().toISOString();
    const item = progress.items.find((entry) => entry.key === (event.doc === 'layout' ? 'Layout' : event.doc === 'line' ? 'Line' : event.code));
    const begin = (entry, status) => {
      if (!entry.startedAt) entry.startedAt = now;
      entry.status = status;
      progress.now = entry.key;
    };
    if (event.type === 'call') {
      progress.calls += 1;
      progress.spentUsd += event.costUsd ?? 0;
      const [code, purpose] = event.purpose.startsWith('line ') ? [progress.now === 'Layout' ? 'Layout' : 'Line', event.purpose.slice(5)] : event.purpose.includes(' ') ? event.purpose.split(' ') : ['station', event.purpose];
      const called = progress.items.find((entry) => entry.key === code);
      // The model's reply is in: plain code checks it now.
      if (called && called.status !== 'done' && ['write', 'repair'].includes(purpose)) called.status = 'checking';
    } else if (event.type === 'station' && item) {
      begin(item, 'writing');
    } else if (event.type === 'repair' && item) {
      begin(item, 'repairing');
      item.rounds += 1;
      item.problems = event.problems.length;
      item.found = event.problems.slice(0, 3);
    } else if (event.type === 'doc' && item) {
      if (event.status === 'writing') begin(item, 'writing');
      if (event.status === 'done') {
        Object.assign(item, { status: 'done', endedAt: now, problems: event.problems ?? 0, found: [] });
        if (event.spec && event.doc === 'line') record.partial = { ...(record.partial ?? { stations: [] }), line: structuredClone(event.spec) };
        else if (event.spec && event.doc !== 'layout') record.partial = { line: record.partial?.line ?? null, stations: [...(record.partial?.stations ?? []), { id: event.doc, code: event.code, spec: structuredClone(event.spec) }] };
      }
    } else if (event.type === 'finished') {
      for (const entry of progress.items) if (entry.status !== 'done') Object.assign(entry, { status: 'done', startedAt: entry.startedAt ?? now, endedAt: now });
      progress.now = null;
    }
    this.publish(build);
  }

  specChange(build, request) {
    const text = String(request ?? '').trim();
    if (!text) throw new Error('Say what to change.');
    if (text.length > 4000) throw new Error('That request is too long (4,000 characters at most).');
    const record = build.spec;
    if (!record?.current) throw new Error('There is no spec yet.');
    if (record.current.meta.status === 'approved') throw new Error('The spec is approved; it can no longer change here.');
    if (record.proposal) throw new Error('Accept or reject the change shown first.');
    return this.job(build, 'specWriter', 'The spec writer is working on your change', async () => {
      const writer = this.writer(build);
      const from = writer.log.length;
      const result = await writer.propose(text);
      this.saveWriter(build, writer);
      record.thread.push({ at: new Date().toISOString(), request: text, kind: result.kind, message: result.message, lines: result.lines, problems: result.problems, warnings: result.warnings ?? [], ignoredOwned: result.ignoredOwned ?? [], outcome: result.kind === 'changes' ? 'pending' : 'none', mockRequest: result.mockRequest ?? null });
      this.ledgerCalls(build, writer, from);
    });
  }

  specDecide(build, accept) {
    const record = build.spec;
    if (!record?.proposal) throw new Error('There is no change waiting.');
    if (build.busy) throw new BusyError(`${build.busy.label}: wait for it to finish.`);
    const writer = this.writer(build);
    if (accept) writer.accept();
    else writer.reject();
    this.saveWriter(build, writer);
    const last = record.thread.findLast((entry) => entry.outcome === 'pending');
    if (last) {
      last.outcome = accept ? 'accepted' : 'rejected';
      if (accept) last.revision = record.current.meta.revision;
    }
    this.publish(build);
  }

  /** Back to an earlier revision, as a new revision (version history with undo, D12). */
  specRevert(build, revision) {
    const record = build.spec;
    if (!record?.current) throw new Error('There is no spec yet.');
    if (record.current.meta.status === 'approved') throw new Error('The spec is approved.');
    if (record.proposal) throw new Error('Accept or reject the change shown first.');
    if (build.busy) throw new BusyError(`${build.busy.label}: wait for it to finish.`);
    if (record.kind === 'line') {
      const writer = this.writer(build);
      writer.revert(revision);
      this.saveWriter(build, writer);
      this.publish(build);
      return;
    }
    const target = record.history.find((entry) => entry.revision === Number(revision));
    if (!target || target.revision === record.current.meta.revision) throw new Error('No such earlier revision.');
    const before = record.current;
    const next = ownFields(structuredClone(target.spec), { revision: before.meta.revision + 1, status: 'draft', before });
    next.meta.id = before.meta.id;
    const checked = checkSpec(next, { brief: this.specBrief(build), mode: 'change', before, stations: existingStations() });
    const lines = describeChanges(diffSpecs(before, next), before, next);
    record.current = next;
    record.problems = checked.problems;
    record.warnings = checked.warnings;
    record.history.push({ at: new Date().toISOString(), revision: next.meta.revision, spec: structuredClone(next), request: `Back to revision ${target.revision}`, lines });
    this.publish(build);
  }

  specApprove(build) {
    const record = build.spec;
    if (build.busy) throw new BusyError(`${build.busy.label}: wait for it to finish.`);
    if (record?.proposal) throw new Error('Accept or reject the change shown first.');
    const writer = this.writer(build);
    writer.approve(); // refuses while the checks still list problems
    this.saveWriter(build, writer);
    record.approvedAt = new Date().toISOString();
    this.approvedFiles(build);
    this.ledger(build, { role: 'you', what: `approved revision ${record.current.meta.revision}`, runsOn: 'local', costUsd: 0 });
    this.publish(build);
  }

  /** The approved documents as files, for the builder. */
  approvedFiles(build) {
    const record = build.spec;
    if (record.kind === 'line') {
      // The line spec, and each station's spec by its id: what the line builder (step 1.4) starts from.
      writeFileSync(path.join(this.store.folder(build.id), 'line-spec.approved.json'), `${JSON.stringify(record.current, null, 2)}\n`);
      record.stations.forEach((station) => writeFileSync(path.join(this.store.folder(build.id), `spec.${station.id}.approved.json`), `${JSON.stringify(station.current, null, 2)}\n`));
    } else {
      writeFileSync(path.join(this.store.folder(build.id), 'spec.approved.json'), `${JSON.stringify(record.current, null, 2)}\n`);
    }
  }

  // ---- Builder (the pilot, D28) ------------------------------------------------------------

  liveSandboxBusy() {
    const running = this.store.list().find((other) => (other.build?.status === 'running' && other.build.runsOn !== 'mock') || (other.review?.status === 'running' && other.review.runsOn !== 'mock') || (other.versionBuild?.status === 'running' && !other.versionBuild.test));
    if (running) return `“${running.title}” is using the build sandbox. One build or review runs at a time.`;
    return null;
  }

  buildStart(build, { stops = false } = {}) {
    this.assertIdle(build);
    const spec = build.spec?.current;
    if (spec?.meta?.status !== 'approved') throw new Error('Approve the spec first.');
    if (build.build?.status === 'running') throw new Error('The build is already running.');
    const config = this.config('builder');
    if (config.runsOn !== 'mock') {
      const busy = this.liveSandboxBusy();
      if (busy) throw new BusyError(busy);
    }
    if (build.spec.kind === 'line') {
      // A line: the product, then each station, then the line the program joins (line-build.mjs).
      // Each station is reviewed after its build, the whole line after its check (step 1.6).
      // Then the simulation crew models the line that passed (batch 5).
      // The versions were of the line built before: the kept ones stay in src/station/generated/.
      this.dropDraft(build);
      this.keepUnfinished(build);
      build.versions = null;
      build.build = LineBuild.start(build, config, { reviewer: this.config('reviewer'), fixer: this.config('fixer'), ...this.simCrew() }, { stops });
      build.review = null;
      const line = new LineBuild(this, build);
      return this.job(build, 'builder', 'The builder is building the line', () => (config.runsOn === 'mock' ? line.replay() : line.live()));
    }
    build.build = { ...config, status: 'running', startedAt: new Date().toISOString(), finishedAt: null, events: [], lines: [], station: null, run: null, costUsd: 0, result: null };
    build.review = null;
    return this.job(build, 'builder', 'The builder is writing the station', () => (config.runsOn === 'mock' ? this.buildReplay(build) : this.buildLive(build)));
  }

  /**
   * A failed or stopped step of a line build, again (line-build.mjs retry): that step, the later
   * ones that never ran because of it, then the line check. The product or a station is a new
   * Builder run in the sandbox (one at a time); the line step alone runs on this computer, free.
   */
  stepRetry(build, key, { review = false } = {}) {
    this.assertIdle(build);
    if (review) return this.stepReviewAgain(build, key);
    const refusal = LineBuild.retryRefusal(build, key);
    if (refusal) throw new Error(refusal);
    const plan = LineBuild.retryPlan(build.build, key);
    const settings = this.lineReviewSettings(build);
    // The line check runs on this computer; a build or a review needs the sandbox.
    const needsSandbox = settings.on || plan.some((i) => build.build.steps[i].key !== 'line');
    if (needsSandbox) {
      const busy = this.liveSandboxBusy();
      if (busy) throw new BusyError(busy);
    }
    LineBuild.retryStart(build, key, { settings });
    // The line runs again, so it is modelled again, on the Sim modeller and fixer chosen now.
    build.build.sim = { ...(build.build.sim ?? {}), ...this.lineSimSettings() };
    build.review = null;
    const line = new LineBuild(this, build);
    const step = build.build.steps.find((item) => item.key === key);
    return this.job(build, 'builder', key === 'line' ? 'Checking the line again' : `Building ${step.code} again`, () => line.retry());
  }

  /** "Looks good, go on": a build that waited runs its next steps. */
  goOn(build, { stops = null } = {}) {
    this.assertIdle(build);
    const refusal = LineBuild.goOnRefusal(build);
    if (refusal) throw new Error(refusal);
    if (build.build.runsOn !== 'mock') {
      const busy = this.liveSandboxBusy();
      if (busy) throw new BusyError(busy);
    }
    if (stops !== null) build.build.stops = Boolean(stops);
    const plan = LineBuild.goOnStart(build);
    const line = new LineBuild(this, build);
    return this.job(build, 'builder', 'The builder goes on with the line', () => line.goOn(plan));
  }

  /** What the user says about a problem of a finished step. Quick, and possible while the next steps build. */
  tellProblem(build, body) {
    if (build.build?.kind !== 'line') throw new Error('Only the stations of a line have a list of problems.');
    LineBuild.tell(build, body);
    this.publish(build);
  }

  /**
   * The document writer changes one station's approved document during a build, because it can't be
   * built as it says (LineBuild.mendDocument). Only how the station works may change: with a change of
   * the line, another station, the product or the time per unit, or a document that fails its checks,
   * everything stays as it was. { ok, lines, message, revision } or { ok: false, why }.
   */
  async changeStationDocument(build, id, what) {
    const writer = this.lineWriter(build);
    const from = writer.log.length;
    const request = `The station was built from this document and measured. This can't be built as the document says:\n${what}\n\nChange only the method: how this station does it. The product, the other stations, the time per unit and the result stay as they are.`;
    const before = new Map(writer.writers.map((one) => [one.id, structuredClone(one.spec)]));
    const line = JSON.stringify(writer.line);
    const result = await writer.weigh({ request, message: '', line: writer.line, lineChecked: { problems: [], warnings: [] }, asked: new Map([[id, request]]) });
    this.ledgerCalls(build, writer, from);
    const { proposal } = writer;
    const kept = (spec) => JSON.stringify([spec.products, spec.kpis?.find((kpi) => kpi.id === 'unitInterval')?.target ?? null, spec.connections ?? null]);
    const others = proposal && [...before].filter(([other, spec]) => other !== id && JSON.stringify(spec) !== JSON.stringify(proposal.stations[other]));
    const why = !proposal ? result.message || 'The document writer found nothing to change.'
      : result.problems.length ? `The changed document fails its checks: ${result.problems[0]}`
        : JSON.stringify(proposal.line) !== line || others.length || kept(before.get(id)) !== kept(proposal.stations[id]) ? 'It can only be solved by changing the product, another station or the time per unit: that is for you to decide.' : null;
    if (why) return { ok: false, why };
    writer.accept();
    writer.approve();
    this.saveWriter(build, writer);
    const record = build.spec;
    const revision = record.current.meta.revision;
    record.thread.push({ at: new Date().toISOString(), request: `Found while the station was built:\n${what}`, kind: 'changes', message: result.message, lines: result.lines, problems: [], warnings: result.warnings ?? [], outcome: 'accepted', revision, byBuild: true });
    this.approvedFiles(build);
    return { ok: true, lines: result.lines, message: result.message, revision };
  }

  /** "Skip review": the loop is stopped; it takes back a fix that isn't proven, and the build goes on. */
  reviewSkip(build, key) {
    LineBuild.skipStart(build, key);
    this.endScript(build, 'build');
    this.publish(build);
  }

  /**
   * An edit of a line being built was kept or taken back (build-look.mjs). When the product's shape
   * changed, a live build measures its finished stations again in the background; a saved run's were
   * run with it before the edit was offered, and its saved line is never written.
   */
  lookEdited(build, { product = false, shape = false }) {
    if (product && shape && build.build.runsOn !== 'mock') new LineBuild(this, build).recheckBeside('You changed the product.');
    this.publish(build);
  }

  /** What was saved on the saved run this build plays, or null. */
  editsOf(build) {
    return (build.build?.mock && this.savedEdits?.get(build.build.mock)) || null;
  }

  /** A saved run starts: from its line with the looks of the version saved or chosen last. */
  startEdits(build) {
    const record = build.build;
    if (record.edited !== undefined || !this.savedEdits) return;
    // What was kept in a run of it that never finished is saved now.
    this.store.list().filter((other) => other.id !== build.id && other.build?.mock === record.mock).forEach((other) => this.keepUnfinished(other));
    const entry = this.editsOf(build);
    record.edited = entry?.line === record.line ? baseOf(entry).line : null;
    record.savedEdits = summaryOf(entry);
  }

  /**
   * A saved run is over: what was saved on it before is there again, the version in use too, and the
   * edits made while it ran are a new version of it.
   */
  saveLook(build) {
    const record = build.build;
    if (record.status !== 'passed') return null;
    const folder = this.store.folder(build.id);
    const entry = this.editsOf(build);
    const versions = new Versions(this, build);
    if (entry?.line === record.line) versions.turnTo(restore(build, entry, folder));
    const look = new BuildVersions(build, { builds: this.store.dir });
    let saved = null;
    if (look.state.current !== null && look.state.current !== record.keptEdit) {
      const used = activeVersion(build);
      // Edits made while the recorded stations played go on the version in use, when they fit it.
      const on = used.line !== look.line && look.fits(used.line) ? used.line : look.line;
      saved = look.saveEdited({ on });
      if (saved && on !== used.line) saved.changes.push(`Made without the changes of ${used.name.toLowerCase()}, which has other files here`);
    }
    if (saved) this.savedLooks(build, saved.line, saved);
    this.publish(build);
    return saved?.line ?? null;
  }

  /** Something was saved on a finished saved run: it stays with that saved run (saved-edits.mjs). */
  rememberEdits(build) {
    const record = build.build;
    if (!this.savedEdits || record?.kind !== 'line' || record.runsOn !== 'mock' || record.status !== 'passed') return;
    this.joinEdits(build);
    record.savedEdits = summaryOf(this.savedEdits.put(record.mock, snapshot(build, this.store.folder(build.id))));
  }

  /** What another build of this saved run saved meanwhile joins this one's versions. */
  joinEdits(build) {
    const entry = this.editsOf(build);
    if (entry?.line === build.build?.line) merge(build, entry, this.store.folder(build.id));
  }

  /** Edits kept in a saved run that is left before its end: a version too, once. */
  keepUnfinished(build) {
    const record = build.build;
    if (!this.savedEdits || record?.kind !== 'line' || record.runsOn !== 'mock' || ['running', 'passed'].includes(record.status)) return;
    const look = new BuildVersions(build, { builds: this.store.dir });
    const { current } = look.state;
    if (current == null || record.keptEdit === current) return;
    const saved = look.saveEdited();
    if (!saved) return;
    record.keptEdit = current;
    const entry = this.editsOf(build) ?? { folder: path.relative(REPO, this.store.folder(build.id)), line: record.line, versions: noVersions(), simulation: null };
    addLook(entry.versions, { ...saved, parent: entry.versions.list.find(({ line }) => line === saved.from)?.n ?? 1 });
    record.savedEdits = summaryOf(this.savedEdits.put(record.mock, entry));
    this.store.save(build);
  }

  /** The version of a saved run its next runs play with, and the finished builds of it show now. */
  useVersion(id, n) {
    if (!this.savedEdits) throw new Error('Nothing is saved on this saved run.');
    const builds = this.store.list().filter(({ build }) => build?.mock === id && build.kind === 'line' && build.runsOn === 'mock');
    const busy = builds.find((build) => build.busy);
    if (busy) throw new BusyError(`${busy.busy.label}: wait for it to finish.`);
    builds.forEach((build) => this.keepUnfinished(build));
    const entry = this.savedEdits.choose(id, n);
    builds.filter(({ build }) => build.status === 'passed').forEach((build) => {
      this.joinEdits(build);
      if (activeVersion(build).n !== n) new Versions(this, build).turnTo(n, 'Chosen in Your changes');
    });
    builds.forEach((build) => { build.build.savedEdits = summaryOf(entry); this.publish(build); });
    return entry;
  }

  /** What is saved on each saved run, for the Crew step. */
  savedRuns() {
    return Object.fromEntries((this.savedEdits?.ids() ?? []).map((id) => [id, summaryOf(this.savedEdits.get(id))]));
  }

  /**
   * The model a change is made on: the crew's. Behind a saved run every agent a change needs works
   * live, whatever the crew replays, on the model chosen for it.
   */
  changeConfig(build, role) {
    const config = this.config(role);
    if (!this.liveChanges || config.runsOn !== 'mock' || build.build?.runsOn !== 'mock') return config;
    return { ...config, runsOn: 'subscription', mock: null };
  }

  /** The crew's Sim modeller and Sim fixer, for LineBuild.start. */
  simCrew() {
    return { simModeller: this.config('simModeller'), simFixer: this.config('simFixer') };
  }

  /** What a line's simulation runs on now. */
  lineSimSettings() {
    const { simModeller, simFixer } = this.simCrew();
    return simSettings(simModeller, simFixer);
  }

  /**
   * Model again: the simulation crew models a line that passed, once more (a new model, the 3D
   * line recorded again). Live, the Sim modeller and fixer run in the chat sandbox and the model
   * in the no-network one.
   */
  simAgain(build) {
    this.assertIdle(build);
    const settings = this.lineSimSettings();
    const refusal = LineBuild.simRefusal(build, settings);
    if (refusal) throw new Error(refusal);
    LineBuild.simStart(build, settings);
    const line = new LineBuild(this, build);
    return this.job(build, 'simModeller', 'The simulation crew is modelling the line', () => line.simAgain());
  }

  // ---- Line versions (step 2, versions.mjs) ------------------------------------------------------

  version(build) {
    this.assertIdle(build);
    return new Versions(this, build);
  }

  /** The line is built again, or its build is deleted: the version being edited goes with it. */
  dropDraft(build) {
    if (build.versions?.draft) new Versions(this, build).drop();
  }

  /** The Editor Agent saved a look of a build's line: a new version of it, which is the one in use from now on. */
  savedLooks(build, line, { from = null, changes = [], documents = [] } = {}) {
    this.joinEdits(build);
    if (build.build?.status === 'passed') new Versions(this, build).addLooks(line, { from, changes, documents });
    this.simTwinLine(build, { line });
  }

  // ---- The Simulation step (batches 6 and 7, simulation.mjs) ---------------------------------

  simulation(build) {
    return new Simulation(this, build, { pace: this.simPace ?? 1 });
  }

  /** The settings form (shift, target, money): checked by code, then saved. Quick, so no job. */
  simSettingsSave(build, body) {
    this.assertIdle(build);
    this.simulation(build).saveSettings(body);
    this.rememberEdits(build);
  }

  /** The KPI cards and charts: the base case, each investment and the run without breakdowns. */
  simExperiment(build) {
    this.assertIdle(build);
    const sim = this.simulation(build);
    sim.ready();
    return this.job(build, 'experiment', 'Running the shifts', () => sim.overview());
  }

  simWhatIf(build, body) {
    this.assertIdle(build);
    const sim = this.simulation(build);
    sim.ready();
    return this.job(build, 'experiment', 'Running a what-if', () => sim.whatIf(body));
  }

  simAnalystMessage(build, body) {
    this.assertIdle(build);
    const sim = this.simulation(build);
    sim.ready();
    const refusal = sim.analystRefusal('message');
    if (refusal) throw new Error(refusal);
    if (!String(body?.text ?? '').trim()) throw new Error('Write a question first.');
    return this.job(build, 'analyst', 'The Analyst is planning', () => sim.analystMessage(body.text));
  }

  simAnalystRun(build) {
    this.assertIdle(build);
    const sim = this.simulation(build);
    sim.ready();
    const refusal = sim.analystRefusal('run');
    if (refusal) throw new Error(refusal);
    return this.job(build, 'analyst', 'Running the Analyst\'s plan', () => sim.analystRun());
  }

  simAnalystRestart(build) {
    this.assertIdle(build);
    this.simulation(build).analystRestart();
  }

  /** A run of a scenario as a twinlog, for "Play in 3D" (GET, not a job: the page waits for it). */
  simLog(build, query) {
    return this.simulation(build).log(query);
  }

  /** One whole shift with its KPI timeline, for watching it in the step (batch 8; GET, not a job). */
  simShift(build, query) {
    return this.simulation(build).shift(query);
  }

  /** Saved scenarios (batch 8): quick, so no job. */
  simSave(build, body) {
    this.assertIdle(build);
    this.simulation(build).saveScenario(body);
    this.rememberEdits(build);
  }

  /** "Save as trial": the current results, whole, in results/trials/. Quick, so no job. */
  simTrial(build, body) {
    this.assertIdle(build);
    this.simulation(build).saveTrial(body);
  }

  /** A price, a source or the payback limit of the upgrade catalogue: quick, so no job. */
  simUpgrade(build, body) {
    this.assertIdle(build);
    this.simulation(build).saveUpgrade(body);
    this.rememberEdits(build);
  }

  /** The Optimizer (step 4): a search over the line's own settings. Long, so a job; "Stop" ends it. */
  simOptimize(build, body) {
    this.assertIdle(build);
    const sim = this.simulation(build);
    sim.study(body); // a form that can't run is refused before the page shows a search
    return this.job(build, 'experiment', 'Looking for the best configuration', () => sim.optimize(body));
  }

  simOptimizeUpgrade(build, body) {
    this.assertIdle(build);
    const sim = this.simulation(build);
    sim.lastSearch();
    return this.job(build, 'experiment', 'Tuning the line with the upgrade', () => sim.optimizeUpgrade(body));
  }

  /** Another point of the trade-off curve as the winner: its fresh runs are made again and kept. */
  simOptimizePick(build, body) {
    this.assertIdle(build);
    const sim = this.simulation(build);
    sim.lastSearch();
    return this.job(build, 'experiment', 'Taking another point of the curve', () => sim.optimizePick(body));
  }

  simOptimizeWords(build, body) {
    this.assertIdle(build);
    const sim = this.simulation(build);
    sim.ready();
    return this.job(build, 'analyst', 'Reading what you want', () => sim.optimizeWords(body));
  }

  /** A kept result run again, to see whether it gives the same numbers. */
  simRecheck(build, body) {
    this.assertIdle(build);
    const sim = this.simulation(build);
    sim.ready();
    return this.job(build, 'experiment', 'Running it again', () => sim.recheck(body));
  }

  /** The line in use compared at every stage: documents, params, SimPy run and 3D. */
  simMatch(build) {
    this.assertIdle(build);
    const sim = this.simulation(build);
    sim.ready();
    return this.job(build, 'experiment', 'Comparing the line at every stage', () => sim.match());
  }

  /** Not a job: it is pressed while the search is one. */
  simOptimizeStop(build) {
    this.simulation(build).optimizeStop();
  }

  simForget(build, body) {
    this.assertIdle(build);
    this.simulation(build).forgetScenario(body);
    this.rememberEdits(build);
  }

  /** A result of the list deleted: quick, so no job. */
  simRemove(build, body) {
    this.assertIdle(build);
    this.simulation(build).removeResult(body);
    this.rememberEdits(build);
  }

  /**
   * The line the twin shows on the Simulation step: the built line, or a version of it the Part
   * editor saved there (its looks changed, "<line>-edited", same stations and specs). The
   * simulation stays the built line's; only the 3D shows the edited one. null goes back to the built line.
   */
  simTwinLine(build, { line = null } = {}) {
    const record = build.build;
    if (!record?.line || build.spec?.kind !== 'line') throw new Error('The twin shows a built line: build a line first.');
    const active = activeVersion(build);
    if (line !== null && line !== active.line) {
      const edited = typeof line === 'string' && line.startsWith(`${active.line}-edited`) && /^-edited(-\d+)?$/.test(line.slice(active.line.length));
      if (!edited) throw new Error(`"${line}" is not an edited version of ${active.line}.`);
      if (!existsSync(path.join(GENERATED, line, 'line/manifest.js'))) throw new Error(`There is no line "${line}" in src/station/generated/.`);
    }
    active.own.twinLine = line === active.line ? null : line;
    this.rememberEdits?.(build);
    this.publish(build);
  }

  /**
   * The twin's line scene plays SimPy by default (batch 8, 8d): the newest build of this line with
   * an accepted model gives the base case's run (seed 1), or null when there is none.
   */
  async lineSimLog(line) {
    const build = this.store.list().find((candidate) => {
      const active = candidate.build?.line ? activeVersion(candidate) : null;
      return active && [active.line, active.twinLine].includes(line) && !simulationRefusal(candidate);
    });
    if (!build) return null;
    return { build: build.id, log: await this.simulation(build).log({ scenario: 'base', seed: 1 }) };
  }

  /** What a line's reviews run on now: the crew's reviewer and fixer (they may have changed since the build). */
  lineReviewSettings(build) {
    return reviewSettings(build.build, this.config('reviewer'), this.config('fixer'));
  }

  /** Review again: the review → fix loop on one built station of a line, or on the whole line. */
  stepReviewAgain(build, key) {
    const settings = this.lineReviewSettings(build);
    const refusal = LineBuild.reviewRefusal(build, key, settings);
    if (refusal) throw new Error(refusal);
    const busy = this.liveSandboxBusy();
    if (busy) throw new BusyError(busy);
    LineBuild.retryStart(build, key, { review: true, settings });
    const line = new LineBuild(this, build);
    const step = build.build.steps.find((item) => item.key === key);
    return this.job(build, 'reviewer', key === 'line' ? 'Reviewing the whole line again' : `Reviewing ${step.code} again`, () => line.retry());
  }

  pushEvent(build, record, event) {
    record.events.push(event);
    if (record.events.length > MAX_EVENTS) record.events.splice(0, record.events.length - MAX_EVENTS);
    this.hub.emit({ type: 'event', id: build.id, stage: record === build.build ? 'build' : record === build.versionBuild ? 'versionBuild' : 'review', event });
  }

  async buildReplay(build) {
    const record = build.build;
    const { entry, data } = mockSet('builder', record.mock, (set) => set.kind !== 'line');
    record.mock = entry.id;
    record.station = data.station;
    record.model = data.model;
    const last = Math.max(1, ...data.events.map((event) => event.t ?? 0));
    const span = 40_000;
    let clock = 0;
    for (const event of data.events) {
      const due = ((event.t ?? 0) / last) * span;
      await wait(Math.max(0, due - clock));
      clock = Math.max(clock, due);
      if (record.status !== 'running') return;
      this.pushEvent(build, record, { ...event, replayAt: new Date().toISOString() });
    }
    record.result = { summary: data.summary, report: data.report, notes: data.notes, shots: data.shots, recordedCostUsd: data.summary.costUsd };
    record.status = data.report.passed ? 'passed' : 'failed';
    record.finishedAt = new Date().toISOString();
    this.ledger(build, { role: 'builder', what: 'build (replay)', model: `mock:${entry.id}`, runsOn: 'mock', costUsd: 0 });
  }

  buildSlug(spec, model) {
    const base = `${spec.meta.id}-${model}`;
    if (!existsSync(path.join(REPO, 'src/station/generated', base))) return { slug: base, tag: '' };
    for (let tag = 2; tag < 100; tag += 1) {
      if (!existsSync(path.join(REPO, 'src/station/generated', `${base}-${tag}`))) return { slug: `${base}-${tag}`, tag: String(tag) };
    }
    throw new Error('Too many builds of this station already exist in src/station/generated/.');
  }

  async buildLive(build) {
    const record = build.build;
    const spec = build.spec.current;
    const specFile = path.join(this.store.folder(build.id), 'spec.approved.json');
    const { slug, tag } = this.buildSlug(spec, record.model);
    record.station = slug;
    const args = ['agent/pilot/run-pilot.sh', record.model, ...(tag ? [tag] : []), '--spec', specFile];
    const env = { ...process.env, PILOT_EFFORT: record.effort ?? '' };
    let tail = null;
    const code = await this.spawnScript(build, 'build', args, env, (line) => {
      const match = line.match(/Record: (.+)$/); // the path may hold spaces
      if (match && !record.run) {
        record.run = rel(match[1]);
        tail = this.tailTranscript(build, record, path.join(match[1], 'transcript.jsonl'));
      }
    });
    tail?.stop();
    record.finishedAt = new Date().toISOString();
    const runDir = record.run ? path.join(REPO, record.run) : null;
    const summary = runDir ? readSummary(readText(path.join(runDir, 'summary.txt'))) : null;
    const report = runDir ? readJson(path.join(runDir, 'verify-out', slug, 'report.json')) : null;
    if (record.status === 'stopped') return;
    if (!summary?.model) {
      record.status = 'failed';
      throw new Error(`The builder didn't start: ${firstProblem(record.lines) ?? `run-pilot.sh exited ${code}`}`);
    }
    record.costUsd = summary.costUsd ?? 0;
    record.result = { summary, report: report ? compactReport(report) : null, notes: readText(path.join(REPO, 'src/station/generated', slug, 'NOTES.md')), shots: report ? reportShots(report, runDir, slug) : [] };
    const criteria = record.result.report?.criteria ?? [];
    record.status = summary.exitStatus === 0 && report?.passed && criteria.every((criterion) => criterion.result !== 'fail') ? 'passed' : 'failed';
    // The Claude limit, the sign-in or a broken connection, not the station: say so.
    const problem = record.status === 'failed' ? runProblem(readText(path.join(runDir, 'transcript.jsonl')), summary.exitStatus) : null;
    if (problem) record.result.why = reviewEnding({ ...problem, reason: problem.kind }).why;
    this.ledger(build, { role: 'builder', what: `build ${slug}`, model: record.model, effort: record.effort, runsOn: record.runsOn, costUsd: record.costUsd, ms: (summary.minutes ?? 0) * 60_000 });
  }

  /** Follows a stream-json transcript while the sandbox writes it. */
  tailTranscript(build, record, file) {
    let offset = 0;
    let rest = '';
    const read = () => {
      if (!existsSync(file)) return;
      const size = statSync(file).size;
      if (size <= offset) return;
      const handle = openSync(file, 'r');
      const buffer = Buffer.alloc(size - offset);
      readSync(handle, buffer, 0, buffer.length, offset);
      closeSync(handle);
      offset = size;
      const lines = `${rest}${buffer.toString('utf8')}`.split('\n');
      rest = lines.pop();
      const started = Date.parse(record.startedAt);
      for (const line of lines) {
        const event = readLine(line);
        if (!event) continue;
        if (event.kind === 'result' && event.costUsd != null) record.costUsd = event.costUsd;
        this.pushEvent(build, record, { ...event, t: event.at ? Math.round((Date.parse(event.at) - started) / 1000) : null });
      }
    };
    const timer = setInterval(() => {
      read();
      this.store.save(build);
    }, 2000);
    return { stop: () => { clearInterval(timer); read(); } };
  }

  /** The page's short form of a verify report, and its screenshots (for line-build.mjs too). */
  compactReport(report) {
    return compactReport(report);
  }

  reportShots(report, runDir, slug, verifyDir) {
    return reportShots(report, runDir, slug, verifyDir);
  }

  /** Runs a script with bash from the repo root, its output lines into the record. */
  spawnScript(build, stage, args, env, onLine) {
    const record = build[stage];
    return new Promise((resolve) => {
      const child = spawn('bash', args, { cwd: REPO, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
      this.children.set(`${build.id}:${stage}`, child);
      keepAwake(child);
      const take = (chunk) => String(chunk).split('\n').map((line) => line.trim()).filter(Boolean).forEach((line) => {
        record.lines.push(line);
        if (record.lines.length > 80) record.lines.splice(0, record.lines.length - 80);
        this.hub.emit({ type: 'line', id: build.id, stage, line });
        onLine(line);
      });
      child.stdout.on('data', take);
      child.stderr.on('data', take);
      child.on('close', (code) => {
        this.children.delete(`${build.id}:${stage}`);
        resolve(code);
      });
    });
  }

  stop(build, stage) {
    const record = build[stage];
    if (record?.status !== 'running') throw new Error('Nothing is running.');
    record.status = 'stopped';
    record.finishedAt = new Date().toISOString();
    this.endScript(build, stage);
    this.publish(build);
  }

  /** Ends the script a build runs, with its containers. */
  endScript(build, stage) {
    const child = this.children.get(`${build.id}:${stage}`);
    if (!child) return;
    try { process.kill(-child.pid, 'SIGTERM'); } catch { /* already gone */ }
    // The reviewer and the browser have nothing to save; their names end in a number of their own.
    const names = String(spawnSync('docker', ['ps', '--format', '{{.Names}}'], { encoding: 'utf8' }).stdout ?? '').split('\n').filter((name) => /^twingen-(review|shots)-/.test(name));
    if (names.length) spawnSync('docker', ['rm', '-f', ...names], { stdio: 'ignore' });
    for (const name of stage === 'review' ? ['twingen-fix'] : ['twingen-pilot', 'twingen-pilot-check', 'twingen-fix']) spawnSync('docker', ['stop', '-t', '20', name], { stdio: 'ignore' });
  }

  // ---- Review loop (D32) -------------------------------------------------------------------

  reviewStart(build) {
    this.assertIdle(build);
    if (!['passed', 'failed'].includes(build.build?.status)) throw new Error('Build the station first.');
    if (build.build.kind === 'line') throw new Error('A line is reviewed inside its Build step: each station after its build, then the whole line. Use Review again on a step whose review wasn\'t accepted.');
    if (build.review?.status === 'running') throw new Error('The review is already running.');
    const reviewer = this.config('reviewer');
    const fixer = this.config('fixer');
    const mock = reviewer.runsOn === 'mock' || fixer.runsOn === 'mock';
    if (!mock && build.build.runsOn === 'mock') throw new Error('The build was a replay, so there is no station of this build to review. Build it for real first.');
    if (mock && !mockSets().reviewer.length) throw new Error('There is no saved review of a station. Put the Visual reviewer and the Fixer on a model to review it.');
    if (!mock) {
      const busy = this.liveSandboxBusy();
      if (busy) throw new BusyError(busy);
    }
    build.review = { runsOn: mock ? 'mock' : reviewer.runsOn, reviewer: reviewer.model, reviewerEffort: reviewer.effort, fixer: fixer.model, fixerEffort: fixer.effort, mock: reviewer.mock ?? fixer.mock, status: 'running', startedAt: new Date().toISOString(), finishedAt: null, station: mock ? null : build.build.station, loop: null, lines: [], events: [], rounds: [], end: null, costUsd: 0 };
    return this.job(build, 'reviewer', 'The visual review loop is running', () => (mock ? this.reviewReplay(build) : this.reviewLive(build)));
  }

  async reviewReplay(build) {
    const record = build.review;
    const { entry, data } = mockSet('reviewer', record.mock);
    record.mock = entry.id;
    record.station = data.station;
    record.reviewer = data.reviewer;
    record.fixer = data.builder;
    for (const line of data.lines) {
      await wait(2200);
      if (record.status !== 'running') return;
      record.lines.push(line);
      this.hub.emit({ type: 'line', id: build.id, stage: 'review', line });
      const event = readLoopLine(line);
      if (event?.kind === 'review') {
        const round = data.rounds.find((item) => item.round === event.round);
        record.rounds.push({ ...event, costUsd: 0, recordedCostUsd: event.costUsd, review: round.review, shots: round.shots, fix: null });
      }
      if (event?.kind === 'fix') {
        const round = record.rounds.find((item) => item.round === event.round - 1);
        if (round) round.fix = { ...event, costUsd: 0, recordedCostUsd: event.costUsd };
      }
      if (event?.kind === 'end') record.end = event;
      this.publish(build);
    }
    record.status = record.end?.accepted ? 'accepted' : 'handedOver';
    record.finishedAt = new Date().toISOString();
    this.ledger(build, { role: 'reviewer', what: 'review loop (replay)', model: `mock:${entry.id}`, runsOn: 'mock', costUsd: 0 });
  }

  /**
   * One run-loop.sh run (the review → fix loop) for `slug`, its rounds into `record` (a station
   * build's review, or a step's review in a line build: reviewer, fixer, their efforts, runsOn,
   * loop, rounds, end, costUsd). Its output lines go to build[stage]. Resolves to the exit code.
   */
  runReviewLoop(build, stage, record, slug, env, what = '') {
    const startedMs = Date.now();
    const loopsDir = path.join(REPO, 'agent/review/runs/loop');
    const findLoop = (line) => {
      if (record.loop) return;
      const named = line.match(/^loop record: (.+)$/); // the path may hold spaces
      if (named) {
        record.loop = rel(named[1]);
        return;
      }
      if (!existsSync(loopsDir)) return;
      const found = readdirSync(loopsDir).filter((name) => name.startsWith(`${slug}-`) && statSync(path.join(loopsDir, name)).mtimeMs >= startedMs - 60_000).sort().at(-1);
      if (found) record.loop = rel(path.join(loopsDir, found));
    };
    const label = what ? `${what} ` : '';
    const watch = setInterval(() => { if (this.followProblems(record)) this.publish(build); }, 4000);
    return this.spawnScript(build, stage, ['agent/review/run-loop.sh', slug, record.fixer, record.reviewer], env, (line) => {
      findLoop(line);
      const event = readLoopLine(line);
      if (!event) return;
      this.followProblems(record, event);
      if (event.kind === 'full' || event.kind === 'look') {
        record.costUsd += event.costUsd ?? 0;
        this.ledger(build, { role: 'reviewer', what: `${label}${event.kind === 'full' ? 'review' : 'second look'}`, model: record.reviewer, effort: record.reviewerEffort, runsOn: record.runsOn, costUsd: event.costUsd ?? 0 });
      }
      if (event.kind === 'fix') {
        record.costUsd += event.costUsd ?? 0;
        this.ledger(build, { role: 'fixer', what: `${label}fix ${event.round}`, model: record.fixer, effort: record.fixerEffort, runsOn: record.runsOn, costUsd: event.costUsd ?? 0, ms: (event.minutes ?? 0) * 60_000 });
      }
      // A try that failed was paid too.
      if (event.kind === 'lost') {
        record.costUsd += event.costUsd ?? 0;
        const reviewer = event.role === 'reviewer';
        this.ledger(build, { role: event.role, what: `${label}${reviewer ? 'review' : 'fix'}, a failed try`, model: reviewer ? record.reviewer : record.fixer, effort: reviewer ? record.reviewerEffort : record.fixerEffort, runsOn: record.runsOn, costUsd: event.costUsd ?? 0 });
      }
      if (event.kind === 'end') record.end = event;
      if (event.kind === 'end' || event.kind === 'stopped') Object.assign(record, reviewEnding(event));
      this.publish(build);
    }).finally(() => { clearInterval(watch); this.followProblems(record); record.now = null; });
  }

  /**
   * A review's list as the loop leaves it (problems.json), and what is being done now, with when it
   * began and where it stops. While the fixer works, the copies it keeps after each proved fix say
   * which problem it is at. True when something changed.
   */
  followProblems(record, event = null) {
    if (!record.loop) return false;
    const loop = path.join(REPO, record.loop);
    const before = JSON.stringify([record.counts, record.now]);
    if (event?.kind === 'now') record.now = { phase: event.phase, minutes: event.minutes, what: event.what, at: new Date().toISOString() };
    let list;
    // The loop may be writing it at this moment: the next look finds it whole.
    try { list = readList(path.join(loop, 'problems.json')); } catch { return false; }
    if (list) Object.assign(record, { problems: list.problems, counts: counts(list) });
    if (list && record.now?.phase === 'fix') {
      const fix = path.join(loop, `fix${list.fixes + 1}`);
      const todo = readJson(path.join(fix, 'packet/problems.json')) ?? [];
      const steps = path.join(fix, 'verify-out/steps');
      const proved = new Set((existsSync(steps) ? readdirSync(steps) : []).flatMap((n) => readJson(path.join(steps, n, 'result.json')) ?? []).filter(({ ok }) => ok !== false).map(({ id }) => id));
      const at = todo.findIndex(({ id }) => !proved.has(id));
      if (todo.length) Object.assign(record.now, { of: todo.length, current: at < 0 ? todo.length : at + 1, what: at < 0 ? 'The last checks before the fix is measured' : `Fixing ${at + 1} of ${todo.length}: ${todo[at].what}` });
    }
    return JSON.stringify([record.counts, record.now]) !== before;
  }

  async reviewLive(build) {
    const record = build.review;
    const env = { ...process.env, REVIEW_EFFORT: record.reviewerEffort ?? '', PILOT_EFFORT: record.fixerEffort ?? '' };
    const code = await this.runReviewLoop(build, 'review', record, record.station, env);
    if (record.status === 'stopped') return;
    record.finishedAt = new Date().toISOString();
    if (!record.end) {
      record.status = 'failed';
      record.why ??= stoppedEarly(record.lines, code);
      throw new Error(record.why);
    }
    record.status = record.end.accepted ? 'accepted' : 'handedOver';
  }
}

/** Keeps a Mac from going to sleep while a script runs. Closing the lid still puts it to sleep. */
function keepAwake(child) {
  if (process.platform !== 'darwin' || !child.pid) return;
  spawn('caffeinate', ['-i', '-w', String(child.pid)], { stdio: 'ignore' }).on('error', () => {}).unref();
}

// ---- What the page gets ----------------------------------------------------------------------

/** The report's screenshots (the files in the run's verify-out), the plain views first. */
export function reportShots(report, runDir, slug, verifyDir = path.join(runDir, 'verify-out')) {
  const items = [...(report.screenshots ?? []), ...(report.review ?? []).flatMap((criterion) => criterion.screenshots.map((shot) => ({ ...shot, criterion: criterion.id })))];
  const seen = new Set();
  return items.map((item) => {
    if (!item.file) return null; // a view that couldn't be taken: its object wasn't there at that moment
    const file = path.join(verifyDir, slug, path.basename(item.file));
    if (seen.has(file) || !existsSync(file)) return null;
    seen.add(file);
    return { file: rel(file), time: item.time, cam: item.cam, criterion: item.criterion ?? null };
  }).filter(Boolean);
}

/** Which stage the build is at, for the list and the spine. */
/**
 * What the writing screen lists before the first event: for a line, the line spec, each station
 * (by its code from the brief) and the layout check; for one station, its spec.
 */
function writingPlan(build, isLine) {
  const brief = upgradeBrief(build.clarifier.state?.brief);
  const entry = (key, code, name, does) => ({ key, code, name, does, status: 'waiting', startedAt: null, endedAt: null, rounds: 0, problems: 0, found: [] });
  const stations = brief?.stations ?? [];
  const items = isLine
    ? [
      entry('Line', 'Line', 'The line spec', 'The product and its stages, the stations in order, the layout and the belt'),
      ...stations.map((station) => entry(station.code, station.code, station.name, 'Its machines, its steps and their times, its size, and what the checks will test')),
      entry('Layout', 'Floor', 'The line on the floor', 'Every station laid out as the line spec says, checked for overlaps and against the floor'),
    ]
    : [entry('station', stations[0]?.code ?? 'ST1', stations[0]?.name ?? build.title, 'Its machines, its steps and their times, its size, and what the checks will test')];
  return { items, now: null, calls: 0, spentUsd: 0, startedAt: new Date().toISOString() };
}

/** A spec's guesses with the words of the fields they point at, for the page. */
function withLabels(spec) {
  return spec?.assumptions?.map((assumption) => ({
    ...assumption,
    refLabels: (assumption.refs ?? []).map((ref) => {
      try { return labelFor(spec, parsePointer(ref)); } catch { return ref; }
    }),
  })) ?? null;
}

/**
 * A line's documents for the page (step 1.3): the line spec, then each station's spec, each with
 * its own guesses, problems and warnings. The approve and change buttons act on all of them.
 */
function lineDocuments(spec) {
  return [
    { doc: 'line', code: 'Line', name: spec.current.meta.name, current: spec.current, assumptions: withLabels(spec.current), problems: spec.lineProblems ?? [], warnings: spec.lineWarnings ?? [] },
    ...(spec.stations ?? []).map((station) => ({ doc: station.id, code: station.code, name: station.current?.meta?.name ?? station.code, current: station.current, assumptions: withLabels(station.current), problems: station.problems ?? [], warnings: station.warnings ?? [] })),
  ];
}

function partialDocuments(partial) {
  return [
    ...(partial.line ? [{ doc: 'line', code: 'Line', name: partial.line.meta?.name ?? 'The line', current: partial.line, assumptions: withLabels(partial.line), problems: [], warnings: [] }] : []),
    ...partial.stations.map((station) => ({ doc: station.id, code: station.code, name: station.spec?.meta?.name ?? station.code, current: station.spec, assumptions: withLabels(station.spec), problems: [], warnings: [] })),
  ];
}

export function stageOf(build) {
  if (!build.clarifier?.done) return 'describe';
  if (build.spec?.current?.meta?.status !== 'approved') return 'spec';
  if (!build.build || ['running', 'waiting', 'stopped'].includes(build.build.status)) return 'build';
  // A line is reviewed inside its Build step (each station, then the whole line): a finished line build is the end.
  if (build.build.kind === 'line') return 'done';
  if (!build.review || build.review.status === 'running' || build.review.status === 'stopped') return 'review';
  return 'done';
}

export function view(build) {
  const clarifier = build.clarifier;
  const spec = build.spec;
  const assumptions = withLabels(spec?.current);
  const isLine = spec?.kind === 'line' && Boolean(spec.current);
  return {
    id: build.id,
    title: build.title,
    createdAt: build.createdAt,
    updatedAt: build.updatedAt,
    stage: stageOf(build),
    busy: build.busy,
    lineEdits: build.lineEdits ?? null,
    error: build.error,
    clarifier: {
      runsOn: clarifier.runsOn,
      model: clarifier.model,
      modelId: MODEL_IDS[clarifier.model] ?? null,
      effort: clarifier.effort,
      mock: clarifier.mock,
      // A build saved before D42 has a one-station brief; the page always reads the line shape.
      log: clarifier.log.map((entry) => (entry.turn ? { ...entry, turn: upgradeTurn(entry.turn) } : entry)),
      brief: upgradeBrief(clarifier.state?.brief ?? null),
      questionsAsked: clarifier.state?.questionsAsked ?? 0,
      questionLimit: maxQuestions(upgradeBrief(clarifier.state?.brief ?? null)?.stations?.length ?? 1),
      done: clarifier.done,
      costUsd: clarifier.costUsd,
      topicTitles: TOPIC_TITLES,
      suggestion: clarifier.runsOn === 'mock' && !clarifier.done ? mockClarifierSuggestion(clarifier.mock, clarifier.engine?.cursor ?? 0) : null,
    },
    spec: spec && {
      runsOn: spec.runsOn,
      model: spec.model,
      effort: spec.effort,
      mock: spec.mock,
      current: spec.current,
      assumptions,
      problems: spec.problems,
      warnings: spec.warnings,
      approvable: Boolean(spec.current) && spec.problems.length === 0 && !spec.proposal && spec.current.meta.status !== 'approved'
        && (!isLine || (spec.stations?.length === spec.current.stations?.length && spec.stations.every((station) => station.current))),
      kind: isLine ? 'line' : 'station',
      progress: spec.current ? null : spec.progress ?? null,
      // The documents already written, while the others still are (a line, step 1.3).
      partial: !spec.current && spec.partial ? partialDocuments(spec.partial) : null,
      documents: isLine ? lineDocuments(spec) : null,
      history: spec.history.map(({ revision, request, lines, at }) => ({ revision, request, lines, at })),
      proposal: spec.proposal && { request: spec.proposal.request, message: spec.proposal.message, problems: spec.proposal.problems, warnings: spec.proposal.warnings, lines: isLine ? spec.proposal.lines : describeChanges(spec.proposal.changes, spec.current, spec.proposal.spec) },
      thread: spec.thread,
      message: spec.message,
      repairs: spec.repairs ?? 0,
      checked: { ...countAttempts(spec.attempts ?? []), notes: (spec.attempts ?? []).map(attemptText).filter(Boolean).slice(-6) },
      costUsd: spec.costUsd,
      approvedAt: spec.approvedAt,
      suggestion: spec.runsOn === 'mock' && spec.current && spec.current.meta.status !== 'approved' ? mockSpecSuggestion(spec.mock, spec.mockCursor ?? 0) : null,
    },
    build: build.build,
    review: build.review,
    simulation: simulationView(build),
    versions: versionsView(build, lineDocuments),
    ledger: build.ledger,
    costUsd: Math.round(build.ledger.reduce((sum, entry) => sum + (entry.costUsd ?? 0), 0) * 100) / 100,
  };
}

/** A short line per build for the list. */
export function summary(build) {
  const full = view(build);
  return {
    id: full.id,
    title: full.title,
    stage: full.stage,
    busy: full.busy,
    error: full.error,
    updatedAt: full.updatedAt,
    createdAt: full.createdAt,
    costUsd: full.costUsd,
    station: build.build?.station ?? null,
    buildStatus: build.build?.status ?? null,
    versionStatus: build.versionBuild?.test ? null : build.versionBuild?.status ?? null,
    reviewStatus: build.review?.status ?? null,
    openTopics: full.clarifier.brief?.topics?.filter((topic) => topic.source === 'open').length ?? null,
    turns: full.clarifier.log.length,
    lastReply: full.clarifier.log.at(-1)?.turn?.kind ?? null,
    guesses: full.spec?.assumptions?.length ?? null,
    specStatus: full.spec?.current?.meta?.status ?? null,
    revision: full.spec?.current?.meta?.revision ?? null,
    runsOn: [full.clarifier.runsOn, full.spec?.runsOn, build.build?.runsOn, build.review?.runsOn].filter(Boolean),
  };
}
