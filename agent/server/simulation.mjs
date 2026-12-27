/*
 * The Simulation step (simulation crew, batches 6 and 7; docs/planning/SimPlan.md): once the Sim validator has
 * accepted a line's model, the page runs experiments on it. Every number is computed by code
 * (sim/twinsim/experiment.py, over many shifts on the same seeds); the Analyst only plans an
 * experiment and explains what came out (agent/sim/analyst.mjs, D48).
 *
 *   simulationRefusal(build)          why the step can't run yet, or null
 *   paramsOf(build)                   the model's params.json with the user's settings applied
 *   checkSettings(input, base)        the settings form, checked by code → { settings, problems }
 *   benchOf(build)                    what a what-if is made from: { params, docs, options, upgrades }
 *                                     (agent/sim/what-if.mjs, upgrades.mjs)
 *   playable(set)                     whether a scenario can be played on the 3D line
 *   simulationView(build)             what the page gets (view(build).simulation)
 *   settleSimulation(build, why)      marks what still runs as failed (an error, a server restart)
 *   scenarioChoices(build, params)    every scenario the page can play or compare (batch 8)
 *   Simulation(pipeline, build)       the actions: saveSettings, overview, whatIf, analystMessage,
 *                                     analystRun, analystRestart, log, shift (batch 8: a whole shift
 *                                     with its minute-by-minute KPIs), saveScenario, forgetScenario,
 *                                     saveUpgrade (a price, its source, the payback limit), optimize,
 *                                     optimizeStop, optimizeWords, optimizeUpgrade (the Optimizer), recheck
 *                                     (a result run again), match (the matching report)
 *   benchAt(build, n)                 benchOf for any version: the Optimizer can start from each
 *
 * build.simulation: { forModel (the accepted model's finishedAt: a new model starts afresh),
 *   settings { operations, economics, line } (null: the documents' numbers, else defaults marked
 *   assumed; line: the rows you set in the input table, agent/sim/inputs.mjs; upgrades: what you set
 *   of the catalogue, by id; paybackLimit: shifts; optimizer: optimizer.mjs), rev (one more each
 *   time the settings change), overview { status, rev, results, error, ms, at },
 *   whatIfs [{ id, by ('you' or 'analyst'), name, why, question, changes, upgrades, price, set, label,
 *   labelWhy, playable, status, rev, runs, run, scenario, base, error }] (the one results list: what
 *   you tried and what the Analyst's plans ran; run: its file in sim/what-ifs/, for "Save as trial"),
 *   analyst { runsOn, model, effort, mock, status (idle, thinking, planned, running, writing,
 *   reported, failed), thread [{ role, text, at, kind }], plan, checks, problems, report, unknown,
 *   rounds, compact, playable, resultIds, rev, why, costUsd }, saved [{ id, n, name, set, changes,
 *   upgrades, playable, from, at }]
 *   (saved scenarios, batch 8: kept when the model changes),
 *   mode ('deterministic', the default, or 'seeds'; sim/KPIS.md, "Two ways to run"), parked
 *   { overview, whatIfs, analyst }, trials [{ name, file, mode, outcome, at }] (the trial records
 *   saved from here, agent/sim/trials.mjs), optimizer { status (running, done, stopped, failed),
 *   stage, done, of, version { n, name }, settings, rev, result (optimizer.mjs resultOf), build
 *   { name, label, why }, skipped, run, four (current, optimized, upgraded, both), error, ms, at },
 *   optimizerWords (a sentence read as settings, waiting for your yes), checked { run id: { same,
 *   differences, at } } (a result run again to see whether it gives the same numbers), matching
 *   { version, rows, mismatches, checked, error, at } (the matching report of the line in use,
 *   agent/sim/layout-diff.mjs) }. Every result carries its `source` (agent/sim/source.mjs): the
 *   version, configuration, mode, seeds, shift, run, model and commit it came from. The Optimizer runs each of
 *   its stages in one mode whatever the page is on, so it is never parked. }
 *
 * Results of two modes are never compared: `overview`, `whatIfs` and `analyst` are always the
 * current mode's, and the other mode's are parked whole until you switch back. The settings and
 * the saved scenarios (changes, not results) are shared.
 *
 * The model runs where the Sim validator ran it: a model the agents wrote in the no-network
 * sandbox, a Mock's saved model (written by the team) on this computer.
 */
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PAYBACK_LIMIT } from '../../src/sim/worth.js';
import { LEAST_WORK, scrapText } from '../../src/spec/rates.js';
import { analystPrompt, analystReport, analystTurn, checkScenario, overviewOf, scenariosOf } from '../sim/analyst.mjs';
import { documentInputs } from '../sim/documents.mjs';
import { checkInputs, completeParams, inputSet, lineInputs } from '../sim/inputs.mjs';
import { applyOverrides, defaultTarget, GENERATED, idealMaximum, loadLine, plannedSeconds, withDocuments } from '../sim/params.mjs';
import { checkStudy, GOALS, goalsOf, leversOf, resultOf, studyOf, studySettings } from '../sim/optimizer.mjs';
import { runExperiment, runModel, runOptimizer } from '../sim/python.mjs';
import { rulesAnalystCall } from '../sim/mock-analyst.mjs';
import { recheck, sourceOf } from '../sim/source.mjs';
import { readStudy, wordsPrompt } from '../sim/study-words.mjs';
import { makeTrial, writeTrial } from '../sim/trials.mjs';
import { checkUpgrade, scenarioOf, upgradeCatalogue } from '../sim/upgrades.mjs';
import { resolveChanges, whatIfOptions } from '../sim/what-if.mjs';
import { activeVersion, versionOf } from './active-version.mjs';
import { mockAnalystCall, mockSets } from './mock.mjs';
import { REPO, sandboxCall } from './sandbox.mjs';

/** Shifts an overview or a what-if runs (the analyst's plan chooses its own). */
export const OVERVIEW_RUNS = 30;
/** How a shift is run: worked out once from the averages, or 30 times with random draws. */
export const RUN_MODES = ['deterministic', 'seeds'];
/** What an experiment in a mode runs, in words. */
const shiftsOf = (mode, runs = OVERVIEW_RUNS) => (mode === 'seeds' ? `${runs} shifts` : 'one exact shift');
/** Results kept in the list of a mode (the oldest goes). */
export const MAX_WHAT_IFS = 12;
/** The Mock Analyst's plain rules (agent/sim/mock-analyst.mjs), on a line with no saved set or another question. */
export const RULES = 'rules';
/** The scenario that is the line without the user's own changes to its numbers. */
const AS_BUILT = 'as-built';
/** The Optimizer checks its winner on shifts it was not chosen on (sim/twinsim/optimize.py). */
const FRESH_SEED = 101;
const now = () => new Date().toISOString();

// ---- The model and its params ---------------------------------------------------------------

/** Why the Simulation step can't run for this build yet, or null. */
export function simulationRefusal(build) {
  const sim = build.build?.sim;
  if (!build.build || build.spec?.kind !== 'line') return 'The Simulation step is for a line: build a line first.';
  if (sim?.status !== 'accepted') return 'Model the line first: the Simulation step opens once the Sim validator accepts the line\'s SimPy model.';
  if (!existsSync(modelFile(build))) return `The accepted model is missing (${activeVersion(build).sim}/model.py): model the line again.`;
  return null;
}

// All of it is the default version's: the line as it was built, until the user makes another one it.
// (Only the Optimizer may start from another version, which is then given as `at`.)
const folderOf = (build, at = activeVersion(build)) => path.join(REPO, at.sim);
const modelFile = (build, at) => path.join(folderOf(build, at), 'model.py');
const modeOf = (build) => activeVersion(build).runsIn;

const paramsCache = new Map();
/** The line's approved documents, or null when its folder is gone. */
function documentsOf(build, at = activeVersion(build)) {
  try { return loadLine(path.join(GENERATED, at.line)); } catch { return null; }
}

/**
 * The model's own params.json (written by the program from line.json and the specs), with what the
 * documents say about the shift and the money laid over it: a file written before the program read
 * them holds the defaults. The file itself is left as it is. Every optional field is filled in.
 */
function baseParams(build, version = activeVersion(build)) {
  const file = path.join(folderOf(build, version), 'params.json');
  const at = statSync(file).mtimeMs;
  const cached = paramsCache.get(file);
  if (cached?.at === at) return cached.params;
  const documents = documentsOf(build, version);
  const stored = JSON.parse(readFileSync(file, 'utf8'));
  const params = completeParams(withDocuments(stored, documents ? documentInputs({ ...documents, order: stored.stations.map((station) => station.id) }) : {}));
  paramsCache.set(file, { at, params });
  return params;
}

