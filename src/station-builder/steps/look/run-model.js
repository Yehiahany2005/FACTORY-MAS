// Plain sums for the look room's run view (run-view.js), tested in Node.
//
//   clock(seconds)                 '2:05'
//   lengthOf(specs)                how long one unit takes through these stations, in seconds
//   markersOf(problems, span)      where the problems stand on the time bar: [{ problem, at: 0..1, left }]
//   namesIn(problem)               the objects a problem is about: lists of names, the most exact first
//   stepBefore(steps, time)        when the step before the one shown began
const BETWEEN = 20; // seconds from one station to the next, roughly

export function clock(seconds) {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function lengthOf(specs) {
  const own = specs.map((spec) => (spec.process?.steps ?? []).reduce((sum, step) => sum + (Number(step.duration) || 0), 0));
  return Math.max(10, own.reduce((sum, one) => sum + one, 0) + BETWEEN * Math.max(0, specs.length - 1));
}

export const isLeft = ({ state }) => state === 'open' || state === 'real' || state === 'found';

export const markersOf = (problems, span) => problems.filter(({ time, state }) => time != null && time <= span && state !== 'notReal').map((problem) => ({ problem, at: problem.time / span, left: isLeft(problem) }));

const lastOf = (path) => path.split('›').at(-1).trim();

/**
 * "joint a3 › Elbow housing passes 71 mm into StationBase › Fence post 6" is about the housing and the
 * post, not about the whole arm and the whole base: those come second, when the pieces aren't found.
 */
export function namesIn({ names = [], where, with: other, what = '' }) {
  const pieces = String(what).split(/\s(?:passes|goes|cuts|sinks|reaches|floats|hangs|hovers|jumps|appears|vanishes|touches|is|stands|moves|into|through|and|from|of|by|\d[\d.]* ?(?:mm|cm|m))(?=\s|$)/).filter((part) => part.includes('›')).map(lastOf);
  return [pieces, [where, other].filter(Boolean).map(lastOf), names.map(lastOf)].map((list) => [...new Set(list)]).filter((list) => list.length);
}

export function stepBefore(steps, time) {
  const past = steps.filter(({ at }) => at < time - 0.5);
  return past.at(-1)?.at ?? 0;
}
