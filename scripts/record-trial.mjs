// Trial records from the terminal (agent/sim/trials.mjs; sim/FORMAT.md, "Trials").
//
//   npm run trial -- <line> --name "Toy car, as built" [options]   run an experiment and keep it
//   npm run trial -- --check results/trials/<file>.json            run a kept trial again and compare
//
// Options:
//   --mode deterministic   one exact shift (the default), or: --mode seeds [--runs 30]
//   --compare <id>         also an investment from the line's economics (repeatable; 'all')
//   --what-if 'name={"/pointer": value}'   also a scenario of your own (repeatable)
//   --set /pointer=value   changes the line's numbers for every scenario (value is JSON; repeatable)
//   --source generated     where the line came from: generated, hand-built or optimized
//   --notes "text"         anything worth keeping with it
//   --sandbox              run Python in the no-network sandbox image
// The numbers are the line's approved documents'; the Simulation page's "Save as trial" keeps the
// ones set there. A check runs a model that isn't one of this repository's in the sandbox.
import { createHash } from 'node:crypto';
import { existsSync, globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { completeParams } from '../agent/sim/inputs.mjs';
import { GENERATED, REPO, applyOverrides, buildParams, loadLine } from '../agent/sim/params.mjs';
import { runExperiment } from '../agent/sim/python.mjs';
import { makeTrial, rerunTrial, writeTrial } from '../agent/sim/trials.mjs';

function fail(message) {
  console.error(`trial: ${message}`);
  process.exit(1);
}
const jsonOf = (text, what) => { try { return JSON.parse(text); } catch (error) { return fail(`${what}: ${error.message}`); } };

function parse(argv) {
  const options = { line: null, name: null, mode: 'deterministic', runs: 30, compare: [], scenarios: [], set: {}, source: 'generated', notes: null, check: null, ranIn: 'local' };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--name') options.name = argv[++i];
    else if (arg === '--mode') options.mode = argv[++i];
    else if (arg === '--runs') options.runs = Number(argv[++i]);
    else if (arg === '--compare') options.compare.push(argv[++i]);
    else if (arg === '--what-if') {
      const [name, ...rest] = (argv[++i] ?? '').split('=');
      options.scenarios.push({ id: `what-if-${options.scenarios.length + 1}`, name, set: jsonOf(rest.join('='), '--what-if needs name={"/pointer": value}') });
    } else if (arg === '--set') {
      const [pointer, ...rest] = (argv[++i] ?? '').split('=');
      options.set[pointer] = jsonOf(rest.join('='), '--set needs /pointer=value');
    } else if (arg === '--source') options.source = argv[++i];
    else if (arg === '--notes') options.notes = argv[++i];
    else if (arg === '--check') options.check = argv[++i];
    else if (arg === '--sandbox') options.ranIn = 'sandbox';
    else if (!arg.startsWith('--') && !options.line) options.line = arg;
    else fail(`unknown option '${arg}'`);
  }
  if (!['deterministic', 'seeds'].includes(options.mode)) fail('--mode is deterministic or seeds');
  if (!(Number.isInteger(options.runs) && options.runs >= 2)) fail('--runs needs a whole number of at least 2');
  return options;
}

/** Whether a model's text is one of the models kept in this repository. */
function isKnownModel(hash) {
  return [...globSync('sim/models/*/model.py', { cwd: REPO }), ...globSync('src/station/generated/*/sim/model.py', { cwd: REPO })]
    .some((file) => createHash('sha256').update(readFileSync(path.join(REPO, file))).digest('hex') === hash);
}

async function check(file) {
  if (!existsSync(file)) fail(`no file ${file}`);
  const trial = jsonOf(readFileSync(file, 'utf8'), file);
  const { same, differences } = await rerunTrial(trial, { mode: isKnownModel(trial.hashes?.model) ? 'local' : 'sandbox' });
  console.log(`${trial.name} · ${trial.line?.name} · ${trial.mode === 'seeds' ? `${trial.seeds.length} seeds` : 'one deterministic shift'}`);
  console.log(same ? `The same numbers again: ${trial.outcome}` : `DIFFERENT now, in ${differences.length} places:\n${differences.slice(0, 10).map((line) => `  ${line}`).join('\n')}`);
  if (!same) process.exitCode = 1;
}

async function record(options) {
  if (!options.line) fail('name a line, e.g. npm run trial -- toy-car-line-sonnet --name "As built"');
  if (!options.name) fail('name the trial: --name "As built"');
  const documents = loadLine(path.join(GENERATED, options.line));
  const params = applyOverrides(completeParams(buildParams(documents)), options.set);
  const model = [path.join(REPO, 'sim/models', options.line, 'model.py'), path.join(GENERATED, options.line, 'sim/model.py')].find(existsSync);
  if (!model) fail(`${options.line} has no accepted model`);
  const started = Date.now();
  const { compare, scenarios, runs, mode, ranIn } = options;
  const { results, error } = await runExperiment({ modelPath: model, params, compare, scenarios, runs, runMode: mode, mode: ranIn });
  if (error) fail(error);
  const trial = makeTrial({
    name: options.name, source: options.source, notes: options.notes, params, ranIn, documents, results,
    modelText: readFileSync(model, 'utf8'), experiment: { compare, scenarios }, runMs: Date.now() - started,
    line: { id: options.line, name: params.name, version: 'original', documentRevision: documents.lineSpec?.meta?.revision ?? null },
    settings: Object.keys(options.set).length ? { set: options.set } : null,
  });
  console.log(`${trial.outcome}\nkept in ${path.relative(REPO, writeTrial(trial))}`);
}

const options = parse(process.argv.slice(2));
(options.check ? check(path.resolve(options.check)) : record(options)).catch((error) => fail(error.message));
