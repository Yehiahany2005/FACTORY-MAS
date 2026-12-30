/*
 * Building a line, station after station (step 1.4 of the line builder, D40 point 10, D44). The
 * Build step of a build whose documents are a line (build.spec.kind 'line', approved together in
 * step 1.3) runs, one at a time (the laptop's rule):
 *
 *   1. the program writes src/station/generated/<line>/line/line-spec.json and line/stations/*.json
 *      (the approved specs; agent/line-builder/line-files.mjs writeLineSpec)
 *   2. product: run-pilot.sh --line <line> --product (the builder writes <line>/product/; then the
 *      script checks it in the same offline container: verify-out/product/report.json). A line
 *      can't go on without its product: when it fails, the stations are skipped.
 *   3. each station in line order: run-pilot.sh --line <line> --station <its approved spec>
 *      (the builder writes <line>/<code>/ with the product mounted read-only, and checks it with
 *      npm run verify). A station that fails its checks doesn't stop the line: the next ones are
 *      still built, and the line check shows what that station does to the whole.
 *   4. line: the program writes <line>/line/manifest.js and line.json (writeLineFiles), then runs
 *      npm run verify on the whole line on this computer, in its headless browser (the line check:
 *      it must finish its run within the time the specs allow, at a station's triangle budget per
 *      station); the report and screenshots go to agent/pilot/runs/<line>-line-<time>/verify-out/.
 *
 * A failed (or stopped) step can run again once the build has ended ("Try again" on its row of the
 * page; retryStart, retry). That step runs, then every later step that never ran because of it
 * (the stations a failed product skipped), then the line step again, since a rebuilt product or
 * station changes the line. Steps that passed stay as they are; another failed station keeps its
 * own Try again. The product or a station is a new Builder run (paid, in the sandbox): its earlier
 * output is moved, not deleted, into its earlier run record (agent/pilot/runs/<run>/replaced-output/),
 * because run-pilot.sh builds only into a folder that doesn't exist. The line step alone is free
 * (the program writes the line, the check runs on this computer). Each step keeps what its earlier
 * tries cost (earlierCostUsd, tries); the build's status is worked out again from every step.
 *
 * The visual review (step 1.6, plan "1.6 the visual review of a line"): each station whose build
 * passed is reviewed right after it, and the whole line after its check passes, by the same review
 * → fix loop as one station (agent/review/run-loop.sh, through pipeline.runReviewLoop). Only what
 * it is pointed at changes, through the environment: the station's extra contact criterion and the
 * whole line's review document (agent/line-builder/line-review.mjs, in line/review/), at most 2
 * views a moment, the fixer in the station's folder (or the line's, for the whole line) with the
 * product and line/ read-only. The loop works from one list of problems per station (agent/review/problems.mjs):
 * found, confirmed, fixed with proof, or still open. A station with an open problem stops nothing: the
 * best proven version stays, and the line is joined and simulated with it. What the user added in their own
 * words meanwhile gets one try before that. A station that fails its build check goes through the same
 * loop (repair) and passes when its checks do. When the document is what is wrong, the document writer
 * changes that station's document (mendDocument; only how it works, never the product, the line or its
 * times), and the fixer makes the station match. "Skip review" (skipStart) stops a review: an unproven
 * fix is taken back, the checks by code still count, and the step says "Accepted by you, not reviewed". The reviews run when the builder, the reviewer and the fixer are
 * all on a model (record.reviews says why not); a reviewed step that isn't accepted can be
 * reviewed again on its own (Review again: retryStart with review).
 *
 * Where the build waits for the user (docs/planning/Scene and Review Plan.md, part 2), unless it runs
 * without stopping (record.stops false): after the product, because every station builds on it; and
 * before the whole line, only while an edit of the user is still open.
 * record.status is then 'waiting' and record.waits says where it goes on ({ key, why, plan }):
 * "Looks good, go on" (goOn). Nothing runs meanwhile, so a restart of the server loses nothing. A
 * finished step is ready to look at (step.look) as soon as it is done, while the next one builds.
 *
 * When the product changes after stations were built (a fixer, or the Editor Agent), every finished
 * station is measured again (recheckStations); what no longer fits joins that station's list.
 *
 * On Mock the whole build replays a saved live line build (the toy-car line): each step its own
 * Builder transcript at speed, then its real result; the twin opens that saved line. It has no
 * saved review yet, so its reviews are skipped.
 *
 * The simulation (simulation crew, batch 5; D46, section 27): once the line step has passed (and
 * its review is over), the build models the line, live and on Mock alike, before it finishes:
 *   params   the program builds params.json from line.json and the approved specs (agent/sim/params.mjs)
 *   3D run   npm run sim -- <line> --record-3d: the 3D line, headless, records its own run, the
 *            run the Sim validator compares the model's nominal run with. A saved run uses the
 *            recording kept beside the line while nothing it was made from changed (agent/sim/twin-key.mjs)
 *   model    the Sim modeller writes model.py; the Sim validator (plain code) lints it and runs it
 *            five times, one a shift; the Sim fixer corrects it from the problems, at most 2 rounds
 *            (agent/sim/modeller.mjs). A model the agents wrote runs in the no-network sandbox; a
 *            Mock's saved (team-made) model on this computer.
 * Everything goes to agent/builds/<id>/sim/; an accepted live model also to
 * src/station/generated/<line>/sim/ (npm run sim finds it there). Mock writes nothing beside the
 * line. The simulation is not one of the steps: it is record.sim, and its outcome doesn't change
 * whether the line passed. "Model again" (simStart, simAgain) runs it once more on its own.
 *
 * The record (build.build, kind 'line'): status (running, waiting, passed, failed, stopped), startedAt, finishedAt, line (its folder name),
 * steps [{ key, code, name, does, status (waiting, running, passed, failed, skipped, stopped),
 * startedAt, finishedAt, run, costUsd, minutes, result, events, review }], now (the running step's
 * index), events and lines (the running step's, for the page's live view), costUsd (every step's
 * builds and reviews, earlier tries included), reviews (what the reviews run on, or why they are
 * skipped), limit ({ resetsAt, why } once the Claude limit is reached: no agent is asked after
 * that; Try again clears it). A step's review, like a station build's: { status (running, accepted, handedOver,
 * failed, stopped, skipped), why, runsOn, reviewer, fixer, their efforts, loop, rounds, end,
 * costUsd, earlierCostUsd, startedAt, finishedAt }.
 * record.sim: { status (waiting, running, accepted, needsAttention, failed, skipped, stopped), why,
 * on, runsOn, modeller, modellerEffort, fixer, fixerEffort, mock, phase (params, recording,
 * modelling, validating, fixing), round, rounds (agent/sim/modeller.mjs), params (the stations'
 * ideal cycles, run size, shift and target), twin (the 3D run it was compared with), model, notes,
 * validation, folder, saved, costUsd, earlierCostUsd, tries, startedAt, finishedAt }.
 */
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { expectedRunSeconds, lineSlug, stationFolder, stationId, writeLineFiles, writeLineSpec } from '../line-builder/line-files.mjs';
import { writeStationReview, writeWholeLineReview } from '../line-builder/line-review.mjs';
import { modelAndValidate } from '../sim/modeller.mjs';
import { USER_ACTIONS, addMeasured, counts, newList, readList, writeList } from '../review/problems.mjs';
import { buildParams, idealCycle, loadLine } from '../sim/params.mjs';
import { fixerPrompt, modellerPrompt } from '../sim/prompt.mjs';
import { keepTwinKey, keptTwin } from '../sim/twin-key.mjs';
import { mockSet, mockSets, mockSimCalls, wait } from './mock.mjs';
import { firstProblem, readSummary, reviewEnding, runProblem, stoppedEarly } from './records.mjs';
import { REPO, sandboxCall } from './sandbox.mjs';

