/*
 * The list of problems of one station (docs/planning/Scene and Review Plan.md, step 2), from the first
 * finding to the last fix. The program writes it, never an agent, so nothing can drop off it.
 * run-loop.sh calls it between its steps; the agent server uses the same functions for what the user
 * says on the page. Plain code, no AI.
 *
 *   problems.json: { station, line, reviewed, contactChecked, fixes, problems: [{
 *     id, source: contact | check | reviewer | you, kind, where, names, with, what, claim, fix, time,
 *     size: big | small, proofBefore: { text, shots, mm }, looks, seenFrom,
 *     state: found | real | notReal | fixed | open | notShown,
 *     rule                                  the line of the document it breaks; null: a hint, until the second look names one
 *     ask: null | look | document            a question for the user: it was never looked at, or the document is wrong
 *     product: true                         only the product's own files can mend it
 *     words: [{ text, at }]                 the user's words for the next try
 *     tries: [{ n, by, did, proofAfter, undone }] }] }
 *
 * found: not confirmed yet. real: confirmed, no try yet. open: a try didn't mend it. A station is
 * finished when nothing is real or open and no question waits (`counts(list).finished`).
 * notShown: two second looks couldn't see it. Nobody is accused on that: it stays to be read, and holds
 * nothing up. A finding counts only with a line of the document, a picture or measurement, and a second
 * look that tried to disprove it.
 * Pictures are named relative to the folder problems.json is in.
 *
 * Commands (each reads and writes <list> = problems.json):
 *   start <list> <station> [line]
 *   contact <list> <report.json> <folder of its pictures>       the contact check and the code checks: real at once
 *   review <list> <review.json> <report.json>                   the reviewer's findings: found, to be confirmed
 *   ask <list> <ask.json> [recheck]                             what to photograph and look up; prints how many
 *   facts <list> <report.json> [recheck]                        settles what the scene can answer; prints how many are left to look at
 *   answers <list> <answers.json> <report.json> [recheck]       settles the second look
 *   packet <list> <folder> [product]                            what the fixer gets; prints how many
 *   tried <list> <answers.json> <model>                         what the fixer says it did
 *   broke <list> <report.json>                                  exits 10, with the reason, when the fix broke something
 *   best <list> <folder of contact results>                     the last copy that broke nothing, or nothing
 *   undone <list> <why>                                         the last fix was undone
 *   measured <list> <report.json> <folder of its pictures>      settles what code measures after a fix
 *   giveup <list> <why>                                         a fixer that didn't finish
 *   opens <list> <why>                                          the station doesn't open: a problem like any other
 *   opened <list>                                               yes, or no while it still doesn't open
 *   way <list>                                                  which way to try next: first, stronger or component
 *   end <list>                                                  prints "7 found, 6 fixed, 1 open"; exits 0 finished, 10 not
 *   count <list> [product|all]                                  prints how many are left to mend
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/** mm deep from which passing through counts as big. */
const BIG = 15;
/** The key of "the station doesn't open". */
const OPENS = 'check|opens';
/** Second looks a finding gets before the question goes to the user. */
const LOOKS = 2;
/** Kinds of finding the scene itself can answer (the reviewer names the kind). */
const BY_CODE = ['missing', 'count', 'colour'];

const family = (name) => String(name ?? '').replace(/(?<=[a-z_ ])[A-H]$|\d+/g, '#');
const same = (text) => String(text ?? '').toLowerCase().replace(/[\d.]+/g, '#').replace(/\s+/g, ' ').trim();
export const contactKey = ({ kind, where, with: other }) => `${kind}|${[where, other].filter(Boolean).map(family).sort().join('|')}`;
const toMend = ({ state }) => state === 'real' || state === 'open';

export const newList = (station, line = null) => ({ station, line, reviewed: false, contactChecked: false, fixes: 0, problems: [] });