/**
 * Where a section's numbers come from once the user saved it: theirs, except the ones they left as
 * the documents have them. `keys` maps each number's name to whether it is unchanged.
 */
const sourcesAfter = (section, unchanged) => Object.fromEntries(Object.entries(unchanged).map(([key, same]) => [key, same && section.sources?.[key] ? section.sources[key] : 'you']));

/** params with the user's settings: what they set is no longer marked assumed. */
export function applySettings(params, settings = {}) {
  const copy = applyOverrides(params, inputSet(params, settings?.line ?? {}));
  if (Object.keys(settings?.line ?? {}).length && copy.operations.target?.assumed) copy.operations.target = { perShift: defaultTarget(copy.stations, copy.operations.shift), assumed: true };
  const ops = settings?.operations;
  if (ops) {
    const before = copy.operations;
    const shift = { lengthHours: ops.lengthHours, breaks: ops.breaks.map((item) => ({ ...item })) };
    copy.operations = {
      ...copy.operations,
      shift,
      shiftsPerWeek: ops.shiftsPerWeek,
      start: ops.start,
      target: ops.target ? { perShift: ops.target, assumed: false } : { perShift: defaultTarget(copy.stations, shift), assumed: true },
      assumed: false,
      sources: sourcesAfter(before, { shift: JSON.stringify(shift) === JSON.stringify(before.shift), shiftsPerWeek: false, start: false, ...(ops.target ? { target: ops.target === before.target?.perShift } : {}) }),
    };
  }
  const money = settings?.economics;
  // A price of the catalogue is the investment's too: the one list of prices is the catalogue's.
  const priceOf = (item) => settings?.upgrades?.[item.id]?.price ?? money?.prices?.[item.id] ?? item.price;
  if (settings?.upgrades) {
    copy.economics.investments = copy.economics.investments.map((item) => ({ ...item, price: priceOf(item) }));
    const said = copy.economics.investments.map((item) => settings.upgrades[item.id]?.source);
    if (said.length && said.every(Boolean)) copy.economics.sources = { ...copy.economics.sources, prices: said.join('; ') };
  }
  if (money) {
    const before = copy.economics;
    // Settings saved before there was a running cost keep the one the line has.
    const runningCostPerHour = money.runningCostPerHour ?? before.runningCostPerHour ?? 0;
    copy.economics = {
      ...copy.economics,
      currency: money.currency,
      marginPerUnit: money.marginPerUnit,
      scrapCostPerUnit: money.scrapCostPerUnit,
      downtimeCostPerHour: money.downtimeCostPerHour,
      ...(money.runningCostPerHour === undefined && before.runningCostPerHour === undefined ? {} : { runningCostPerHour }),
      investments: copy.economics.investments.map((item) => ({ ...item, price: priceOf(item) })),
      assumed: false,
      sources: sourcesAfter(before, { ...Object.fromEntries(['marginPerUnit', 'scrapCostPerUnit', 'downtimeCostPerHour'].map((key) => [key, money[key] === before[key]])), runningCostPerHour: runningCostPerHour === before.runningCostPerHour, prices: false }),
    };
  }
  return copy;
}

export function paramsOf(build) {
  return applySettings(baseParams(build), build.simulation?.settings);
}

const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);

/** Why this target is out of reach for these stations even without a stop or a reject: [] or [the reason]. */
function targetProblem({ target, shift }, stations) {
  const most = idealMaximum(stations, shift);
  if (!target?.perShift || target.perShift <= most.units) return [];
  return [`A target of ${target.perShift} is more than this line could ever make: ${most.station.code} ${most.station.name} takes ${Math.round(most.cycle * 100) / 100} s a unit, so the ${plannedSeconds(shift) / 60} working minutes of a shift${scrapText(most.good)} give at most ${most.units}. Set at most ${most.units}, or make ${most.station.code} faster.`];
}

/**
 * The settings form, checked by code. A section left out (or null) goes back to the defaults;
 * one that is sent is taken whole. → { settings, problems }.
 */
export function checkSettings(input, base) {
  const problems = [];
  const settings = { operations: null, economics: null, line: null };
  if (input?.line) {
    const checked = checkInputs(base, input.line);
    problems.push(...checked.problems);
    if (Object.keys(checked.values).length) settings.line = checked.values;
  }
  const ops = input?.operations;
  if (ops) {
    const lengthHours = Number(ops.lengthHours);
    if (!(lengthHours >= 1 && lengthHours <= 12)) problems.push('A shift lasts between 1 and 12 hours.');
    const breaks = (Array.isArray(ops.breaks) ? ops.breaks : []).map((item, i) => ({ name: String(item?.name ?? '').trim() || `Break ${i + 1}`, afterHours: Number(item?.afterHours), minutes: Number(item?.minutes) }));
    breaks.forEach((item) => {
      if (!(item.afterHours > 0 && item.afterHours < lengthHours)) problems.push(`${item.name}: it starts inside the shift (after more than 0 and less than ${lengthHours} hours).`);
      else if (!(item.minutes > 0 && item.minutes <= 120)) problems.push(`${item.name}: it lasts more than 0 and at most 120 minutes.`);
      else if (item.afterHours * 60 + item.minutes > lengthHours * 60) problems.push(`${item.name}: it ends after the shift does.`);
    });
    const sorted = [...breaks].sort((a, b) => a.afterHours - b.afterHours);
    sorted.slice(1).forEach((item, i) => {
      if (item.afterHours * 60 < sorted[i].afterHours * 60 + sorted[i].minutes) problems.push(`${item.name} starts before ${sorted[i].name} ends.`);
    });
    const resting = breaks.reduce((sum, item) => sum + item.minutes, 0);
    if (!problems.length && resting > lengthHours * 60 * (1 - LEAST_WORK)) problems.push(`The breaks leave ${Math.round(lengthHours * 60 - resting)} of the shift's ${lengthHours * 60} minutes to work: keep them to ${lengthHours * 60 * (1 - LEAST_WORK)} minutes, or make the shift longer.`);
    const shiftsPerWeek = Number(ops.shiftsPerWeek);
    if (!(Number.isInteger(shiftsPerWeek) && shiftsPerWeek >= 1 && shiftsPerWeek <= 21)) problems.push('Shifts a week: a whole number from 1 to 21.');
    const start = ops.start === 'running' ? 'running' : ops.start === 'empty' || ops.start == null ? 'empty' : null;
    if (!start) problems.push('The shift starts with the line empty or running.');
    const target = ops.target === null || ops.target === '' || ops.target === undefined ? null : Number(ops.target);
    if (target !== null && !(Number.isInteger(target) && target >= 1)) problems.push('The target is a whole number of good units a shift (or empty for the default).');
    settings.operations = { lengthHours, breaks: sorted, shiftsPerWeek, start, target };
  }
  const money = input?.economics;
  if (money) {
    const currency = String(money.currency ?? '').trim().toUpperCase();
    if (!/^[A-Z]{3}$/.test(currency)) problems.push('The currency is a three-letter code (EUR, USD, EGP).');
    const rate = (key, label) => {
      const value = Number(money[key]);
      if (!(isNumber(value) && value >= 0)) problems.push(`${label} is a number of at least 0.`);
      return value;
    };
    const marginPerUnit = rate('marginPerUnit', 'The margin a good unit');
    const scrapCostPerUnit = rate('scrapCostPerUnit', 'The cost of a scrapped unit');
    const downtimeCostPerHour = rate('downtimeCostPerHour', 'The cost of an hour down');
    const runningCostPerHour = money.runningCostPerHour === undefined ? undefined : rate('runningCostPerHour', 'The running cost of an hour');
    const prices = {};
    (base?.economics?.investments ?? []).forEach((item) => {
      const value = money.prices?.[item.id];
      if (value === undefined || value === null || value === '') return;
      if (!(Number(value) > 0)) problems.push(`${item.name}: the price is more than 0.`);
      else prices[item.id] = Number(value);
    });
    settings.economics = { currency, marginPerUnit, scrapCostPerUnit, downtimeCostPerHour, ...(runningCostPerHour === undefined ? {} : { runningCostPerHour }), prices };
  }
  // A target of yours that no shift of this line could reach is refused. (The documents' own target
  // is only flagged on the page: a change to the line may put it out of reach for good reason.)
  if (!problems.length && settings.operations?.target) {
    const { operations, stations } = applySettings(base, settings);
    problems.push(...targetProblem(operations, stations));
  }
  return { settings, problems };
}

