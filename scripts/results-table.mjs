// Turns everything kept in results/ into one table: results/RESULTS.md and results/results.csv.
//
//   npm run results-table
//
// Which rows there are and what each says: agent/sim/results-table.mjs.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { REPO } from '../agent/sim/params.mjs';
import { tableRows, toCsv, toMarkdown } from '../agent/sim/results-table.mjs';

const from = (folder) => {
  const dir = path.join(REPO, 'results', folder);
  if (!existsSync(dir)) return [];
  const read = readdirSync(dir).filter((name) => name.endsWith('.json')).map((name) => ({ file: `${folder}/${name}`, data: JSON.parse(readFileSync(path.join(dir, name), 'utf8')) }));
  return read.sort((a, b) => ((a.data.date ?? a.file) < (b.data.date ?? b.file) ? -1 : 1));
};
const kept = Object.fromEntries(['trials', 'scalability', 'robustness', 'accuracy', 'baseline'].map((folder) => [folder, from(folder)]));
const rows = tableRows(kept);
writeFileSync(path.join(REPO, 'results/RESULTS.md'), toMarkdown(rows, { missing: ['accuracy', 'scalability', 'robustness', 'improvement'] }));
writeFileSync(path.join(REPO, 'results/results.csv'), toCsv(rows));
console.log(`${rows.length} rows in results/RESULTS.md and results/results.csv`);