function add(list, problem) {
  const id = `P${list.problems.reduce((most, one) => Math.max(most, Number(one.id.slice(1))), 0) + 1}`;
  const one = { id, kind: 'look', names: [], with: null, claim: null, fix: null, time: null, size: 'small', proofBefore: null, looks: 0, seenFrom: [], state: 'found', ask: null, tries: [], ...problem };
  list.problems.push(one);
  return one;
}

/** 7 found, 6 fixed, 1 open. "Found" leaves out what turned out not real. */
export function counts(list) {
  const of = (test) => (list?.problems ?? []).filter(test).length;
  const open = of(toMend);
  const questions = of(({ state }) => state === 'found');
  return { found: of(({ state }) => !['notReal', 'notShown'].includes(state)), fixed: of(({ state }) => state === 'fixed'), open, questions, notReal: of(({ state }) => state === 'notReal'), notShown: of(({ state }) => state === 'notShown'), finished: open === 0 && questions === 0 };
}

export function countsText(list) {
  const { found, fixed, open, questions, notReal, notShown } = counts(list);
  if (!found) return [notReal ? `nothing real found (${notReal} checked and closed)` : 'nothing found', notShown && `${notShown} not shown clearly`].filter(Boolean).join(', ');
  return [`${found} found`, `${fixed} fixed`, open && `${open} open`, questions && `${questions} question${questions === 1 ? '' : 's'} for you`, notShown && `${notShown} not shown clearly`].filter(Boolean).join(', ');
}

/** What is left to mend, worst first: big before small, then the deepest, then as found. */
export function toFix(list, { product = false } = {}) {
  return list.problems.filter((one) => toMend(one) && Boolean(one.product) === product)
    .sort((a, b) => (a.size === b.size ? 0 : a.size === 'big' ? -1 : 1) || (b.proofBefore?.mm ?? 0) - (a.proofBefore?.mm ?? 0));
}

// ---- Find --------------------------------------------------------------------------------------

/** What verify's report says is wrong by itself: [{ key, where, what, time }]. */
function checkFailures(report) {
  return [
    ...(report.error ? [{ key: OPENS, where: null, what: `The station doesn't open: ${report.error}`, time: null }] : []),
    ...(report.problems ?? []).map((one) => ({ key: `check|${one.check}|${one.object ?? ''}`, where: one.object ?? null, what: `${one.object ? `${one.object}: ` : ''}${one.message}`, time: one.time ?? null })),
    ...(report.consoleErrors ?? []).map((message) => ({ key: `console|${same(message)}`, where: null, what: `The page reports an error: ${message}`, time: null })),
    ...(report.imports ?? []).map(({ file, problem }) => ({ key: `imports|${file}|${same(problem)}`, where: file, what: `${file} ${problem}`, time: null })),
    ...(report.spec?.results ?? []).filter(({ result }) => result === 'fail').map(({ id, text, detail }) => ({ key: `spec|${id}`, where: id, what: `${text} (${detail})`, time: null })),
    ...(report.spec?.validation?.valid === false ? [{ key: 'spec|invalid', where: 'spec.json', what: 'The document is not valid any more', time: null }] : []),
  ];
}

const contactOf = (report) => (report.contact && !report.contact.error ? report.contact.findings.filter(({ confirmed }) => confirmed) : null);

function fromContact(list, one, more = {}) {
  return add(list, {
    source: 'contact', kind: one.kind, key: contactKey(one), where: one.where, with: one.with, names: [one.where, one.with].filter(Boolean), what: one.what, time: one.time, from: one.from, to: one.to, at: one.at ?? null, step: one.step ?? null,
    size: one.kind !== 'through' || one.mm >= BIG ? 'big' : 'small', state: 'real', proofBefore: { text: `Measured: ${one.what}, at ${one.time} s`, mm: one.mm ?? null, shots: [] }, ...more,
  });
}

