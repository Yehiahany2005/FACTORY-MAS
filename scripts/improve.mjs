// Continuous improvement, measured (results/README.md): one line as it is, tuned, with an extra machine,
// and with both, on the same fresh shifts, then all four again on other fresh shifts. So what tuning
// gains is told apart from what the machine gains.
//
//   npm run improve -- <line> [--goal leadTime] [--against cost] [--upgrade <id>] [--workers 8]
//
// 1. The Optimizer tunes the line for the goal (search on seeds 401-405, choice on seeds 1-30). --against names a
//    second goal (cost, or another goal): then it is the suggested point of the trade-off curve.
// 2. One more machine at the slowest station, or the upgrade named (not a repair or a belt: those are
//    tuning). Every upgrade is also run on seeds 1-30, for the record. Prices are assumptions.
// 3. The Optimizer tunes the line with that machine too, starting from what it found in 1 as well.
// 4. The four run on seeds 101-130 and again on 201-230, which nothing was chosen on.
// Both runs are kept as trials in results/trials/, winners or not (npm run trial -- --check <file>).
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { gainOf, splitGains } from '../agent/sim/evaluate.mjs';
import { completeParams } from '../agent/sim/inputs.mjs';
import { applyChanges, asked } from '../agent/sim/changes.mjs';
import { checkStudy, fourLines, GOALS, resultOf, studyOf } from '../agent/sim/optimizer.mjs';
import { applyOverrides, buildParams, GENERATED, loadLine, REPO } from '../agent/sim/params.mjs';
import { runExperiment, runOptimizer } from '../agent/sim/python.mjs';
import { makeTrial, writeTrial } from '../agent/sim/trials.mjs';
import { scenarioOf, upgradeCatalogue } from '../agent/sim/upgrades.mjs';
import { comparableUpgrades, machineAt } from '../src/sim/improvement-groups.js';

const RUNS = 30;
const FRESH = [101, 201];
const SPREAD = 500;
const fail = (message) => { console.error(`improve: ${message}`); process.exit(1); };
const answer = ({ error, ...rest }) => (error ? fail(error) : rest);

const args = process.argv.slice(2);
const options = { goal: 'leadTime', against: null, upgrade: null, line: null };
while (args.length) {
  const arg = args.shift();
  if (arg === '--goal') options.goal = args.shift();
  else if (arg === '--against') options.against = args.shift();
  else if (arg === '--upgrade') options.upgrade = args.shift();
  else if (arg === '--workers') process.env.PYTHON_CPU_COUNT = args.shift();
  else if (!arg.startsWith('--') && !options.line) options.line = arg;
  else fail(`unknown option '${arg}'`);
}
if (!options.line) fail('name a line, e.g. npm run improve -- toy-car-line-sonnet --goal leadTime');
if (!GOALS[options.goal]) fail(`--goal is one of ${Object.keys(GOALS).join(', ')}`);

const started = Date.now();
const documents = loadLine(path.join(GENERATED, options.line));
const docs = { lineSpec: documents.lineSpec, stationSpecs: documents.stationSpecs };
const params = completeParams(buildParams(documents));
const bench = { params, docs, upgrades: upgradeCatalogue({ params, docs }) };
const modelPath = [path.join(REPO, 'sim/models', options.line, 'model.py'), path.join(GENERATED, options.line, 'sim/model.py')].find(existsSync) ?? fail(`${options.line} has no accepted model`);

async function tune(on, starts = []) {
  const { settings, problems } = checkStudy(on, { goal: options.goal, secondGoal: options.against });
  if (problems.length) fail(problems.join(' '));
  const made = studyOf(on, settings, { spread: SPREAD, starts });
  if (made.problem) return { winner: null, verdict: made.problem };
  const { result } = answer(await runOptimizer({ modelPath, params: on.params, study: made.study }));
  const { winner, verdict, search } = resultOf(result, made.levers);
  return { winner: winner?.texts.length ? winner : null, verdict, search: { algorithm: search.algorithm, tried: search.tried, combinations: search.combinations, stopped: search.stopped } };
}