// ---- What-ifs ------------------------------------------------------------------------------

const benchCache = new Map();
/** What a what-if of this build is made from; worked out once for each model and settings. */
export function benchOf(build) {
  const active = activeVersion(build);
  const settings = build.simulation?.settings ?? null;
  const key = JSON.stringify([active.line, active.stamp, settings]);
  const cached = benchCache.get(build.id);
  if (cached?.key === key) return cached.bench;
  const params = applySettings(baseParams(build), settings);
  const docs = documentsOf(build);
  const bench = { params, docs, options: whatIfOptions(params, docs), upgrades: upgradeCatalogue({ params, docs, values: settings?.upgrades }) };
  benchCache.set(build.id, { key, bench });
  return bench;
}

/**
 * The same for any version, for the Optimizer. The numbers of the line you set yourself are the
 * default version's, so another one runs as its own documents have it, on your shift and money.
 */
export function benchAt(build, n = null) {
  const active = activeVersion(build);
  const at = n === null ? active : versionOf(build, n);
  if (!at?.sim || !existsSync(modelFile(build, at))) throw new Error('That version has no model to run any more.');
  if (at.n === active.n) return { at, ...benchOf(build) };
  const settings = { ...build.simulation?.settings, line: null };
  const params = applySettings(baseParams(build, at), settings);
  const docs = documentsOf(build, at);
  return { at, params, docs, options: whatIfOptions(params, docs), upgrades: upgradeCatalogue({ params, docs, values: settings.upgrades }) };
}

/**
 * Whether a scenario can be played on the 3D line: the 3D line can't grow a machine, run a phase
 * faster than its own motion or change a belt, so only breakdown and scrap changes play.
 */
