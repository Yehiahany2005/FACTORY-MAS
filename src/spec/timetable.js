import { movesOf, tracksMovement, workOf } from './checkMovement.js';

/*
 * A station's timetable in plain words, for the person who approves its document: at each step, where
 * the product goes, what moves it, what holds it, and which doors and jaws move.
 *
 *   timetableOf(spec)   → null for a document that doesn't say how its product moves (the older ones), else
 *                       one entry per step: { id, start, says: [sentence, …] }
 *                       `start`: seconds since the unit came in; null for a step outside the usual cycle
 */
const WORK = { cut: 'cut', drill: 'drilled', weld: 'welded', screw: 'screwed', press: 'pressed', glue: 'glued', paint: 'painted' };

const listed = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);
const same = (a, b) => a.length === b.length && a.every((id) => b.includes(id));
const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const metres = (value) => (value < 0.1 ? `${Math.round(value * 1000)} mm` : `${Math.round(value * 100) / 100} m`);

/** One straight part of a way: "1.6 m with the flow", "0.3 m up". */
function legOf([x, y, z], flow) {
  const parts = [
    [Math.abs(y), y > 0 ? 'up' : 'down'],
    [Math.abs(x), x * flow > 0 ? 'with the flow' : 'against the flow'],
    [Math.abs(z), z > 0 ? 'to the front' : 'to the back'],
  ].filter(([length]) => length >= 0.002);
  return parts.map(([length, words]) => `${metres(length)} ${words}`).join(' and ');
}

export function timetableOf(spec) {
  if (!Array.isArray(spec?.process?.steps) || !tracksMovement(spec)) return null;
  const { nameOf, moves } = movesOf(spec);
  const names = (ids) => listed([...new Set(ids.map(nameOf))]);
  /** It stays; what holds it is only named when that is new. */
  const stays = (what, held) => {
    const known = last?.what === what && same(last.held, held);
    return `${capital(nameOf(what))} stays where it is, held ${known ? 'as before' : `by ${names(held)}`}.`;
  };
  const flow = spec.layout?.flowDirection === '-X' ? -1 : 1;
  let at = 0;
  let last = null; // the last thing that was told of, still held as it was
  return spec.process.steps.map((step, i) => {
    const start = step.onlyFor ? null : Math.round(at * 100) / 100;
    if (!step.onlyFor) at += step.duration;
    const move = moves[i];
    const says = [];
    const shifts = (when) => {
      const own = (step.pieceMoves ?? []).filter((item) => item.when === when);
      if (own.length) says.push(`${when === 'before' ? 'First' : 'Then'}: ${listed(own.map((item) => `${nameOf(item.piece)} to “${item.to}”`))}.`);
    };
    shifts('before');
    if (move) {
      const { from, to, via, movedBy, heldBy } = move;
      const points = [from, ...via, to];
      const legs = points.slice(1).map((point, k) => legOf(point.map((value, axis) => value - points[k][axis]), flow)).filter(Boolean);
      const what = capital(nameOf(move.what));
      if (step.action === 'pickPlace') says.push(`${what} goes from ${names(heldBy.start)} to its place on ${names(heldBy.end)}, carried by ${names(heldBy.way)}.`);
      else if (!legs.length && same(heldBy.start, heldBy.end)) says.push(stays(move.what, heldBy.start));
      else {
        says.push(legs.length ? `${what} goes ${legs.join(', then ')}${movedBy?.length ? `, moved by ${names(movedBy)}` : ''}.` : `${what} stays where it is.`);
        const holders = [heldBy.start, heldBy.way, heldBy.end].filter((ids, k, all) => k === 0 || !same(ids, all[k - 1]));
        says.push(`Held by ${holders.map(names).join(', then by ')}.`);
      }
      if (step.action !== 'pickPlace') last = { what: move.what, held: heldBy.end };
    } else if (last && !step.standAloneOnly) {
      says.push(stays(last.what, last.held));
    }
    const work = workOf(step);
    if (work !== 'none') says.push(`${step.part ? `${capital(nameOf(step.part))} is ${WORK[work]}` : `The product is ${WORK[work]}`} here${step.tool ? ` with ${nameOf(step.tool)}` : ''}.`);
    if (step.action === 'toolChange') says.push(`${nameOf(step.robot)} takes ${nameOf(step.tool)}.`);
    shifts('after');
    return { id: step.id, start, says };
  });
}