/** The contact check's findings and the code checks that failed: measured, so real at once. */
export function addMeasured(list, report) {
  const contact = contactOf(report);
  list.contactChecked = contact !== null;
  list.contactError = report.contact?.error ?? null;
  const known = (key) => list.problems.find((one) => one.key === key);
  contact?.forEach((one) => {
    const before = known(contactKey(one));
    if (!before) fromContact(list, one);
    else if (before.state === 'fixed') before.state = 'open';
  });
  checkFailures(report).forEach((one) => {
    const before = known(one.key);
    if (!before) add(list, { source: 'check', kind: 'check', key: one.key, where: one.where, names: [one.where].filter(Boolean), what: one.what, time: one.time, size: 'big', state: 'real', proofBefore: { text: `Checked by code: ${one.what}`, shots: [] } });
    else if (before.state === 'fixed') before.state = 'open';
  });
}

/** The movements' small pictures as criteria: one per step of the timetable (make-packet.mjs shows them so). */
export function stepEntries(report) {
  const steps = new Map();
  (report.movements ?? []).forEach((shot) => {
    const id = `STEP-${shot.step}`;
    if (!steps.has(id)) steps.set(id, { id, text: `Step “${shot.name}”: ${shot.says}`, screenshots: [] });
    steps.get(id).screenshots.push(shot);
  });
  return [...steps.values()];
}

/** Whether the measurements say nothing at all, sure or not, about these names at that time. */
const measuredClean = (list, report, names, time) => {
  if (!list.contactChecked || !report.contact) return false;
  const named = (text) => names.some((name) => String(text ?? '').split(' › ').some((part) => family(part) === family(name)));
  if ((report.contact.unchecked ?? []).some((one) => named(one.where ?? one.name ?? one))) return false;
  return !report.contact.findings.some((one) => (named(one.where) || named(one.with)) && time >= (one.from ?? one.time) - 2 && time <= (one.to ?? one.time) + 2);
};

