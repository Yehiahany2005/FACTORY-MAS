/*
 * The fixer's own proof of a fix, inside its sandbox, before it goes on to the next problem:
 *
 *   node agent/review/prove.mjs P3 [P4 …]
 *
 * A contact is measured again round its moment; everything else is photographed from the side that
 * showed it, for the fixer to look at. It then keeps a copy of the station in verify-out/steps/, so
 * that a later fix that breaks something doesn't cost this one. The program measures everything
 * again itself after the run (problems.mjs): this is only for the fixer.
 */
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const { PILOT_SLUG: slug, PILOT_FOLDER: folder = slug } = process.env;
const ids = process.argv.slice(2);
const list = JSON.parse(readFileSync(process.env.PROVE_LIST ?? '/review/problems.json', 'utf8'));
const problems = list.filter(({ id }) => ids.includes(id));
if (!slug || !problems.length) {
  console.error('usage: node agent/review/prove.mjs <problem id> [more ids]   (the ids in /review/problems.json)');
  process.exit(2);
}
const station = path.join('src/station/generated', folder);
const steps = 'verify-out/steps';
mkdirSync(steps, { recursive: true });
const results = [];

const contacts = problems.filter(({ source }) => source === 'contact');
if (contacts.length) {
  const { checkContact } = await import('./check-contact.mjs');
  const { findings } = await checkContact(station, { near: contacts.map(({ from, to, time }) => [Math.max(0, Math.min(from, time) - 2), Math.max(to, time) + 2]) });
  const real = findings.filter(({ confirmed }) => confirmed);
  contacts.forEach((one) => {
    const still = real.find((finding) => finding.kind === one.kind && [finding.where, finding.with].every((name) => [one.where, one.with].includes(name)));
    results.push({ id: one.id, ok: !still, text: still ? `still there: ${still.what}, at ${still.time} s` : 'gone, measured' });
  });
  real.filter((finding) => !list.some((one) => one.where === finding.where && one.with === finding.with)).forEach((finding) => console.log(`  NEW, not on the list: ${finding.what}, at ${finding.time} s`));
}

const looks = problems.filter(({ source }) => source !== 'contact');
if (looks.length) {
  const ask = path.join(steps, 'ask.json');
  writeFileSync(ask, JSON.stringify({ shots: looks.map(({ id, time, names }) => ({ id, time: time ?? 5, focus: names[0] ?? null, angles: 2 })) }));
  const run = spawnSync('npm', ['run', 'verify', '--silent', '--', slug, '--only-shots', ask, '--t', '5', '--cam', 'iso', '--out', 'verify-out/proof'], { encoding: 'utf8' });
  console.log(run.stdout.trim().split('\n').slice(-12).join('\n'));
  const report = JSON.parse(readFileSync(path.join('verify-out/proof', slug, 'report.json'), 'utf8'));
  looks.forEach((one) => {
    const shots = (report.shots ?? []).filter(({ id }) => id === one.id).map(({ file }) => file);
    if (one.source === 'check') results.push({ id: one.id, ok: report.passed, text: report.passed ? 'the checks pass' : 'the checks still fail (above)' });
    else results.push({ id: one.id, ok: null, text: `look at ${shots.join(' and ')}: does it show the problem gone?` });
  });
}

const n = readdirSync(steps, { withFileTypes: true }).filter((entry) => entry.isDirectory()).length + 1;
const copy = path.join(steps, String(n));
cpSync(station, path.join(copy, 'station'), { recursive: true });
writeFileSync(path.join(copy, 'result.json'), JSON.stringify(results));
results.forEach(({ id, ok, text }) => console.log(`${ok === null ? '?' : ok ? '✓' : '✗'} ${id}: ${text}`));
