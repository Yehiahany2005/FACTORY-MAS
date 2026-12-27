// How the system grows with the line (results/README.md): lines of 3, 6, 12 and 24 stations.
//
//   npm run scalability [-- --sizes 3,6,12,24] [--no-scene] [--json <file>]
//
// Each is the toy car line with the team's camera inspection stations added at its end, through the
// same code that adds a station on the page. For each size: the time the documents' checks, one exact
// shift, 30 random shifts (on every core) and the 3D line take; whether the units add up; and what
// the matching report finds, wrong links and misplaced stations counted apart. So that "0 found" means
// something, a wrong link and a misplaced station are also planted, and must be found.
// The lines are made in src/station/drafts/ (not in git) and removed. The seeds run of each size is
// kept as a trial, the table in results/scalability/<date>.json.
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { inspectionEntry, inspectionSpec, writeInspection } from '../agent/line-builder/inspection-station.mjs';
import { lineData, stationFolder } from '../agent/line-builder/line-files.mjs';
import { writeVersion } from '../agent/line-builder/version-files.mjs';
import { docProblems, joinDocs } from '../agent/sim/changes.mjs';
import { completeParams } from '../agent/sim/inputs.mjs';
import { layoutDiff } from '../agent/sim/layout-diff.mjs';
import { applyOverrides, buildParams, GENERATED, idealMaximum, loadLine, REPO } from '../agent/sim/params.mjs';
import { runExperiment, runModel } from '../agent/sim/python.mjs';
import { gitState, makeTrial, writeNew, writeTrial } from '../agent/sim/trials.mjs';
import { checkLog } from '../agent/sim/validator.mjs';
import { openLine, runLine } from '../src/sim/headless.js';

const BASE = 'toy-car-line-sonnet';
const MODEL = path.join(REPO, 'agent/sim/chain-model.py');
const args = process.argv.slice(2);
const options = { sizes: [3, 6, 12, 24], scene: true, json: null };
while (args.length) {
  const arg = args.shift();
  if (arg === '--sizes') options.sizes = args.shift().split(',').map(Number);
  else if (arg === '--no-scene') options.scene = false;
  else if (arg === '--json') options.json = args.shift();
  else { console.error(`scalability: unknown option '${arg}'`); process.exit(2); }
}

const timed = async (run) => { const from = performance.now(); const value = await run(); return [value, Number(((performance.now() - from) / 1000).toFixed(2))]; };
const answer = (result, what) => { if (result.error) throw new Error(`${what}: ${result.error}`); return result; };

/** The toy car line with inspection stations up to `size`. */
function grown(size) {
  const { lineSpec, stationSpecs } = loadLine(path.join(GENERATED, BASE));
  const docs = structuredClone({ lineSpec, stationSpecs });
  while (docs.lineSpec.stations.length < size) {
    const index = docs.lineSpec.stations.length;
    const entry = inspectionEntry({ line: docs.lineSpec, index, code: `ST${index + 1}` });
    const like = docs.stationSpecs[docs.lineSpec.stations.at(-1).id];
    docs.lineSpec.stations.push(entry);
    docs.stationSpecs[entry.id] = inspectionSpec({ line: docs.lineSpec, index, like });
  }
  return joinDocs(docs);
}

const count = (report) => ({
  comparisons: report.rows.length, mismatches: report.mismatches,
  wrongLinks: report.rows.filter((row) => !row.ok && row.group === 'Links').length,
  misplaced: report.rows.filter((row) => !row.ok && row.group === 'Floor').length,
});