/** The reviewer's findings. "The camera is blocked" is no problem of the station: it asks for a new picture. */
export function addReview(list, review, report, folder = '') {
  const entries = [...(report.review ?? []), ...stepEntries(report)];
  const taken = new Map([...entries.flatMap((entry) => entry.screenshots), ...(report.suspicions ?? [])].filter((shot) => shot.file).map((shot) => [path.basename(shot.file), shot]));
  const texts = new Map(entries.map((entry) => [entry.id, entry]));
  const shotOf = (names) => names.map((name) => taken.get(path.basename(name))).find(Boolean) ?? null;
  const pictures = (names) => names.map((name) => path.basename(name)).filter((name) => taken.has(name)).map((name) => path.join(folder, name));
  const moment = (names, criterion) => shotOf(names) ?? texts.get(criterion)?.screenshots.find((shot) => shot.file) ?? { time: 5, cam: 'iso' };
  const focusOf = (shot) => (shot.cam?.startsWith('focus:') ? [shot.cam.slice(6)] : []);

  const question = (criterion, seen, names = []) => {
    const id = `criterion|${criterion}`;
    if (list.problems.some((one) => one.key === id)) return;
    const shot = moment(names, criterion);
    const { text } = texts.get(criterion) ?? { text: criterion };
    add(list, { source: 'reviewer', key: id, kind: 'criterion', criterion, where: focusOf(shot)[0] ?? 'the station', names: focusOf(shot), what: text, rule: text, claim: `This is NOT so in the scene: "${text}"`, time: shot.time, size: 'big', seenFrom: [shot.from?.replace(/, closer$/, '')].filter(Boolean), proofBefore: { text: seen, shots: pictures(names) } });
  };

  const one = (problem, criterion) => {
    const names = problem.names?.length ? problem.names : [problem.where];
    const shot = moment(problem.screenshots ?? [], criterion);
    const time = Number.isFinite(problem.time) ? problem.time : shot.time;
    if (problem.kind === 'blocked') {
      if (criterion) question(criterion, problem.what, problem.screenshots);
      else if (!list.problems.some((other) => other.kind === 'blocked' && other.where === problem.where)) add(list, { source: 'reviewer', kind: 'blocked', where: problem.where, names, what: problem.what, claim: `Something about ${problem.where} contradicts the document`, time, proofBefore: { text: problem.what, shots: pictures(problem.screenshots ?? []) } });
      return;
    }
    // The contact check already has it, measured.
    const measured = problem.kind === 'contact' && list.problems.find((other) => other.source === 'contact' && other.names.some((name) => names.some((mine) => family(mine) === family(name))) && time >= other.from - 2 && time <= other.to + 2);
    if (measured) {
      measured.alsoSeen = problem.what;
      measured.proofBefore.shots.push(...pictures(problem.screenshots ?? []));
      return;
    }
    // Collisions and floating are measured, over the whole cycle: a picture's impression doesn't stand against that.
    const clean = problem.kind === 'contact' && measuredClean(list, report, names, time);
    const twin = list.problems.find((other) => other.source === 'reviewer' && other.kind === problem.kind && same(other.what) === same(problem.what));
    if (twin) return;
    add(list, {
      source: 'reviewer', kind: problem.kind ?? 'look', criterion: criterion ?? null, where: problem.where, names, what: problem.what, rule: problem.rule === undefined ? problem.what : problem.rule, claim: problem.what, fix: problem.fix ?? null, time, colour: problem.colour ?? null,
      size: problem.severity === 'major' ? 'big' : 'small', seenFrom: [shot.from?.replace(/, closer$/, '')].filter(Boolean),
      proofBefore: { text: problem.what, shots: pictures(problem.screenshots ?? []) },
      ...(problem.kind === 'document' ? { ask: 'document' } : {}),
      ...(clean ? { state: 'notReal', closed: { text: 'Measured over the whole cycle: nothing passes through it, and it does not float.', shots: [], by: 'code' } } : {}),
    });
  };

  review.criteria.forEach((criterion) => {
    criterion.problems.forEach((problem) => one(problem, criterion.id));
    if (['pass', 'measured'].includes(criterion.verdict)) return;
    // Where the product is at each step is measured: a small picture that shows too little accuses nobody.
    if (criterion.id.startsWith('STEP-')) return;
    // Not judged, or failed without a problem named: the criterion itself is the question.
    if (criterion.verdict === 'unsure' || !criterion.problems.length) question(criterion.id, criterion.seen, criterion.problems.flatMap((problem) => problem.screenshots ?? []));
  });
  review.otherProblems.forEach((problem) => one(problem, null));
  list.reviewed = true;
}

// ---- Confirm, and look again after a fix ---------------------------------------------------------

const lastTry = (one) => one.tries.at(-1) ?? null;
/** Problems the last fix worked on whose proof is a look, not a measurement. */
const tried = (list) => list.problems.filter((one) => toMend(one) && lastTry(one)?.n === list.fixes && !lastTry(one).proofAfter);
const waiting = (list, recheck) => (recheck ? tried(list).filter(({ source }) => !['contact', 'check'].includes(source)) : list.problems.filter((one) => one.state === 'found' && !one.ask));

/** What to photograph (two angles each) and to look up. After a fix, the angle that showed the problem first. */
export function toAsk(list, { recheck = false } = {}) {
  const those = waiting(list, recheck);
  return {
    shots: those.map((one) => ({ id: one.id, time: one.time ?? 5, focus: one.names[0] ?? null, angles: 2, skip: recheck ? [] : one.seenFrom })),
    claims: those.filter(({ kind, names }) => BY_CODE.includes(kind) && names.length).map(({ id, time, names }) => ({ id, time: time ?? 5, names })),
  };
}

