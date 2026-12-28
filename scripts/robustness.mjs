// Bad input, measured (results/README.md): a fixed set of wrong and right inputs through the checks.
//
//   npm run robustness [-- --all] [--json <file>]
//
// It counts the wrong inputs that were accepted, the right ones that were refused, and the refusals
// that say how to fix it; then how often a document had to be repaired: in the saved live runs of the
// document writer (agent/mock/spec-writer/), and with a writer that never gets it right, which must
// stop at the limit and wait for a person. Kept in results/robustness/<date>.json. --all lists every case.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { checkSettings } from '../agent/server/simulation.mjs';
import { applyChanges, docProblems } from '../agent/sim/changes.mjs';
import { completeParams } from '../agent/sim/inputs.mjs';
import { applyOverrides, buildParams, GENERATED, loadLine, REPO } from '../agent/sim/params.mjs';
import { gitState, writeNew } from '../agent/sim/trials.mjs';
import { checkLog, validateModel } from '../agent/sim/validator.mjs';
import { runModel } from '../agent/sim/python.mjs';
import { MAX_REPAIRS, SpecWriter } from '../agent/spec-writer/writer.mjs';
import { CASES } from './robustness-cases.mjs';

const args = process.argv.slice(2);
const options = { all: args.includes('--all'), json: args.includes('--json') ? args[args.indexOf('--json') + 1] : null };
const TOY = 'toy-car-line-sonnet';
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

const docsOf = (line) => { const { lineSpec, stationSpecs } = loadLine(path.join(GENERATED, line)); return { lineSpec, stationSpecs }; };
const toy = docsOf(TOY);
const toyParams = completeParams(buildParams(loadLine(path.join(GENERATED, TOY))));
const idOf = (code) => toy.lineSpec.stations.find((station) => station.code.toLowerCase() === code)?.id ?? code;

/** The problems the checks name; empty when they accept it. */
const THROUGH = {
  documents({ line = TOY, change }) {
    const docs = structuredClone(line === TOY ? toy : docsOf(line));
    const codes = Object.fromEntries(docs.lineSpec.stations.map(({ id, code }) => [code.toLowerCase(), id]));
    const st = Object.fromEntries(Object.entries(codes).map(([code, id]) => [code, docs.stationSpecs[id]]));
    change(docs.lineSpec, st);
    docs.stationSpecs = Object.fromEntries(Object.entries(st).map(([code, spec]) => [codes[code], spec]));
    return docProblems(docs, { asked: true });
  },
  settings: ({ input }) => checkSettings(input, toyParams).problems,
  change({ asked }) {
    const target = asked.target.startsWith('belt:') ? `belt:${idOf(asked.target.slice(5))}` : idOf(asked.target);
    return applyChanges(toy, [{ ...asked, target }]).results.filter((result) => result.refused).map((result) => result.why);
  },
  async model({ file, line = TOY, numbers = {} }) {
    const own = [path.join(REPO, 'sim/models', line), path.join(GENERATED, line, 'sim')].find((folder) => existsSync(path.join(folder, 'model.py')));
    const modelPath = file ? path.join(REPO, 'agent/sim/fixtures/planted', `${file}.py`) : path.join(own, 'model.py');
    const twin = path.join(own, 'twin-nominal.log.json');
    const { problems } = await validateModel({ modelPath, params: applyOverrides(readJson(path.join(own, 'params.json')), numbers), twinLog: existsSync(twin) ? readJson(twin) : null });
    return problems.map(({ message }) => message);
  },
  // Refused here means: whatever the answer says, the document is still a draft that waits for the engineer.
  async writer({ answer }) {
    const spec = structuredClone(toy.stationSpecs[idOf('st1')]);
    if (answer === 'spec') Object.assign(spec.meta, { status: 'approved', revision: 7 });
    const replies = [{ message: 'Written.', spec }, { kind: 'changes', message: 'Changed.', patch: [{ op: 'replace', path: '/meta/name', value: 'Drill holes' }, { op: 'replace', path: '/meta/status', value: 'approved' }] }];
    const writer = new SpecWriter({ call: async () => ({ output: JSON.stringify(replies.shift() ?? replies[0]), costUsd: 0 }), brief: readJson(path.join(REPO, 'agent/spec-writer/cases/1-labelling.json')).brief, stations: [], maxRepairs: 0 });
    await writer.write();
    if (answer === 'patch') { await writer.propose('Call it Drill holes'); if (writer.proposal) writer.accept(); }
    return writer.spec.meta.status === 'draft' ? ['Only the engineer approves: the program sets the status itself, whatever the answer says'] : [];
  },
  async log({ edit }) {
    nominal ??= runModel({ modelPath: path.join(REPO, 'sim/models', TOY, 'model.py'), params: toyParams, scenario: 'nominal', options: { variability: false, breakdowns: false, scrap: false } });
    const log = structuredClone((await nominal).log);
    edit(log);
    return checkLog(log, toyParams, { run: 'nominal' }).map(({ message }) => message);
  },
};
let nominal = null;
/** Which part of the program says no. */
const LAYERS = { documents: 'document checks, before approval', settings: 'settings form', change: 'change checks, before a version is made', model: 'Sim validator', writer: 'fields the program owns', log: 'Sim validator, count of units' };

