/*
 * Readers for the plain-text records the sandbox scripts write: the pilot's and the fixer's
 * summary.txt (agent/pilot/summarize.cjs) and the review loop's loop.txt (run-loop.sh). Plain
 * code, no guessing: a line that isn't there gives null.
 */

/**
 * Why an agent's run (its transcript.jsonl) didn't work, or null when it did:
 *   { kind: 'limit', why, resetsAt }   the Claude limit is reached (resetsAt: Unix seconds, or null)
 *   { kind: 'signIn', why }            Claude didn't accept the sign-in
 *   { kind: 'broken', why }            the run broke off (network, service, container): worth another try
 * A run its own time or cost limit stopped isn't a problem here: what it made is judged as usual.
 */
export function runProblem(text, exitStatus = 0) {
  const events = String(text ?? '').split('\n').filter(Boolean).map((line) => { try { return JSON.parse(line); } catch { return null; } }).filter(Boolean);
  const result = events.filter((event) => event.type === 'result').at(-1);
  if (result && !result.is_error) return null;
  const refused = events.filter((event) => event.is_api_error_message).at(-1);
  const said = refused?.message?.content?.find((part) => part.type === 'text')?.text ?? (typeof result?.result === 'string' ? result.result : null);
  if (refused?.api_error === 'usage_limit_reached' || /hit your .*limit/i.test(refused ? said ?? '' : '')) {
    const info = refused.api_error_params?.rate_limit_info ?? events.filter((event) => event.type === 'rate_limit_event' && event.rate_limit_info?.status === 'rejected').at(-1)?.rate_limit_info;
    return { kind: 'limit', why: 'The Claude limit is reached.', resetsAt: info?.resetsAt ?? null };
  }
  const status = refused?.api_error_status ?? result?.api_error_status ?? null;
  if (status === 401 || status === 403) return { kind: 'signIn', why: 'Claude did not accept the sign-in: renew the token (agent/pilot/README.md).' };
  if (refused || result?.terminal_reason === 'api_error') return { kind: 'broken', why: `The connection to Claude broke off${said ? `: ${said.slice(0, 200)}` : '.'}` };
  if (!result && ![124, 137, 143].includes(exitStatus)) return { kind: 'broken', why: `The agent ended without an answer (exit ${exitStatus}).` };
  return null;
}

/**
 * The line of a script's output that says what went wrong: its own "error:" line, else the first
 * line that reads like an error, else the last one that isn't a stack trace or Node's version.
 */
export function firstProblem(lines) {
  const clean = (lines ?? []).map((line) => String(line).trim()).filter(Boolean);
  const found = clean.filter((line) => /^[\w-]+: error: /.test(line)).at(-1)
    ?? clean.find((line) => /\berror\b.*:|unbound variable|command not found|cannot connect|no space left|no such file|permission denied/i.test(line) && !/^at /.test(line))
    ?? clean.filter((line) => !/^(Node\.js v|at |[{}^\]]+$|~+$)/.test(line)).at(-1);
  return found?.replace(/^[\w-]+: error: /, '').slice(0, 400) ?? null;
}

/** A review loop that didn't end by itself, from its output. */
export const stoppedEarly = (lines, code) => `The review stopped early: ${firstProblem(lines) ?? `run-loop.sh exited ${code}`}`;

/** A loop's last event → what the record keeps: why it ended, and the Claude limit when that was it. */
export function reviewEnding(event) {
  if (!event.why) return { why: null, limit: null };
  const limit = event.reason === 'limit' ? { resetsAt: event.resetsAt } : null;
  return { why: limit ? `${event.why.replace(/\.$/, '')}${resetsText(event.resetsAt)}.` : event.why, limit };
}

