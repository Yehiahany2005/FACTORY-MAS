/*
 * "Where does this number come from?" (step 5): what a result ran on, small enough to stand beside
 * it on the page. Plain code; every field is read from the run itself or from git, none is typed.
 *
 *   sourceOf({ results, version, scenario, file, at, git, documentRevision, runsIn })  → source
 *   runId(results)       the run's own name: the same model, numbers, mode, seeds and changes always
 *                        give the same one, and any difference gives another
 *   recheck(kept, opts)  runs a kept result again and compares every number → { same, differences }
 *
 * A source: { run, line, name, version: { n, name }, documentRevision, configuration: { name, set },
 *   mode, seeds: { first, last, count }, shift: { lengthHours, plannedMinutes, breaks, start },
 *   units: the unit balance over its runs, model, params, commit, changed, runsIn, file, at }
 */
import { createHash } from 'node:crypto';
import { runExperiment } from './python.mjs';
import { differencesOf, gitState } from './trials.mjs';

export function runId(results) {
  const asked = results.scenarios.map(({ id, set = {}, options = {} }) => [id, set, options]);
  const { modelHash, paramsHash, mode, seeds } = results;
  return createHash('sha256').update(JSON.stringify([modelHash, paramsHash, mode, seeds, asked])).digest('hex').slice(0, 10);
}

const short = (hash) => hash?.slice(0, 10) ?? null;

export function sourceOf({ results, version, scenario = 'base', name = null, file = null, at = new Date().toISOString(), git = gitState(), documentRevision = null, runsIn = 'local' }) {
  const { shift, seeds, mode } = results;
  const found = results.scenarios.find((item) => item.id === scenario) ?? results.scenarios[0];
  return {
    run: runId(results),
    line: results.line,
    version: { n: version.n, name: version.name },
    documentRevision,
    configuration: { name: name ?? found.name, set: found.set ?? {} },
    mode,
    seeds: mode === 'deterministic' ? null : { first: seeds[0], last: seeds.at(-1), count: seeds.length },
    shift: { lengthHours: shift.lengthHours, plannedMinutes: shift.plannedSeconds / 60, breaks: shift.breaks?.length ?? 0, start: shift.startState },
    units: found.balance ?? null,
    model: short(results.modelHash),
    params: short(results.paramsHash),
    commit: short(git.commit),
    changed: git.changed,
    runsIn,
    file,
    at,
  };
}

/** Runs a kept result again on what it ran on, and says whether every number is the same. */
export async function recheck({ params, experiment = {}, results }, { modelPath, mode = 'local' }) {
  const { compare = [], scenarios = [], firstSeed = 1 } = experiment;
  const again = await runExperiment({ modelPath, params, compare, scenarios, runs: results.runs, firstSeed, runMode: results.mode, mode });
  if (again.error) throw new Error(`It didn't run again: ${again.error}`);
  const differences = differencesOf(results, again.results);
  return { same: differences.length === 0, differences: differences.slice(0, 5), run: runId(again.results) };
}
