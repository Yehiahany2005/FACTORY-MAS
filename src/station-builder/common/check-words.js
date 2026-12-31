// What the checks on the documents found, in the user's words. A check writes for the Spec writer:
// paths, ids, coordinates and field names, so it can repair its own document. The page says the same
// thing without them, and keeps the original for "Technical details".
//
//   problemWords(raw, docs)     one problem → { key, doc, code, step, place, title, facts, idea, raw }
//                                 docs   [{ doc, code, current }], the documents it can be about
//                                 step   { n, index, name } when it is about one step of the process
//                                 idea   how the check itself would solve it, or null when only the
//                                        Spec writer could make sense of it
//   fixRequest(problems)        what "Try to fix again" (and autopilot) sends the Spec writer
//   tellRequest(problem, text)  what "Tell it how" sends: which problem, and the user's own words
//   askedWords(request)         a request as the page shows it: without the check's own text
/** What the Spec writer is asked when the checks find problems in its documents. */
export const FIX_REQUEST = 'Fix every problem the checks found, and change nothing else.';
const MARK = '\n\nWhat the checks said:\n';
/** The server takes 4,000 characters a request. */
const LONGEST = 3900;

const PLACES = {
  meta: 'Name', products: 'The product', product: 'The product', equipment: 'Equipment', layout: 'Layout', process: 'Process', states: 'States',
  acceptance: 'What it is checked by', kpis: 'Targets', simulation: 'Simulation', connections: 'Connections', assumptions: 'Guesses', stations: 'The stations',
  buffers: 'Between the stations', joins: 'Between the stations', production: 'The shift', runSize: 'Units per run', belt: 'The belts',
};
const SECOND = /^For the next unit, which finds the machines as this one leaves them: /;
const LABEL = / \(([A-Za-z][\w-]*)\)/g;
/** Words only the document's own format uses: a sentence with them says nothing to a person. */
const FORMAT_WORDS = /'(?:movement|movedBy|heldBy|pieceMoves|pieces|positions|enters|solid|holds|start|end|at|work|size|what|from|to|via|carries|[a-z]+[A-Z]\w*|[\w]+(?:\.\w+)+)(?:: \w+)?'|\bheldBy\b/;
const TECHNICAL = /\/\w+\/|\bmust (?:have|be|NOT|match)\b|[{}[\]]|\b[a-z]+[A-Z]\w*\b|\w\.\w+\.\w|\bschema\b|^(?:patch|reply)\b/;

