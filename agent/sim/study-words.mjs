/*
 * A sentence turned into settings of the Optimizer (optimizer.mjs). The user confirms what was read
 * before anything runs; the winner is always found by plain code.
 *
 *   rulesStudy(text, bench, settings)     by plain rules (Mock)  → { input, unread }
 *   wordsPrompt()                         the system prompt of the model that reads it live
 *   wordsInput(text, bench, settings)     its message
 *   readStudy({ text, bench, settings, call })
 *       → { settings, says: [what it changes, in words], message, calls } or { problem, calls }
 *         call   null for the plain rules, else async (text) → { output, costUsd, ms }
 *   differences(bench, before, after)     what two settings differ in, in words
 */
import { readReply } from '../spec-writer/writer.mjs';
import { checkStudy, COST_GOAL, GOALS, goalsOf, leversOf, studySettings } from './optimizer.mjs';

const GOAL_WORDS = [
  ['energy', /\b(electricity|energy|power|kwh|co2|co₂)\b/], ['leadTime', /\b(lead time|wip|unfinished|time (?:in|through) the line|throughput time)\b/],
  ['profit', /\b(profit|money|earn|earnings|margin)\b/], ['throughput', /\b(throughput|output|(?:most|more) (?:good )?units|as many|make more|produce more)\b/],
];
const KINDS = { buffer: /\b(belts?|buffers?|places)\b/, repair: /\b(repairs?|repair times?|mttr|fix(?:es|ing)?)\b/, stop: /\b(planned stops?|stops?|tool changes?|maintenance|into (?:the )?breaks?)\b/ };
const OFF = /\b(?:don'?t|do not|never|without|leave|not|keep|no)\b.*\b(?:change|changing|touch|touching|alone|move|moving|as (?:they|it) (?:are|is)|the same|fixed)\b|\bexcept\b/;
const ONLY = /\bonly\b|\bjust\b|\bnothing (?:else )?but\b/;

export function rulesStudy(text, bench, settings = null) {
  const levers = leversOf(bench, settings);
  const input = { ...studySettings(settings), levers: structuredClone(settings?.levers ?? {}) };
  const words = String(text ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
  let read = false;
  const change = (lever, value) => { input.levers[lever.id] = { ...input.levers[lever.id], ...value }; read = true; };
  const about = (part) => {
    const kinds = Object.keys(KINDS).filter((kind) => KINDS[kind].test(part));
    const codes = [...part.matchAll(/\bst\s?-?(\d+)\b/g)].map((match) => `ST${match[1]}`);
    if (!kinds.length && !codes.length) return [];
    return levers.filter((lever) => (!kinds.length || kinds.includes(lever.kind)) && (!codes.length || codes.some((code) => lever.code.split(' → ').includes(code))));
  };
  words.split(/[.;,]|\bbut\b|\band (?=don'?t|do not|only|keep|never|leave|without|no more|at most|at least)/).map((part) => part.trim()).filter(Boolean).forEach((part) => {
    const mine = about(part);
    const limits = part.match(/(?:at most|no more than|up to|max(?:imum)?(?: of)?|at least|no less than|min(?:imum)?(?: of)?|not below|not under)\s+(\d+(?:\.\d+)?)(\s*%)?/);
    if (/\bwithin\s+\d/.test(part)) { input.within = Number(part.match(/within\s+(\d+(?:\.\d+)?)/)[1]) / 100; read = true; return; }
    if (limits && !limits[2] && mine.length) {
      const key = /most|more|up to|max/.test(limits[0]) ? 'max' : 'min';
      // A repair is never longer than now, and a belt never shorter than one place.
      mine.filter((lever) => lever.kind === (key === 'max' ? 'buffer' : lever.kind) && lever.kind !== 'stop').forEach((lever) => change(lever, { on: true, [key]: key === 'max' ? Math.max(Number(limits[1]), lever.now) : Math.min(Number(limits[1]), lever.now) }));
    } else if (ONLY.test(part) && mine.length) levers.forEach((lever) => change(lever, { on: mine.includes(lever) }));
    else if (OFF.test(part) && mine.length) mine.forEach((lever) => change(lever, { on: false }));
    else if (mine.length && /\b(move|allow|may|can|try|tune|change|include)\b/.test(part)) mine.forEach((lever) => change(lever, { on: true }));
    if (/\btarget\b.*\benough\b|\bonly .*\btarget\b|\bfewer units (?:is|are) (?:fine|ok)/.test(part)) { input.keepOutput = false; read = true; return; }
    if (/\b(keep|same|not lose|don'?t lose|no fewer)\b.*\b(output|units)\b/.test(part)) { input.keepOutput = true; read = true; return; }
    const goal = GOAL_WORDS.find(([, says]) => says.test(part))?.[0];
    if (goal && !OFF.test(part)) { input.goal = goal; read = true; }
  });
  return { input, unread: !read };
}

export function wordsPrompt() {
  return [
    'You turn one sentence about a production line into settings of its Optimizer. A person checks your settings before',
    'anything runs, and plain code finds the best configuration: you never pick or guess a result.',
    '',
    'Answer with JSON only:',
    '{ "message": "what you understood, in one sentence; say what you could not set", "settings": {',
    `    "goal": one of ${Object.keys(GOALS).map((id) => `"${id}"`).join(', ')},`,
    '    "keepOutput": true when the line must make no fewer units than now, false when reaching its target is enough,',
    '    "levers": { "<id from <levers>>": { "on": true or false, "min": number, "max": number } } } }',
    '',
    'Rules:',
    '- Write only what the sentence asks for; what you leave out stays as it is in <settings>.',
    '- Use the ids in <levers> only. "min" and "max" are in the lever\'s unit, and today\'s value stays inside them.',
    '- "only" means every other lever is off. A lever of kind "stop" has no limits.',
    '- The Optimizer buys nothing: for a new machine or a faster one, say in "message" that the Analyst\'s upgrades do that.',
    '- If the sentence sets nothing here, answer { "message": "why", "settings": null }.',
  ].join('\n');
}

export function wordsInput(text, bench, settings) {
  return [
    '<levers>', JSON.stringify(leversOf(bench, settings).map(({ id, kind, code, name, unit, now, min, max, on }) => ({ id, kind, code, name, unit, now, min, max, on })), null, 1), '</levers>',
    '', '<settings>', JSON.stringify({ goal: settings.goal, keepOutput: settings.keepOutput }), '</settings>',
    '', '<goals>', JSON.stringify(goalsOf(bench.params).map(({ id, label, available }) => ({ id, label, available }))), '</goals>',
    '', '<sentence>', String(text), '</sentence>',
  ].join('\n');
}

export function differences(bench, before, after) {
  const [a, b] = [studySettings(before), studySettings(after)];
  const says = [];
  if (a.goal !== b.goal) says.push(`Goal: ${GOALS[b.goal].label.toLowerCase()}`);
  if (a.secondGoal !== b.secondGoal) says.push(b.secondGoal ? `Weighed against: ${(GOALS[b.secondGoal] ?? COST_GOAL).label.toLowerCase()}` : 'One goal only');
  if (a.keepOutput !== b.keepOutput) says.push(b.keepOutput ? 'No fewer units than now' : 'Reaching the target is enough');
  if (a.within !== b.within) says.push(`Results within ${Number((b.within * 100).toFixed(2))} % count as equal`);
  const later = leversOf(bench, b);
  leversOf(bench, a).forEach((lever, i) => {
    const next = later[i];
    const what = `${next.code}, ${next.name.toLowerCase()}`;
    if (lever.on !== next.on) says.push(`${what}: ${next.on ? 'may change' : 'stays as it is'}`);
    if (next.on && next.kind !== 'stop' && (lever.min !== next.min || lever.max !== next.max)) says.push(`${what}: from ${next.min} to ${next.max} ${next.unit}`);
  });
  return says;
}

/** What a model answered, laid over the settings there are. */
const merged = (settings, answer) => ({
  ...settings, ...(answer.goal === undefined ? {} : { goal: answer.goal }), ...(answer.keepOutput === undefined ? {} : { keepOutput: Boolean(answer.keepOutput) }),
  levers: Object.entries(answer.levers ?? {}).reduce((all, [id, { on, min, max } = {}]) => ({ ...all, [id]: { ...all[id], ...(on === undefined ? {} : { on }), ...(min === undefined ? {} : { min }), ...(max === undefined ? {} : { max }) } }), { ...settings.levers }),
});

export async function readStudy({ text, bench, settings = null, call = null }) {
  const now = studySettings(settings);
  const done = (input, message, calls) => {
    const known = new Set(leversOf(bench).map((lever) => lever.id));
    const stranger = Object.keys(input.levers).find((id) => !known.has(id));
    const { settings: read, problems } = stranger ? { problems: [`There is no "${stranger}" on this line.`] } : checkStudy(bench, input);
    if (problems.length) return { problem: problems.join(' '), calls };
    const says = differences(bench, now, read);
    return says.length ? { settings: read, says, message, calls } : { problem: message ?? 'That is how it is set already.', calls };
  };
  if (!call) {
    const { input, unread } = rulesStudy(text, bench, now);
    if (unread) return { problem: 'On Saved Runs I read plain sentences: name a goal (throughput, profit, lead time, electricity) and what may change, such as "Shortest lead time, only the belts" or "Highest profit, don\'t touch ST2".', calls: [] };
    return done(input, null, []);
  }
  const calls = [];
  let input = wordsInput(text, bench, now);
  let last = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const result = await call(input);
    calls.push({ purpose: attempt ? 'repair the settings' : 'read a sentence', costUsd: result.costUsd ?? 0, ms: result.ms ?? 0 });
    const { value, error } = readReply(result.output);
    if (value && value.settings === null) return { problem: String(value.message ?? 'That sets nothing here.'), calls };
    last = value?.settings ? done(merged(now, value.settings), value.message ? String(value.message) : null, calls) : { problem: `The answer could not be read${error ? `: ${error}` : ''}.`, calls };
    if (!last.problem) return last;
    input = `${input}\n\n<problem> ${last.problem} Answer again with it fixed. </problem>`;
  }
  return last;
}