const tuned = await tune(bench);
console.log(`tuned: ${tuned.winner?.texts.join(', ') ?? 'nothing better than today'}`);

const choices = bench.upgrades.filter((entry) => !entry.problem).map((entry) => ({ entry, made: scenarioOf(bench, { upgrades: [entry.id] }) })).filter(({ made }) => !made.problem);
const tried = answer(await runExperiment({ modelPath, params, runs: RUNS, scenarios: choices.map(({ entry, made }) => ({ id: entry.id, name: entry.name, kind: 'investment', set: made.set, price: entry.price })) })).results;
const best = options.upgrade ? comparableUpgrades(bench.upgrades).find(({ id }) => id === options.upgrade) ?? fail(`'${options.upgrade}' is not an extra machine or better equipment of this line`) : machineAt(bench.upgrades, tried.bottleneck) ?? fail('this line can take no extra machine');
const upgrades = tried.scenarios.filter(({ price }) => price).map(({ id, name, price, vsBase, payback }) => ({ id, name, price, output: vsBase.output, contribution: vsBase.contribution, paybackShifts: payback?.shifts ?? null }));
console.log(`beside it: ${best.name}, €${best.price}`);

const bought = scenarioOf(bench, { upgrades: [best.id] });
const both = await tune({ ...bench, params: applyOverrides(params, bought.set), docs: applyChanges(docs, bought.changes.map(asked)).docs }, tuned.winner ? [tuned.winner.set] : []);
console.log(`with it, tuned: ${both.winner?.texts.join(', ') ?? 'nothing better than the machine alone'}`);

const { rows, scenarios } = fourLines({ tuned: tuned.winner, bought, both: both.winner });
const modelText = readFileSync(modelPath, 'utf8');
for (const [n, firstSeed] of FRESH.entries()) {
  const { results } = answer(await runExperiment({ modelPath, params, scenarios, runs: RUNS, firstSeed }));
  const found = (id) => results.scenarios.find((scenario) => scenario.id === id) ?? null;
  const gains = rows.map((row) => ({ id: row.id, name: row.name, texts: row.texts, cost: row.cost, price: row.price, ...gainOf(found(row.id), { ...row, spread: SPREAD }) }));
  const split = splitGains(results, rows, { spread: SPREAD });
  const trial = makeTrial({
    name: `${params.name}, ${GOALS[options.goal].label.toLowerCase()}, ${n ? 'second' : 'first'} check`,
    params, modelText, documents: docs, results, experiment: { scenarios, firstSeed }, runMs: Date.now() - started,
    line: { id: options.line, name: params.name, version: 'original', documentRevision: docs.lineSpec.meta.revision },
    notes: 'Made by scripts/improve.mjs. Prices and lever costs are assumptions without a source.',
  });
  const file = writeTrial({ ...trial, study: { kind: 'improvement', goal: options.goal, ...(options.against ? { secondGoal: options.against } : {}), search: tuned.search, check: n + 1, verdict: tuned.verdict, upgrade: best.id, upgrades, rows: gains, split } });
  console.log(`\nseeds ${firstSeed}-${firstSeed + RUNS - 1} · ${path.relative(REPO, file)}`);
  gains.forEach((row) => console.log(`  ${row.name.padEnd(24)} output ${row.output.mean} (${row.output.low} to ${row.output.high}) · lead time ${row.leadTime.mean} s (${row.leadTime.low} to ${row.leadTime.high}) · money ${row.money.mean} · equipment €${row.equipment} · net ${row.net.mean} (${row.net.low} to ${row.net.high})`));
  console.log(`  of the output: tuning ${split.tuning.output.mean}, ${best.name} on top ${split.machine.output.mean}; of the lead time: ${split.tuning.leadTimeMean.mean} s and ${split.machine.leadTimeMean.mean} s`);
}
console.log(`${Math.round((Date.now() - started) / 1000)} s`);
