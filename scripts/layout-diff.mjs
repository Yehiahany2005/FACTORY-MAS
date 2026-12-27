// Compares the pictures of a line: its documents, what SimPy is told (params), what its run does,
// and the 3D scene with its own run.
//
//   npm run layout-diff -- <line>            a line in src/station/generated/
//   npm run layout-diff -- <folder>          a line's folder anywhere under src/station/ (a draft)
//   --all                                    also list what agrees
//   --json <file>                            also write { rows, mismatches, checked } there
//   --sim <folder>                           the folder of the model that is really run (params.json
//                                            and model.py): compares those params, runs the model
//                                            once and compares that run too. A line with a model
//                                            of its own (its sim/ or sim/models/) uses it by itself; --no-sim leaves it out
//   --sandbox                                runs that model in the no-network sandbox (an agent's)
//   --twin-out <file>                        also run the 3D line once, every unit good, and write
//                                            its log there (what the Sim validator compares with)
// Ends with 1 when anything doesn't match. The comparison is agent/sim/layout-diff.mjs.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { layoutDiff, PICTURE_NAMES } from '../agent/sim/layout-diff.mjs';
import { buildParams, loadLine } from '../agent/sim/params.mjs';
import { runModel } from '../agent/sim/python.mjs';
import { openLine, runLine } from '../src/sim/headless.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const options = { all: false, json: null, twin: null, line: null, sim: undefined, mode: 'local' };
while (args.length) {
  const arg = args.shift();
  if (arg === '--all') options.all = true;
  else if (arg === '--json') options.json = args.shift();
  else if (arg === '--sim') options.sim = path.resolve(args.shift());
  else if (arg === '--no-sim') options.sim = null;
  else if (arg === '--sandbox') options.mode = 'sandbox';
  else if (arg === '--twin-out') options.twin = args.shift();
  else if (!arg.startsWith('--') && !options.line) options.line = arg;
  else { console.error(`layout-diff: unknown option '${arg}'`); process.exit(2); }
}
if (!options.line) { console.error('layout-diff: name a line, e.g. npm run layout-diff -- toy-car-line-sonnet'); process.exit(2); }
const named = path.join(REPO, 'src/station/generated', options.line);
const folder = existsSync(path.join(named, 'line/manifest.js')) ? named : path.resolve(options.line);
if (!existsSync(path.join(folder, 'line/manifest.js'))) { console.error(`layout-diff: no line in ${folder}`); process.exit(2); }

const write = (file, value) => { mkdirSync(path.dirname(path.resolve(file)), { recursive: true }); writeFileSync(file, `${JSON.stringify(value)}\n`); };
const loaded = loadLine(folder);
const model = options.sim === undefined ? [path.join(folder, 'sim'), path.join(REPO, 'sim/models', path.basename(folder))].find((dir) => existsSync(path.join(dir, 'model.py'))) : options.sim;
const hasModel = Boolean(model) && existsSync(path.join(model, 'model.py'));
if (options.sim && !hasModel) { console.error(`layout-diff: no model.py in ${options.sim}`); process.exit(2); }
// The params the model really runs on, else what the documents would give it.
const params = hasModel ? JSON.parse(readFileSync(path.join(model, 'params.json'), 'utf8')) : buildParams(loaded);
const line = await openLine(path.basename(folder), { manifestUrl: pathToFileURL(path.join(folder, 'line/manifest.js')).href });
const ran = hasModel ? await runModel({ modelPath: path.join(model, 'model.py'), params, scenario: 'nominal', options: { variability: false, breakdowns: false, scrap: false }, mode: options.mode }) : {};
if (ran.error) { console.error(`layout-diff: the model didn't run: ${ran.error}`); process.exit(3); }
// The 3D run is only needed beside SimPy's, or when its log is asked for.
const played = hasModel || options.twin ? runLine(line, { params, rejects: false }) : null;
const result = layoutDiff({ ...loaded, params, line, log: ran.log ?? null, twin: ran.log && played.finished ? played.log : null });
if (options.json) write(options.json, result);
const say = (value) => (value === undefined ? '–' : Array.isArray(value) ? value.join(', ') : String(value));
result.rows.filter((row) => options.all || !row.ok).forEach((row) => console.log(`${row.ok ? 'ok ' : 'BAD'} ${row.group} · ${row.what}: ${Object.entries(PICTURE_NAMES).filter(([key]) => key in row).map(([key, name]) => `${name} ${say(row[key])}`).join(' · ')}`));
console.log(`${path.basename(folder)}: ${result.mismatches} mismatch${result.mismatches === 1 ? '' : 'es'} in ${result.rows.length} checks of ${result.checked}.`);
if (options.twin) {
  if (!played.finished) { console.error(`layout-diff: the 3D line did not finish its run of ${params.runSize} in ${params.horizon} s`); process.exit(3); }
  write(options.twin, played.log);
}
process.exitCode = result.mismatches ? 1 : 0;
