/*
 * The fixer's proof of a fix, inside its sandbox, before it goes on to the next problem:
 *
 *   node agent/review/prove.mjs P3 [P4 …]
 *
 * Everything code can check runs again over the whole cycle (contacts, the timetable and its times, the
 * automatic checks, the document's `code` criteria), and what only an eye can judge is photographed.
 * Better and nothing worse: a copy of the station is kept in verify-out/steps/<n>/. Anything worse
 * than in the last good copy: **the station is put back to that copy**, so it can never end worse than
 * it was, and what was tried is kept in verify-out/steps/undone-<n>/. The program measures it all once
 * more itself after the run (problems.mjs, run-loop.sh).
 *
 * steps/0 is the station before the fixer began (run-fix.sh); /review/checks.json is its report.
 */
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { addMeasured, brokenBy, contactKey, newList } from './problems.mjs';

const { PILOT_SLUG: slug, PILOT_FOLDER: folder = slug, PROVE_LIST = '/review/problems.json', PROVE_CHECKS = '/review/checks.json' } = process.env;
const ids = process.argv.slice(2);
const readJson = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null);
const problems = (readJson(PROVE_LIST) ?? []).filter(({ id }) => ids.includes(id));
if (!slug || !problems.length) {
  console.error('usage: node agent/review/prove.mjs <problem id> [more ids]   (the ids in /review/problems.json)');
  process.exit(2);
}
const station = path.join('src/station/generated', folder);
const steps = 'verify-out/steps';
mkdirSync(steps, { recursive: true });
const kept = readdirSync(steps).filter((name) => /^\d+$/.test(name)).map(Number).sort((a, b) => a - b);
const last = kept.at(-1) ?? null;
const n = (last ?? 0) + 1;

const ask = path.join(steps, 'ask.json');
const looks = problems.filter(({ source }) => !['contact', 'check'].includes(source));
writeFileSync(ask, JSON.stringify({ shots: looks.map(({ id, time, names }) => ({ id, time: time ?? 5, focus: names[0] ?? null, angles: 2 })) }));
const out = path.join('verify-out/proof', slug, 'report.json');
rmSync(out, { force: true });
const run = process.env.PROVE_VERIFY
  ? spawnSync(process.env.PROVE_VERIFY, [out], { encoding: 'utf8' })
  : spawnSync('npm', ['run', 'verify', '--silent', '--', slug, '--only-shots', ask, '--contact', '--t', '5', '--cam', 'iso', '--out', 'verify-out/proof'], { encoding: 'utf8' });
const report = readJson(out) ?? { error: `no report: ${(run.stderr || run.stdout || '').trim().split('\n').at(-1)}` };

// What is worse than in the last good copy.
const list = newList(slug);
const before = (last ? readJson(path.join(steps, String(last), 'report.json')) : null) ?? readJson(PROVE_CHECKS);
if (before) addMeasured(list, before);
const broken = before || report.error ? brokenBy(list, report) : [];

const failures = new Set((report.contact?.findings ?? []).filter(({ confirmed }) => confirmed).map(contactKey));
const results = problems.map((one) => {
  if (report.error) return { id: one.id, ok: false, text: 'the station does not open' };
  if (one.source === 'contact') {
    if (report.contact?.error || !report.contact) return { id: one.id, ok: false, text: `could not be measured: ${report.contact?.error ?? 'no measurement'}` };
    const still = failures.has(contactKey(one)) && report.contact.findings.find((finding) => finding.confirmed && contactKey(finding) === contactKey(one));
    return { id: one.id, ok: !still, text: still ? `still there: ${still.what}, at ${still.time} s` : 'gone, measured over the whole cycle' };
  }
  if (one.source === 'check') return { id: one.id, ok: report.passed, text: report.passed ? 'the checks pass' : 'the checks still fail' };
  const shots = (report.shots ?? []).filter(({ id }) => id === one.id).map(({ file }) => file);
  return { id: one.id, ok: null, text: `look at ${shots.join(' and ')}: does it show the problem gone?` };
});
results.forEach(({ id, ok, text }) => console.log(`${ok === null ? '?' : ok ? '✓' : '✗'} ${id}: ${text}`));

const copyTo = (to) => { rmSync(to, { recursive: true, force: true }); cpSync(station, to, { recursive: true }); };
if (broken.length) {
  copyTo(path.join(steps, `undone-${n}-${Date.now()}`, 'station'));
  const good = last === null ? null : path.join(steps, String(last), 'station');
  if (good && existsSync(good)) {
    // The folder itself is mounted: only what is in it is replaced.
    readdirSync(station).forEach((name) => { try { rmSync(path.join(station, name), { recursive: true, force: true }); } catch { /* read-only for you */ } });
    cpSync(good, station, { recursive: true, filter: (from) => !/^(product|line|sim)$/.test(path.relative(good, from)) || !existsSync(path.join(station, path.relative(good, from))) });
  }
  console.log(`\n✗ THIS MADE SOMETHING WORSE:\n${broken.map((what) => `  - ${what}`).join('\n')}\n${good ? 'The station was put back as it was before this fix. Try another way.' : 'Take it back.'}`);
  process.exit(1);
}
copyTo(path.join(steps, String(n), 'station'));
writeFileSync(path.join(steps, String(n), 'result.json'), JSON.stringify(results));
writeFileSync(path.join(steps, String(n), 'report.json'), JSON.stringify(report));
console.log('Nothing got worse: this copy is kept.');
