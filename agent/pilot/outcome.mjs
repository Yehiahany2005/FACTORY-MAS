#!/usr/bin/env node
/*
 * How a sandbox run ended, for the scripts (agent/server/records.mjs has the rules):
 *
 *   node agent/pilot/outcome.mjs --run <transcript.jsonl> <exit status>
 *        prints why the agent's run didn't work; exits 0 (it worked), 75 (the Claude limit),
 *        77 (sign-in) or 1 (it broke off)
 *   node agent/pilot/outcome.mjs --resets <transcript.jsonl>   when the limit ends (Unix seconds) or "-"
 *   node agent/pilot/outcome.mjs --log <file>                  the line of a log that says what went wrong
 */
import { existsSync, readFileSync } from 'node:fs';
import { firstProblem, runProblem } from '../server/records.mjs';

const [mode, file, status] = process.argv.slice(2);
const text = file && existsSync(file) ? readFileSync(file, 'utf8') : '';
if (mode === '--log') {
  console.log(firstProblem(text.split('\n')) ?? 'no reason was written');
} else if (mode === '--resets') {
  console.log(runProblem(text)?.resetsAt ?? '-');
} else if (mode === '--run') {
  const problem = runProblem(text, Number(status ?? 0));
  if (problem) console.log(problem.why);
  process.exit(problem ? { limit: 75, signIn: 77 }[problem.kind] ?? 1 : 0);
} else {
  console.error('usage: outcome.mjs --run <transcript> <exit status> | --resets <transcript> | --log <file>');
  process.exit(2);
}
