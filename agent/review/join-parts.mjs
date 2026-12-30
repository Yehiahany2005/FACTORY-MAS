// One record of a review judged in parts (run-review.sh): node agent/review/join-parts.mjs <reviews/<model>>
//
// Reads parts/<n>/transcript.jsonl and writes transcript.jsonl, as if one reviewer had judged it all:
// the answers joined, the costs added. When a part didn't work (the Claude limit, a refused sign-in, a
// run that broke off), the record is that part's, so that it is read as what it is and tried again;
// what the other parts cost is still counted.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { runProblem } from '../server/records.mjs';

const out = process.argv[2];
const parts = readdirSync(path.join(out, 'parts')).sort((a, b) => a - b).map((n) => {
  const folder = path.join(out, 'parts', n);
  const text = readFileSync(path.join(folder, 'transcript.jsonl'), 'utf8');
  const events = text.split('\n').filter(Boolean).map((line) => { try { return JSON.parse(line); } catch { return null; } }).filter(Boolean);
  const result = events.filter(({ type }) => type === 'result').at(-1) ?? null;
  let review = result?.structured_output ?? null;
  if (!review && typeof result?.result === 'string') { try { review = JSON.parse(result.result); } catch { /* no usable answer */ } }
  return { events, result, review, problem: runProblem(text, Number(readFileSync(path.join(folder, 'status'), 'utf8'))) };
});
const sum = (key) => parts.reduce((total, { result }) => total + (result?.[key] ?? 0), 0);
const cost = { total_cost_usd: sum('total_cost_usd'), duration_api_ms: Math.max(...parts.map(({ result }) => result?.duration_api_ms ?? 0)) };
const failed = parts.find(({ problem }) => problem?.kind === 'limit') ?? parts.find(({ problem }) => problem);
const usable = parts.every(({ review }) => Array.isArray(review?.criteria) && Array.isArray(review?.otherProblems));

let result;
if (failed) result = failed.result && { ...failed.result, ...cost };
else {
  result = { type: 'result', subtype: 'success', is_error: false, ...parts.at(-1).result, ...cost, modelUsage: {}, result: null, structured_output: usable ? {
    criteria: parts.flatMap(({ review }) => review.criteria),
    otherProblems: parts.flatMap(({ review }) => review.otherProblems),
    summary: parts.map(({ review }) => review.summary).filter(Boolean).join(' '),
  } : null };
  for (const part of parts) {
    for (const [name, usage] of Object.entries(part.result?.modelUsage ?? {})) {
      const total = (result.modelUsage[name] ??= {});
      for (const [key, value] of Object.entries(usage)) if (typeof value === 'number') total[key] = (total[key] ?? 0) + value;
    }
  }
}
const events = (failed ? [failed] : parts).flatMap((part) => part.events.filter(({ type }) => type !== 'result'));
writeFileSync(path.join(out, 'transcript.jsonl'), [...events, ...(result ? [result] : [])].map((event) => `${JSON.stringify(event)}\n`).join(''));
