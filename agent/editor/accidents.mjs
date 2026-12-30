/*
 * What a changed station does that no machine can (docs/planning/Scene and Review Plan.md, part 5d): something
 * passes through something else, hangs in the air or appears out of nothing, and it didn't before the change.
 *
 *   accidents({ folder, station })   one station, played by the contact check of the review; loads its code, so
 *                                    it runs in the locked-down process of check-edit.mjs (`mode: 'accidents'`)
 *   worse(before, after, { code, fresh })  → { problems, notes }: what is new or clearly worse, and what is only
 *                                    to be looked at. `fresh`: a new station, with no "before"
 */
import path from 'node:path';

const LONGEST = 400; // seconds of a station that are played
const DEEP = 10; // millimetres into something it didn't touch before: less is how the two were drawn
const DEEPER = 40; // millimetres further into something it already went into: less is said, not refused
const plain = (name) => String(name ?? '').replace(/\d+/g, '#');

export async function accidents({ folder, station }) {
  const { checkContact } = await import('../review/check-contact.mjs');
  const { findings } = await checkContact(path.join(folder, station), { limit: LONGEST });
  // (Jumps are looked for more closely by check-line.mjs.)
  return findings.filter(({ kind, confirmed }) => confirmed && ['through', 'floating', 'pop'].includes(kind))
    .map(({ kind, where, with: other, what, mm = 0, step }) => ({ key: [kind, ...[plain(where), plain(other)].sort()].join('|'), kind, what, mm, step }));
}

export function worse(before, after, { code, fresh = false }) {
  const was = new Map(before.map(({ key, mm }) => [key, mm]));
  const [problems, notes] = [[], []];
  after.forEach(({ key, kind, what, mm, step }) => {
    const text = `${code}: ${what}${step ? ` during "${step}"` : ''}`;
    const known = was.has(key);
    const more = kind === 'through' ? mm > (known ? was.get(key) + DEEPER : DEEP) : !known;
    const then = known ? `it was ${was.get(key)} mm before the change` : 'it didn\'t before the change';
    // A touch in a new station may be how it is meant: its own review looks at that.
    if (more && !(fresh && kind === 'through')) problems.push(fresh ? text : `${text}; ${then}`);
    else if (more || (known && kind === 'through' && mm > was.get(key) + DEEP)) notes.push(`${text}${fresh ? '' : `; ${then}`}: look whether that is right`);
  });
  return { problems, notes };
}