/** The line in 3D: built, run once and compared with its documents, params and a SimPy run. */
async function scene(size, docs, params, log) {
  const folder = path.join(REPO, `src/station/drafts/scalability-${size}`);
  const from = path.join(GENERATED, BASE);
  const added = docs.lineSpec.stations.filter(({ code }) => Number(code.slice(2)) > 3);
  try {
    writeVersion({ from, to: folder, docs, n: 1 });
    added.forEach(({ id, code }) => writeInspection(path.join(folder, stationFolder(code)), { slug: path.basename(folder), spec: docs.stationSpecs[id] }));
    if (added.length) writeVersion({ from, to: folder, docs, n: 1, keep: added.map(({ code }) => stationFolder(code)) });
    const [line, buildSeconds] = await timed(() => openLine(path.basename(folder), { manifestUrl: pathToFileURL(path.join(folder, 'line/manifest.js')).href }));
    const [played, runSeconds] = await timed(() => runLine(line, { params, rejects: false }));
    const compare = (documents) => layoutDiff({ ...documents, params, line, log, twin: played.finished ? played.log : null });
    // Planted: the first two stations of the document swap their neighbours, and the gap grows by 0.2 m.
    const linked = structuredClone(docs);
    const [one, two] = linked.lineSpec.stations;
    [linked.lineSpec.stations[0], linked.lineSpec.stations[1]] = [two, one];
    const moved = structuredClone(docs);
    moved.lineSpec.layout.gap += 0.2;
    return { finished: played.finished, buildSeconds, runSeconds, ...count(compare(docs)), planted: { wrongLinks: count(compare(linked)).wrongLinks, misplaced: count(compare(moved)).misplaced } };
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

const rows = [];
for (const size of options.sizes) {
  const docs = grown(size);
  const [problems, checkSeconds] = await timed(() => docProblems(docs, { asked: true }));
  const params = completeParams(buildParams({ lineJson: lineData(docs.lineSpec, docs.stationSpecs), ...docs }));
  const [exact, exactSeconds] = await timed(() => runModel({ modelPath: MODEL, params, options: { shift: true, mode: 'deterministic' }, scenario: 'deterministic' }));
  const { log } = answer(exact, `${size} stations, one shift`);
  const [seeds, seedsSeconds] = await timed(() => runExperiment({ modelPath: MODEL, params }));
  const { results } = answer(seeds, `${size} stations, 30 shifts`);
  const nominal = answer(await runModel({ modelPath: MODEL, params: applyOverrides(params), scenario: 'nominal', options: { variability: false, breakdowns: false, scrap: false } }), 'nominal').log;
  const [base] = results.scenarios;
  const row = {
    stations: size, documentProblems: problems.length, refusedBecause: problems[0] ?? null, checkSeconds, exactSeconds, seedsSeconds, events: log.events.length,
    logProblems: checkLog(log, params, { run: 'deterministic' }).length,
    output: base.kpis.output, most: idealMaximum(params.stations, params.operations.shift).units, balance: base.balance,
    scene: options.scene ? await scene(size, docs, params, nominal) : null,
  };
  const trial = makeTrial({
    name: `Synthetic line of ${size} stations`, source: 'synthetic', params, modelText: readFileSync(MODEL, 'utf8'), documents: docs, results, runMs: Math.round(seedsSeconds * 1000),
    line: { id: `synthetic-${size}`, name: `Toy car line grown to ${size} stations`, version: null, documentRevision: null }, notes: 'Made by scripts/scalability.mjs.',
  });
  row.trial = path.relative(REPO, writeTrial(trial));
  rows.push(row);
  const { scene: s } = row;
  console.log(`${String(size).padStart(2)} stations · checks ${checkSeconds} s, ${row.refusedBecause ? `refused (${row.refusedBecause})` : 'accepted'} · one shift ${exactSeconds} s (${row.events} events, ${row.logProblems} problems) · 30 shifts ${seedsSeconds} s, ${row.output.mean} good units (most: ${row.most})${s ? ` · 3D built in ${s.buildSeconds} s, run in ${s.runSeconds} s · ${s.mismatches} of ${s.comparisons} differ: ${s.wrongLinks} wrong links, ${s.misplaced} misplaced (planted: ${s.planted.wrongLinks} and ${s.planted.misplaced} found)` : ''}`);
}
const date = new Date().toISOString();
const kept = { format: 'factorymas-scalability', formatVersion: 1, date, git: gitState(), computer: { cpu: os.cpus()[0].model, cores: os.cpus().length, node: process.version }, base: BASE, rows };
if (options.json) writeFileSync(options.json, `${JSON.stringify(kept, null, 1)}\n`);
const file = options.json ?? writeNew(path.join(REPO, 'results/scalability'), date.slice(0, 10), kept);
console.log(`kept in ${path.relative(REPO, file)}`);
