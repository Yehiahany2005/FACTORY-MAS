/*
 * How each document got through the checks (step 5): one record every time a writer writes or
 * changes a document, so the repairs can be counted and shown instead of only summed.
 *
 *   attemptOf({ doc, code, stage, retries, repairs, problems }) → {
 *     doc, code, stage     which document, and what it was for: write, change, add, layout
 *     retries              replies that could not be read and were asked for again
 *     repairs              rounds in which problems were sent back (never more than MAX_REPAIRS)
 *     found                what the checks said first (the first few)
 *     left                 problems after the last round
 *     outcome              'clean' (right the first time), 'repaired', or 'person': the rounds are
 *                          used up, so it can't be approved until someone says what to do }
 *   countAttempts(list)    → { documents, clean, repaired, person, repairs, retries }
 *   attemptText(attempt)   the same in words, or null for a document that was right the first time
 */
const KEPT = 8;

export function attemptOf({ doc, code, stage, retries = 0, repairs, problems }) {
  // A round that only passed on warnings is not a repair: nothing was wrong.
  const rounds = repairs.filter((round) => round.problems.length);
  const outcome = problems.length ? 'person' : rounds.length ? 'repaired' : 'clean';
  return { doc, code, stage, retries, repairs: rounds.length, found: (rounds[0]?.problems ?? problems).slice(0, KEPT), left: problems.length, outcome, at: new Date().toISOString() };
}

export function countAttempts(list) {
  const of = (outcome) => list.filter((item) => item.outcome === outcome).length;
  const sum = (key) => list.reduce((total, item) => total + item[key], 0);
  return { documents: list.length, clean: of('clean'), repaired: of('repaired'), person: of('person'), repairs: sum('repairs'), retries: sum('retries') };
}

const times = (n) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);

export function attemptText({ code, retries, repairs, found, left, outcome }) {
  const asked = retries ? `could not be read ${times(retries)} and was asked for again` : null;
  if (outcome === 'clean') return asked && `${code} ${asked}, then passed every check.`;
  const sent = repairs ? `was sent back by the checks ${times(repairs)}` : 'did not pass the checks';
  const said = [asked, sent].filter(Boolean).join(', ');
  return outcome === 'repaired' ? `${code} ${said}, then passed. First problem: ${found[0]}` : `${code} ${said} and still has ${left} problem${left === 1 ? '' : 's'}: it needs you.`;
}
