// Compares two kept results: two trials, or an earlier results.json (results/baseline/) and a trial.
//
//   npm run compare-trials -- <earlier.json> <later.json> [--scenario base] [--other optimized] [--json <file>]
//
// It says first whether they may be compared at all: never an exact shift with random ones, never two
// shifts of another length. Same seeds are compared shift by shift. `*` marks a clear difference
// (its 95 % range leaves out zero).
import { readFileSync, writeFileSync } from 'node:fs';
import { comparable, compareResults, resultsOf } from '../agent/sim/evaluate.mjs';

const args = process.argv.slice(2);
const options = { files: [], scenario: 'base', other: null, json: null };
while (args.length) {
  const arg = args.shift();
  if (arg === '--scenario') options.scenario = args.shift();
  else if (arg === '--other') options.other = args.shift();
  else if (arg === '--json') options.json = args.shift();
  else if (!arg.startsWith('--')) options.files.push(arg);
  else { console.error(`compare-trials: unknown option '${arg}'`); process.exit(2); }
}
if (options.files.length !== 2) { console.error('compare-trials: give two files, the earlier one first'); process.exit(2); }

const kept = options.files.map((file) => JSON.parse(readFileSync(file, 'utf8')));
const [a, b] = kept.map(resultsOf);
if (!a || !b) { console.error('compare-trials: one of them holds no results'); process.exit(2); }
kept.forEach((item, i) => console.log(`${i ? 'later  ' : 'earlier'} ${options.files[i]} · ${item.date ? `${item.date.slice(0, 10)}, commit ${item.git?.commit?.slice(0, 7) ?? '–'}${item.git?.changed ? ' with changes' : ''}` : 'no date in the file'} · seeds ${resultsOf(item).seeds[0]}-${resultsOf(item).seeds.at(-1)}`));
const { problems, notes } = comparable(a, b);
notes.forEach((note) => console.log(`note: ${note}`));
if (problems.length) { problems.forEach((problem) => console.error(`can't be compared: ${problem}`)); process.exit(1); }
const compared = compareResults(a, b, { scenario: options.scenario, other: options.other ?? options.scenario });
compared.rows.forEach((row) => console.log(`${row.clear ? '*' : ' '} ${row.name.padEnd(22)} ${row.a} → ${row.b} ${row.unit} · ${row.difference >= 0 ? '+' : ''}${row.difference}${row.low === null ? '' : ` (${row.low} to ${row.high}${row.paired ? ', shift by shift' : ''})`}`));
if (options.json) writeFileSync(options.json, `${JSON.stringify({ files: options.files, notes, ...compared }, null, 1)}\n`);