/** ", it resets at 03:40" (this computer's time), or nothing when the time isn't known. */
export function resetsText(resetsAt) {
  if (!resetsAt) return '';
  const at = new Date(resetsAt * 1000);
  const soon = at.getTime() - Date.now() < 20 * 3_600_000;
  return `, it resets ${soon ? 'at' : `on ${at.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} at`} ${at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
}

const number = (text) => (text == null ? null : Number(text));

/** summary.txt → { model, exitStatus, minutes, modelMinutes, costUsd, result, toolCalls } */
export function readSummary(text) {
  const source = String(text ?? '');
  const field = (pattern) => source.match(pattern)?.[1] ?? null;
  const minutes = source.match(/^minutes:\s*(\d+(?:\.\d+)?)(?:\s*\(model time (\d+(?:\.\d+)?) min\))?/m);
  return {
    model: field(/^model:\s*(\S+)/m),
    exitStatus: number(field(/^exit status:\s*(\d+)/m)),
    minutes: number(minutes?.[1]),
    modelMinutes: number(minutes?.[2]),
    costUsd: number(field(/^cost at API prices \(USD\):\s*([\d.]+)/m)),
    result: field(/^result:\s*(.+)$/m),
    toolCalls: field(/tool calls:\s*(.+)$/m),
  };
}

/** "7 found, 6 fixed, 1 open" in an end line → { counts }, or nothing in a record from before the list. */
function countsIn(text) {
  const of = (word) => Number(text.match(new RegExp(`(\\d+) ${word}`))?.[1] ?? 0);
  return /\d+ found|nothing (real )?found/.test(text) ? { counts: { found: of('found'), fixed: of('fixed'), open: of('open'), questions: of('question') } } : {};
}

/**
 * One line of loop.txt → a loop event:
 *   { kind: 'start', builder, reviewer }                         "loop: <slug>, builder sonnet, reviewer opus, …"
 *   { kind: 'review', round, accepted, codeChecks, failed, unsure, major, minor, costUsd }
 *   { kind: 'fix', round, minutes, modelMinutes, costUsd }
 *   { kind: 'end', accepted, fixRounds }                         "loop: accepted after 2 fix rounds"
 *   { kind: 'end', accepted: false, fixRounds, reason, resetsAt, why }  "loop: handed over after 1 fix rounds; <reason>; <resets>; <why>"
 *   { kind: 'stopped', reason, resetsAt, why }                   "loop: stopped; <reason>; <resets>; <why>"
 *        reason: 'limit' (the Claude limit), 'signIn', 'failed' or 'unchanged' (the fixer changed no code)
 *   { kind: 'now', phase, minutes, what }                         "now: fix · 8 · Fixing 3 problems"
 *   { kind: 'full', costUsd } / { kind: 'look', costUsd }        "review: 5 pass, …" / "second look: done …"
 *   { kind: 'end', counts: { found, fixed, open, questions } }   the end lines, from the list (problems.mjs)
 *   { kind: 'lost', role, costUsd }                              "loop: a failed try of the fixer · cost …"
 *   { kind: 'finished' }                                         "loop: finished …"
 */
export function readLoopLine(line) {
  const text = String(line ?? '').trim();
  let match = text.match(/^loop: (\S+), builder (\w+), reviewer (\w+)/);
  if (match) return { kind: 'start', slug: match[1], builder: match[2], reviewer: match[3] };
  match = text.match(/^round (\d+) review: (accepted|fix) · code checks (pass|FAIL) · failed (.+?) · unsure (.+?) · (\d+) major, (\d+) minor problems(?: · cost at API prices \(USD\): ([\d.]+))?/);
  if (match) {
    const list = (value) => (value === 'none' ? [] : value.split(',').map((item) => item.trim()));
    return {
      kind: 'review',
      round: Number(match[1]),
      accepted: match[2] === 'accepted',
      codeChecks: match[3] === 'pass',
      failed: list(match[4]),
      unsure: list(match[5]),
      major: Number(match[6]),
      minor: Number(match[7]),
      costUsd: number(match[8]),
    };
  }
  match = text.match(/^fix round (\d+):(.*)$/);
  if (match) {
    const summary = readSummary(match[2].replace(/(minutes:|cost at)/g, '\n$1'));
    return { kind: 'fix', round: Number(match[1]), minutes: summary.minutes, modelMinutes: summary.modelMinutes, costUsd: summary.costUsd };
  }
  match = text.match(/^now: (\w+) · (\d+) · (.+)$/);
  if (match) return { kind: 'now', phase: match[1], minutes: Number(match[2]), what: match[3] };
  match = text.match(/^(review|second look): .+? · (?:cost at API prices \(USD\): ([\d.]+))?/);
  if (match) return { kind: match[1] === 'review' ? 'full' : 'look', costUsd: number(match[2]) };
  match = text.match(/^loop: accepted after (\d+) fix rounds?/);
  if (match) return { kind: 'end', accepted: true, fixRounds: Number(match[1]), ...countsIn(text) };
  match = text.match(/^loop: (\d+) fix rounds done/);
  if (match) return { kind: 'end', accepted: false, fixRounds: Number(match[1]) };
  match = text.match(/^loop: (?:stopped|handed over after (\d+) fix rounds); (\w+); (\d+|-); (.+)$/);
  if (match) {
    const why = { reason: match[2], resetsAt: match[3] === '-' ? null : Number(match[3]), why: match[4] };
    return match[1] === undefined ? { kind: 'stopped', ...why } : { kind: 'end', accepted: false, fixRounds: Number(match[1]), ...why, ...countsIn(text) };
  }
  match = text.match(/^loop: a failed try of the (reviewer|fixer) · cost at API prices \(USD\): ([\d.]+)/);
  if (match) return { kind: 'lost', role: match[1], costUsd: number(match[2]) };
  if (/^loop: finished/.test(text)) return { kind: 'finished' };
  return null;
}

export function readLoop(text) {
  return String(text ?? '').split('\n').map(readLoopLine).filter(Boolean);
}

/** A run folder's time stamp (…-20261212-2141 or …-20261211-0226) → ISO date-time, or null. */
export function stampOf(name) {
  const match = String(name).match(/(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})?/);
  if (!match) return null;
  return `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6] ?? '00'}`;
}

export function compactReport(report) {
  return {
    passed: report.passed,
    time: report.time,
    triangles: report.triangles,
    meshes: report.meshes,
    problems: report.problems ?? [],
    warnings: report.warnings ?? [],
    consoleErrors: (report.consoleErrors ?? []).length,
    criteria: (report.spec?.results ?? []).map(({ id, text, checkedBy, result, detail }) => ({ id, text, checkedBy, result, detail: detail ?? null })),
  };
}
