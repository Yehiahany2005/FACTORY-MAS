/**
 * The pace of a station's steps in a line whose document changed how fast a machine works (kit/Line.js).
 *
 *   paceOf(pace)   → (state, label, duration) → duration, for one sequencer's `pace` hook
 *
 * `pace` has an entry for each state that changed:
 *   { state, factor }   every step of the state takes `factor` times as long
 *   { state, visits: [[{ label, seconds, factor }]] }
 *                       only some of its steps changed: what the document has the station do there, in order,
 *                       each time it comes to this state in a cycle; `seconds`: what the code was written for
 *
 * A step is found by its name. Code often plays one step of the document as several movements with names of
 * their own ("down", "grip", "lift"); those are found by time: they come in the document's order and take as
 * long together as the step they show. A movement across two steps takes its share of both, so the state
 * always ends up as long as the document now says.
 */
const byState = (entry) => {
  const { visits } = entry;
  let [visit, at] = [-1, 0]; // which visit of the cycle, and how far into it
  return {
    enter() { visit = (visit + 1) % visits.length; at = 0; },
    reset() { visit = -1; at = 0; },
    time(label, duration) {
      const named = (steps) => steps.findIndex((step) => step.label === label);
      let n = named(visits[visit]);
      if (n < 0) {
        const other = visits.findIndex((steps) => named(steps) >= 0);
        if (other >= 0) { visit = other; n = named(visits[other]); }
      }
      const steps = visits[visit];
      if (n >= 0) {
        at = steps.slice(0, n + 1).reduce((sum, step) => sum + step.seconds, 0);
        return duration * steps[n].factor;
      }
      let [from, left, taken] = [0, duration, 0];
      steps.forEach(({ seconds, factor }) => {
        const here = Math.max(0, Math.min(left, from + seconds - at));
        from += seconds;
        at += here;
        left -= here;
        taken += here * factor;
      });
      return taken + left * (steps.at(-1)?.factor ?? 1);
    },
  };
};

export function paceOf(pace) {
  const states = new Map(pace.filter((entry) => entry.visits).map((entry) => [entry.state, byState(entry)]));
  const whole = new Map(pace.filter((entry) => !entry.visits).map((entry) => [entry.state, entry.factor]));
  let last = null;
  const ask = (state, label, duration) => {
    const steps = states.get(state);
    if (state !== last) steps?.enter();
    last = state;
    return steps ? steps.time(label, duration) : duration * (whole.get(state) ?? 1);
  };
  ask.reset = () => { last = null; states.forEach((steps) => steps.reset()); };
  return ask;
}
