// The review → fix loop when things go wrong: the real run-loop.sh, take-shots.sh, run-review.sh
// and run-fix.sh, with only the containers played (testing/docker). No Docker, no Claude, free.
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { firstProblem, readLoop, runProblem } from '../server/records.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BUILT = '// as the builder left it\n';
const roots = [];
afterAll(() => { roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true })); });

/** One script to its end; several run at the same time, each in its own folder. */
const runScript = (args, options) => new Promise((resolve) => {
  const child = spawn('/bin/bash', args, options);
  const out = { stdout: '', stderr: '' };
  for (const name of ['stdout', 'stderr']) child[name].on('data', (chunk) => { out[name] += chunk; });
  child.on('close', (status) => resolve({ ...out, status }));
});

/** Runs the loop on a small station; `plan`: what each container does (testing/docker). */
async function loop(plan, env = {}) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'twingen loop-')); // a space in the path, as in this repository's
  roots.push(root);
  const station = path.join(root, 'lines/test-station');
  mkdirSync(station, { recursive: true });
  mkdirSync(path.join(root, 'state'));
  writeFileSync(path.join(station, 'Station.js'), BUILT);
  writeFileSync(path.join(station, 'spec.json'), JSON.stringify({ meta: { id: 'test-station', code: 'ST1', name: 'Test', revision: 1, summary: 'A test.' }, acceptance: [{ id: 'AC-look', text: 'It looks right', checkedBy: 'reviewer' }] }));
  writeFileSync(path.join(root, 'state/plan.json'), JSON.stringify(plan));
  writeFileSync(path.join(root, 'token.env'), 'CLAUDE_CODE_OAUTH_TOKEN=test\n');
  chmodSync(path.join(HERE, 'testing/docker'), 0o755);
  const run = await runScript([path.join(HERE, 'run-loop.sh'), 'test-station', 'sonnet', 'opus'], {
    env: { ...process.env, PATH: `${path.join(HERE, 'testing')}:${process.env.PATH}`, FAKE_STATE: path.join(root, 'state'), TWINGEN_LINES_DIR: path.join(root, 'lines'), REVIEW_LOOPS: path.join(root, 'loops'), TWINGEN_PILOT_TOKEN: path.join(root, 'token.env'), STEP_WAIT: '0', SANDBOX_WAIT: '0', ...env },
  });
  const calls = path.join(root, 'state/calls.txt');
  const events = readLoop(run.stdout);
  return {
    status: run.status,
    output: `${run.stdout}${run.stderr}`,
    calls: existsSync(calls) ? readFileSync(calls, 'utf8').trim().split('\n') : [],
    events,
    last: events.filter((event) => ['end', 'stopped'].includes(event.kind)).at(-1),
    code: readFileSync(path.join(station, 'Station.js'), 'utf8'),
    record: () => path.join(root, 'loops', readdirSync(path.join(root, 'loops'))[0]),
  };
}