const HUES = [[15, 'red'], [42, 'orange'], [70, 'yellow'], [165, 'green'], [260, 'blue'], [330, 'purple'], [361, 'red']];
const WORDS = { black: 'black', white: 'white', grey: 'grey', gray: 'grey', silver: 'silver', steel: 'silver', aluminium: 'silver', chrome: 'silver', red: 'red', orange: 'orange', yellow: 'yellow', green: 'green', blue: 'blue', purple: 'purple', copper: 'orange', brass: 'yellow' };

/** The colour words a drawn colour may honestly be called. */
export function colourWords(hex) {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255);
  const [most, least] = [Math.max(r, g, b), Math.min(r, g, b)];
  if (most - least < 0.09 || (most > 0 && (most - least) / most < 0.15)) {
    if (most < 0.2) return ['black'];
    if (most < 0.3) return ['black', 'grey'];
    if (most < 0.72) return ['grey', 'silver'];
    return most < 0.88 ? ['grey', 'silver', 'white'] : ['white'];
  }
  const hue = (most === r ? ((g - b) / (most - least) + 6) % 6 : most === g ? (b - r) / (most - least) + 2 : (r - g) / (most - least) + 4) * 60;
  return [HUES.find(([end]) => hue < end)[1]];
}
const wordOf = (text) => WORDS[String(text ?? '').toLowerCase().split(/[^a-z]+/).findLast((word) => WORDS[word])] ?? null;

/**
 * What the scene says about a claim: { real: true | false, text }, or null when an eye must judge.
 * Only a clear answer counts. A thing nobody finds by that name may be drawn under another one.
 */
export function judgeByFacts(problem, things) {
  if (!things?.length) return null;
  if (problem.kind === 'missing' || problem.kind === 'count') {
    // Not drawn at this moment may be right (a tray that has just left its stack): an eye judges that.
    if (things.some(({ shown }) => !shown)) return null;
    return { real: false, text: `Counted in the scene at ${problem.time} s: ${things.map(({ name, at }) => `${name} at (${at.join(', ')})`).join('; ')}: all there` };
  }
  if (problem.kind === 'colour') {
    const wanted = wordOf(problem.colour?.wanted);
    const main = things[0].colours?.[0];
    // One clear main colour, or the reviewer may mean a piece of it.
    if (!wanted || !main || things[0].glows || main.share < 0.75 || things.length > 1) return null;
    const words = colourWords(main.hex);
    if (words.includes(wanted)) return { real: false, text: `Read from the scene: ${things[0].name} is ${main.hex}, ${words.join(' or ')}` };
    const drawnAs = wordOf(problem.colour?.drawn);
    return drawnAs && words.includes(drawnAs) ? { real: true, text: `Read from the scene: ${things[0].name} is ${main.hex}, ${words.join(' or ')}, not ${wanted}` } : null;
  }
  return null;
}

/** One finding settled: before a fix it becomes real or not real; after one, fixed or open. */
function settle(one, real, proof, recheck) {
  if (recheck) {
    lastTry(one).proofAfter = proof;
    one.state = real ? 'open' : 'fixed';
  } else {
    one.state = real ? 'real' : 'notReal';
    if (real) one.proofBefore = { ...one.proofBefore, ...proof, shots: [...(one.proofBefore?.shots ?? []), ...(proof.shots ?? [])] };
    else one.closed = proof;
  }
}

export function settleByFacts(list, facts, { recheck = false } = {}) {
  waiting(list, recheck).forEach((one) => {
    const told = judgeByFacts(one, facts?.find(({ id }) => id === one.id)?.things);
    if (told) settle(one, told.real, { text: told.text, shots: [], by: 'code' }, recheck);
  });
  return waiting(list, recheck).length;
}