export function playable(set = {}) {
  return Object.keys(set).every((pointer) => !/\/capacity$|\/phases\/|^\/belts\//.test(pointer));
}

// ---- What the page gets ---------------------------------------------------------------------

/** Every number of a section that is still a default: neither the documents' nor the user's. */
const assumedOf = (section, names) => (section.assumed === false ? [] : Object.entries(names).filter(([key]) => !section.sources?.[key]).map(([, name]) => name));

/** The assumed flags and the values the settings form starts from. */
function effectiveSettings(params, line = {}) {
  const { operations: ops, economics: money } = params;
  const drawn = inputSet(params, line);
  return {
    operations: {
      lengthHours: ops.shift.lengthHours, breaks: ops.shift.breaks, shiftsPerWeek: ops.shiftsPerWeek, start: ops.start,
      target: ops.target?.perShift ?? null, targetAssumed: Boolean(ops.target?.assumed), plannedMinutes: plannedSeconds(ops.shift) / 60, assumed: Boolean(ops.assumed),
      sources: ops.sources ?? {},
      assumedNames: assumedOf(ops, { shift: 'the shift', shiftsPerWeek: 'the shifts a week', target: 'the target' }),
      most: idealMaximum(params.stations, ops.shift).units,
      problem: targetProblem(ops, params.stations)[0] ?? null,
    },
    economics: {
      currency: money.currency, marginPerUnit: money.marginPerUnit, scrapCostPerUnit: money.scrapCostPerUnit, downtimeCostPerHour: money.downtimeCostPerHour, runningCostPerHour: money.runningCostPerHour ?? 0,
      investments: money.investments.map(({ id, name, price, set }) => ({ id, name, price, playable: playable({ ...drawn, ...set }) })), assumed: Boolean(money.assumed),
      sources: money.sources ?? {},
      assumedNames: assumedOf(money, { marginPerUnit: 'the margin', scrapCostPerUnit: 'the scrap cost', downtimeCostPerHour: 'the downtime cost', runningCostPerHour: 'the running cost', prices: 'the machine prices' }),
    },
  };
}

/** The part of a record that belongs to one mode, as a mode that hasn't run yet has it. */
const emptyRuns = () => ({ overview: null, whatIfs: [], analyst: null });
const runsOf = ({ overview = null, whatIfs = [], analyst = null }) => ({ overview, whatIfs, analyst });

/** A record from before the modes: what it ran, it ran on seeds, so that is parked under them. */
function withMode(record) {
  if (!record || record.mode) return record;
  return { ...record, mode: RUN_MODES[0], ...emptyRuns(), parked: runsOf(record) };
}

/** Whether something of this record is running (its results go to the mode it started in). */
const isRunning = (record) => record.overview?.status === 'running' || record.whatIfs.some((item) => item.status === 'running') || ['thinking', 'running', 'writing'].includes(record.analyst?.status);

export function simulationView(build) {
  const refusal = simulationRefusal(build);
  if (refusal) return { ready: false, refusal };
  const active = activeVersion(build);
  const record = build.simulation?.forModel === active.stamp ? withMode(build.simulation) : null;
  // Settings and saved scenarios outlive a model: another default version starts with them too.
  const settings = record?.settings ?? build.simulation?.settings ?? { operations: null, economics: null, line: null };
  let bench;
  try {
    bench = benchOf(build);
  } catch (error) {
    return { ready: false, refusal: `The model's params.json can't be read: ${error.message}` };
  }
  const { params } = bench;
  const analyst = record?.analyst ?? null;
  return {
    ready: true,
    refusal: null,
    // The line the 3D shows: the built one, or the Part editor's saved version of it (simTwinLine).
    line: active.twinLine,
    builtLine: active.line,
    version: { n: active.n, name: active.name },
    mode: modeOf(build),
    runMode: record?.mode ?? build.simulation?.mode ?? RUN_MODES[0],
    // Whether the other mode has results of these settings to go back to.
    otherModeRan: Boolean(record?.parked?.overview?.status === 'done' && record.parked.overview.rev === record.rev),
    rev: record?.rev ?? 0,
    settings,
    effective: effectiveSettings(params, settings.line ?? {}),
    // Every number of the line you can set, where it came from, and what the 3D line can't show of yours.
    inputs: lineInputs(baseParams(build), { values: settings.line ?? {}, documents: documentsOf(build) ?? {} }),
    lineSet: inputSet(params, settings.line ?? {}),
    stations: params.stations.map(({ id, code, name }) => ({ id, code, name })),
    whatIfOptions: bench.options,
    upgrades: bench.upgrades.map(({ changes: _, ...item }) => item),
    paybackLimit: settings.paybackLimit ?? PAYBACK_LIMIT,
    overview: record?.overview ?? null,
    whatIfs: record?.whatIfs ?? [],
    saved: record?.saved ?? build.simulation?.saved ?? [],
    trials: record?.trials ?? build.simulation?.trials ?? [],
    scenarios: scenarioChoices(record ?? { whatIfs: [], saved: build.simulation?.saved ?? [] }, params, inputSet(params, settings.line ?? {})),
    analyst,
    checked: record?.checked ?? {},
    matching: record?.matching ?? null,
    optimizer: optimizerView(build, record, params, settings),
    // The saved question of the line's Mock Analyst set (the page offers it when the Analyst is on Mock).
    // It was recorded on 30 seeds, so in deterministic mode the plain rules answer instead.
    mockQuestion: (record?.mode ?? RUN_MODES[0]) === 'seeds' ? analystSuggestion(analyst?.mock ?? null, active.line) : null,
  };
}

/**
 * Every scenario the page can watch or compare (batch 8): the base case, each investment, each
 * finished what-if, the Analyst's plan's scenarios and the saved ones. `playable`: whether the 3D
 * line can show it exactly (else the page shows it with a badge on what it can't build). `yours`:
 * what your settings change of the line, which every scenario then runs on.
 */
export function scenarioChoices(record, params, yours = {}) {
  const shown = (set) => playable({ ...yours, ...set });
  const out = [{ id: 'base', name: 'Base case', kind: 'base', playable: shown({}) }];
  params.economics.investments.forEach((item) => out.push({ id: item.id, name: item.name, kind: 'investment', playable: shown(item.set), set: item.set }));
  (record.whatIfs ?? []).filter((item) => item.status === 'done').forEach((item) => out.push({ id: item.id, name: item.name, kind: item.by === 'analyst' ? 'analyst' : 'whatif', playable: shown(item.set), set: item.set }));
  // Once the plan has run, its scenarios are results of the list like any other.
  (record.analyst?.plan?.scenarios ?? []).filter((item) => !record.analyst.resultIds?.[item.id]).forEach((item) => out.push({ id: item.id, name: item.name, kind: 'analyst', playable: shown(item.set), set: item.set }));
  (record.saved ?? []).forEach((item) => out.push({ id: item.id, name: item.name, kind: 'saved', playable: shown(item.set), set: item.set }));
  const seen = new Set();
  return out.filter((item) => !seen.has(item.id) && seen.add(item.id));
}

/** The Optimizer's form for each version it can start from, and its last search. */
function optimizerView(build, record, params, settings) {
  const active = activeVersion(build);
  const versions = [versionOf(build, 1), ...(build.versions?.list ?? []).map((item) => versionOf(build, item.n))];
  const starts = versions.filter((at) => at?.sim && existsSync(modelFile(build, at))).map((at) => {
    const bench = at.n === active.n ? { params } : { params: applySettings(baseParams(build, at), { ...settings, line: null }) };
    return { n: at.n, name: at.name, default: at.n === active.n, goals: goalsOf(bench.params), levers: leversOf(bench, settings.optimizer) };
  });
  return { starts, settings: { ...studySettings(settings.optimizer), levers: undefined }, words: record?.optimizerWords ?? null, last: record?.optimizer ?? null };
}

function analystSuggestion(setId, line) {
  try { return mockAnalystCall({ setId, line, pace: 0 }).suggestion; } catch { return null; }
}

/**
 * A Simulation job that ended without finishing (an error, or the server stopped): whatever still
 * shows as running says so instead.
 */
export function settleSimulation(build, why) {
  const record = build.simulation;
  if (!record) return;
  settleRuns(record, why);
  if (record.optimizer?.status === 'running') Object.assign(record.optimizer, { status: 'failed', error: why });
  if (record.optimizer?.four?.status === 'running') Object.assign(record.optimizer.four, { status: 'failed', error: why });
  if (record.parked) settleRuns(record.parked, why);
}

function settleRuns(record, why) {
  if (record.overview?.status === 'running') Object.assign(record.overview, { status: 'failed', error: why });
  record.whatIfs?.forEach((item) => { if (item.status === 'running') Object.assign(item, { status: 'failed', error: why }); });
  const analyst = record.analyst;
  if (analyst && ['thinking', 'running', 'writing'].includes(analyst.status)) {
    analyst.status = 'failed';
    analyst.thread.push({ role: 'analyst', kind: 'error', text: `Something went wrong: ${why}`, at: now() });
  }
}

// ---- The actions ----------------------------------------------------------------------------

/** A saved scenario as scenarioOf takes it (one saved before the change format has only its pointers). */
const fromSaved = ({ changes, upgrades, set }) => (changes ? { changes: changes.filter((change) => change.source !== 'upgrade'), upgrades: (upgrades ?? []).map((item) => item.id) } : { set });

/** The Optimizer's winner as a trial tells it: what was looked for, how, and what it came to. */
function searchTried({ settings, result, build }) {
  const { goal, keepOutput, within, levers } = settings;
  return {
    by: 'optimizer', name: build.name, question: null, why: `Best configuration found for: ${GOALS[goal].label.toLowerCase()}`, scenario: { id: 'optimized' },
    changes: result.winner.changes, upgrades: [], price: null, label: build.label,
    search: { goal, keepOutput, within, levers, cost: result.winner.cost, combinations: result.search.combinations, tried: result.search.tried, chosenOn: result.check.seeds, verdict: result.verdict },
  };
}

export class Simulation {
  /** `pace` scales the Mock analyst's waits (0 in the tests). */
  constructor(pipeline, build, { pace = 1 } = {}) {
    this.pipeline = pipeline;
    this.build = build;
    this.pace = pace;
  }

  /** The record, started afresh for a model it hasn't seen (a new model makes the old numbers stale). */
  record() {
    const { build } = this;
    const forModel = activeVersion(build).stamp;
    if (!build.simulation || build.simulation.forModel !== forModel) {
      build.simulation = { forModel, mode: build.simulation ? build.simulation.mode ?? RUN_MODES[0] : RUN_MODES[0], parked: emptyRuns(), settings: build.simulation?.settings ?? { operations: null, economics: null, line: null }, rev: (build.simulation?.rev ?? 0) + (build.simulation ? 1 : 0), overview: null, whatIfs: [], analyst: null, saved: build.simulation?.saved ?? [], trials: build.simulation?.trials ?? [] };
    }
    build.simulation = withMode(build.simulation);
    build.simulation.saved ??= [];
    build.simulation.trials ??= [];
    return build.simulation;
  }

  ready() {
    const refusal = simulationRefusal(this.build);
    if (refusal) throw new Error(refusal);
    return this.record();
  }

  /** The settings form: saved, the numbers run on them made stale (they are run again on demand). */
  saveSettings(input) {
    const record = this.ready();
    const { settings, problems } = checkSettings(input, baseParams(this.build));
    if (problems.length) throw new Error(problems.join(' '));
    // The catalogue, its limit and the Optimizer have forms of their own.
    const { upgrades, paybackLimit, optimizer } = record.settings ?? {};
    record.settings = { ...settings, ...(upgrades ? { upgrades } : {}), ...(paybackLimit ? { paybackLimit } : {}), ...(optimizer ? { optimizer } : {}) };
    record.rev += 1;
    this.pipeline.publish(this.build);
  }

  /** Switches how shifts are run. Each mode keeps its own results; neither is run or lost by this. */
  setMode(input) {
    const record = this.ready();
    const mode = input?.mode;
    if (!RUN_MODES.includes(mode)) throw new Error(`The mode is one of ${RUN_MODES.join(', ')}.`);
    if (mode === record.mode) return record;
    if (isRunning(record)) throw new Error('Something is still running: wait for it, then switch the mode.');
    const parked = runsOf(record);
    Object.assign(record, runsOf(record.parked ?? emptyRuns()), { mode, parked });
    this.pipeline.publish(this.build);
    return record;
  }

  experiment(params, { scenarios = [], compare = [], runs = OVERVIEW_RUNS }) {
    return runExperiment({ modelPath: modelFile(this.build), params, scenarios, compare, runs, runMode: this.record().mode, mode: modeOf(this.build) });
  }

  /** The base case, every investment and the run without breakdowns: the KPI cards and charts. */
  async overview() {
    const record = this.ready();
    const rev = record.rev;
    record.overview = { status: 'running', rev, results: record.overview?.results ?? null, error: null, ms: null, at: now() };
    this.pipeline.progress(this.build, `Simulation: running ${shiftsOf(record.mode)} of the base case and each investment.`);
    this.pipeline.publish(this.build);
    const started = Date.now();
    const params = paramsOf(this.build);
    // Kept as they are now, for "Save as trial": the documents may change before it is pressed.
    writeFileSync(this.ranOn(record.mode), JSON.stringify(params));
    const { results, error } = await this.experiment(params, { compare: ['all'] });
    const source = error ? null : this.sourceFor(results, { run: this.keepRun('overview', { params, experiment: { compare: ['all'], scenarios: [] }, results }) });
    record.overview = { status: error ? 'failed' : 'done', rev, results: results ?? null, source, error: error ?? null, ms: Date.now() - started, at: now() };
    this.pipeline.publish(this.build);
    return record.overview;
  }

  /** The file with the numbers the last overview of a mode ran on. */
  ranOn(mode) {
    return path.join(folderOf(this.build), `overview-${mode}.params.json`);
  }

  /** The overview, run first when it is missing or stale (the analyst plans from it). */
  async freshOverview() {
    const record = this.record();
    if (record.overview?.status === 'done' && record.overview.rev === record.rev) return record.overview;
    return this.overview();
  }

  /**
   * A price, an amount, an equipment kind or a source of the upgrade catalogue ({ id, … }, or { id,
   * reset }), or the payback limit ({ paybackLimit }). Results name the price they ran with, so they
   * stay; only the investment the overview runs makes it stale.
   */
  saveUpgrade(input = {}) {
    const record = this.ready();
    const settings = { ...record.settings };
    if (input.paybackLimit !== undefined) {
      const limit = Number(input.paybackLimit);
      if (!(Number.isInteger(limit) && limit >= 1 && limit <= 100_000)) throw new Error('The payback limit is a whole number of shifts, at least 1.');
      settings.paybackLimit = limit;
    } else {
      const entry = benchOf(this.build).upgrades.find((item) => item.id === input.id);
      if (!entry) throw new Error(`There is no upgrade "${input.id}" for this line.`);
      const { value, problems } = input.reset ? { value: {}, problems: [] } : checkUpgrade(entry, input);
      if (problems.length) throw new Error(problems.join(' '));
      const { [entry.id]: _, ...others } = settings.upgrades ?? {};
      settings.upgrades = Object.keys(value).length ? { ...others, [entry.id]: value } : others;
    }
    const priceOf = () => JSON.stringify(paramsOf(this.build).economics.investments.map((item) => item.price));
    const before = priceOf();
    record.settings = settings;
    if (priceOf() !== before) record.rev += 1;
    this.pipeline.publish(this.build);
  }

  /** What a result ran on and gave, whole, for "Save as trial". → its file's name */
  keepRun(name, kept, mode = this.record().mode) {
    const folder = path.join(folderOf(this.build), 'what-ifs');
    mkdirSync(folder, { recursive: true });
    const file = `${mode}-${name}.json`;
    writeFileSync(path.join(folder, file), JSON.stringify({ ...kept, settings: this.record().settings }));
    return file;
  }

  /** Where a result came from: what the page shows under "Where does this number come from?". */
  sourceFor(results, { run = null, scenario = 'base', at = activeVersion(this.build), name = null } = {}) {
    return sourceOf({
      results, version: at, scenario, name, documentRevision: documentsOf(this.build, at)?.lineSpec?.meta?.revision ?? null, runsIn: at.runsIn,
      file: run && path.relative(REPO, path.join(folderOf(this.build), 'what-ifs', run)),
    });
  }

  /**
   * "Run it again": a kept result ({ result: 'overview', 'analyst', 'optimizer', 'four' or an id
   * of the results list }) run once more on the numbers it ran on, every number compared with the ones on the page.
   */
  async recheck({ result } = {}) {
    const record = this.ready();
    const { optimizer } = record;
    const [entry, at] = result === 'overview' || result === 'analyst' ? [record[result], activeVersion(this.build)]
      : result === 'optimizer' || result === 'four' ? [result === 'four' ? optimizer?.four : optimizer, optimizer && versionOf(this.build, optimizer.version.n)]
        : [record.whatIfs.find((item) => item.id === result), activeVersion(this.build)];
    const file = entry?.source?.file && path.join(REPO, entry.source.file);
    if (!file || !existsSync(file)) throw new Error('This result is from before runs were kept: run it again first.');
    const kept = JSON.parse(readFileSync(file, 'utf8'));
    const checked = await recheck(kept, { modelPath: modelFile(this.build, at), mode: at.runsIn });
    if (checked.run !== entry.source.run) checked.same = false;
    record.checked = { ...record.checked, [entry.source.run]: { ...checked, at: now() } };
    this.pipeline.publish(this.build);
    return checked;
  }

  /**
   * The matching report of the line in use: its documents, params.json, one run of its model, and
   * the 3D scene with its own run (scripts/layout-diff.mjs, in a process of its own: the scene's code
   * is loaded fresh, and a mistake in it can't stop the server).
   */
  async match() {
    const record = this.ready();
    const at = activeVersion(this.build);
    const work = mkdtempSync(path.join(tmpdir(), 'matching-'));
    const file = path.join(work, 'report.json');
    const args = ['--no-warnings', '--import', './agent/spec-writer/register-json.mjs', 'scripts/layout-diff.mjs', path.join(GENERATED, at.line), '--sim', folderOf(this.build, at), '--json', file, ...(at.runsIn === 'sandbox' ? ['--sandbox'] : [])];
    try {
      const said = await new Promise((resolve) => { execFile(process.execPath, args, { cwd: REPO, timeout: 180_000, maxBuffer: 1 << 24 }, (_error, _stdout, stderr) => resolve(stderr)); });
      const report = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
      record.matching = {
        version: { n: at.n, name: at.name }, at: now(), rows: report?.rows ?? [], mismatches: report?.mismatches ?? null, checked: report?.checked ?? null,
        error: report ? null : String(said).trim().split('\n').at(-1) || 'the comparison gave no answer',
      };
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
    this.pipeline.publish(this.build);
    return record.matching;
  }

  /** A new entry of the results list, from a scenario scenarioOf made. */
  listed(made, more) {
    const record = this.record();
    const n = Math.max(0, ...record.whatIfs.map((item) => item.n)) + 1;
    const { set, changes, upgrades, price, label, why } = made;
    const item = {
      id: `what-if-${n}`, n, by: 'you', name: made.name, why: null, question: null, saved: null, changes, upgrades, price, set, label, labelWhy: why, playable: playable(set),
      status: 'running', rev: record.rev, runs: null, run: null, scenario: null, base: null, error: null, at: now(), ...more,
    };
    record.whatIfs = [...record.whatIfs, item].slice(-MAX_WHAT_IFS);
    return item;
  }

  /**
   * One what-if, against the base case in the same mode (on seeds: paired, the same ones). input:
   * { changes: [{ target, field, to }], upgrades: [ids] }, either or both, or { saved: a saved scenario's id }.
   */
  async whatIf(input) {
    const record = this.ready();
    const bench = benchOf(this.build);
    const saved = input?.saved ? record.saved.find((item) => item.id === input.saved) : null;
    if (input?.saved && !saved) throw new Error(`No saved scenario "${input.saved}".`);
    const made = scenarioOf(bench, saved ? fromSaved(saved) : { changes: input?.changes, upgrades: input?.upgrades });
    if (made.problem) throw new Error(made.problem);
    const item = this.listed(made, saved ? { name: saved.name, saved: saved.id } : {});
    this.pipeline.progress(this.build, `Simulation: ${item.name}, ${shiftsOf(record.mode)} against the base case.`);
    this.pipeline.publish(this.build);
    const scenarios = [{ id: item.id, name: item.name, kind: item.price ? 'investment' : 'custom', set: item.set, ...(item.price ? { price: item.price } : {}) }];
    const { results, error } = await this.experiment(bench.params, { scenarios });
    if (error) Object.assign(item, { status: 'failed', error });
    else this.finish(item, results, item.id, this.keepRun(item.id, { params: bench.params, experiment: { scenarios }, results }));
    this.pipeline.publish(this.build);
    return item;
  }

  finish(item, results, id, run) {
    const base = results.scenarios.find((scenario) => scenario.kind === 'base');
    const scenario = results.scenarios.find((entry) => entry.id === id);
    return Object.assign(item, { status: 'done', runs: results.runs, run, scenario, base: { kpis: base.kpis }, source: this.sourceFor(results, { run, scenario: id, name: item.name }) });
  }

  // ---- The Analyst ---------------------------------------------------------------------------

  /** The Analyst's record: on the crew's choice when the conversation starts. */
  analyst() {
    const record = this.record();
    if (!record.analyst) {
      const config = this.pipeline.config('analyst');
      record.analyst = { ...config, status: 'idle', thread: [], plan: null, checks: [], problems: [], report: null, unknown: [], rounds: 0, compact: null, playable: {}, resultIds: {}, rev: null, why: null, costUsd: 0 };
      // On Mock (D52): plain rules plan and report on any line; the line's saved set, if it has
      // one, answers its own saved question as it was made.
      if (config.runsOn === 'mock') {
        const sets = (mockSets().analyst ?? []).filter((set) => set.line === activeVersion(this.build).line);
        record.analyst.mock = sets.length ? (sets.find((set) => set.id === config.mock) ?? sets[0]).id : RULES;
      }
    }
    // A conversation from before D52 that Mock refused: the rules take it now.
    if (record.analyst.why && record.analyst.runsOn === 'mock') Object.assign(record.analyst, { why: null, mock: RULES });
    return record.analyst;
  }

  /** Refuses what the Analyst can't do now. */
  analystRefusal(kind) {
    const analyst = this.analyst();
    if (['thinking', 'running', 'writing'].includes(analyst.status)) return 'The Analyst is still working: wait for it.';
    if (kind === 'run') {
      if (!analyst.plan) return 'There is no plan to run: ask the Analyst a question first.';
      if (analyst.problems.length) return 'The plan still fails its checklist: ask the Analyst to change it.';
      if (analyst.status === 'reported' && analyst.rev === this.record().rev) return 'This plan has already run: ask another question.';
    }
    return null;
  }

  /** The saved set answers when the conversation started with its own question; else the rules. */
  mockCall(analyst) {
    const first = analyst.thread.find((turn) => turn.role === 'user')?.text ?? '';
    if (analyst.mock !== RULES && this.record().mode === 'seeds') { // the saved sets were recorded on seeds
      const saved = mockAnalystCall({ setId: analyst.mock, line: activeVersion(this.build).line, pace: this.pace });
      if (saved.suggestion && first.trim().toLowerCase() === saved.suggestion.toLowerCase()) return { call: saved.call, by: analyst.mock };
    }
    const record = this.record();
    return {
      by: RULES,
      call: rulesAnalystCall({ mode: record.mode, ...benchOf(this.build), thread: () => analyst.thread, saved: () => record.saved, optimizer: () => this.optimizerBrief(), overview: () => overviewOf(record.overview?.results), pace: this.pace }),
    };
  }

  call(analyst) {
    if (analyst.runsOn === 'mock') {
      const { call, by } = this.mockCall(analyst);
      analyst.answeredBy = by;
      return call;
    }
    return sandboxCall({ pool: this.pipeline.pool, buildId: this.build.id, model: analyst.model, system: analystPrompt(this.record().mode), effort: analyst.effort, onPreparing: this.pipeline.preparing(this.build) });
  }

  charge(analyst, calls, what) {
    calls.forEach((entry) => {
      analyst.costUsd += entry.costUsd ?? 0;
      this.pipeline.ledger(this.build, { role: 'analyst', what: `${what}${entry.purpose.includes('repair') || entry.purpose.includes('rewrite') ? ` (${entry.purpose})` : ''}`, model: analyst.runsOn === 'mock' ? `mock:${analyst.answeredBy ?? analyst.mock}` : analyst.model, effort: analyst.runsOn === 'mock' ? null : analyst.effort, runsOn: analyst.runsOn, costUsd: entry.costUsd ?? 0, ms: entry.ms ?? 0 });
    });
  }

  /** A message to the Analyst: it answers with a question back or a plan, checked by code. */
  async analystMessage(text) {
    this.ready();
    const message = String(text ?? '').trim();
    if (!message) throw new Error('Write a question first.');
    const refusal = this.analystRefusal('message');
    if (refusal) throw new Error(refusal);
    const analyst = this.analyst();
    analyst.thread.push({ role: 'user', text: message, at: now() });
    Object.assign(analyst, { status: 'thinking', plan: null, checks: [], problems: [], report: null, unknown: [], compact: null, resultIds: {} });
    this.pipeline.publish(this.build);
    try {
      const overview = await this.freshOverview();
      if (overview.status !== 'done') throw new Error(`the base case didn't run: ${overview.error}`);
      this.pipeline.progress(this.build, 'Simulation: the Analyst is planning an experiment.');
      const turn = await analystTurn({ mode: this.record().mode, call: this.call(analyst), ...benchOf(this.build), overview: overviewOf(overview.results), thread: analyst.thread.map(({ role, text: said }) => ({ role, text: said })), saved: this.record().saved, optimizer: this.optimizerBrief() });
      this.charge(analyst, turn.calls, turn.reply === 'plan' ? 'plan an experiment' : 'answer a question');
      if (turn.reply === 'error') throw new Error(turn.message);
      analyst.thread.push({ role: 'analyst', kind: turn.reply, text: turn.message, at: now() });
      Object.assign(analyst, { status: turn.reply === 'plan' ? 'planned' : 'idle', plan: turn.plan, checks: turn.checks, problems: turn.problems, playable: turn.plan ? Object.fromEntries(turn.plan.scenarios.map((s) => [s.id, playable(s.set)])) : {} });
    } catch (error) {
      Object.assign(analyst, { status: 'failed' });
      analyst.thread.push({ role: 'analyst', kind: 'error', text: `Something went wrong: ${error.message}`, at: now() });
    }
    this.pipeline.publish(this.build);
  }

  /** "Run it": the approved plan's experiment, then the report and its number check. */
  async analystRun() {
    this.ready();
    const refusal = this.analystRefusal('run');
    if (refusal) throw new Error(refusal);
    const analyst = this.analyst();
    const record = this.record();
    const { plan } = analyst;
    Object.assign(analyst, { status: 'running', report: null, unknown: [], compact: null, rev: record.rev });
    this.pipeline.progress(this.build, `Simulation: running the plan, ${shiftsOf(record.mode, plan.runs)} for each of ${plan.scenarios.length + 2} scenarios.`);
    this.pipeline.publish(this.build);
    try {
      const params = paramsOf(this.build);
      const scenarios = scenariosOf(plan);
      const { results, error } = await this.experiment(params, { scenarios, runs: plan.runs });
      if (error) throw new Error(`the experiment failed: ${error}`);
      const n = Math.max(0, ...record.whatIfs.map((item) => item.n)) + 1;
      const run = this.keepRun(`plan-${n}`, { params, experiment: { scenarios }, results });
      analyst.source = this.sourceFor(results, { run, name: scenarios.length ? `The line as it is, and ${scenarios.length} change${scenarios.length === 1 ? '' : 's'} of the plan` : null });
      // Each scenario joins the one results list, with why the Analyst chose it.
      if (scenarios.length) {
        analyst.resultIds = Object.fromEntries(plan.scenarios.map((scenario) => {
          const item = this.listed({ ...scenario, why: scenario.labelWhy, price: scenario.price ?? null }, { by: 'analyst', why: scenario.why, question: plan.question });
          return [scenario.id, this.finish(item, results, scenario.id, run).id];
        }));
      }
      analyst.status = 'writing';
      this.pipeline.progress(this.build, 'Simulation: the Analyst is writing the report; the number check reads it.');
      this.pipeline.publish(this.build);
      const written = await analystReport({ call: this.call(analyst), plan, results, params, thread: analyst.thread, paybackLimit: record.settings?.paybackLimit });
      this.charge(analyst, written.calls, 'write the report');
      if (!written.report) throw new Error(`the report could not be read: ${written.problems.join('; ')}`);
      Object.assign(analyst, { status: 'reported', report: written.report, unknown: written.unknown, rounds: written.rounds, compact: written.compact });
      analyst.thread.push({ role: 'analyst', kind: 'report', text: written.report.answer, at: now() });
      this.writeReport(analyst, results);
    } catch (error) {
      Object.assign(analyst, { status: 'failed' });
      analyst.thread.push({ role: 'analyst', kind: 'error', text: `Something went wrong: ${error.message}`, at: now() });
    }
    this.pipeline.publish(this.build);
  }

  /** The plan, the results and the report, beside the model (agent/builds/<id>/sim/analyst/). */
  writeReport(analyst, results) {
    const folder = path.join(folderOf(this.build), 'analyst');
    mkdirSync(folder, { recursive: true });
    const n = analyst.thread.filter((turn) => turn.kind === 'report').length;
    const { mode } = this.record();
    writeFileSync(path.join(folder, `report-${mode}-${n}.json`), `${JSON.stringify({ mode, plan: analyst.plan, report: analyst.report, unknown: analyst.unknown, rounds: analyst.rounds, compact: analyst.compact }, null, 2)}\n`);
    writeFileSync(path.join(folder, `results-${mode}-${n}.json`), `${JSON.stringify(results, null, 1)}\n`);
  }

  /** A new conversation, on the Analyst the crew settings choose now. */
  analystRestart() {
    const record = this.ready();
    const analyst = record.analyst;
    if (analyst && ['thinking', 'running', 'writing'].includes(analyst.status)) throw new Error('The Analyst is still working: wait for it.');
    record.analyst = null;
    this.analyst();
    this.pipeline.publish(this.build);
  }

  // ---- The Optimizer --------------------------------------------------------------------------

  /** What the last search found, for the Analyst to explain (it is about the default version only). */
  optimizerBrief() {
    const { optimizer, rev } = this.record();
    if (optimizer?.status !== 'done' || !optimizer.result.winner?.changes.length || optimizer.rev !== rev || optimizer.version.n !== activeVersion(this.build).n) return null;
    const { goal, metric, winner, verdict } = optimizer.result;
    return { goal, metric, changes: winner.changes.map(({ target, field, to }, i) => ({ target, field, to, text: winner.texts[i] })), cost: winner.cost, verdict: verdict.id };
  }

  /** The study form, checked against the version it starts from. → { bench, settings, made } */
  study({ settings, version = null } = {}) {
    const record = this.ready();
    const bench = benchAt(this.build, version ?? null);
    const checked = checkStudy(bench, settings ?? studySettings(record.settings?.optimizer));
    if (checked.problems.length) throw new Error(checked.problems.join(' '));
    const made = studyOf(bench, checked.settings, { spread: record.settings?.paybackLimit ?? PAYBACK_LIMIT });
    if (made.problem) throw new Error(made.problem);
    return { bench, settings: checked.settings, made };
  }

  /** One search, with `seen` told how far it is; "Stop" ends it. → { result }, { stopped } or { error } */
  async search(bench, params, study, seen) {
    const control = new AbortController();
    this.pipeline.searches.set(this.build.id, control);
    const onProgress = (line) => { Object.assign(seen, line); this.pipeline.publish(this.build); };
    try {
      return await runOptimizer({ modelPath: modelFile(this.build, bench.at), params, study, onProgress, signal: control.signal, mode: bench.at.runsIn });
    } finally {
      this.pipeline.searches.delete(this.build.id);
    }
  }

  /** Its fresh shifts run as an ordinary experiment, so that a trial record can run them again. */
  freshRun(bench, params, scenarios) {
    return runExperiment({ modelPath: modelFile(this.build, bench.at), params, scenarios, runs: OVERVIEW_RUNS, firstSeed: FRESH_SEED, runMode: 'seeds', mode: bench.at.runsIn });
  }

  /**
   * "Find the best configuration": the settings are kept, the search runs (sim/twinsim/optimize.py)
   * and its winner is checked on fresh shifts. input: { settings, version: the one to start from }.
   */
  async optimize(input = {}) {
    const { bench, settings, made } = this.study(input);
    const record = this.record();
    record.settings = { ...record.settings, optimizer: settings };
    record.optimizerWords = null;
    const started = Date.now();
    const run = {
      status: 'running', stage: 'search', done: 0, of: null, version: { n: bench.at.n, name: bench.at.name }, settings, rev: record.rev,
      result: null, build: null, skipped: made.skipped, run: null, four: null, error: null, ms: null, at: now(),
    };
    record.optimizer = run;
    this.pipeline.progress(this.build, 'Simulation: the Optimizer is trying configurations.');
    this.pipeline.publish(this.build);
    const { result: raw, stopped, error } = await this.search(bench, bench.params, made.study, run);
    if (stopped || error) {
      Object.assign(run, { status: stopped ? 'stopped' : 'failed', error: error ?? null });
      return this.pipeline.publish(this.build);
    }
    const result = resultOf(raw, made.levers);
    if (result.winner?.changes.length) {
      const whole = resolveChanges(bench, result.winner.changes, { max: Infinity });
      if (whole.problem) throw new Error(`The winner can't be made: ${whole.problem}`);
      run.build = { name: whole.name, label: whole.label, why: whole.why };
      const scenarios = [{ id: 'optimized', name: whole.name, kind: 'custom', set: whole.set }];
      const fresh = await this.freshRun(bench, bench.params, scenarios);
      if (fresh.error) throw new Error(`the winner's fresh shifts didn't run: ${fresh.error}`);
      run.run = this.keepRun('optimizer', { params: bench.params, experiment: { scenarios, firstSeed: FRESH_SEED }, results: fresh.results }, 'seeds');
      run.source = this.sourceFor(fresh.results, { run: run.run, scenario: 'optimized', at: bench.at, name: whole.name });
      // The changes as the change format has them, with what each was: "Build this version" takes these.
      result.winner.changes = whole.changes;
    }
    Object.assign(run, { status: 'done', result, ms: Date.now() - started });
    return this.pipeline.publish(this.build);
  }

  optimizeStop() {
    const search = this.pipeline.searches.get(this.build.id);
    if (!search) throw new Error('No search is running.');
    search.abort();
  }

  /** A sentence read as settings ({ text }), or your answer to what was read ({ accept }). */
  async optimizeWords({ text = '', accept = null } = {}) {
    const record = this.ready();
    if (accept !== null) {
      if (!record.optimizerWords?.settings) throw new Error('There are no settings waiting for an answer.');
      if (accept) record.settings = { ...record.settings, optimizer: record.optimizerWords.settings };
      record.optimizerWords = null;
      return this.pipeline.publish(this.build);
    }
    const said = String(text).trim();
    if (!said) throw new Error('Write what you want first.');
    if (said.length > 1000) throw new Error('That is too long (1,000 characters at most).');
    const config = this.pipeline.config('analyst');
    const call = config.runsOn === 'mock' ? null : sandboxCall({ pool: this.pipeline.pool, buildId: this.build.id, model: config.model, system: wordsPrompt(), effort: config.effort, onPreparing: this.pipeline.preparing(this.build) });
    const read = await readStudy({ text: said, bench: benchOf(this.build), settings: record.settings?.optimizer, call });
    read.calls.forEach((entry) => this.pipeline.ledger(this.build, { role: 'analyst', what: `${entry.purpose} for the Optimizer`, model: config.model, effort: config.effort, runsOn: config.runsOn, costUsd: entry.costUsd, ms: entry.ms }));
    record.optimizerWords = { text: said, says: read.says ?? [], message: read.message ?? null, settings: read.settings ?? null, problem: read.problem ?? null, at: now() };
    return this.pipeline.publish(this.build);
  }

  /** The last search, when it still stands for the line as it is set now. */
  lastSearch() {
    const record = this.ready();
    const last = record.optimizer;
    if (last?.status !== 'done') throw new Error('Find the best configuration first.');
    if (last.rev !== record.rev) throw new Error('The settings changed since that search: run it again first.');
    return last;
  }

  /**
   * Tuning beside buying: the line now, tuned, with one upgrade ({ id }), and with that upgrade tuned
   * by the same study. All four on the same fresh shifts, so what each part gains can be told apart.
   */
  async optimizeUpgrade({ id } = {}) {
    const last = this.lastSearch();
    const bench = benchAt(this.build, last.version.n);
    const bought = scenarioOf(bench, { upgrades: [id] });
    if (bought.problem) throw new Error(bought.problem);
    const params = applyOverrides(bench.params, bought.set);
    const upgraded = { ...bench, params };
    const made = studyOf(upgraded, checkStudy(upgraded, last.settings).settings, { spread: last.result.spread });
    if (made.problem) throw new Error(made.problem);
    const [upgrade] = bought.upgrades;
    const four = { status: 'running', stage: 'search', done: 0, of: null, upgrade, label: bought.label, rows: null, seeds: null, error: null, at: now() };
    last.four = four;
    this.pipeline.progress(this.build, `Simulation: the Optimizer is tuning the line with the ${upgrade.name}.`);
    this.pipeline.publish(this.build);
    const { result: raw, stopped, error } = await this.search(bench, params, made.study, four);
    if (stopped || error) {
      if (stopped) last.four = null;
      else Object.assign(four, { status: 'failed', error });
      return this.pipeline.publish(this.build);
    }
    const tuned = resultOf(raw, made.levers).winner;
    const own = last.result.winner;
    const rows = [
      { id: 'optimized', name: 'Current, optimized', set: own?.set ?? {}, texts: own?.texts ?? [], cost: own?.cost ?? 0, price: null },
      { id: 'upgraded', name: 'Upgraded', set: bought.set, texts: [upgrade.name], cost: 0, price: upgrade.price },
      { id: 'both', name: 'Upgraded and optimized', set: { ...bought.set, ...tuned?.set }, texts: [upgrade.name, ...(tuned?.texts ?? [])], cost: tuned?.cost ?? 0, price: upgrade.price },
    ];
    const scenarios = rows.filter((row) => Object.keys(row.set).length).map(({ id: scenario, name, set, price }) => ({ id: scenario, name, kind: price ? 'investment' : 'custom', set, ...(price ? { price } : {}) }));
    const { results, error: failed } = await this.freshRun(bench, bench.params, scenarios);
    if (failed) Object.assign(four, { status: 'failed', error: failed });
    else {
      const [base] = results.scenarios;
      const found = (row) => results.scenarios.find((scenario) => scenario.id === row.id) ?? base; // nothing to tune: the same line
      Object.assign(four, {
        status: 'done', seeds: [results.seeds[0], results.seeds.at(-1)],
        source: this.sourceFor(results, { at: bench.at, name: 'The four lines beside each other', run: this.keepRun('optimizer-four', { params: bench.params, experiment: { scenarios, firstSeed: FRESH_SEED }, results }, 'seeds') }),
        rows: [{ id: 'current', name: 'Current', texts: [], cost: 0, price: null, kpis: base.kpis, vsBase: null, payback: null }, ...rows.map((row) => ({ ...row, kpis: found(row).kpis, vsBase: found(row).vsBase ?? null, payback: found(row).payback ?? null }))],
      });
    }
    return this.pipeline.publish(this.build);
  }

  // ---- Play in 3D ----------------------------------------------------------------------------

  /** The change a scenario of this build makes: base, an investment, a what-if or the plan's. */
  scenarioSet(id) {
    if (!id || id === 'base') return { name: 'Base case', set: {} };
    // The line without your changes to it: what the 3D moves as when it can't build them.
    if (id === AS_BUILT) return { name: 'The line as built', set: {}, asBuilt: true };
    const record = this.record();
    const params = paramsOf(this.build);
    const found = params.economics.investments.find((item) => item.id === id)
      ?? record.whatIfs.find((item) => item.id === id)
      ?? record.analyst?.plan?.scenarios.find((item) => item.id === id)
      ?? record.saved.find((item) => item.id === id);
    if (!found) throw new Error(`No scenario "${id}".`);
    return { name: found.name, set: found.set ?? {}, changes: found.changes, upgrades: found.upgrades };
  }

  /** Whether the 3D line can show these changes on top of the user's own to the line. */
  playable(set) {
    const { settings } = this.record();
    return playable({ ...inputSet(baseParams(this.build), settings?.line ?? {}), ...set });
  }

  /** What a kept run's file is called after: the scenario, and what it changes (an id may be used again). */
  tagOf(id, set) {
    return Object.keys(set).length ? `${id}-${createHash('sha256').update(JSON.stringify(set)).digest('hex').slice(0, 8)}` : id;
  }

  /** The seed a run uses. A deterministic run is the same for every seed, so it is kept once, as 1. */
  seedOf(seed) {
    const s = Number(seed);
    return this.record().mode === 'seeds' && Number.isInteger(s) && s > 0 ? s : 1;
  }

  /**
   * A run of `runSize` units of a scenario as a twinlog, for the 3D line to play (?simlog=). Only
   * scenarios the 3D line can show (playable). Kept in sim/logs/ so a second play is instant.
   */
  async log({ scenario = 'base', seed = 1 } = {}) {
    const record = this.ready();
    const { name, set } = this.scenarioSet(scenario);
    if (!this.playable(set)) throw new Error(`"${name}" changes a machine count, a phase time or a belt, which the 3D line can't show.`);
    const s = this.seedOf(seed);
    const id = scenario || 'base';
    const file = path.join(folderOf(this.build), 'logs', `r${record.rev}-${this.tagOf(id, set)}-${record.mode}-seed${s}.log.json`);
    if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
    const params = applyOverrides(paramsOf(this.build), set);
    const { log, error } = await runModel({ modelPath: modelFile(this.build), params, seed: s, scenario: id, options: { mode: record.mode }, mode: modeOf(this.build) });
    if (error) throw new Error(`The run failed: ${error}`);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(log));
    return log;
  }

  /**
   * One whole shift of a scenario on one seed, for watching it in the Simulation step (batch 8):
   * { scenario { id, name, playable, set }, mode, seed, log, timeline }. The log is the shift's twinlog;
   * the timeline is SimPy's own KPIs minute by minute (sim/twinsim/timeline.py), so the page reads
   * every number and computes none. Any scenario: one the 3D line can't build exactly (a second
   * machine) still has its numbers and lanes. Kept in sim/logs/ so a second look is instant.
   */
  async shift({ scenario = 'base', seed = 1 } = {}) {
    const record = this.ready();
    const id = scenario || 'base';
    const { name, set, asBuilt = false } = this.scenarioSet(id);
    const s = this.seedOf(seed);
    const { mode } = record;
    const file = path.join(folderOf(this.build), 'logs', `r${record.rev}-${this.tagOf(id, set)}-${mode}-shift2-seed${s}.json`);
    const about = { id, name, playable: asBuilt || this.playable(set), set };
    if (existsSync(file)) return { scenario: about, mode, seed: s, ...JSON.parse(readFileSync(file, 'utf8')) };
    const params = applyOverrides(asBuilt ? applySettings(baseParams(this.build), { ...record.settings, line: null }) : paramsOf(this.build), set);
    const { log, timeline, error } = await runModel({ modelPath: modelFile(this.build), params, seed: s, scenario: id, options: { shift: true, mode }, timeline: true, mode: modeOf(this.build) });
    if (error) throw new Error(`The shift didn't run: ${error}`);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ log, timeline }));
    return { scenario: about, mode, seed: s, log, timeline };
  }

  /** Names a scenario's changes to reuse them (compare mode, what-ifs, the Analyst): { name, scenario } or { name, set }. */
  saveScenario(input = {}) {
    const record = this.ready();
    const name = String(input.name ?? '').trim().slice(0, 60);
    if (!name) throw new Error('Name the scenario first.');
    const from = input.scenario ? this.scenarioSet(input.scenario) : null;
    const set = from ? from.set : input.set;
    if (!set || typeof set !== 'object' || !Object.keys(set).length) throw new Error('A saved scenario needs at least one change (the base case has none).');
    const problem = checkScenario(paramsOf(this.build), set);
    if (problem) throw new Error(problem);
    if (record.saved.some((item) => item.name.toLowerCase() === name.toLowerCase())) throw new Error(`A saved scenario is already called "${name}".`);
    const n = (record.saved.at(-1)?.n ?? 0) + 1;
    record.saved = [...record.saved, { id: `saved-${n}`, n, name, set, ...(from?.changes ? { changes: from.changes, upgrades: from.upgrades ?? [] } : {}), playable: playable(set), from: input.scenario ?? null, at: now() }];
    this.pipeline.publish(this.build);
    return record.saved.at(-1);
  }

  /**
   * "Save as trial": the overview on the page, or one result of the list ({ result: its id }), with
   * everything it takes to run it again, as a file in results/trials/ (the pipeline's `trialsDir` in
   * the tests).
   */
  saveTrial(input = {}) {
    const record = this.ready();
    const search = input.optimizer ? this.lastSearch() : null;
    if (search && !search.run) throw new Error('That search changed nothing, so there is no configuration to save.');
    const item = search ? { ...searchTried(search), run: search.run } : input.result ? record.whatIfs.find((entry) => entry.id === input.result) : null;
    if (input.result && item?.status !== 'done') throw new Error('That result is not in the list any more.');
    let kept;
    if (item) {
      const file = item.run && path.join(folderOf(this.build), 'what-ifs', path.basename(item.run));
      if (!file || !existsSync(file)) throw new Error('This result is from before results could be saved as trials: run it again first.');
      kept = JSON.parse(readFileSync(file, 'utf8'));
    } else {
      const { overview } = record;
      if (overview?.status !== 'done' || overview.rev !== record.rev) throw new Error('Run the shifts on the settings you have now first, then save the trial.');
      if (!existsSync(this.ranOn(record.mode))) throw new Error('These results are from before trials could be saved: run the shifts again first.');
      kept = { params: JSON.parse(readFileSync(this.ranOn(record.mode), 'utf8')), settings: record.settings, results: overview.results, experiment: { compare: ['all'], scenarios: [] }, runMs: overview.ms };
    }
    const active = search ? versionOf(this.build, search.version.n) : activeVersion(this.build);
    const documents = documentsOf(this.build, active);
    const spent = this.build.ledger ?? [];
    const { name } = kept.results;
    const trial = makeTrial({
      name: input.name, notes: input.notes, documents, results: kept.results, settings: kept.settings,
      line: { id: active.line, name, version: active.n === 1 ? 'original' : `v${active.n}`, documentRevision: documents?.lineSpec?.meta?.revision ?? null, build: this.build.id },
      params: kept.params, modelText: readFileSync(modelFile(this.build, active), 'utf8'), ranIn: active.runsIn, ...(search ? { source: 'optimized' } : {}),
      experiment: kept.experiment, runMs: kept.runMs ?? null,
      // What was tried and why: the engineer's own what-if, or the Analyst's reason for it.
      tried: item && { scenario: item.scenario.id, name: item.name, by: item.by, question: item.question, why: item.why, changes: item.changes.map(({ target, field, was, to, source, text, label }) => ({ target, field, from: was, to, source, text, label })), upgrades: item.upgrades, price: item.price, label: item.label, ...(search ? { search: item.search } : {}) },
      // What the agents took to make this line, over the whole build (0 on Mock).
      agent: { costUsd: Math.round(spent.reduce((sum, entry) => sum + (entry.costUsd ?? 0), 0) * 1e4) / 1e4, minutes: Math.round(spent.reduce((sum, entry) => sum + (entry.ms ?? 0), 0) / 600) / 100 },
    });
    const file = writeTrial(trial, this.pipeline.trialsDir ? { dir: this.pipeline.trialsDir } : {});
    record.trials = [...record.trials, { name: trial.name, file: path.relative(REPO, file), mode: trial.mode, outcome: trial.outcome, at: trial.date }];
    this.pipeline.publish(this.build);
    return record.trials.at(-1);
  }

  forgetScenario(input = {}) {
    const record = this.ready();
    if (!record.saved.some((item) => item.id === input.id)) throw new Error(`No saved scenario "${input.id}".`);
    record.saved = record.saved.filter((item) => item.id !== input.id);
    this.pipeline.publish(this.build);
  }
}