describe.concurrent('the review loop', { timeout: 60_000 }, () => {
  it('goes from a review to a fix to an accepted review', async ({ expect }) => {
    const run = await loop({ review: ['fix', 'ok'], fix: ['good'] });
    expect(run.output).not.toMatch(/unbound|error:/);
    expect(run.calls, run.output).toEqual(['shots ok', 'review fix', 'fix good', 'shots ok', 'review ok']);
    expect(run.last).toMatchObject({ kind: 'end', accepted: true, fixRounds: 1 });
    expect(run.status).toBe(0);
  });

  it('takes the screenshots again after a crash, and goes on', async ({ expect }) => {
    const run = await loop({ shots: ['crash', 'ok'], review: ['ok'] });
    expect(run.calls, run.output).toEqual(['shots crash', 'shots ok', 'review ok']);
    expect(run.last).toMatchObject({ accepted: true });
  });

  it('says the real error when the screenshots keep crashing, never "Node.js v25.5.0"', async ({ expect }) => {
    const run = await loop({ shots: ['crash'] });
    expect(run.calls, run.output).toEqual(['shots crash', 'shots crash']);
    expect(run.last).toMatchObject({ kind: 'stopped', reason: 'failed', why: expect.stringMatching(/browser closed/) });
    expect(run.last.why).not.toMatch(/Node\.js v/);
    expect(run.status).not.toBe(0);
  });

  it('stops at the Claude limit in the first review: one try, with the time it resets', async ({ expect }) => {
    const run = await loop({ review: ['limit'] });
    expect(run.calls, run.output).toEqual(['shots ok', 'review limit']);
    expect(run.last).toMatchObject({ kind: 'stopped', reason: 'limit', resetsAt: 1798422000 });
    expect(run.events).toContainEqual({ kind: 'lost', role: 'reviewer', costUsd: 0.1 });
  });

  it('undoes a fix the Claude limit cut off, and never pays for a second review (28 December)', async ({ expect }) => {
    const run = await loop({ review: ['fix'], fix: ['limit'] });
    expect(run.calls, run.output).toEqual(['shots ok', 'review fix', 'fix limit']);
    expect(run.last).toMatchObject({ kind: 'end', accepted: false, fixRounds: 0, reason: 'limit', resetsAt: 1798422000 });
    expect(run.code).toBe(BUILT);
  });

  it('tries a fixer that broke off once more, from the station as it is', async ({ expect }) => {
    const run = await loop({ review: ['fix', 'ok'], fix: ['broken', 'good'] });
    expect(run.calls, run.output).toEqual(['shots ok', 'review fix', 'fix broken', 'fix good', 'shots ok', 'review ok']);
    expect(run.last).toMatchObject({ accepted: true, fixRounds: 1 });
  });

  it('hands over the station as built when the fixer keeps breaking off', async ({ expect }) => {
    const run = await loop({ review: ['fix'], fix: ['broken'] });
    expect(run.last).toMatchObject({ kind: 'end', accepted: false, fixRounds: 0, reason: 'failed' });
    expect(run.code).toBe(BUILT);
    expect(run.status).toBe(0);
  });

  it('does not review the same station twice when the fixer changed no code', async ({ expect }) => {
    const run = await loop({ review: ['fix'], fix: ['unchanged'] });
    expect(run.calls, run.output).toEqual(['shots ok', 'review fix', 'fix unchanged']);
    expect(run.last).toMatchObject({ kind: 'end', accepted: false, fixRounds: 0, reason: 'unchanged' });
  });

  it('undoes a fix after which the station does not open, and keeps a copy of it', async ({ expect }) => {
    const run = await loop({ shots: ['ok', 'wontOpen'], review: ['fix'], fix: ['bad'] });
    expect(run.last).toMatchObject({ kind: 'end', fixRounds: 0, why: expect.stringMatching(/part is not defined/) });
    expect(run.code).toBe(BUILT);
    expect(readFileSync(path.join(run.record(), 'round1/undone-fix/Station.js'), 'utf8')).toMatch(/bad/);
  });

  it('keeps the fix when only the review after it fails', async ({ expect }) => {
    const run = await loop({ review: ['fix', 'limit'], fix: ['good'] });
    expect(run.last).toMatchObject({ kind: 'end', accepted: false, fixRounds: 1, reason: 'limit' });
    expect(run.code).toMatch(/good/);
  });

  it('judges what a fixer made when its own time limit stopped it', async ({ expect }) => {
    const run = await loop({ review: ['fix', 'ok'], fix: ['timeLimit'] });
    expect(run.last).toMatchObject({ accepted: true, fixRounds: 1 });
  });

  it('asks the reviewer once more when it gave no usable answer; not when the sign-in is refused', async ({ expect }) => {
    expect((await loop({ review: ['noAnswer', 'ok'] })).last).toMatchObject({ accepted: true });
    const refused = await loop({ review: ['signIn'] });
    expect(refused.calls).toEqual(['shots ok', 'review signIn']);
    expect(refused.last).toMatchObject({ kind: 'stopped', reason: 'signIn' });
  });

  it('is not held up by the Clarifier\'s idle container, and names one that does hold it up', async ({ expect }) => {
    expect((await loop({ busy: ['twingen-agent-e479a001'], review: ['ok'] })).last).toMatchObject({ accepted: true });
    expect((await loop({ busy: ['twingen-pilot'] })).last).toMatchObject({ kind: 'stopped', why: expect.stringMatching(/twingen-pilot/) });
  });
});

describe('a script that crashes', () => {
  it('never ends with success, though the Mac\'s bash says so inside a clean-up trap', () => {
    const script = `set -euo pipefail; ME=test; die() { exit 1; }; source "${path.join(HERE, '../pilot/sandbox-lib.sh')}"; cleanup() { echo cleaned; }; trap on_exit EXIT;`;
    const crash = spawnSync('/bin/bash', ['-c', `${script} echo "$NOT_SET"; finished`], { encoding: 'utf8' });
    expect(crash.stdout).toMatch(/cleaned/);
    expect(crash.status).not.toBe(0);
    expect(spawnSync('/bin/bash', ['-c', `${script} finished`]).status).toBe(0);
  });

  it('is read for its real error', () => {
    expect(firstProblem(['agent/review/take-shots.sh: line 42: GPU_NOTE?: unbound variable', 'node:fs:440', "Error: ENOENT: no such file or directory, open 'report.json'", '    at open (fs.js:1)', '}', 'Node.js v25.5.0'])).toMatch(/GPU_NOTE/);
    expect(firstProblem(['starting', 'Node.js v25.5.0'])).toBe('starting');
    expect(firstProblem([])).toBeNull();
    expect(runProblem('{"type":"result","subtype":"error_max_budget_usd","is_error":true}', 1)).toBeNull();
  });
});