/** The second look's answers: real | notReal | rightHere | cantSee for each question. No answer counts as can't see. */
export function settleByLook(list, answers, report, { recheck = false, folder = '' } = {}) {
  const shots = (id) => (report.shots ?? []).filter((shot) => shot.id === id && shot.file);
  waiting(list, recheck).forEach((one) => {
    const told = answers.find(({ id }) => id === one.id);
    const taken = shots(one.id);
    const proof = { text: told?.seen ?? 'No answer', shots: taken.map((shot) => path.join(folder, path.basename(shot.file))), by: 'reviewer' };
    one.seenFrom.push(...taken.map(({ from }) => from?.replace(/, closer$/, '')).filter((from) => from && !one.seenFrom.includes(from)));
    if (told && told.answer !== 'cantSee') {
      if (told.answer === 'rightHere') proof.text = `True, but right here: ${proof.text}`;
      one.rule ??= told.rule ?? null;
      const breaks = told.answer === 'real' && (recheck || Boolean(one.rule));
      if (told.answer === 'real' && !breaks) proof.text = `It is so, but it breaks nothing the document says: ${proof.text}`;
      settle(one, breaks, proof, recheck);
      return;
    }
    one.looks += 1;
    if (recheck) {
      // The fix is made, but no picture shows whether it worked.
      lastTry(one).proofAfter = proof;
      Object.assign(one, { state: 'notShown', lastLook: proof });
    } else if (one.looks >= LOOKS) Object.assign(one, { state: 'notShown', lastLook: proof });
  });
  return waiting(list, recheck).length;
}

// ---- Fix -----------------------------------------------------------------------------------------

/** What the fixer reads: only what is left to mend, worst first, with what was tried before. */
export function forFixer(list, options) {
  return toFix(list, options).map(({ id, source, kind, where, with: other, what, alsoSeen, fix, time, from, to, at, step, size, names, colour, claim, rule, proofBefore, words, tries }) => ({
    id, size, source, kind, where, with: other, what, alsoSeen, fix, time, from, to, at, step, names, colour, claim, rule,
    userSays: words?.map(({ text }) => text) ?? [],
    proof: proofBefore?.text, shots: (proofBefore?.shots ?? []).map((shot) => `shots/${id}-${path.basename(shot)}`),
    tried: tries.map((one) => ({ by: one.by, did: one.did, result: one.undone ? `undone: ${one.undone}` : one.proofAfter?.text ?? 'not mended' })),
  }));
}

/** Notes a fixer run in the list. `answers`: [{ id, did, needs?: 'product' | 'document' }]. */
export function noteTry(list, answers, by, { product = false } = {}) {
  list.fixes += 1;
  toFix(list, { product }).forEach((one) => {
    const told = Array.isArray(answers) ? answers.find(({ id }) => id === one.id) : null;
    one.tries.push({ n: list.fixes, by, did: told?.did ?? 'The fixer said nothing about it', proofAfter: null });
    one.state = 'open';
    if (told?.needs === 'product' && !product) one.product = true;
    if (told?.needs === 'document') Object.assign(one, { state: 'found', ask: 'document' });
  });
}

const mending = (one, list) => lastTry(one)?.n === list.fixes;

/** What the last fix broke: contacts and failed checks that weren't on the list, or were mended before. */
export function brokenBy(list, report) {
  const before = (key) => list.problems.find((one) => one.key === key);
  // It didn't open before: whatever is seen now was there already, or it is no worse than nothing.
  if (toMend(before(OPENS) ?? {}) && !report.error) return [];
  const fresh = (key) => { const one = before(key); return !one || (one.state === 'fixed' && !mending(one, list)); };
  const broken = checkFailures(report).filter(({ key }) => fresh(key)).map(({ what }) => what);
  // Without a contact check before the fix, nobody can say that the fix made it.
  if (list.contactChecked) broken.push(...(contactOf(report) ?? []).filter((one) => fresh(contactKey(one))).map(({ what }) => what));
  return broken;
}

