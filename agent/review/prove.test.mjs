// The fixer's proof (prove.mjs): what makes anything worse is put back by the program, there and then.
// verify is played: it writes the report the test gives it.
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, expect, it } from 'vitest';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const roots = [];
afterAll(() => roots.forEach((root) => rmSync(root, { recursive: true, force: true })));

function sandbox(checks) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'prove '));
  roots.push(root);
  const station = path.join(root, 'src/station/generated/st1');
  const put = (file, text) => { mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); writeFileSync(path.join(root, file), text); };
  put('src/station/generated/st1/Station.js', 'as built');
  put('verify-out/steps/0/station/Station.js', 'as built');
  put('problems.json', JSON.stringify([{ id: 'P1', source: 'contact', kind: 'through', where: 'Rim', with: 'Wall', names: ['Rim'], time: 5 }, { id: 'P2', source: 'reviewer', kind: 'look', names: ['Door'], time: 3 }]));
  put('checks.json', JSON.stringify(checks));
  put('verify.sh', '#!/bin/sh\nmkdir -p "$(dirname "$1")"\ncp report-now.json "$1"\n');
  chmodSync(path.join(root, 'verify.sh'), 0o755);
  return {
    root,
    code: () => readFileSync(path.join(station, 'Station.js'), 'utf8'),
    steps: () => readdirSync(path.join(root, 'verify-out/steps')).filter((name) => !name.endsWith('.json')).sort(),
    prove(code, report, id = 'P1') {
      writeFileSync(path.join(station, 'Station.js'), code);
      put('report-now.json', JSON.stringify(report));
      const run = spawnSync(process.execPath, [path.join(HERE, 'prove.mjs'), id], { cwd: root, encoding: 'utf8', env: { ...process.env, PILOT_SLUG: 'st1', PROVE_LIST: path.join(root, 'problems.json'), PROVE_CHECKS: path.join(root, 'checks.json'), PROVE_VERIFY: path.join(root, 'verify.sh') } });
      return { ok: run.status === 0, said: run.stdout + run.stderr };
    },
  };
}
const finding = (more) => ({ kind: 'through', where: 'Rim', with: 'Wall', what: 'Rim passes 29 mm into Wall', time: 5, from: 4, to: 6, mm: 29, confirmed: true, ...more });
const report = (...findings) => ({ passed: true, contact: { findings } });
const late = finding({ kind: 'time', where: 'Rim travelling', with: null, what: '“Rim travelling” takes 3.3 s, the document says 7.8 s' });

it('keeps a fix that makes nothing worse, and puts back one that shortens a step', () => {
  const box = sandbox(report(finding()));
  const good = box.prove('fixed', report());
  expect(good.said).toMatch(/✓ P1: gone/);
  expect(good.ok).toBe(true);
  // The harmful fix of 30 December: the next rim comes while the machine still cuts.
  const bad = box.prove('shorter', report(late), 'P2');
  expect(bad.ok).toBe(false);
  expect(bad.said).toMatch(/MADE SOMETHING WORSE:\n {2}- “Rim travelling” takes 3\.3 s/);
  expect(box.code()).toBe('fixed');
  expect(box.steps()).toEqual(['0', '1', expect.stringMatching(/^undone-2-/)]);
});

it('goes back to the station as it was when the very first fix is worse, or does not open', () => {
  const box = sandbox(report(finding()));
  box.prove('worse', report(finding(), late));
  expect(box.code()).toBe('as built');
  box.prove('broken', { error: 'part is not defined' });
  expect(box.code()).toBe('as built');
  expect(existsSync(path.join(box.root, 'verify-out/steps/1'))).toBe(false);
});

it('notices when a later fix brings back what an earlier one mended', () => {
  const box = sandbox(report(finding()));
  expect(box.prove('fixed', report()).ok).toBe(true);
  expect(box.prove('back again', report(finding()), 'P2').ok).toBe(false);
  expect(box.code()).toBe('fixed');
});
