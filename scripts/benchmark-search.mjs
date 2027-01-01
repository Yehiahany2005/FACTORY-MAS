// The search benchmark (results/README.md): NSGA-II beside the search used before it, random search and TPE, on the
// same configurations, limits, runs and number of tries. This file makes the studies the way the server does and
// hands them to sim/benchmark_search.py, which runs them and writes results/search-benchmark/<date>.json.
//
//   npm run benchmark-search [-- --workers 4] [--part exact|full|runs|sum]
//
// Every finished search is kept in sim/out/search-benchmark, so a stopped benchmark goes on where it was.
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { completeParams } from '../agent/sim/inputs.mjs';
import { checkStudy, studyOf } from '../agent/sim/optimizer.mjs';
import { buildParams, GENERATED, loadLine, REPO } from '../agent/sim/params.mjs';
import { pythonPath } from '../agent/sim/python.mjs';

const LINES = [['rims', 'rim-line-sonnet-edited'], ['bmx', 'bmx-bike-line-sonnet'], ['miu', 'miu-01-line-opus']];
const out = path.join(REPO, 'sim/out/search-benchmark');
mkdirSync(out, { recursive: true });
const lines = Object.fromEntries(LINES.map(([key, id]) => {
  const docs = loadLine(path.join(GENERATED, id));
  const params = completeParams(buildParams(docs));
  const bench = { params, docs };
  const { study } = studyOf(bench, checkStudy(bench, { goal: 'throughput' }).settings);
  return [key, { id, name: params.name, stations: params.stations.length, model: path.join(GENERATED, id, 'sim/model.py'), params, levers: study.levers }];
}));
const file = path.join(out, 'lines.json');
writeFileSync(file, JSON.stringify(lines));
process.exit(spawnSync(pythonPath(), [path.join(REPO, 'sim/benchmark_search.py'), file, ...process.argv.slice(2)], { stdio: 'inherit', cwd: REPO }).status ?? 1);
