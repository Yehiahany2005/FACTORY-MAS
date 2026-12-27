// Compares the three pictures of a line: its documents, what SimPy is told, and the 3D scene.
//
//   npm run layout-diff -- <line>            a line in src/station/generated/
//   npm run layout-diff -- <folder>          a line's folder anywhere under src/station/ (a draft)
//   --all                                    also list what agrees
//   --json <file>                            also write { rows, mismatches, checked } there
//   --twin-out <file>                        also run the 3D line once, every unit good, and write
//                                            its log there (what the Sim validator compares with)
// Ends with 1 when anything doesn't match. The comparison is agent/sim/layout-diff.mjs.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { layoutDiff } from '../agent/sim/layout-diff.mjs';
import { buildParams, loadLine } from '../agent/sim/params.mjs';
import { openLine, runLine } from '../src/sim/headless.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const options = { all: false, json: null, twin: null, line: null };
while (args.length) {
  const arg = args.shift();
  if (arg === '--all') options.all = true;
  else if (arg === '--json') options.json = args.shift();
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
const params = buildParams(loaded);
const line = await openLine(path.basename(folder), { manifestUrl: pathToFileURL(path.join(folder, 'line/manifest.js')).href });
const result = layoutDiff({ ...loaded, params, line });
if (options.json) write(options.json, result);
const say = (value) => (value === undefined ? '–' : Array.isArray(value) ? value.join(', ') : String(value));
result.rows.filter((row) => options.all || !row.ok).forEach((row) => console.log(`${row.ok ? 'ok ' : 'BAD'} ${row.what}: document ${say(row.document)} · SimPy ${say(row.simpy)} · 3D ${say(row.scene)}`));
console.log(`${path.basename(folder)}: ${result.mismatches} mismatch${result.mismatches === 1 ? '' : 'es'} in ${result.rows.length} checks of ${result.checked}.`);
if (options.twin) {
  const run = runLine(line, { params, rejects: false });
  if (!run.finished) { console.error(`layout-diff: the 3D line did not finish its run of ${params.runSize} in ${params.horizon} s`); process.exit(3); }
  write(options.twin, run.log);
}
process.exitCode = result.mismatches ? 1 : 0;