const GENERATED = path.join(REPO, 'src/station/generated');
/** Stations measured again beside a running build, by build. */
const beside = new Map();
const rel = (file) => path.relative(REPO, file);
/** Pictures of a review the page shows (LineBuild.readPictures). */
const MOST_PICTURES = 8;
const readJson = (file) => {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; }
};
/** A folder's code as one short key: has it changed? */
const folderKey = (folder) => {
  if (!existsSync(folder)) return null;
  const hash = createHash('sha1');
  readdirSync(folder, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile() && /\.(js|json)$/.test(entry.name)).map((entry) => path.join(entry.parentPath, entry.name)).sort()
    .forEach((file) => hash.update(path.relative(folder, file)).update(readFileSync(file)));
  return hash.digest('hex');
};
const readText = (file) => {
  try { return readFileSync(file, 'utf8'); } catch { return null; }
};
/** Local time for run folders, like run-pilot.sh's (date +%Y%m%d-%H%M). */
const localStamp = (now = new Date()) => {
  const two = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}`;
};

/** What each step does, in the page's words. */
const DOES = {
  product: 'The product once, for every station: its parts, its stages and how it changes between them',
  station: 'The station on the kit, taking the product in and handing it on through its ports',
  line: 'The program joins the stations, with belts or what the document says, then the whole line runs one full run',
};

/** The steps of a line build, before it starts: the product, each station of the line spec, the line. */
export function lineSteps(spec, slug) {
  const line = spec.current;
  const step = (key, code, name, does, extra = {}) => ({ key, code, name, does, status: 'waiting', startedAt: null, finishedAt: null, run: null, costUsd: 0, minutes: null, result: null, events: [], look: null, ...extra });
  return [
    step('product', 'Product', line.product.name, DOES.product),
    ...line.stations.map((entry) => step(entry.id, entry.code, entry.name, DOES.station, { folder: stationFolder(entry.code), id: stationId(slug, entry.code), review: null })),
    step('line', 'Line', `${line.meta.name}, joined`, DOES.line, { review: null }),
  ];
}

/** The approved station specs of a line build, by station id. */
const stationSpecsOf = (spec) => Object.fromEntries(spec.stations.map((station) => [station.id, station.current]));

/** A review's whole cost, its earlier tries included. */
const reviewCost = (review) => (review?.costUsd ?? 0) + (review?.earlierCostUsd ?? 0);

/**
 * What a line build's reviews run on, from the crew's builder, reviewer and fixer (pipeline.config):
 * { on, why, runsOn, reviewer, reviewerEffort, fixer, fixerEffort }.
 */
export function reviewSettings(builder, reviewer, fixer) {
  const why = builder?.runsOn === 'mock' ? 'no review is saved with this run.'
    : !reviewer || !fixer ? 'no visual reviewer or fixer is chosen.'
      : reviewer.runsOn === 'mock' || fixer.runsOn === 'mock' ? 'the visual reviewer or the fixer is on Saved Runs, and there is no saved review of a line yet: put both on a model to review it.'
        : null;
  return { on: !why, why, runsOn: reviewer?.runsOn ?? null, reviewer: reviewer?.model ?? null, reviewerEffort: reviewer?.effort ?? null, fixer: fixer?.model ?? null, fixerEffort: fixer?.effort ?? null };
}

/**
 * What a line build's simulation runs on, from the crew's Sim modeller and Sim fixer
 * (pipeline.config): { on, why, runsOn, modeller, modellerEffort, fixer, fixerEffort, mock }.
 * Both on Mock or both on a model: a saved set holds the answers of both.
 */
export function simSettings(modeller, fixer) {
  const mock = modeller?.runsOn === 'mock';
  const why = !modeller || !fixer ? 'no Sim modeller or Sim fixer is chosen.'
    : mock !== (fixer.runsOn === 'mock') ? 'the Sim modeller and the Sim fixer must both be on Saved Runs, or both on a model.'
      : null;
  return { on: !why, why, runsOn: modeller?.runsOn ?? null, modeller: modeller?.model ?? null, modellerEffort: modeller?.effort ?? null, fixer: fixer?.model ?? null, fixerEffort: fixer?.effort ?? null, mock: mock ? modeller.mock ?? null : null };
}

/** A simulation that hasn't run yet. */
const simWaiting = (settings, before = null) => ({
  ...settings, status: 'waiting', phase: null, round: null, rounds: [], params: null, twin: null, model: null, notes: [], validation: null,
  folder: null, saved: null, costUsd: 0, earlierCostUsd: (before?.costUsd ?? 0) + (before?.earlierCostUsd ?? 0), tries: before?.tries ?? 0, startedAt: null, finishedAt: null,
});

/** The simulation's whole cost, its earlier tries included. */
const simCost = (sim) => (sim?.costUsd ?? 0) + (sim?.earlierCostUsd ?? 0);

export class LineBuild {
  /**
   * `pipeline`: the Pipeline (its script runner, transcript tail, ledger and publish). `pace`
   * scales the replay's waits (1: about a minute for a 3-station line; the tests use 0).
   */
  constructor(pipeline, build, { pace = 1, generated = GENERATED, runs = path.join(REPO, 'agent/pilot/runs') } = {}) {
    this.pipeline = pipeline;
    this.build = build;
    this.record = build.build;
    this.pace = pace;
    this.generated = generated;
    this.runs = runs;
  }

  /**
   * Why step `key` can't run again now, or null. Only a step that failed or was stopped, of a
   * live build that has ended (a Mock replay never fails), and, past the product, only once the
   * product has passed (every station and the line build on it).
   */
  static retryRefusal(build, key) {
    const record = build.build;
    if (build.spec?.kind !== 'line' || record?.kind !== 'line') return 'Only a line build has steps to try again.';
    if (record.status === 'running') return 'The build is still running.';
    if (record.runsOn === 'mock') return 'This build is a saved run: there is nothing to try again.';
    const step = record.steps.find((item) => item.key === key);
    if (!step) return `This line has no step '${key}'.`;
    // While the build waits, what is ready to look at may be built again too.
    const ready = record.status === 'waiting' && step.status === 'passed' && step.key !== 'line';
    if (!ready && !['failed', 'stopped'].includes(step.status)) return `${step.code} ${step.status === 'passed' ? 'passed' : `is ${step.status}`}: only a failed or stopped step is tried again.`;
    if (key !== 'product' && record.steps[0].status !== 'passed') return 'The product hasn\'t passed, and every station builds on it: try the product again first.';
    return null;
  }

  /**
   * Why step `key`'s review can't run again now, or null: a station or the line that was built
   * (passed) and whose review wasn't accepted, of a live build that has ended, with the reviews on
   * (`settings`: reviewSettings from the crew now).
   */
  static reviewRefusal(build, key, settings) {
    const record = build.build;
    if (build.spec?.kind !== 'line' || record?.kind !== 'line') return 'Only a line build has steps to review again.';
    if (record.status === 'running') return 'The build is still running.';
    if (record.runsOn === 'mock') return 'This build is a saved run: there is nothing to review.';
    const step = record.steps.find((item) => item.key === key);
    if (!step) return `This line has no step '${key}'.`;
    if (key === 'product') return 'The product is seen in every station\'s review, not on its own.';
    if (step.status !== 'passed') return `${step.code} wasn't built: build it again first.`;
    if (step.review?.status === 'accepted' && !step.review.counts?.open) return `${step.code}'s review was accepted.`;
    if (!settings.on) return `${settings.why[0].toUpperCase()}${settings.why.slice(1)}`;
    return null;
  }

  /** The steps a try of `key` runs, in order: it, the later ones that never ran, and the line. */
  static retryPlan(record, key) {
    const index = record.steps.findIndex((step) => step.key === key);
    // A build that waits goes back to waiting: the rest follows with "go on".
    if (record.waits) return [index];
    const last = record.steps.length - 1;
    return record.steps.map((step, i) => i).filter((i) => i === index || i === last
      || (i > index && ['skipped', 'stopped', 'waiting'].includes(record.steps[i].status)));
  }

  /**
   * Readies the record for a try of step `key`: the build runs again; the planned steps wait, each
   * keeping what its earlier tries cost and the run record they wrote (to move their output into).
   */
  static retryStart(build, key, { review = false, settings = build.build.reviews } = {}) {
    const record = build.build;
    record.reviews = settings ?? record.reviews;
    record.limit = null;
    record.steps.forEach((step) => { delete step.limited; });
    if (review) {
      // Review again: only that step's review; the step itself stays built.
      const index = record.steps.findIndex((step) => step.key === key);
      Object.assign(record, { status: 'running', finishedAt: null, result: null, retry: { key, plan: [index], review: true, at: new Date().toISOString() } });
      return [index];
    }
    const plan = LineBuild.retryPlan(record, key);
    Object.assign(record, { status: 'running', finishedAt: null, result: null, retry: { key, plan, at: new Date().toISOString() } });
    plan.forEach((i) => {
      const step = record.steps[i];
      Object.assign(step, {
        status: 'waiting', startedAt: null, finishedAt: null, result: null, events: [], minutes: null,
        earlierRun: step.run ?? step.earlierRun ?? null, run: null, look: null,
        // A rebuilt step is reviewed again: its earlier review's cost is kept with the step's.
        earlierCostUsd: (step.earlierCostUsd ?? 0) + (step.costUsd ?? 0) + reviewCost(step.review), costUsd: 0,
        tries: (step.tries ?? (step.startedAt ? 1 : 0)) + 1, // this try included
        ...(step.key === 'product' ? {} : { review: null }),
      });
    });
    return plan;
  }

  /** A try of the step retryStart readied: its planned steps, in order. */
  async retry() {
    const { record } = this;
    const plan = record.retry?.plan ?? [];
    const folder = path.join(this.generated, record.line);
    mkdirSync(folder, { recursive: true });
    writeLineSpec(folder, this.build.spec.current, stationSpecsOf(this.build.spec));
    if (record.retry?.review) return this.reviewAgain(record.steps[plan[0]]);
    // run-pilot.sh builds only into a folder that doesn't exist: the earlier output goes aside.
    plan.forEach((i) => this.moveAside(record.steps[i]));
    return this.runSteps(plan);
  }

  /** Moves a product's or station's earlier output into its earlier run record (kept, not deleted). */
  moveAside(step) {
    if (step.key === 'line') return null;
    const from = path.join(this.generated, this.record.line, step.key === 'product' ? 'product' : step.folder);
    if (!existsSync(from)) return null;
    const runDir = step.earlierRun ? path.join(REPO, step.earlierRun) : path.join(this.runs, `${this.record.line}-${path.basename(from)}-earlier-${localStamp()}`);
    let to = path.join(runDir, 'replaced-output');
    for (let n = 2; existsSync(to); n += 1) to = path.join(runDir, `replaced-output-${n}`);
    mkdirSync(runDir, { recursive: true });
    renameSync(from, to);
    step.replacedOutput = rel(to);
    return to;
  }

  /**
   * Review again (retryStart with review): the step's review alone. A station's fix changes the
   * line, so a line that was already checked is checked again (free; its own review is kept).
   */
  async reviewAgain(step) {
    const { record } = this;
    if (!(await this.reviewStep(step, { again: true }))) return;
    const lineStep = record.steps.at(-1);
    const fixed = (step.review?.end?.fixRounds ?? 0) > 0;
    if (step !== lineStep && fixed && ['passed', 'failed'].includes(lineStep.status)) {
      const review = lineStep.review;
      this.begin(record.steps.length - 1);
      if (!(await this.checkLine(lineStep))) return;
      lineStep.review = review;
    }
    this.finish();
  }

  /** A new line build record, before the job starts. `crew`: the reviewer's and fixer's config. */
  static start(build, config, crew = {}, { stops = false } = {}) {
    const spec = build.spec;
    const taken = (slug) => existsSync(path.join(GENERATED, slug));
    // On Mock the line is the saved build's own (its folder in src/station/generated/).
    const { slug } = config.runsOn === 'mock' ? { slug: mockSet('builder', config.mock, (set) => set.kind === 'line').data.line } : lineSlug(spec.current, config.model, taken);
    return {
      ...config,
      kind: 'line',
      status: 'running',
      startedAt: new Date().toISOString(),
      finishedAt: null,
      line: slug,
      station: slug,
      steps: lineSteps(spec, slug),
      now: null,
      events: [],
      lines: [],
      run: null,
      costUsd: 0,
      result: null,
      stops,
      waits: null,
      reviews: reviewSettings(config, crew.reviewer, crew.fixer),
      sim: simWaiting(simSettings(crew.simModeller, crew.simFixer)),
    };
  }

  /**
   * Why the line can't be modelled again now, or null: a line build that has ended, whose line
   * passed its check, with the Sim modeller and fixer chosen (`settings`: simSettings now).
   */
  static simRefusal(build, settings) {
    const record = build.build;
    if (build.spec?.kind !== 'line' || record?.kind !== 'line') return 'Only a line build has a simulation.';
    if (record.status === 'running') return 'The build is still running.';
    if (record.steps.at(-1).status !== 'passed') return 'The line hasn\'t passed its check: there is no line to model yet.';
    if (!settings.on) return `${settings.why[0].toUpperCase()}${settings.why.slice(1)}`;
    return null;
  }

  /** Readies the record for Model again: the build runs again, the simulation alone. */
  static simStart(build, settings) {
    const record = build.build;
    record.limit = null;
    Object.assign(record, { status: 'running', finishedAt: null, retry: { key: 'sim', plan: [], at: new Date().toISOString() } });
    record.sim = simWaiting(settings, record.sim);
  }

  /** Model again: the simulation, then the build finishes as before. */
  async simAgain() {
    if (!(await this.simulate())) return;
    this.finish();
  }

  get stopped() {
    return this.record.status !== 'running';
  }

  begin(index) {
    const step = this.record.steps[index];
    Object.assign(step, { status: 'running', startedAt: new Date().toISOString() });
    this.record.now = index;
    this.record.events = [];
    this.record.lines = [];
    this.record.run = null;
    this.pipeline.progress(this.build, `${step.code === 'Line' ? 'Joining the line' : `Building ${step.code === 'Product' ? 'the product' : `${step.code} ${step.name}`}`} (${index + 1} of ${this.record.steps.length}).`);
    this.pipeline.publish(this.build);
    return step;
  }

  end(step, status, extra = {}) {
    Object.assign(step, { status, finishedAt: new Date().toISOString(), events: this.record.events.slice(-40), ...extra });
    this.total();
    this.pipeline.publish(this.build);
  }

  /** The build's cost: every step's builds and reviews, earlier tries included. */
  total() {
    this.record.costUsd = this.record.steps.reduce((sum, item) => sum + (item.costUsd ?? 0) + (item.earlierCostUsd ?? 0) + reviewCost(item.review), 0) + simCost(this.record.sim);
  }

  /** The steps after `index` that never ran. */
  skipFrom(index, why) {
    this.record.steps.slice(index).forEach((step) => {
      if (step.status === 'waiting') Object.assign(step, { status: 'skipped', result: { why } });
    });
  }

  finish() {
    const record = this.record;
    record.now = null;
    record.finishedAt = new Date().toISOString();
    // A step tried again while the build waited: it waits again.
    if (record.status === 'running' && record.waits) {
      Object.assign(record, { status: 'waiting', finishedAt: null });
      this.freshWaits();
      return;
    }
    if (record.status === 'running') record.status = record.steps.every((step) => step.status === 'passed') ? 'passed' : 'failed';
    record.result = { line: record.steps.at(-1).result };
  }

  // ---- Where the build waits for the user (part 2 of the plan) ---------------------------------

  /** The build stops here until "go on"; `plan`: the steps still to run. Nothing runs meanwhile. */
  waitFor(key, plan) {
    Object.assign(this.record, { status: 'waiting', now: null, waits: { key, plan, why: '', at: new Date().toISOString() } });
    this.freshWaits();
    this.pipeline.progress(this.build, this.record.waits.why);
    this.pipeline.publish(this.build);
  }

  /** An edit in the line being built that is still made, or waits for "Keep": it holds up the joining. */
  editOpen() {
    return Boolean(this.pipeline?.openEdit?.(this.build));
  }

  /** What the wait is for, in words, as the lists stand now. */
  freshWaits() {
    const { waits, steps } = this.record;
    if (waits.key === 'product') waits.why = steps[0].status === 'passed' ? 'The product is ready to look at. Every station builds on it, so the build waits for you.' : 'The product has to pass its check before any station can be built on it.';
    else {
      const left = LineBuild.unfinished(this.record);
      waits.why = left.length ? `${left.map(({ code, review }) => `${code} has ${[review.counts.open && `${review.counts.open} open problem${review.counts.open === 1 ? '' : 's'}`, review.counts.questions && `${review.counts.questions} question${review.counts.questions === 1 ? '' : 's'}`].filter(Boolean).join(' and ')}`).join(', ')}. The line waits for you.` : this.editOpen() ? 'You are editing a part. Keep the change or not, then the line is joined.' : 'Every station is finished. The line can be joined.';
    }
  }

  /** The built stations with something open, or a question for the user. */
  static unfinished(record) {
    return record.steps.slice(1, -1).filter((step) => step.status === 'passed' && step.review?.counts && !step.review.counts.finished);
  }

  static goOnRefusal(build) {
    const record = build.build;
    if (record?.kind !== 'line' || record.status !== 'waiting') return 'This build isn\'t waiting for you.';
    if (record.steps[0].status !== 'passed') return 'The product hasn\'t passed, and every station builds on it: build it again first.';
    return null;
  }

  static goOnStart(build) {
    const record = build.build;
    const { key, plan } = record.waits;
    Object.assign(record, { status: 'running', finishedAt: null, waits: null, limit: null, went: { ...(record.went ?? {}), [key]: new Date().toISOString() } });
    return plan;
  }

  /** "Looks good, go on": the steps that were still to run. */
  async goOn(plan) {
    return this.record.runsOn === 'mock' ? this.replaySteps(plan) : this.runSteps(plan);
  }

  /** Whether the build stops before the step at `index` of its plan. */
  stopsBefore(key) {
    return Boolean(this.record.stops) && !this.record.waits && !this.record.went?.[key];
  }

  // ---- The list of problems (agent/review/problems.mjs) ----------------------------------------

  /** A step's problems.json, in its review's record. */
  static listFile(step) {
    return step.review?.loop ? path.join(REPO, step.review.loop, 'problems.json') : null;
  }

  /** The list as it stands now, on the step, for the page. */
  static readProblems(step) {
    const file = LineBuild.listFile(step);
    const list = file && readList(file);
    if (!list) return null;
    Object.assign(step.review, { problems: list.problems, counts: counts(list), pictures: step.review.pictures });
    // The report is long, and it doesn't change while the loop goes on.
    if (!step.review.pictures || step.review.finishedAt) step.review.pictures = LineBuild.readPictures(step.review.loop) ?? step.review.pictures;
    return list;
  }

  /**
   * The pictures the reviewer looked at in its first look, for the page: one of each thing it
   * judged, then more of them, MOST_PICTURES at most. Null when this loop took none.
   */
  static readPictures(loop) {
    const shots = path.join(REPO, loop, 'find', 'shots');
    if (!existsSync(shots)) return null;
    const file = readdirSync(shots).map((name) => path.join(shots, name, 'report.json')).find((name) => existsSync(name));
    const review = file && readJson(file)?.review;
    if (!Array.isArray(review)) return null;
    const seen = new Set();
    const all = review.flatMap(({ text, screenshots }) => (screenshots ?? []).map((shot, nth) => ({ shot, nth, what: text })))
      .sort((a, b) => a.nth - b.nth)
      .map(({ shot, what }) => ({ file: shot.file && path.join(path.dirname(file), path.basename(shot.file)), time: shot.time ?? null, cam: shot.cam ?? null, what: what ?? null }))
      .filter((shot) => shot.file && !seen.has(shot.file) && seen.add(shot.file) && existsSync(shot.file));
    return all.length ? all.slice(0, MOST_PICTURES).map((shot) => ({ ...shot, file: rel(shot.file) })) : null;
  }

  /**
   * What the user says about a step's problems ({ step, do: words | reopen | fine | add, id, text,
   * where, time }). Quick, and possible while other steps build; not while this one is reviewed.
   */
  static tell(build, body) {
    const record = build.build;
    const step = record?.steps?.find((item) => item.key === body.step);
    if (!step || step.key === 'product') throw new Error('Choose a station of this line.');
    if (record.runsOn === 'mock') throw new Error('This build is a saved run: no fixer works on it. Build the line on a model to have a problem fixed.');
    if (step.status !== 'passed') throw new Error(`${step.code} isn't built yet.`);
    if (step.review?.status === 'running') throw new Error(`${step.code} is being reviewed now: wait for it to finish.`);
    const action = Object.hasOwn(USER_ACTIONS, body.do) ? USER_ACTIONS[body.do] : null;
    if (!action) throw new Error(`Unknown: ${body.do}.`);
    const list = LineBuild.ownList(step);
    action(list, body);
    LineBuild.saveList(step, list);
    if (record.waits) new LineBuild(null, build).freshWaits();
  }

  /** The step's list, or a new one in a record of its own (a station that was never reviewed). */
  static ownList(step) {
    const list = LineBuild.readProblems(step);
    if (list) return list;
    const loop = path.join(REPO, 'agent/review/runs/loop', `${step.id ?? step.key}-${localStamp()}`);
    mkdirSync(loop, { recursive: true });
    step.review = { status: 'handedOver', rounds: [], end: null, costUsd: 0, earlierCostUsd: reviewCost(step.review), tries: step.review?.tries ?? 0, why: step.review?.why ?? null, loop: rel(loop) };
    return newList(step.id ?? step.key);
  }

  static saveList(step, list) {
    writeList(LineBuild.listFile(step), list);
    LineBuild.readProblems(step);
    step.review.status = step.review.counts.finished ? 'accepted' : 'handedOver';
  }

  /**
   * The product changed after stations were built: every finished one (but `except`) runs its
   * checks and the contact check again, on this computer. What no longer fits joins its list.
   * False when the user stopped it.
   */
  async recheckStations(why, except = null, { only = null, aside = false } = {}) {
    const { record, build } = this;
    for (const step of record.steps.slice(1, -1)) {
      if (step.status !== 'passed' || step.key === except?.key || (only && step !== only) || (aside && step.review?.status === 'running')) continue;
      this.pipeline.progress(build, `${why} Checking ${step.code} again with it.`);
      const out = path.join(this.runs, `${record.line}-${step.folder}-recheck-${localStamp()}`, 'verify-out');
      mkdirSync(out, { recursive: true });
      const report = await this.recheckStation(step, out, aside ? 'recheck' : 'build');
      if (aside ? record.status === 'stopped' : this.stopped) return false;
      const list = LineBuild.ownList(step);
      const before = counts(list).open;
      // A station of an older build may have contacts nobody had measured: they are found now.
      addMeasured(list, report);
      LineBuild.saveList(step, list);
      step.recheck = { at: new Date().toISOString(), why, fits: counts(list).open === before, found: counts(list).open - before };
      this.pipeline.publish(build);
    }
    return true;
  }

  /**
   * The same beside the build, which goes on: the user changed the product's shape. A second change
   * meanwhile checks them all once more; the line waits for it (rechecked).
   */
  recheckBeside(why) {
    const { record, build } = this;
    const at = record.steps.find((step) => step.status === 'running');
    if (at?.folder) at.productChanged = true; // it is built from the product as it was
    const running = beside.get(build.id);
    if (running) { running.again = true; return; }
    const job = { again: false };
    beside.set(build.id, job);
    build.recheck = { lines: [] };
    job.done = (async () => {
      do {
        job.again = false;
        if (!(await this.recheckStations(why, null, { aside: true }))) break;
      } while (job.again);
    })().catch((error) => { build.error = `The stations could not be measured again: ${error.message}`; }).finally(() => {
      beside.delete(build.id);
      delete build.recheck;
      if (record.waits) this.freshWaits();
      this.pipeline.publish(build);
    });
  }

  /** Once the stations that are measured beside the build are done. */
  async rechecked() {
    const job = beside.get(this.build.id);
    if (!job) return;
    this.pipeline.progress(this.build, 'Measuring the stations again with the changed product, before the line is joined.');
    await job.done;
  }

  async recheckStation(step, out, stage = 'build') {
    const code = await this.pipeline.spawnScript(this.build, stage, [
      '-c', 'exec node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/verify-station.mjs "$@"', 'verify',
      step.id, '--contact', '--t', '5', '--cam', 'iso', '--out', out,
    ], { ...process.env }, () => {});
    return readJson(path.join(out, step.id, 'report.json')) ?? { problems: [{ check: 'opens', message: `the station can't be checked (npm run verify exited ${code})` }] };
  }

  // ---- Live --------------------------------------------------------------------------------

  async live() {
    const { record, build } = this;
    const folder = path.join(this.generated, record.line);
    mkdirSync(folder, { recursive: true });
    writeLineSpec(folder, build.spec.current, stationSpecsOf(build.spec));
    // The product, each station in line order, then the line.
    return this.runSteps(record.steps.map((step, i) => i));
  }

  /**
   * Runs the steps at `indices` in order (a whole build, or a try of one step), then finishes the
   * record. A product that fails skips the steps after it: every station builds on it. A station
   * that fails doesn't stop the others.
   */
  async runSteps(indices) {
    const { record } = this;
    const isLast = (i) => i === record.steps.length - 1;
    for (const [at, i] of indices.entries()) {
      const step = record.steps[i];
      if (step.status === 'skipped') continue;
      if (isLast(i) && !record.waits) {
        // The last try for what two were not enough for, before the line is joined.
        if (!(await this.lastTry())) return;
        await this.rechecked();
        if (this.stopped) { this.finish(); this.pipeline.publish(this.build); return; }
        if (this.stopsBefore('line') && this.editOpen()) { this.waitFor('line', indices.slice(at)); return; }
      }
      if (record.limit && this.skipForLimit(i)) continue;
      this.begin(i);
      const kind = step.key === 'product' ? 'product' : step.key === 'line' ? 'line' : 'station';
      const go = await (kind === 'product' ? this.buildProduct(step) : kind === 'line' ? this.checkLine(step) : this.buildStation(step));
      if (!go) return; // stopped: halt() has finished the record
      if (kind === 'product' && step.status !== 'passed') this.skipFrom(i + 1, 'The product failed its check, and every station builds on it.');
      // A station or the line that passed is reviewed right away (a failed one goes to Try again).
      if (kind !== 'product' && step.status === 'passed' && !(await (record.limit ? this.skipReview(step) : this.reviewStep(step)))) return;
      // One that failed its checks is repaired the same way, instead of stopping there.
      if (kind === 'station' && step.status === 'failed' && this.repairable(step) && !(await this.repair(step))) return;
      if (step.status === 'passed') step.look = { at: new Date().toISOString() }; // ready to look at
      if (step.productChanged) {
        delete step.productChanged;
        if (step.status === 'passed' && !(await this.recheckStations('You changed the product while it was built.', null, { only: step }))) return;
      }
      const rest = indices.slice(at + 1);
      if (kind === 'product' && step.status === 'passed') {
        if (record.waits && !(await this.recheckStations('The product was built again.'))) return;
        if (rest.length && this.stopsBefore('product')) { this.waitFor('product', rest); return; }
      }
    }
    // A line that passed is modelled before the build ends (a try that rebuilt it, again).
    if (indices.includes(record.steps.length - 1) && !(await this.simulate())) return;
    this.finish();
  }

  /** One try for what the user added since a station's review ended, from its own list. False when stopped. */
  async lastTry() {
    const { record } = this;
    if (!record.reviews?.on) return true;
    for (const step of record.steps.slice(1, -1)) {
      if (step.status !== 'passed' || !step.review?.counts?.open || step.review.lastTry || record.limit || !LineBuild.saidSince(step.review)) continue;
      if (!(await this.reviewStep(step, { again: true, last: true }))) return false;
      step.review.lastTry = true;
    }
    return true;
  }

  /** Whether the user said something about an open problem after the review ended: it was not tried yet. */
  static saidSince({ problems = [], finishedAt }) {
    const since = Date.parse(finishedAt ?? 0);
    return problems.some(({ state, source, tries, words, reopened }) => state === 'open' && ((source === 'you' && !tries.length) || [words?.at(-1)?.at, reopened].some((at) => at && Date.parse(at) > since)));
  }

  /** A failed station the loop can mend: its code is there, and it was its checks that failed. */
  repairable(step) {
    return Boolean(this.record.reviews?.on && !this.record.limit && !this.stopped && step.result?.report && existsSync(path.join(this.generated, this.record.line, step.folder, 'manifest.js')));
  }

  /** The review loop on a station that failed its build check; it passes when its checks do. False when stopped. */
  async repair(step) {
    if (!(await this.reviewStep(step, { repair: true }))) return false;
    if (!step.review?.loop) return true;
    const out = path.join(this.runs, `${this.record.line}-${step.folder}-repaired-${localStamp()}`, 'verify-out');
    mkdirSync(out, { recursive: true });
    const report = await this.recheckStation(step, out);
    if (this.stopped) { this.halt(step); return false; }
    const compact = this.pipeline.compactReport(report);
    const ok = report.passed === true && compact.criteria.every((criterion) => criterion.result !== 'fail');
    Object.assign(step, { status: ok ? 'passed' : 'failed', repaired: ok });
    step.result = { ...step.result, report: compact };
    this.pipeline.publish(this.build);
    return true;
  }

  /**
   * The document is what is wrong: the document writer changes that station's document, once, and the
   * station is measured against it. True when the fixer has something to match now. When the writer
   * can't without changing what was asked for, it stays a question for the user.
   */
  async mendDocument(step) {
    const { record, build } = this;
    const wrong = ({ state, ask }) => state === 'found' && ask === 'document';
    const list = LineBuild.readProblems(step);
    const those = list?.problems.filter(wrong) ?? [];
    if (!those.length || step.documentChange || record.limit || !this.pipeline.changeStationDocument) return false;
    this.pipeline.progress(build, `${step.code}'s document can't be built as it says: the document writer changes it.`);
    this.pipeline.publish(build);
    let change;
    try {
      change = await this.pipeline.changeStationDocument(build, step.key, those.map(({ what, tries, fix }) => `- ${what}${tries.at(-1)?.did ? ` (${tries.at(-1).did})` : fix ? ` (${fix})` : ''}`).join('\n'));
    } catch (error) {
      change = { ok: false, why: error.message };
    }
    if (this.stopped) return false;
    step.documentChange = { at: new Date().toISOString(), ...change };
    this.total();
    this.pipeline.publish(build);
    if (!change.ok) return false;
    const folder = path.join(this.generated, record.line);
    const specs = stationSpecsOf(build.spec);
    writeLineSpec(folder, build.spec.current, specs);
    writeFileSync(path.join(folder, step.folder, 'spec.json'), `${JSON.stringify(specs[step.key], null, 2)}\n`);
    // Measured against the new document: that is what the fixer starts from, and what its proof is held against.
    const out = path.join(REPO, step.review.loop, 'document', 'shots');
    mkdirSync(out, { recursive: true });
    addMeasured(list, await this.recheckStation(step, out));
    if (this.stopped) return false;
    list.problems.filter(wrong).forEach((one) => {
      Object.assign(one, { state: 'open', ask: null });
      (one.words ??= []).push({ text: `The document was changed for this. It says now: ${change.lines.join('; ')}. Make the station match it.`, at: step.documentChange.at });
    });
    LineBuild.saveList(step, list);
    return true;
  }

  /** "Skip review": readies the running review of step `key` for being stopped by the user. */
  static skipStart(build, key) {
    const record = build.build;
    const step = record?.steps?.find((item) => item.key === key);
    if (record?.kind !== 'line' || record.status !== 'running' || step?.review?.status !== 'running') throw new Error('Nothing is being reviewed there now.');
    if (!step.review.byYou) step.review.byYou = new Date().toISOString();
    return step;
  }

  /** After a skipped review: what code measures always counts, also when the review had not come to it yet. */
  async skipped(step) {
    const { review } = step;
    let list = LineBuild.readProblems(step);
    if (!list?.contactChecked && step.key !== 'line') {
      this.pipeline.progress(this.build, `You skipped ${step.code}'s review. Its checks by code still run.`);
      const out = path.join(this.runs, `${this.record.line}-${step.folder}-skipped-${localStamp()}`, 'verify-out');
      mkdirSync(out, { recursive: true });
      const report = await this.recheckStation(step, out);
      if (this.stopped) return;
      list ??= LineBuild.ownList(step);
      addMeasured(list, report);
      writeList(LineBuild.listFile(step), list);
      LineBuild.readProblems(step);
    }
    Object.assign(step.review, { status: 'skipped', byYou: review.byYou, why: 'Accepted by you, not reviewed', limit: null, now: null, finishedAt: new Date().toISOString() });
  }

  /**
   * The Claude limit is reached: a step that needs an agent doesn't start. The first one is marked
   * stopped, so "Try again" on it builds it and all the later ones. The line check needs no agent
   * and still runs when every station is there. True when the step at `index` was passed over.
   */
  skipForLimit(index) {
    const { steps, limit } = this.record;
    const step = steps[index];
    if (step.key === 'line' && steps.slice(0, index).every((item) => item.status === 'passed')) return false;
    const first = !steps.some((item) => item.limited);
    Object.assign(step, { status: first ? 'stopped' : 'skipped', limited: true, result: { why: `${limit.why} ${first ? 'Try again then: the later steps follow by themselves.' : 'It is built when the step before it is tried again.'}` } });
    this.pipeline.publish(this.build);
    return true;
  }

  /** A built step whose review can't run now: it stays built, and Review again is offered. */
  skipReview(step) {
    const { limit } = this.record;
    step.review = { status: 'failed', why: `${limit.why} Not reviewed yet: press Review again then.`, limit, rounds: [], end: null, costUsd: 0, earlierCostUsd: reviewCost(step.review), tries: step.review?.tries ?? 0, loop: step.review?.loop ?? null };
    LineBuild.readProblems(step);
    this.pipeline.publish(this.build);
    return true;
  }

  // ---- The visual review (step 1.6) -----------------------------------------------------------

  /**
   * The review → fix loop on a built station, or on the whole line: run-loop.sh, pointed at the
   * station's id (its spec found by id, plus line/review/<code>.json when it needs the contact
   * check) or at the line (its review document line/review/line.json). Its rounds go into
   * step.review. `again`: goes on from the step's own list, when it has one, without a new full
   * review; `last`: one try only. False when the user stopped it.
   */
  async reviewStep(step, { again = false, last = false, repair = false } = {}) {
    const { record, build } = this;
    const settings = record.reviews ?? reviewSettings(null, null, null);
    const earlierCostUsd = reviewCost(step.review);
    if (!settings.on) {
      step.review = { status: 'skipped', why: settings.why, costUsd: 0, earlierCostUsd };
      this.pipeline.publish(build);
      return true;
    }
    const isLine = step.key === 'line';
    const index = record.steps.indexOf(step);
    const earlier = step.review?.loop ?? null;
    step.review = {
      status: 'running', why: null, runsOn: settings.runsOn, reviewer: settings.reviewer, reviewerEffort: settings.reviewerEffort, fixer: settings.fixer, fixerEffort: settings.fixerEffort,
      loop: null, rounds: [], end: null, costUsd: 0, earlierCostUsd, startedAt: new Date().toISOString(), finishedAt: null,
      tries: (step.review?.tries ?? 0) + 1, lastTry: last || undefined,
    };
    const from = again && earlier && existsSync(path.join(REPO, earlier, 'problems.json')) ? earlier : null;
    if (from) Object.assign(step.review, { loop: from, going: true });
    Object.assign(record, { now: index, events: [], lines: [], run: null });
    this.pipeline.progress(build, repair ? `${step.code} ${step.name} was built, but its checks fail: they are being mended.` : last ? `What you said about ${step.code} ${step.name} is mended before the line is joined.` : `Reviewing ${isLine ? 'the whole line' : `${step.code} ${step.name}`}: pictures and measurements, one review, then the fixer for what is confirmed.`);
    this.pipeline.publish(build);

    const folder = path.join(this.generated, record.line);
    const specs = stationSpecsOf(build.spec);
    const relative = (file) => path.relative(REPO, file);
    let slug;
    let env;
    try {
      if (isLine) {
        const data = readJson(path.join(folder, 'line/line.json'));
        if (!data) throw new Error('line/line.json is missing');
        const document = writeWholeLineReview(folder, { lineSpec: build.spec.current, data, stationSpecs: specs, repo: REPO });
        slug = record.line;
        env = {
          REVIEW_SPEC: path.join(REPO, document),
          // The whole run, as the line check: the panel and the report are the finished line's.
          // More stations take longer to draw, to look at and to mend.
          FIND_MINUTES: String(30 + 5 * data.stations.length),
          LOOK_SHOTS_MINUTES: String(15 + 3 * data.stations.length),
          REVIEW_MINUTES: '12',
          LOOK_MINUTES: '4',
          FIX_MINUTES: '15',
          FIX_AGAIN_MINUTES: '10',
          LOOP_CLEAN: String(15 + 2 * data.stations.length),
          LOOP_FEW: String(30 + 2 * data.stations.length),
          LOOP_MANY: String(40 + 2 * data.stations.length),
          VERIFY_OPEN_SECONDS: String(300 + 60 * data.stations.length),
          REVIEW_VERIFY_ARGS: `--review-criteria ${relative(path.join(REPO, document))} --review-views 2 --run ${data.expectedRunSeconds}`,
          FIX_FOLDER: record.line,
        };
      } else {
        const extra = writeStationReview(folder, step.code, specs[step.key], REPO);
        slug = step.id;
        env = { REVIEW_VERIFY_ARGS: ['--review-views 2', extra ? `--review-criteria ${extra}` : ''].filter(Boolean).join(' '), FIX_FOLDER: `${record.line}/${step.folder}` };
      }
    } catch (error) {
      Object.assign(step.review, { status: 'failed', why: `The program couldn't write what the reviewer judges: ${error.message}.`, finishedAt: new Date().toISOString() });
      this.pipeline.publish(build);
      return true;
    }
    const product = path.join(folder, 'product');
    const productBefore = folderKey(product);
    const code = await this.pipeline.runReviewLoop(build, 'build', step.review, slug, {
      ...process.env, ...env, ...(last ? { MAX_FIX_ROUNDS: '1' } : {}), ...(from ? { REVIEW_CONTINUE: path.join(REPO, from) } : {}), FIX_LINE: record.line, REVIEW_EFFORT: settings.reviewerEffort ?? '', PILOT_EFFORT: settings.fixerEffort ?? '',
    }, `${record.line} ${step.code}`);
    const review = step.review;
    review.finishedAt = new Date().toISOString();
    review.now = null;
    LineBuild.readProblems(step);
    this.total();
    if (this.stopped) {
      review.status = 'stopped';
      this.skipFrom(0, 'The build was stopped.');
      this.finish();
      this.pipeline.publish(build);
      return false;
    }
    if (review.byYou) {
      await this.skipped(step);
      if (this.stopped) { this.finish(); this.pipeline.publish(build); return false; }
      this.pipeline.publish(build);
      return true;
    }
    review.status = review.end ? (review.end.accepted ? 'accepted' : 'handedOver') : 'failed';
    if (!review.end) review.why ??= stoppedEarly(record.lines, code);
    // The Claude limit ends every later agent run too: runSteps stops asking for them.
    if (review.limit) record.limit = { ...review.limit, why: review.why };
    this.pipeline.publish(build);
    if (!isLine && !review.limit && (await this.mendDocument(step))) return this.reviewStep(step, { again: true });
    if (this.stopped) { this.skipFrom(0, 'The build was stopped.'); this.finish(); this.pipeline.publish(build); return false; }
    // The product's fixer worked: the other finished stations are drawn from it too.
    if (folderKey(product) !== productBefore && !(await this.recheckStations('The product was mended.', isLine ? null : step))) return false;
    // The fixer changed stations of the line: check the whole line again (its review is kept).
    if (isLine && (review.end?.fixRounds ?? 0) > 0) {
      const kept = step.review;
      step.status = 'running';
      Object.assign(record, { events: [], lines: [] });
      this.pipeline.progress(build, 'Checking the whole line again, with the fixer\'s changes.');
      this.pipeline.publish(build);
      if (!(await this.checkLine(step))) return false;
      step.review = kept;
      this.pipeline.publish(build);
    }
    return true;
  }

  /** The product step: one Builder run, then the product's own check. False when stopped. */
  async buildProduct(step) {
    const { record } = this;
    const folder = path.join(this.generated, record.line);
    const run = await this.pilot(step, ['--line', record.line, '--product'], 'product');
    if (this.stopped) {
      this.halt(step);
      return false;
    }
    const check = run.runDir ? readJson(path.join(run.runDir, 'verify-out/product/report.json')) : null;
    const ok = run.summary?.exitStatus === 0 && check?.passed === true;
    this.end(step, ok ? 'passed' : 'failed', {
      result: { ...(step.result ?? {}), summary: run.summary, report: check ? { passed: check.passed, problems: check.problems ?? [], stages: check.stages ?? [] } : null, notes: readText(path.join(folder, 'product/NOTES.md')), doc: readText(path.join(folder, 'product/PRODUCT.md')) },
    });
    return true;
  }

  /** A station step: one Builder run with the product mounted, checked by npm run verify. False when stopped. */
  async buildStation(step) {
    const { record, build } = this;
    const folder = path.join(this.generated, record.line);
    const specs = stationSpecsOf(build.spec);
    const specFile = path.join(this.pipeline.store.folder(build.id), `spec.${step.key}.approved.json`);
    if (!existsSync(specFile)) writeFileSync(specFile, `${JSON.stringify(specs[step.key], null, 2)}\n`);
    const run = await this.pilot(step, ['--line', record.line, '--station', specFile], step.code);
    if (this.stopped) {
      this.halt(step);
      return false;
    }
    const report = run.runDir ? readJson(path.join(run.runDir, 'verify-out', step.id, 'report.json')) : null;
    const compact = report ? this.pipeline.compactReport(report) : null;
    const ok = run.summary?.exitStatus === 0 && report?.passed && (compact?.criteria ?? []).every((criterion) => criterion.result !== 'fail');
    this.end(step, ok ? 'passed' : 'failed', {
      result: { ...(step.result ?? {}), summary: run.summary, report: compact, notes: readText(path.join(folder, step.folder, 'NOTES.md')), shots: report ? this.pipeline.reportShots(report, run.runDir, step.id) : [] },
    });
    return true;
  }

  /**
   * The line step: writes line/manifest.js and line.json, then checks the whole line with npm run
   * verify. False when the user stopped it (the record is then already finished as stopped).
   */
  async checkLine(lineStep) {
    const { record, build } = this;
    const spec = build.spec;
    const folder = path.join(this.generated, record.line);
    const specs = stationSpecsOf(spec);
    let data;
    try {
      ({ data } = writeLineFiles(folder, { slug: record.line, lineSpec: spec.current, stationSpecs: specs }));
    } catch (error) {
      this.end(lineStep, 'failed', { result: { why: `The program couldn't write the line: ${error.message}.` } });
      return true;
    }
    const seconds = data.expectedRunSeconds;
    // A run record like the builder's (agent/pilot/runs/, which the page may show files from).
    const runDir = path.join(this.runs, `${record.line}-line-${localStamp()}`);
    const out = path.join(runDir, 'verify-out');
    mkdirSync(out, { recursive: true });
    lineStep.run = rel(runDir);
    const times = [Math.max(5, Math.round(seconds * 0.2)), Math.round(seconds * 0.55)];
    const code = await this.pipeline.spawnScript(build, 'build', [
      '-c', 'exec node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/verify-station.mjs "$@"', 'verify',
      record.line, '--run', String(seconds), '--t', times.join(','), '--cam', 'iso,top', '--out', out,
    ], { ...process.env, VERIFY_OPEN_SECONDS: String(300 + 60 * data.stations.length) }, () => {});
    if (this.stopped) {
      this.halt(lineStep);
      return false;
    }
    const report = readJson(path.join(out, record.line, 'report.json'));
    const compact = report ? { ...this.pipeline.compactReport(report), line: report.line ?? null, error: report.error ?? null } : null;
    this.end(lineStep, report?.passed ? 'passed' : 'failed', {
      result: {
        report: compact,
        data: { belts: data.belts, stations: data.stations, runSize: data.runSize, expectedRunSeconds: seconds, template: data.template },
        shots: report ? this.pipeline.reportShots(report, out, record.line, out) : [],
        why: report ? null : `The line check ended without a report: ${firstProblem(record.lines) ?? `npm run verify exited ${code}`}`,
      },
    });
    return true;
  }

  /**
   * A step's Builder run, and once more when it broke off for a technical reason (Docker, the
   * connection, a script): its folder goes aside first. The Claude limit and a refused sign-in are
   * not tried again; a station that fails its checks isn't either (that is Try again's).
   */
  async pilot(step, args, what) {
    let run = await this.pilotOnce(step, args, what);
    if (run.problem?.kind === 'broken' && !this.stopped) {
      this.pipeline.progress(this.build, `${step.code}: ${run.problem.why} Trying once more.`);
      step.earlierCostUsd = (step.earlierCostUsd ?? 0) + (step.costUsd ?? 0);
      step.earlierRun = step.run ?? step.earlierRun ?? null;
      Object.assign(step, { run: null, costUsd: 0, result: null });
      this.moveAside(step);
      run = await this.pilotOnce(step, args, what);
    }
    if (run.problem && !this.stopped) {
      const { why, limit } = reviewEnding({ ...run.problem, reason: run.problem.kind });
      step.result = { ...(step.result ?? {}), why };
      if (limit) {
        this.record.limit = { ...limit, why };
        step.limited = true;
      }
    }
    return run;
  }

  /** One run-pilot.sh run for a step: its record, transcript tail, summary and ledger entry. */
  async pilotOnce(step, args, what) {
    const { record, build } = this;
    let tail = null;
    const env = { ...process.env, PILOT_EFFORT: record.effort ?? '' };
    const code = await this.pipeline.spawnScript(build, 'build', ['agent/pilot/run-pilot.sh', record.model, ...args], env, (line) => {
      const match = line.match(/Record: (.+)$/); // the path may hold spaces
      if (match && !step.run) {
        step.run = rel(match[1]);
        record.run = step.run;
        tail = this.pipeline.tailTranscript(build, record, path.join(match[1], 'transcript.jsonl'));
      }
    });
    tail?.stop();
    const runDir = step.run ? path.join(REPO, step.run) : null;
    const summary = runDir ? readSummary(readText(path.join(runDir, 'summary.txt'))) : null;
    const problem = !summary?.model ? { kind: 'broken', why: `The builder didn't start: ${firstProblem(record.lines) ?? `run-pilot.sh exited ${code}`}` }
      : runProblem(readText(path.join(runDir, 'transcript.jsonl')), summary.exitStatus);
    step.costUsd = summary?.costUsd ?? 0;
    step.minutes = summary?.minutes ?? null;
    this.pipeline.ledger(build, { role: 'builder', what: `build ${record.line} ${what}`, model: record.model, effort: record.effort, runsOn: record.runsOn, costUsd: step.costUsd, ms: (step.minutes ?? 0) * 60_000 });
    return { summary, runDir, code, problem };
  }

  /** Stopped by the user: the running step and the rest stay as they are, marked. */
  halt(step) {
    this.end(step, 'stopped');
    this.skipFrom(0, 'The build was stopped.');
    this.finish();
  }

  // ---- Mock (D18) ----------------------------------------------------------------------------

  /**
   * A replay of a saved live line build (agent/mock/builder/<id>.json, kind 'line'): each step
   * plays its own Builder transcript at speed, then ends as it really ended, with its report,
   * notes and screenshots; the line step ends with the line's real check. The record's line is the
   * saved build's (its folder in src/station/generated/), so the twin opens that line. Costs
   * nothing; each step keeps what it cost live (recordedCostUsd).
   */
  async replay() {
    return this.replaySteps(this.record.steps.map((step, i) => i));
  }

  async replaySteps(plan) {
    const { record } = this;
    const { entry, data } = mockSet('builder', record.mock, (set) => set.kind === 'line');
    record.mock = entry.id;
    record.model = data.model;
    record.line = data.line;
    record.station = data.line;
    this.pipeline.startEdits?.(this.build);
    /** The saved step for a step of this build: the same station, else the same place in the line. */
    const savedStep = (step, i) => data.steps.find((saved) => saved.key === step.key) ?? data.steps[i];
    const play = async (saved) => {
      const events = saved?.events ?? [];
      const last = Math.max(1, ...events.map((event) => event.t ?? 0));
      // The step's real length, squeezed: 3 s, plus 0.4 s a minute it really took, at most 12 s.
      const span = Math.min(12_000, 3000 + (saved?.minutes ?? 0) * 400);
      let clock = 0;
      for (const event of events) {
        const due = ((event.t ?? 0) / last) * span * this.pace;
        await wait(Math.max(0, due - clock));
        clock = Math.max(clock, due);
        if (this.stopped) return false;
        this.pipeline.pushEvent(this.build, record, { ...event, replayAt: new Date().toISOString() });
      }
      if (!events.length) await wait(span * this.pace);
      return !this.stopped;
    };
    for (const [at, i] of plan.entries()) {
      if (record.steps[i].key === 'line' && this.stopsBefore('line') && this.editOpen()) return this.waitFor('line', plan.slice(at));
      const step = this.begin(i);
      const saved = savedStep(step, i);
      if (!(await play(saved))) return this.halt(step);
      this.end(step, saved?.status ?? 'failed', {
        minutes: saved?.minutes ?? null,
        result: saved ? { ...structuredClone(saved.result), replayOf: entry.id, recordedCostUsd: saved.costUsd } : { why: `The saved run "${entry.id}" has no step for ${step.code}.` },
        // The saved build has no saved review yet.
        ...(step.key === 'product' ? {} : { review: { status: 'skipped', why: record.reviews?.why ?? 'no review is saved with this run.', costUsd: 0 } }),
      });
      if (step.status === 'passed') step.look = { at: new Date().toISOString() };
      if (step.key === 'product' && step.status === 'passed' && plan.length > at + 1 && this.stopsBefore('product')) return this.waitFor('product', plan.slice(at + 1));
    }
    this.pipeline.ledger(this.build, { role: 'builder', what: 'line build (replay)', model: `mock:${entry.id}`, runsOn: 'mock', costUsd: 0 });
    // The simulation runs for real on the saved line (its own saved set when it is on Mock).
    if (!(await this.simulate())) return undefined;
    this.finish();
    // What the user changed while it ran: the line with it, beside the saved one.
    this.pipeline.saveLook?.(this.build);
    return undefined;
  }

  // ---- The simulation (simulation crew, batch 5) ---------------------------------------------

  /**
   * Models the line (the record's header comment): params.json, the 3D line's own run, then the
   * Sim modeller → Sim validator → Sim fixer loop. Fills record.sim. False when the user stopped
   * it (the record is then finished as stopped).
   */
  async simulate() {
    const { record, build } = this;
    // A simulation that ran before (a try that rebuilt the line) starts again, keeping its cost.
    const before = record.sim;
    const sim = before?.status === 'waiting' ? before : simWaiting(before ?? simSettings(null, null), before);
    record.sim = sim;
    const skip = (why) => {
      Object.assign(sim, { status: 'skipped', why, finishedAt: new Date().toISOString() });
      this.pipeline.publish(build);
      return true;
    };
    if (record.steps.at(-1).status !== 'passed') return skip('The line didn\'t pass its check, so there is no line to model yet.');
    if (record.limit && sim.runsOn !== 'mock') return skip(`${record.limit.why} Press Model again then.`);
    if (!sim.on) return skip(`${sim.why[0].toUpperCase()}${sim.why.slice(1)}`);
    const onMock = sim.runsOn === 'mock';
    if (onMock && !(mockSets().simModeller ?? []).some((set) => set.line === record.line)) {
      return skip(`There is no saved simulation of the line "${record.line}": put the Sim modeller and fixer on a model to model this line.`);
    }
    Object.assign(sim, { status: 'running', why: null, phase: 'params', tries: sim.tries + 1, startedAt: new Date().toISOString() });
    Object.assign(record, { now: null, events: [], lines: [], run: null });
    const folder = path.join(this.pipeline.store.folder(build.id), 'sim');
    sim.folder = rel(folder);
    const lineFolder = path.join(this.generated, record.line);
    try {
      // 1. params.json, from line.json and the approved specs.
      this.pipeline.progress(build, 'Simulation: writing params.json from line.json and the approved specs.');
      this.pipeline.publish(build);
      const { lineJson, lineSpec, stationSpecs } = loadLine(lineFolder);
      const params = buildParams({ lineJson, lineSpec, stationSpecs });
      sim.params = {
        runSize: params.runSize,
        stations: params.stations.map((station) => ({ id: station.id, code: station.code, name: station.name, idealCycle: idealCycle(station), breakdowns: station.breakdowns.length, scrapRate: station.scrapRate })),
        belts: params.belts.length,
        shift: params.operations.shift,
        target: params.operations.target,
      };

      // 2. The 3D line's own run, to compare the model's nominal run with.
      sim.phase = 'recording';
      // (A saved run whose line hasn't changed since it was recorded uses that recording.)
      const kept = onMock ? keptTwin({ lineFolder, params }) : null;
      this.pipeline.progress(build, kept
        ? 'Simulation: using the 3D run recorded for this line, which has not changed since.'
        : `Simulation: the 3D line runs all ${params.runSize} units once without drawing and records what it did. A long line takes several minutes.`);
      this.pipeline.publish(build);
      mkdirSync(folder, { recursive: true });
      const twinFile = path.join(folder, 'twin-nominal.log.json');
      const code = kept ? 0 : await this.pipeline.spawnScript(build, 'build', [
        '-c', 'exec node --no-warnings --import ./agent/spec-writer/register-json.mjs scripts/sim.mjs "$@"', 'sim',
        record.line, '--record-3d', '--twin-out', twinFile,
      ], { ...process.env }, () => {});
      if (this.stopped) return this.simStopped();
      if (kept) copyFileSync(kept, twinFile);
      const twinLog = code === 0 ? readJson(twinFile) : null;
      sim.twin = twinLog
        ? { recorded: true, makespan: twinLog.summary?.makespan ?? null, exited: twinLog.summary?.exited ?? null, events: twinLog.events.length }
        : { recorded: false, why: `The 3D line couldn't record its run: ${firstProblem(record.lines) ?? `npm run sim exited ${code}`}` };

      // 3. The modeller, the validator and the fixer.
      const calls = onMock ? mockSimCalls({ setId: sim.mock, line: record.line, pace: this.pace }) : null;
      if (calls) sim.mock = calls.setId;
      const live = (model, effort, system) => sandboxCall({ pool: this.pipeline.pool, buildId: build.id, model, system, effort, onPreparing: this.pipeline.preparing(build) });
      const write = calls ? calls.write : live(sim.modeller, sim.modellerEffort, modellerPrompt());
      const fix = calls ? calls.fix : live(sim.fixer, sim.fixerEffort, fixerPrompt());
      const who = (role) => (role === 'simModeller' ? 'the Sim modeller' : 'the Sim fixer');
      const result = await modelAndValidate({
        write, fix, lineSpec, stationSpecs, params, twinLog, folder,
        mode: onMock ? 'local' : 'sandbox',
        stopped: () => this.stopped,
        onRound: ({ n, role, phase, round }) => {
          sim.round = n;
          if (phase === 'asking') {
            sim.phase = role === 'simModeller' ? 'modelling' : 'fixing';
            this.pipeline.progress(build, `Simulation: ${who(role)} is ${role === 'simModeller' ? 'writing model.py' : `correcting model.py (fix round ${n} of 2)`}.`);
          } else if (phase === 'validating') {
            sim.phase = 'validating';
            this.pipeline.progress(build, 'Simulation: the Sim validator lints model.py and runs it five times (one a shift).');
          } else {
            sim.rounds.push(round);
            sim.costUsd += round.costUsd;
            this.total();
            this.pipeline.ledger(build, {
              role, what: role === 'simModeller' ? `model ${record.line}` : `fix the model of ${record.line} (round ${n} of 2)`, model: onMock ? `mock:${sim.mock}` : role === 'simModeller' ? sim.modeller : sim.fixer,
              effort: onMock ? null : role === 'simModeller' ? sim.modellerEffort : sim.fixerEffort, runsOn: sim.runsOn, costUsd: round.costUsd, ms: round.ms,
            });
          }
          this.pipeline.publish(build);
        },
      });
      if (result.status === 'stopped' || this.stopped) return this.simStopped();
      Object.assign(sim, { status: result.status, model: result.model, notes: result.notes, validation: result.validation, phase: null });
      if (result.status === 'needsAttention') sim.why = `The Sim validator still finds ${result.validation.problems.length} problem${result.validation.problems.length === 1 ? '' : 's'} after ${result.rounds.length - 1} fix round${result.rounds.length === 2 ? '' : 's'}.`;
      // 4. An accepted model the agents wrote goes beside the line (a Mock's saved one doesn't).
      if (result.status === 'accepted' && !onMock) {
        sim.saved = this.saveModel(folder, lineFolder);
        if (twinLog) keepTwinKey({ lineFolder, params });
      }
    } catch (error) {
      Object.assign(sim, { status: 'failed', why: `The simulation stopped with an error: ${error.message}` });
    }
    Object.assign(sim, { phase: null, finishedAt: new Date().toISOString() });
    this.total();
    this.pipeline.publish(build);
    return true;
  }

  /** Stopped by the user during the simulation: the build finishes as stopped. */
  simStopped() {
    Object.assign(this.record.sim, { status: 'stopped', phase: null, finishedAt: new Date().toISOString() });
    this.total();
    this.finish();
    this.pipeline.publish(this.build);
    return false;
  }

  /** The accepted model's files, copied into src/station/generated/<line>/sim/. */
  saveModel(folder, lineFolder) {
    const to = path.join(lineFolder, 'sim');
    mkdirSync(to, { recursive: true });
    ['model.py', 'params.json', 'twin-nominal.log.json', 'MODEL-NOTES.md', 'validation.json'].forEach((name) => {
      if (existsSync(path.join(folder, name))) copyFileSync(path.join(folder, name), path.join(to, name));
    });
    return rel(to);
  }
}

export { expectedRunSeconds };
