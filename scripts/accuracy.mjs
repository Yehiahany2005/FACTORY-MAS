// Core accuracy against a published line (results/README.md): scores a generated line's numbers.
//
//   npm run accuracy -- <reference> --line <generated line> [--hand <trial.json>]
//
// <reference> is a folder of results/reference/ with reference.json, written by a person from the
// source (its form: agent/sim/accuracy.mjs). The agents never see it: they get description.txt only.
// --hand is a trial of the same line built by hand in SimPy; it must give the published output first.
// The generated line runs 30 random shifts of the reference's length. Kept in results/accuracy/, the
// run itself as a trial.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { checkReference, scoreAccuracy } from '../agent/sim/accuracy.mjs';
import { completeParams } from '../agent/sim/inputs.mjs';
import { buildParams, GENERATED, loadLine, REPO } from '../agent/sim/params.mjs';
import { runExperiment } from '../agent/sim/python.mjs';
import { gitState, makeTrial, writeNew, writeTrial } from '../agent/sim/trials.mjs';

const fail = (message) => { console.error(`accuracy: ${message}`); process.exit(1); };
const args = process.argv.slice(2);
const options = { reference: null, line: null, hand: null };
while (args.length) {
  const arg = args.shift();
  if (arg === '--line') options.line = args.shift();
  else if (arg === '--hand') options.hand = args.shift();
  else if (!arg.startsWith('--') && !options.reference) options.reference = arg;
  else fail(`unknown option '${arg}'`);
}
if (!options.reference || !options.line) fail('name a reference and a line, e.g. npm run accuracy -- camshaft --line camshaft-line-sonnet');
const readJson = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : fail(`no file ${file}`));
const reference = readJson(path.join(REPO, 'results/reference', options.reference, 'reference.json'));
const problems = checkReference(reference);
if (problems.length) fail(problems.join(' '));

const documents = loadLine(path.join(GENERATED, options.line));
const params = completeParams(buildParams(documents));
if (reference.shiftHours) params.operations.shift = { ...params.operations.shift, lengthHours: reference.shiftHours, breaks: [] };
const modelPath = [path.join(REPO, 'sim/models', options.line, 'model.py'), path.join(GENERATED, options.line, 'sim/model.py')].find(existsSync) ?? fail(`${options.line} has no accepted model`);
const { results, error } = await runExperiment({ modelPath, params });
if (error) fail(error);
const trial = writeTrial(makeTrial({
  name: `${reference.name}, generated`, params, modelText: readFileSync(modelPath, 'utf8'), documents, results,
  line: { id: options.line, name: params.name, version: 'original', documentRevision: documents.lineSpec.meta.revision }, notes: `Scored against ${reference.source.title}.`,
}));
const scored = scoreAccuracy({ reference, generated: { params, results }, handBuilt: options.hand ? readJson(options.hand) : null });
const file = writeNew(path.join(REPO, 'results/accuracy'), `${new Date().toISOString().slice(0, 10)}-${options.reference}`, {
  format: 'factorymas-accuracy', formatVersion: 1, date: new Date().toISOString(), git: gitState(), reference: { name: reference.name, source: reference.source }, line: options.line,
  trials: { generated: path.relative(REPO, trial), handBuilt: options.hand && path.relative(REPO, path.resolve(options.hand)) }, ...scored,
});
const say = (value) => value ?? '–';
[...scored.fields, ...scored.results].forEach((row) => console.log(`${row.ok === null ? '·' : row.ok ? 'ok' : 'OFF'}\t${row.group} · ${row.what}: published ${say(row.published)} · hand-built ${say(row['hand-built'])} · generated ${say(row.generated)} ${row.unit}${row.off === null ? '' : ` (${(row.off * 100).toFixed(1)} % off)`}`));
if (scored.handBuilt && !scored.handBuilt.ok) console.log('The hand-built line does not give the published output: check how the source was read before trusting the scores.');
const share = ({ right, fields }) => `${right} of ${fields}`;
console.log(`fields ${share(scored.score.fields)} · results ${share(scored.score.results)} · kept in ${path.relative(REPO, file)}`);
