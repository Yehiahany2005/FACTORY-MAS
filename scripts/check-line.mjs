// Runs a whole line once from Start to the end of its run without drawing anything (seconds, no
// browser), and prints what it saw as one line of JSON:
//   { finished, seconds, jumps: { 'ST4 to ST5, taken': metres }, problems: [{ check, message, time, count }] }
// npm run verify calls it for a line before it opens the browser, so a line that breaks or whose
// products jump from one station to the next is known at once and the Fixer is told where.
//
//   node scripts/check-line.mjs <folder of the line>/line/manifest.js [--limit <simulated seconds>]
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { openLine } from '../src/sim/headless.js';
import { runToEnd } from '../src/verify/lineRun.js';

const [file, flag, value] = process.argv.slice(2);
if (!file) {
  console.error('check-line: name the line\'s manifest.js');
  process.exit(2);
}
const line = await openLine(file, { manifestUrl: pathToFileURL(path.resolve(file)).href });
console.log(JSON.stringify(runToEnd(line, { limit: flag === '--limit' ? Number(value) : Infinity })));
