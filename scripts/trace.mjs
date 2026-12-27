// Follows one version of a line through every stage (results/README.md): its documents, params.json,
// its model, the Sim validator, the 3D line and 30 random shifts.
//
//   npm run trace -- <line>                              the line as it is
//   npm run trace -- <line> --change belt:ST1:capacity=4    a change to its documents, traced
//   npm run trace -- <line> --change ST3:remove             (repeatable)
//
// A wrong link is planted in the documents first and must be refused; then the right ones go on. It
// writes results/trace/<date>-<line>….json and the same as a page to read (.md). The line it starts from is
// only read: the changed one is made in src/station/drafts/ and removed.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { modelFor, writeVersion } from '../agent/line-builder/version-files.mjs';
import { lineData } from '../agent/line-builder/line-files.mjs';
import { applyChanges, docProblems } from '../agent/sim/changes.mjs';
import { completeParams } from '../agent/sim/inputs.mjs';
import { layoutDiff, PICTURE_NAMES } from '../agent/sim/layout-diff.mjs';
import { buildParams, GENERATED, loadLine, REPO } from '../agent/sim/params.mjs';
import { runExperiment, runModel, runPython } from '../agent/sim/python.mjs';
import { compareResults } from '../agent/sim/evaluate.mjs';
import { gitState, specHash, writeNew } from '../agent/sim/trials.mjs';
import { validateModel } from '../agent/sim/validator.mjs';
import { openLine, runLine } from '../src/sim/headless.js';

const fail = (message) => { console.error(`trace: ${message}`); process.exit(1); };
const args = process.argv.slice(2);
const options = { line: null, changes: [] };
while (args.length) {
  const arg = args.shift();
  if (arg === '--change') options.changes.push(args.shift());
  else if (!arg.startsWith('--') && !options.line) options.line = arg;
  else fail(`unknown option '${arg}'`);
}
if (!options.line) fail('name a line, e.g. npm run trace -- toy-car-line-sonnet --change belt:ST1:capacity=4');

const from = path.join(GENERATED, options.line);
const parentModel = [path.join(REPO, 'sim/models', options.line, 'model.py'), path.join(from, 'sim/model.py')].find(existsSync) ?? fail(`${options.line} has no accepted model`);
const { lineSpec, stationSpecs } = loadLine(from);
const before = { lineSpec, stationSpecs };
const idOf = (code) => lineSpec.stations.find((station) => station.code === code)?.id ?? fail(`no station ${code}`);
const asked = options.changes.map((text) => {
  const [, belt, code, field, value] = text.match(/^(belt:)?(ST\d+):([^=]+)(?:=(.+))?$/) ?? fail(`can't read the change "${text}"`);
  return { target: `${belt ?? ''}${idOf(code)}`, field, to: value === undefined ? null : JSON.parse(value) };
});
const { docs, results: made } = applyChanges(before, asked);
made.filter((item) => item.refused).forEach((item) => fail(item.why));

const sha = (text) => createHash('sha256').update(text).digest('hex').slice(0, 10);
const answer = ({ error, ...rest }) => (error ? fail(error) : rest);

// 1. A wrong link, planted: the last station leads back to the first. It must not get any further.
const wrong = structuredClone(docs);
const [first, last] = [wrong.lineSpec.stations[0], wrong.lineSpec.stations.at(-1)];
wrong.stationSpecs[last.id].connections.downstream = { station: first.id, name: first.name, stage: last.gives };
const refused = docProblems(wrong, { asked: true });
const accepted = docProblems(docs, { asked: true });

