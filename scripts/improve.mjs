// Continuous improvement, measured (results/README.md): one line as it is, tuned, upgraded, and
// upgraded then tuned, on the same fresh shifts, then all four again on other fresh shifts.
//
//   npm run improve -- <line> [--goal leadTime] [--upgrade <id>] [--workers 8]
//
// 1. The Optimizer tunes the line for the goal (search on exact shifts, choice on seeds 1-30).
// 2. Every upgrade the line can take is run on seeds 1-30; the one that pays back soonest and surely
//    is taken (or the one named). Prices are assumptions unless a source was given.
// 3. The Optimizer tunes the upgraded line too.
// 4. The four run on seeds 101-130 and again on 201-230, which nothing was chosen on.
// Both runs are kept as trials in results/trials/, winners or not (npm run trial -- --check <file>).
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { gainOf, pickUpgrade } from '../agent/sim/evaluate.mjs';
import { completeParams } from '../agent/sim/inputs.mjs';
import { checkStudy, GOALS, resultOf, studyOf } from '../agent/sim/optimizer.mjs';
import { applyOverrides, buildParams, GENERATED, loadLine, REPO } from '../agent/sim/params.mjs';
import { runExperiment, runOptimizer } from '../agent/sim/python.mjs';
import { makeTrial, writeTrial } from '../agent/sim/trials.mjs';
import { scenarioOf, upgradeCatalogue } from '../agent/sim/upgrades.mjs';

const RUNS = 30;
const FRESH = [101, 201];
const SPREAD = 500;
const fail = (message) => { console.error(`improve: ${message}`); process.exit(1); };
const answer = ({ error, ...rest }) => (error ? fail(error) : rest);

const args = process.argv.slice(2);
const options = { goal: 'leadTime', upgrade: null, line: null };
while (args.length) {
  const arg = args.shift();
  if (arg === '--goal') options.goal = args.shift();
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

async function tune(on) {
  const { settings, problems } = checkStudy(on, { goal: options.goal });
  if (problems.length) fail(problems.join(' '));
  const made = studyOf(on, settings, { spread: SPREAD });
  if (made.problem) return { winner: null, verdict: made.problem };
  const { result } = answer(await runOptimizer({ modelPath, params: on.params, study: made.study }));
  const { winner, verdict } = resultOf(result, made.levers);
  return { winner: winner?.texts.length ? winner : null, verdict };
}

const tuned = await tune(bench);
console.log(`tuned: ${tuned.winner?.texts.join(', ') ?? 'nothing better than today'}`);

const choices = bench.upgrades.filter((entry) => !entry.problem).map((entry) => ({ entry, made: scenarioOf(bench, { upgrades: [entry.id] }) })).filter(({ made }) => !made.problem);
const tried = answer(await runExperiment({ modelPath, params, runs: RUNS, scenarios: choices.map(({ entry, made }) => ({ id: entry.id, name: entry.name, kind: 'investment', set: made.set, price: entry.price })) })).results;
const best = options.upgrade ? tried.scenarios.find(({ id }) => id === options.upgrade) ?? fail(`no upgrade '${options.upgrade}' for this line`) : pickUpgrade(tried);
const upgrades = tried.scenarios.filter(({ price }) => price).map(({ id, name, price, vsBase, payback }) => ({ id, name, price, output: vsBase.output, contribution: vsBase.contribution, paybackShifts: payback?.shifts ?? null }));
console.log(`upgrade: ${best ? `${best.name}, €${best.price}` : 'none pays back for sure'} (${upgrades.length} tried)`);

const bought = best && scenarioOf(bench, { upgrades: [best.id] });
const both = best && await tune({ ...bench, params: applyOverrides(params, bought.set) });
if (both) console.log(`upgraded, tuned: ${both.winner?.texts.join(', ') ?? 'nothing better than the upgrade alone'}`);

const rows = [
  { id: 'optimized', name: 'Current, optimized', set: tuned.winner?.set ?? {}, texts: tuned.winner?.texts ?? [], cost: tuned.winner?.cost ?? 0, price: null },
  ...(best ? [
    { id: 'upgraded', name: 'Upgraded', set: bought.set, texts: [best.name], cost: 0, price: best.price },
    { id: 'both', name: 'Upgraded and optimized', set: { ...bought.set, ...both.winner?.set }, texts: [best.name, ...(both.winner?.texts ?? [])], cost: both.winner?.cost ?? 0, price: best.price },
  ] : []),
];
const scenarios = rows.filter(({ set }) => Object.keys(set).length).map(({ id, name, set, price }) => ({ id, name, kind: price ? 'investment' : 'custom', set, ...(price ? { price } : {}) }));
const modelText = readFileSync(modelPath, 'utf8');
for (const [n, firstSeed] of FRESH.entries()) {
  const { results } = answer(await runExperiment({ modelPath, params, scenarios, runs: RUNS, firstSeed }));
  const found = (id) => results.scenarios.find((scenario) => scenario.id === id) ?? null;
  const gains = rows.map((row) => ({ id: row.id, name: row.name, texts: row.texts, cost: row.cost, price: row.price, ...gainOf(found(row.id), { ...row, spread: SPREAD }) }));
  const trial = makeTrial({
    name: `${params.name}, ${GOALS[options.goal].label.toLowerCase()}, ${n ? 'second' : 'first'} check`,
    params, modelText, documents: docs, results, experiment: { scenarios, firstSeed }, runMs: Date.now() - started,
    line: { id: options.line, name: params.name, version: 'original', documentRevision: docs.lineSpec.meta.revision },
    notes: 'Made by scripts/improve.mjs. Prices and lever costs are assumptions without a source.',
  });
  const file = writeTrial({ ...trial, study: { kind: 'improvement', goal: options.goal, check: n + 1, verdict: tuned.verdict, upgrades, rows: gains } });
  console.log(`\nseeds ${firstSeed}-${firstSeed + RUNS - 1} · ${path.relative(REPO, file)}`);
  gains.forEach((row) => console.log(`  ${row.name.padEnd(24)} output ${row.output.mean} (${row.output.low} to ${row.output.high}) · lead time ${row.leadTime.mean} s (${row.leadTime.low} to ${row.leadTime.high}) · money ${row.money.mean} · equipment €${row.equipment} · net ${row.net.mean} (${row.net.low} to ${row.net.high})`));
}
console.log(`${Math.round((Date.now() - started) / 1000)} s`);