async function check(item) {
  let problems;
  // A check that falls over has not refused anything: the person would see an error, not a reason.
  try { problems = await THROUGH[item.through](item); } catch (error) { return { ...base(item), outcome: 'crashed', reason: error.message }; }
  const [reason = null] = problems;
  const outcome = problems.length ? 'refused' : 'accepted';
  return { ...base(item), outcome, right: (outcome === 'accepted') === item.valid, reason, fix: problems.some((text) => /To fix it: |Set at most /.test(text)) };
}
const base = ({ id, set, kind, name, valid, through }) => ({ id, set, kind, name, valid, through, layer: LAYERS[through], right: false, fix: false });

/** Repairs in the saved live runs: every one of them ended with documents that pass. */
function savedRuns() {
  const older = 'agent/server/test-data/recordings';
  return [['toy-car-line', older], ['car-paint-line', older], ['dining-table-line', 'agent/mock']].map(([id, folder]) => {
    const { model, recorded, repairs, stations } = readJson(path.join(REPO, folder, `spec-writer/${id}.json`));
    return { run: id, model, recorded, documents: Object.keys(stations).length + 1, repairs };
  });
}

/** A writer that sends the same wrong answer every time. */
async function stuckWriter() {
  const spec = structuredClone(toy.stationSpecs[idOf('st1')]);
  spec.simulation.scrapRate = 1;
  let calls = 0;
  const call = async () => { calls += 1; return { output: JSON.stringify(calls === 1 ? { message: 'Here it is.', spec } : { kind: 'changes', message: 'Tried.', patch: [{ op: 'replace', path: '/meta/name', value: `Try ${calls}` }] }), costUsd: 0 }; };
  const brief = readJson(path.join(REPO, 'agent/spec-writer/cases/1-labelling.json')).brief;
  const writer = new SpecWriter({ call, brief, stations: [] });
  await writer.write();
  return { calls, limit: MAX_REPAIRS, ...writer.attempts[0], approvable: writer.approvable };
}

const quick = CASES.filter(({ through }) => through !== 'model');
const models = CASES.filter(({ through }) => through === 'model');
const results = [];
for (const item of quick) results.push(await check(item));
for (let i = 0; i < models.length; i += 4) results.push(...await Promise.all(models.slice(i, i + 4).map(check))); // four Python runs at a time

const wrong = results.filter((row) => !row.valid);
const kinds = [...new Set(results.map(({ kind }) => kind))].map((kind) => {
  const of = results.filter((row) => row.kind === kind);
  return { kind, wrong: of.filter((row) => !row.valid).length, accepted: of.filter((row) => !row.valid && !row.right).length, right: of.filter((row) => row.valid).length, refused: of.filter((row) => row.valid && !row.right).length };
});
const saved = savedRuns();
const sum = (key) => saved.reduce((total, run) => total + run[key], 0);
const counted = (rows) => ({ wrong: rows.filter((row) => !row.valid).length, wrongAccepted: rows.filter((row) => !row.valid && !row.right).length, right: rows.filter((row) => row.valid).length, rightRefused: rows.filter((row) => row.valid && !row.right).length });
const summary = {
  ...counted(results), sets: [1, 2, 3].map((set) => ({ set, ...counted(results.filter((row) => row.set === set)) })),
  withFix: wrong.filter((row) => row.right && row.fix).length, kinds,
  repairs: { runs: saved, documents: sum('documents'), repairs: sum('repairs'), perDocument: Number((sum('repairs') / sum('documents')).toFixed(2)), endedRight: sum('documents'), note: 'Saved runs were chosen because they ended well: this is not a rate over all runs.' },
  stuck: await stuckWriter(),
};
results.filter((row) => options.all || !row.right).forEach((row) => console.log(`${row.right ? 'ok   ' : 'WRONG'} ${row.outcome.padEnd(8)} ${row.kind} · ${row.name}${row.reason ? ` · ${row.reason.slice(0, 220)}` : ''}`));
kinds.forEach((item) => console.log(`${item.kind.padEnd(30)} ${item.wrong - item.accepted}/${item.wrong} wrong refused · ${item.right - item.refused}/${item.right} right accepted`));
console.log(`${summary.wrongAccepted} of ${summary.wrong} wrong inputs accepted, ${summary.rightRefused} of ${summary.right} right ones refused; ${summary.withFix} refusals say how to fix it`);
summary.sets.forEach((item) => console.log(`  set ${item.set}: ${item.wrongAccepted} of ${item.wrong} wrong accepted, ${item.rightRefused} of ${item.right} right refused`));
console.log(`saved live runs: ${summary.repairs.repairs} repairs for ${summary.repairs.documents} documents; a writer that never gets it right: stopped after ${summary.stuck.repairs} repairs, outcome "${summary.stuck.outcome}"`);
const date = new Date().toISOString();
const kept = { format: 'factorymas-robustness', formatVersion: 1, date, git: gitState(), summary, results };
if (options.json) writeFileSync(options.json, `${JSON.stringify(kept, null, 1)}\n`);
const file = options.json ?? writeNew(path.join(REPO, 'results/robustness'), date.slice(0, 10), kept);
console.log(`kept in ${path.relative(REPO, file)}`);