// 2. The same documents as params, model, 3D line and runs.
const paramsOf = (of) => completeParams(buildParams({ lineJson: lineData(of.lineSpec, of.stationSpecs, { slug: options.line }), ...of }));
const params = paramsOf(docs);
const model = modelFor({ parentModel, before: lineSpec, after: docs.lineSpec });
const work = path.join(REPO, 'src/station/drafts', `trace-${process.pid}`);
let trace;
try {
  writeVersion({ from, to: work, docs, n: 1 });
  const sim = path.join(work, 'sim');
  mkdirSync(sim, { recursive: true });
  const [modelPath, twinFile] = [path.join(sim, 'model.py'), path.join(sim, 'twin.json')];
  writeFileSync(modelPath, model.text);
  const line = await openLine(path.basename(work), { manifestUrl: pathToFileURL(path.join(work, 'line/manifest.js')).href });
  const played = runLine(line, { params, rejects: false });
  writeFileSync(twinFile, JSON.stringify(played.log));
  await runPython('summarize.py', [twinFile]);
  const twinLog = JSON.parse(readFileSync(twinFile, 'utf8'));
  const { log } = answer(await runModel({ modelPath, params, scenario: 'nominal', options: { variability: false, breakdowns: false, scrap: false } }));
  const matching = layoutDiff({ ...docs, params, line, log, twin: twinLog });
  const [validation, { results: exact }, { results }, { results: earlier }] = [
    await validateModel({ modelPath, params, twinLog }),
    answer(await runExperiment({ modelPath, params, runMode: 'deterministic' })), answer(await runExperiment({ modelPath, params })),
    answer(await runExperiment({ modelPath: parentModel, params: paramsOf(before) })),
  ];
  const units = (events) => { const of = (kind) => events.filter((event) => event.kind === kind).length; const [started, good, scrapped] = [of('release'), of('exit'), of('reject')]; return { started, good, scrapped, inLine: started - good - scrapped }; };
  trace = {
    format: 'factorymas-trace', formatVersion: 1, date: new Date().toISOString(), git: gitState(), line: options.line, name: lineSpec.meta.name,
    changes: made.map(({ text, label, why }) => ({ text, label, why })),
    wrongLink: { planted: `${last.code} leads back to ${first.code}`, refused: refused.length > 0, reason: refused[0] ?? null },
    chain: {
      documents: { revision: docs.lineSpec.meta.revision, hash: specHash(docs).slice(0, 10), problems: accepted }, params: { hash: results.paramsHash.slice(0, 10) },
      model: { hash: sha(model.text), by: model.by === 'parent' ? 'the same model, on the new numbers' : 'written by the program for the new list of stations' },
      validator: { ok: validation.ok, problems: validation.problems.map(({ message }) => message), against3d: `${validation.conformance.filter((row) => row.ok).length} of ${validation.conformance.length}` },
      scene: { finished: played.finished }, results: { modelHash: results.modelHash.slice(0, 10), paramsHash: results.paramsHash.slice(0, 10), seeds: [results.seeds[0], results.seeds.at(-1)] },
    },
    matching: { checked: matching.checked, mismatches: matching.mismatches, rows: matching.rows },
    balance: [
      { stage: 'The run its documents ask for', started: docs.lineSpec.runSize }, { stage: 'SimPy, one run', ...units(log.events) }, { stage: '3D line, the same run', ...units(twinLog.events) },
      { stage: 'SimPy, one exact shift', ...exact.scenarios[0].balance }, { stage: 'SimPy, 30 random shifts', ...results.scenarios[0].balance },
    ],
    bottleneck: [earlier.bottleneck, results.bottleneck],
    effect: options.changes.length ? {
      rows: compareResults(earlier, results).rows,
      stations: docs.lineSpec.stations.filter(({ id }) => earlier.scenarios[0].stations[id]).map(({ id, code, name }) => ({ code, name, ...Object.fromEntries(['utilisation', 'blockedShare', 'starvedShare', 'bottleneckShare'].map((key) => [key, [earlier, results].map((of) => of.scenarios[0].stations[id][key]).map(({ mean, low, high }) => ({ mean, low, high }))])) })),
    } : null,
  };
} finally {
  rmSync(work, { recursive: true, force: true });
}