const upper = (text) => text.replace(/^[a-z]/, (letter) => letter.toUpperCase());
/** 'Aluminium car rim' → 'the aluminium car rim'; a name of its own ('BMX bike', 'Belt A') keeps its letters. */
function the(name) {
  const own = name.replace(/, (.+)$/, ' ($1)'); // 'Front wall, left part' among others
  if (/^(?:the|a|an) /i.test(own) || own === 'gravity') return own;
  return `the ${/^[A-Z][a-z]+(?: [^A-Z]*)?$/.test(own) ? own[0].toLowerCase() + own.slice(1) : own}`;
}
const joined = (names) => (names.length < 2 ? names.join('') : names.length > 3 ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} other parts` : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);
/** 'Door (LeftLeaf), Wall, left (Front) and Rail (Rail1)' → the names. */
const labels = (text) => [...text.matchAll(/(.+?) \([A-Za-z][\w-]*\)(?:, | and |$)/g)].map((match) => the(match[1]));

/** Every id in the documents that has a name of its own. */
function namesIn(docs) {
  const names = new Map();
  const look = (value) => {
    if (!value || typeof value !== 'object') return;
    if (typeof value.id === 'string' && typeof value.name === 'string') names.set(value.id, value.name);
    Object.values(value).forEach(look);
  };
  docs.forEach(({ current }) => look(current));
  return names;
}

/** A sentence of the check without ids, coordinates and quotes of the format. */
function plain(text, names) {
  const known = (id) => names.get(id) ?? null;
  const named = [...names].reduce((so, [id, name]) => so.replaceAll(`${name} (${id})`, the(name)), text);
  return named
    .replace(LABEL, '')
    .replace(/ \([^()]*\/[^()]*\)/g, '') // (/acceptance/3/check/target)
    .replace(/,? (?:(?:with it )?at|through|to|from) \[[^\]]*\]/g, '')
    .replace(/ \(\[[^\]]*\]\)/g, '')
    .replace(/(^|[^\w])'([^']*)'(?!\w)/g, (_, before, inner) => `${before}“${known(inner) ?? (/^[a-z\d]+(?:-[a-z\d]+)+$/.test(inner) ? inner.replace(/-/g, ' ') : inner)}”`)
    .replace(/\b[A-Z][a-z\d]+(?:[A-Z][a-z\d]*)+\b/g, (id) => (known(id) ? the(known(id)) : id))
    .replace(/\s+([,.:])/g, '$1').replace(/\s{2,}/g, ' ').trim();
}

/** The sentences that come most often, said the way a person would. */
function said(message, names) {
  // A machine not known yet (its document is still being written) is read from its id.
  const item = (text) => (text ? ` of ${the(names.get(text) ?? text.replace(/([a-z\d])([A-Z])/g, '$1 $2').toLowerCase())}` : '');
  let m = /^(.+?) goes through (.+), ([\d.]+ mm) deep, at about ([\d.]+ s), in '/.exec(message);
  if (m) {
    const [, piece] = /\) of ([\w-]+)$/.exec(m[2]) ?? [];
    return { title: `${labels(m[1])[0] ?? the(m[1])} hits ${joined(labels(piece ? m[2].slice(0, -piece.length - 4) : m[2])) || the(m[2])}${item(piece)}`, facts: [`${m[3]} deep`, `at ${m[4]}`] };
  }
  m = /^(.+?) meets (.+) while still closed, at about ([\d.]+ s), in '/.exec(message);
  if (m) {
    const [, piece] = /\) of ([\w-]+)$/.exec(m[2]) ?? [];
    return { title: `${labels(m[1])[0] ?? the(m[1])} arrives while ${joined(labels(piece ? m[2].slice(0, -piece.length - 4) : m[2])) || the(m[2])}${item(piece)} is still closed`, facts: [`at ${m[3]}`] };
  }
  m = /^(.+?) \([\w-]+\) jumps: .*, ([\d.]+ (?:mm|m)) away$/.exec(message);
  if (m) return { title: `${the(m[1])} jumps from one place to another between two steps`, facts: [`${m[2]} apart`] };
  m = /^(.+?) \([\w-]+\) has nothing under it at about ([\d.]+ s), in '/.exec(message);
  if (m) return { title: `nothing holds ${the(m[1])} from below`, facts: [`at ${m[2]}`] };
  m = /^(.+?) can't carry (.+?) \([\w-]+\) through \[/.exec(message);
  if (m) return { title: `${the(m[1])} can’t reach far enough to carry ${the(m[2])} this way`, facts: [] };
  m = /^(.+?) \([\w-]+\) is still at \[.*when the last step ends/.exec(message);
  if (m) return { title: `${the(m[1])} never leaves the station: the last step ends before it is out`, facts: [] };
  return null;
}

/** How the check would solve it, when that can be said without the document's own words. */
function ideaOf(fix, names) {
  if (!fix) return null;
  const short = fix
    .replace(/[;,]? ?only if it goes into the product by design.*$/, '')
    .replace(/, with (?:this step's )?'pieceMoves'(?: \(when: \w+\))?/g, '')
    .replace('or move it aside first', 'or move what is in its way aside first')
    .replace(/; or /g, ', or ');
  // A point in the station says nothing to a person, and without it the sentence is empty.
  if (FORMAT_WORDS.test(short) || /\[[-\d., ]+\]/.test(short)) return null;
  const text = plain(short, names).replace(/[.;,\s]+$/, '');
  return text && !TECHNICAL.test(text) ? upper(text) : null;
}

export function problemWords(raw, docs = []) {
  const all = String(raw);
  const names = namesIn(docs);
  const prefix = docs.map(({ code }) => code).filter(Boolean).find((code) => all.startsWith(`${code}: `)) ?? (/^Line(?: check)?: /.test(all) ? 'Line' : null);
  const doc = prefix ? docs.find(({ code }) => code === prefix) ?? docs.find((one) => one.doc === 'line') : docs.length === 1 ? docs[0] : null;
  const rest = prefix ? all.replace(/^[^:]*: /, '') : all;
  const [, path = '', body] = /^(?:(\/[^\s:]*): )?([\s\S]*)$/.exec(rest);
  const [told, ...fixes] = body.split('. To fix it: ');
  const second = SECOND.test(told);
  const message = told.replace(SECOND, '').replace(/: add its 'movement'[\s\S]*$|: say which in 'work'[\s\S]*$/, '');

  const steps = doc?.current?.process?.steps ?? [];
  const at = /^\/process\/steps\/(\d+)/.exec(path);
  const index = at ? Number(at[1]) : -1;
  const step = at ? { n: index + 1, index, name: steps[index]?.name ?? /\bin '([^']+)'/.exec(message)?.[1] ?? null } : null;
  const place = step ? null : PLACES[path.split('/')[1]] ?? null;

  let words = said(message, names);
  if (!words) {
    // The step is named beside the sentence already.
    const here = step?.name ? message.replaceAll(` in '${step.name}'`, '') : message;
    const text = FORMAT_WORDS.test(here) ? '' : plain(here, names);
    words = { title: text && !TECHNICAL.test(text) ? text : `something about ${step ? 'this step' : place ? `“${place.replace(/^The /, 'the ')}”` : 'this document'} is missing or doesn’t add up`, facts: [] };
  }
  return {
    key: all, doc: doc?.doc ?? null, code: prefix ? doc?.code ?? prefix : null, step, place,
    title: upper(words.title.replace(/\.$/, '')), facts: [...words.facts, second && 'from the second one on'].filter(Boolean),
    idea: ideaOf(fixes.join('. To fix it: '), names), raw: all,
  };
}

const withChecks = (words, problems) => {
  const text = problems.map((one) => `- ${one}`).join('\n');
  const room = LONGEST - words.length - MARK.length;
  return room < 80 ? words : `${words}${MARK}${text.length > room ? `${text.slice(0, room - 1)}…` : text}`;
};

export const fixRequest = (problems) => withChecks(FIX_REQUEST, problems);

export function tellRequest(problem, text) {
  const where = [problem.code, problem.step && `step ${problem.step.n}${problem.step.name ? ` “${problem.step.name}”` : ''}`].filter(Boolean).join(', ');
  return withChecks(`${where ? `${where}: ` : ''}${problem.title}.\nFix it this way: ${text.trim()}`, [problem.raw]);
}

export const askedWords = (request) => String(request ?? '').split(MARK)[0];
