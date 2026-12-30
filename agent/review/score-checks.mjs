/*
 * The score of the measurements (docs/planning/Documents and ReviewFixer Improvements.md, 2.9): runs
 * check-contact.mjs on stations whose faults are known and says what it found, missed and got wrong.
 * Free: code only, no browser, no agent. About a minute.
 *
 *   npm run score:checks [-- <part of a name> …] [--at-once 6] [--all]
 *
 * cases/labels.json: every station with each of its findings judged once by a person's eye:
 *   "<name>": { "from": folder, "set": "known faults" | "saved line" | "good",
 *               "faults": { "<key>": "in plain words" },     must be found
 *               "right":  { "<key>": "why it is right" } }   must not be found
 * A key is problems.mjs' contactKey: kind|names. A good station has no faults and must raise nothing.
 * cases/ holds the stations as they were before their repair; the saved lines are read where they are.
 *
 * Exits 1 when a fault is missed, something right is reported, or a finding is there that nobody has
 * judged yet (look at it, then add it to labels.json).
 */
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { contactKey } from './problems.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../..');

/** What one station's findings are worth against its labels. */
export function judge({ faults = {}, right = {} }, findings) {
  const found = new Map(findings.filter(({ confirmed }) => confirmed).map((one) => [contactKey(one), one]));
  return {
    found: Object.keys(faults).filter((key) => found.has(key)),
    missed: Object.keys(faults).filter((key) => !found.has(key)),
    falseAlarms: Object.keys(right).filter((key) => found.has(key)),
    unjudged: [...found].filter(([key]) => !(key in faults) && !(key in right)).map(([key, { what }]) => ({ key, what })),
  };
}

const run = (folder, file) => new Promise((resolve) => {
  const started = Date.now();
  const child = spawn(process.execPath, ['--no-warnings', path.join(HERE, 'check-contact.mjs'), folder, '--json', file], { cwd: REPO, stdio: ['ignore', 'ignore', 'pipe'] });
  let said = '';
  child.stderr.on('data', (data) => { said += data; });
  child.on('close', (code) => {
    const took = (Date.now() - started) / 1000;
    resolve(code === 0 ? { took, ...JSON.parse(readFileSync(file, 'utf8')) } : { took, error: said.trim().split('\n').find((line) => /Error/.test(line)) ?? `it stopped (${code})`, findings: [] });
  });
});

async function main(args) {
  const at = args.indexOf('--at-once');
  const atOnce = Math.min(at >= 0 ? Number(args.splice(at, 2)[1]) : 6, Math.max(1, os.cpus().length - 1));
  const all = args.includes('--all');
  const names = args.filter((arg) => !arg.startsWith('--'));
  const labels = JSON.parse(readFileSync(path.join(HERE, 'cases/labels.json'), 'utf8'));
  const cases = Object.entries(labels).filter(([name]) => !names.length || names.some((part) => name.includes(part)));
  if (!cases.length) throw new Error(`no station's name has ${names.join(' or ')} in it`);
  mkdirSync(path.join(REPO, 'src/station/drafts'), { recursive: true });
  // The stored stations import the kit, so they are laid out where a line's stations stand.
  const work = mkdtempSync(path.join(REPO, 'src/station/drafts/score-run-'));
  const out = mkdtempSync(path.join(os.tmpdir(), 'factory-score-'));
  const clean = () => [work, out].forEach((folder) => rmSync(folder, { recursive: true, force: true }));
  process.on('exit', clean);
  ['SIGINT', 'SIGTERM'].forEach((signal) => process.on(signal, () => process.exit(1)));
  const lines = new Map();
  const place = (from) => {
    if (!from.startsWith('cases/')) return path.join(REPO, from);
    const [, line, station] = from.split('/');
    if (!lines.has(line)) {
      // …/drafts/<line>/<st>: one folder of drafts for each line, all of them this run's own.
      const to = `${work}-${line}`;
      lines.set(line, to);
      process.on('exit', () => rmSync(to, { recursive: true, force: true }));
      cpSync(path.join(HERE, 'cases', line), to, { recursive: true });
    }
    return path.join(lines.get(line), station);
  };
  const queue = cases.map(([name, label], n) => ({ name, label, folder: place(label.from), file: path.join(out, `${n}.json`) })).filter(({ folder, name }) => existsSync(folder) || console.log(`? ${name}: its folder is gone`))
    .sort((a, b) => (b.label.seconds ?? 0) - (a.label.seconds ?? 0));
  const rows = [];
  await Promise.all(Array.from({ length: atOnce }, async () => {
    for (let one = queue.shift(); one; one = queue.shift()) {
      const result = await run(one.folder, one.file);
      rows.push({ ...one, result, ...judge(one.label, result.findings) });
    }
  }));
  rows.sort((a, b) => a.label.set.localeCompare(b.label.set) || a.name.localeCompare(b.name));
  let bad = 0;
  let set = null;
  rows.forEach(({ name, label, result, found, missed, falseAlarms, unjudged }) => {
    if (label.set !== set) { set = label.set; console.log(`\n${set}`); }
    const wrong = missed.length + falseAlarms.length + unjudged.length + (result.error ? 1 : 0);
    bad += wrong;
    console.log(`  ${wrong ? '✗' : '✓'} ${name.padEnd(28)} ${String(found.length).padStart(3)} of ${Object.keys(label.faults ?? {}).length} faults found · ${result.took.toFixed(0)} s`);
    if (result.error) console.log(`      it doesn't run: ${result.error}`);
    if (all) found.forEach((key) => console.log(`      found: ${label.faults[key]}`));
    missed.forEach((key) => console.log(`      MISSED: ${label.faults[key]}  [${key}]`));
    falseAlarms.forEach((key) => console.log(`      FALSE ALARM: ${label.right[key]}  [${key}]`));
    unjudged.forEach(({ key, what }) => console.log(`      NOT JUDGED YET: ${what}  [${key}]`));
  });
  const sum = (field) => rows.reduce((total, row) => total + row[field].length, 0);
  console.log(`\n${sum('found')} of ${sum('found') + sum('missed')} known faults found, ${sum('falseAlarms')} false alarms, ${sum('unjudged')} not judged yet, ${rows.length} stations`);
  return bad ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) process.exit(await main(process.argv.slice(2)));