/** The last fix was taken back: what it was for is open again, and says why. */
export function noteUndone(list, why) {
  list.problems.filter((one) => mending(one, list)).forEach((one) => {
    Object.assign(lastTry(one), { undone: why, proofAfter: null });
    if (one.ask !== 'document') Object.assign(one, { state: 'open', ask: null });
  });
}

/** After a fix, what code can measure again: the fixer's word is not enough. */
export function measureAgain(list, report) {
  const contact = contactOf(report);
  const failures = checkFailures(report);
  tried(list).forEach((one) => {
    if (one.source === 'contact') {
      const still = contact?.find((finding) => contactKey(finding) === one.key);
      const text = !contact ? `Couldn't be measured again: ${report.contact?.error ?? 'no contact check ran'}` : still ? `Measured again: ${still.what}, at ${still.time} s` : 'Measured again over the whole cycle: gone';
      settle(one, !contact || Boolean(still), { text, mm: still?.mm ?? null, shots: [], by: 'code' }, true);
      if (still) Object.assign(one, { what: still.what, time: still.time, from: still.from, to: still.to, at: still.at ?? null });
    } else if (one.source === 'check') {
      const still = failures.find(({ key }) => key === one.key);
      settle(one, Boolean(still), { text: still ? `Checked again: ${still.what}` : 'Checked again: passes', shots: [], by: 'code' }, true);
    }
  });
  addMeasured(list, report); // contacts nobody had measured before
}

/** The station doesn't open at all: the first thing to mend, and nothing else can be said about it yet. */
export function cannotOpen(list, why) {
  const known = list.problems.find((one) => one.key === OPENS);
  if (known) { if (known.state === 'fixed') known.state = 'open'; return; }
  add(list, { source: 'check', kind: 'check', key: OPENS, where: null, names: [], what: `The station doesn't open: ${why}`, size: 'big', state: 'real', proofBefore: { text: `Checked by code: ${why}`, shots: [] } });
}

/**
 * A failed fix isn't repeated: the worst problem left says how the next try is different.
 * first: the fixer · stronger: the stronger model, told what was tried · component: that component is written again.
 */
export function nextWay(list) {
  const tries = Math.min(...toFix(list).map((one) => one.tries.length), Infinity);
  return tries === 0 || tries === Infinity ? 'first' : tries === 1 ? 'stronger' : 'component';
}

/** The loop ends: whatever has no answer yet is a question for the user, never dropped. */
export function close(list) {
  list.problems.forEach((one) => {
    if (one.state === 'real') one.state = 'open';
    if (one.state === 'found' && !one.ask) one.ask = 'look';
  });
  return counts(list);
}

// ---- What the user says on the page ----------------------------------------------------------------

const byId = (list, id) => {
  const one = list.problems.find((problem) => problem.id === id);
  if (!one) throw new Error(`There is no problem ${id} on this list.`);
  return one;
};
const stamp = () => new Date().toISOString();

export const USER_ACTIONS = {
  /** The user's words for the next try; a closed or fixed one opens again. */
  words(list, { id, text }) {
    if (!String(text ?? '').trim()) throw new Error('Write what should change first.');
    const one = byId(list, id);
    (one.words ??= []).push({ text: String(text).trim(), at: stamp() });
    Object.assign(one, { state: 'open', ask: null });
  },
  /** "This is a problem after all", or a question answered with yes. */
  reopen(list, { id }) { Object.assign(byId(list, id), { state: 'open', ask: null, reopened: stamp() }); },
  /** "It is fine": the user's own look closes it. */
  fine(list, { id }) { Object.assign(byId(list, id), { state: 'notReal', ask: null, closed: { text: 'You looked, and it is fine.', shots: [], by: 'you' } }); },
  /** Something the user saw. It needs no confirming. */
  add(list, { text, where = null, time = null }) {
    if (!String(text ?? '').trim()) throw new Error('Write what is wrong first.');
    add(list, { source: 'you', kind: 'look', where: where ?? 'the station', names: where ? [where] : [], what: String(text).trim(), claim: `This wish of the user is NOT met yet: "${String(text).trim()}"`, time, size: 'big', state: 'open', proofBefore: { text: 'You saw it.', shots: [] } });
  },
};

