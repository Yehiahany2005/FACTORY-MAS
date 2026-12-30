/*
 * Starts check-edit.mjs as its own process: no environment, read-only access to this repository,
 * no child processes, and a time limit (an edit with an endless loop must not hang the server).
 *
 *   runSceneCheck(input, { onStart }) → { problems, also, changed, … }
 *
 * `input.parts` (a line still being built): the product alone and each of these stations alone,
 * [{ part: 'product' | 'st2', seconds }], a few side by side, joined into one such answer.
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../..');
const TIMEOUT_MS = 180_000;
// A replaced part is looked at far more closely (check-replace.mjs), on a computer that may be busy.
const REPLACE_TIMEOUT_MS = 480_000;
// Node 20's name for it, until 22.13.
const [MAJOR, MINOR] = process.versions.node.split('.').map(Number);
const PERMISSION = MAJOR > 22 || (MAJOR === 22 && MINOR >= 13) ? '--permission' : '--experimental-permission';

const SIDE_BY_SIDE = 4;

/** The parts of a line that is still being built, each on its own, and what they say together. */
async function checkParts({ parts, ...input }, options) {
  const several = [input.target].flat().length;
  const results = [];
  const waiting = parts.map((part, index) => ({ ...part, index }));
  const worker = async () => {
    for (let next = waiting.shift(); next; next = waiting.shift()) {
      const { index, part, seconds } = next;
      results[index] = await runSceneCheck({ ...input, mode: 'part', part, seconds, stations: input.stations.filter((station) => station.folder === part) }, options);
      if (results[index].problems.length) waiting.length = 0; // one reason is enough to try again
    }
  };
  await Promise.all(Array.from({ length: Math.min(SIDE_BY_SIDE, parts.length) }, worker));
  const done = results.filter(Boolean);
  const problems = done.flatMap((result) => result.problems);
  const touched = new Set(done.flatMap((result) => result.touched ?? []));
  if (!problems.length && !done.some((result) => result.changed)) problems.push('Nothing in the 3D view changed: the edit has no visible effect on the chosen part');
  return {
    problems,
    also: [...new Set(done.flatMap((result) => result.also ?? []))],
    untouched: several > 1 ? Array.from({ length: several }, (_, index) => index).filter((index) => !touched.has(index)) : [],
    changed: done.reduce((sum, result) => sum + (result.changed ?? 0), 0),
    shape: done.some((result) => result.shape),
    ms: Math.max(0, ...done.map((result) => result.ms ?? 0)),
  };
}

export function runSceneCheck(input, { onStart = () => {}, read = [REPO], timeoutMs = ['replace', 'line', 'accidents'].includes(input.mode) ? REPLACE_TIMEOUT_MS : TIMEOUT_MS } = {}) {
  if (input.parts) return checkParts(input, { onStart, read, timeoutMs });
  return new Promise((resolve, reject) => {
    const args = [
      '--no-warnings',
      PERMISSION,
      ...read.map((folder) => `--allow-fs-read=${path.join(folder, '*')}`),
      path.join(HERE, 'check-edit.mjs'),
    ];
    const env = process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {};
    const child = spawn(process.execPath, args, { cwd: REPO, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    onStart(child);
    let stdout = '';
    let stderr = '';
    let late = false;
    const timer = setTimeout(() => { late = true; child.kill('SIGKILL'); }, timeoutMs);
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', (error) => { clearTimeout(timer); reject(error); });
    child.on('close', () => {
      clearTimeout(timer);
      if (late) {
        resolve({ problems: [`The line doesn't finish its run any more (stopped after ${timeoutMs / 1000} s of checking)`], also: [], changed: 0 });
        return;
      }
      try {
        resolve(JSON.parse(stdout.trim().split('\n').at(-1)));
      } catch {
        reject(new Error(`The scene check failed: ${stderr.trim().split('\n').slice(0, 6).join(' ').slice(0, 500) || 'no answer'}`));
      }
    });
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify(input));
  });
}
