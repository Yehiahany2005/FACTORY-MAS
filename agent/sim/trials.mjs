/*
 * Trial records (sim/FORMAT.md, "Trials"): one experiment kept whole in results/trials/, so a number
 * in the report or a slide can be traced to the run it came from and run again. Plain code.
 *
 *   makeTrial({ name, line, source, params, modelText, experiment, results, … })  the record
 *   writeTrial(trial, { dir })     → the file it wrote (never over another: "-2" is added)
 *   writeNew(dir, stem, value)     the same for any other kept result
 *   rerunTrial(trial, { mode })    → { same, differences, results }   runs it again and compares
 *   gitState()                     → { commit, changed } of this folder, or nulls without git
 *   specHash({ lineSpec, stationSpecs })
 *
 * A record holds the params and the model it ran, not only their hashes: a build's folder
 * (agent/builds/) isn't kept in git, and a line's documents may change after the trial.
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { REPO } from './params.mjs';
import { runExperiment } from './python.mjs';

export const TRIALS = path.join(REPO, 'results', 'trials');
export const TRIAL_FORMAT = 'twinsim-trial';
export const SOURCES = ['generated', 'hand-built', 'optimized', 'synthetic'];

const sha256 = (text) => createHash('sha256').update(text).digest('hex');
/** The JSON text of a value with its keys sorted, so equal data gives an equal hash. */
const canonical = (value) => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  return JSON.stringify(value) ?? 'null';
};

export const specHash = (documents) => (documents ? sha256(canonical({ line: documents.lineSpec ?? null, stations: documents.stationSpecs ?? {} })) : null);

export function gitState(cwd = REPO) {
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  try {
    // Only code and lines matter here: other trials and notes don't change what a run gives.
    return { commit: git('rev-parse', 'HEAD'), changed: git('status', '--porcelain', '--', 'sim', 'agent', 'src', 'scripts') !== '' };
  } catch {
    return { commit: null, changed: null };
  }
}

/** What the base case came to, or the change that was tried on it, in one line. */
export function outcomeOf(results, tried = null) {
  const change = tried && results.scenarios.find((scenario) => scenario.id === tried.scenario);
  if (change) {
    const gain = change.vsBase.output.mean;
    return `${tried.name}: ${gain >= 0 ? '+' : ''}${gain} good units a shift, ${change.kpis.output.mean} in all`;
  }
  const base = results.scenarios.find((scenario) => scenario.kind === 'base');
  const good = base.kpis.output.mean;
  const target = results.target?.perShift;
  if (!target) return `${good} good units a shift, no target set`;
  const reached = results.mode === 'deterministic' ? (base.kpis.hit.mean ? 'reached' : 'missed') : `reached in ${Math.round(base.kpis.hit.mean * 100)} % of the shifts`;
  return `${good} good units a shift, target ${target} ${reached}`;
}

export function makeTrial({ name, line, source = 'generated', params, modelText, ranIn = 'local', documents = null, settings = null, experiment = {}, tried = null, results, agent = { costUsd: null, minutes: null }, runMs = null, notes = null, at = new Date(), git = gitState() }) {
  const title = String(name ?? '').trim().slice(0, 60);
  if (!title) throw new Error('Name the trial first.');
  if (!SOURCES.includes(source)) throw new Error(`The source is one of ${SOURCES.join(', ')}.`);
  if (sha256(modelText) !== results.modelHash) throw new Error('The model changed since these results: run the shifts again, then save the trial.');
  return {
    format: TRIAL_FORMAT,
    formatVersion: 1,
    name: title,
    date: at.toISOString(),
    git,
    line,
    source,
    mode: results.mode,
    seeds: results.seeds,
    shift: { ...results.shift, perWeek: results.shiftsPerWeek, target: results.target },
    settings,
    hashes: { model: results.modelHash, params: results.paramsHash, spec: specHash(documents) },
    agent,
    runMs,
    outcome: outcomeOf(results, tried),
    notes: String(notes ?? '').trim() || null,
    // The change it was about, and why it was tried (left out for a trial of the line as it is).
    ...(tried ? { tried } : {}),
    // What it takes to run it again (npm run trial -- --check <file>).
    experiment: { compare: experiment.compare ?? [], scenarios: experiment.scenarios ?? [], runs: results.runs, ...(experiment.firstSeed > 1 ? { firstSeed: experiment.firstSeed } : {}), ranIn },
    params,
    model: modelText,
    results,
  };
}

const slug = (text) => text.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'trial';

export function writeTrial(trial, { dir = TRIALS } = {}) {
  return writeNew(dir, `${trial.date.slice(0, 10)}-${slug(trial.name)}`, trial);
}

/** Writes a result under its name, or as "-2", "-3" when there is one: a kept result is never lost. */
export function writeNew(dir, stem, value) {
  mkdirSync(dir, { recursive: true });
  let file = path.join(dir, `${stem}.json`);
  for (let n = 2; existsSync(file); n += 1) file = path.join(dir, `${stem}-${n}.json`);
  writeFileSync(file, `${JSON.stringify(value, null, 1)}\n`, { flag: 'wx' });
  return file;
}

/**
 * Where a saved result and a new one differ, as pointers. A field the saved one doesn't have is one
 * the program learned to write since, not another number, so it isn't a difference.
 */
export function differencesOf(a, b, at = '') {
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    if (Array.isArray(a) && a.length !== b.length) return [`${at}: ${a.length} → ${b.length} entries`];
    return Object.keys(a).flatMap((key) => differencesOf(a[key], b[key], `${at}/${key}`));
  }
  // === as well: a file has no −0, so a saved 0 and a fresh −0 are the same number.
  return a === b || Object.is(a, b) ? [] : [`${at}: ${JSON.stringify(a)} → ${JSON.stringify(b)}`];
}

/**
 * Runs a trial again from what it holds. Its model is code out of a file, so it runs in the
 * no-network sandbox unless `mode` says 'local' (the caller has checked it is a model it knows).
 */
export async function rerunTrial(trial, { mode = 'sandbox' } = {}) {
  if (trial?.format !== TRIAL_FORMAT) throw new Error('This file is not a trial record.');
  if (sha256(trial.model) !== trial.hashes.model) throw new Error('The model in this file is not the one its hash names: the file was changed.');
  const folder = mkdtempSync(path.join(tmpdir(), 'trial-'));
  try {
    const modelPath = path.join(folder, 'model.py');
    writeFileSync(modelPath, trial.model);
    const { compare, scenarios, runs, firstSeed } = trial.experiment;
    const { results, error } = await runExperiment({ modelPath, params: trial.params, compare, scenarios, runs, firstSeed, runMode: trial.mode, mode });
    if (error) throw new Error(`The trial didn't run: ${error}`);
    const differences = differencesOf(trial.results, results);
    return { same: differences.length === 0, differences, results };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