const num = (value) => (value == null ? '–' : typeof value === 'number' ? String(Number(value.toFixed(Math.abs(value) < 10 ? 2 : 1))) : Array.isArray(value) ? value.join(', ') : String(value));
const table = (head, rows) => [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((row) => `| ${row.map(num).map((text) => text.replaceAll('|', '/')).join(' | ')} |`)].join('\n');
const share = ({ mean, low, high }) => `${(mean * 100).toFixed(1)} % (${(low * 100).toFixed(1)} to ${(high * 100).toFixed(1)})`;
const pictures = Object.entries(PICTURE_NAMES);
const { chain } = trace;
const code = (id) => docs.lineSpec.stations.find((station) => station.id === id)?.code ?? id;
const page = [
  `# ${trace.name}: one version through every stage`, `Written by \`npm run trace\` on ${trace.date.slice(0, 10)} at commit \`${trace.git.commit?.slice(0, 7)}\`${trace.git.changed ? ' (with changes not committed)' : ''}. Don't edit it by hand.`,
  '## What changed', trace.changes.length ? trace.changes.map(({ text, why }) => `- **${text}.**${why ? ` ${why}` : ''}`).join('\n') : 'Nothing: the line as it was built.',
  '## A wrong link, planted first', `${trace.wrongLink.planted}: **${trace.wrongLink.refused ? 'refused' : 'NOT refused'}**. ${trace.wrongLink.reason ?? ''}\n\nWith the right link the documents have ${chain.documents.problems.length} problems, and go on:`,
  '## The chain', table(['Stage', 'What it is', 'Result'], [
    ['Documents', `revision ${chain.documents.revision}, hash ${chain.documents.hash}`, `${chain.documents.problems.length} problems`], ['params.json', `hash ${chain.params.hash}`, 'made from the documents by code'],
    ['Model', `hash ${chain.model.hash}`, chain.model.by], ['Sim validator', 'seven runs, twelve checks', `${chain.validator.ok ? 'passed' : `refused: ${chain.validator.problems[0]}`}; ${chain.validator.against3d} timings agree with the 3D line`],
    ['3D line', 'built and run once', chain.scene.finished ? 'finished its run' : 'did not finish'], ['30 random shifts', `model ${chain.results.modelHash}, params ${chain.results.paramsHash}`, `seeds ${chain.results.seeds.join('–')}`],
  ]),
  '## Units: started = good + scrapped + still in the line', table(['Stage', 'Started', 'Good', 'Scrapped', 'Still in the line', 'Adds up'], trace.balance.map(({ stage, started, good, scrapped, inLine }) => [stage, started, good, scrapped, inLine, good === undefined ? '–' : started === good + scrapped + inLine ? 'yes' : 'NO'])),
  ...(trace.effect ? [
    '## What the change does (30 shifts, the same seeds)', table(['Measure', 'Before', 'After', 'Change', '95 % range', 'Clear'], trace.effect.rows.map((row) => [`${row.name} (${row.unit})`, row.a, row.b, row.difference, `${num(row.low)} to ${num(row.high)}`, row.clear ? 'yes' : 'no'])),
    table(['Station', 'Working', 'Blocked', 'Waiting', 'Share of the time it is the bottleneck'], trace.effect.stations.map((station) => [`${station.code} ${station.name}`, ...['utilisation', 'blockedShare', 'starvedShare', 'bottleneckShare'].map((key) => station[key].map(share).join(' → '))])),
    `The bottleneck ${trace.bottleneck[0] === trace.bottleneck[1] ? `stays ${code(trace.bottleneck[1])}` : `moves from ${code(trace.bottleneck[0])} to ${code(trace.bottleneck[1])}`}.`,
  ] : []),
  `## The same line at every stage: ${trace.matching.mismatches} mismatches in ${trace.matching.rows.length} comparisons`, table(['', '', ...pictures.map(([, name]) => name), 'Match'], trace.matching.rows.map((row) => [row.group, row.what, ...pictures.map(([key]) => row[key]), row.ok ? 'yes' : 'NO'])),
].join('\n\n');
const stem = `${trace.date.slice(0, 10)}-${options.line}${options.changes.map((text) => `-${text.toLowerCase().replace(/[^a-z0-9.]+/g, '-')}`).join('')}`;
const file = writeNew(path.join(REPO, 'results/trace'), stem, trace);
writeFileSync(file.replace(/\.json$/, '.md'), `${page}\n`);
console.log(`${trace.changes.map(({ text }) => text).join('; ') || 'as built'} · wrong link ${trace.wrongLink.refused ? 'refused' : 'NOT REFUSED'} · validator ${validationWord(chain.validator.ok)} · ${trace.matching.mismatches} of ${trace.matching.rows.length} differ · units ${trace.balance.every(({ started, good, scrapped, inLine }) => good === undefined || started === good + scrapped + inLine) ? 'add up' : 'DO NOT ADD UP'} · ${path.relative(REPO, file)}`);
function validationWord(ok) { return ok ? 'passed' : 'REFUSED'; }