// ---- Commands --------------------------------------------------------------------------------------

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

export function readList(file) { return existsSync(file) ? readJson(file) : null; }
export function writeList(file, list) { writeFileSync(file, `${JSON.stringify(list, null, 2)}\n`); }

function command([name, file, ...args]) {
  const recheck = args.includes('recheck');
  const product = args.includes('product');
  const near = (folder) => path.relative(path.dirname(path.resolve(file)), path.resolve(folder));
  if (name === 'start') { if (!existsSync(file)) writeList(file, newList(args[0], args[1] || null)); return 0; }
  const list = readJson(file);
  let status = 0;
  if (name === 'contact') addMeasured(list, readJson(args[0]));
  else if (name === 'review') addReview(list, readJson(args[0]), readJson(args[1]), near(path.dirname(args[1])));
  else if (name === 'ask') {
    const ask = toAsk(list, { recheck });
    writeFileSync(args[0], `${JSON.stringify(ask, null, 2)}\n`);
    console.log(ask.shots.length);
  } else if (name === 'facts') console.log(settleByFacts(list, readJson(args[0]).facts, { recheck }));
  else if (name === 'answers') console.log(settleByLook(list, readJson(args[0]).answers, readJson(args[1]), { recheck, folder: near(path.dirname(args[1])) }));
  else if (name === 'packet') {
    const problems = forFixer(list, { product });
    mkdirSync(path.join(args[0], 'shots'), { recursive: true });
    writeFileSync(path.join(args[0], 'problems.json'), `${JSON.stringify(problems, null, 2)}\n`);
    toFix(list, { product }).forEach((one) => (one.proofBefore?.shots ?? []).forEach((shot) => {
      const from = path.join(path.dirname(path.resolve(file)), shot);
      if (existsSync(from)) copyFileSync(from, path.join(args[0], 'shots', `${one.id}-${path.basename(shot)}`));
    }));
    console.log(problems.length);
  } else if (name === 'tried') {
    let answers = [];
    try { answers = readJson(args[0]); } catch { /* the fixer wrote none: its problems say so */ }
    noteTry(list, answers, args[1], { product });
  } else if (name === 'broke') {
    const broken = brokenBy(list, readJson(args[0]));
    if (broken.length) { console.log(`${broken.slice(0, 3).join('; ')}${broken.length > 3 ? `; and ${broken.length - 3} more` : ''}`); status = 10; }
  } else if (name === 'best') {
    const good = existsSync(args[0]) ? readdirSync(args[0]).filter((one) => /^\d+\.json$/.test(one)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).filter((one) => { const contact = readJson(path.join(args[0], one)); return !contact.error && !brokenBy(list, { contact }).length; }) : [];
    if (good.length) console.log(good.at(-1).replace(/\.json$/, ''));
  } else if (name === 'undone') noteUndone(list, args[0]);
  else if (name === 'measured') measureAgain(list, readJson(args[0]));
  else if (name === 'opens') cannotOpen(list, args[0]);
  else if (name === 'opened') { console.log(list.problems.some(({ key, state }) => key === OPENS && toMend({ state })) ? 'no' : 'yes'); return 0; }
  else if (name === 'way') { console.log(nextWay(list)); return 0; }
  else if (name === 'giveup') { noteTry(list, [], args[1], { product }); noteUndone(list, args[0]); }
  else if (name === 'end') { status = close(list).finished ? 0 : 10; console.log(countsText(list)); }
  else if (name === 'count') { console.log(args.includes('all') ? counts(list).open : toFix(list, { product }).length); return 0; }
  else throw new Error(`unknown command ${name}`);
  writeList(file, list);
  return status;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) process.exit(command(process.argv.slice(2)));
