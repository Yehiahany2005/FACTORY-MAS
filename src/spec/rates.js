/*
 * What a line's documents say about pace, for the checks: a rate that contradicts another one, or a
 * target no shift could reach, is refused before anything is built. The simulation works out the same
 * numbers from params.json (agent/sim/params.mjs idealMaximum); impossible.test.js holds the two together.
 */
const PHASES = ['intake', 'work', 'output'];
/** The shift the simulation starts with when the documents don't give one (DEFAULT_SHIFT there). */
export const USUAL_SHIFT = Object.freeze({ lengthHours: 8, breakMinutes: 30 });

const round = (value) => Math.round(value * 100) / 100;

/** Typical seconds a unit takes in one machine of this station. */
export const unitSeconds = (spec) => (spec.simulation?.phases ?? []).reduce((sum, phase) => sum + (phase.typical || 0), 0);

/** The same shared by the machines it has: its ideal pace. */
export function idealSeconds(spec) {
  const { phases = [], resources = [] } = spec.simulation ?? {};
  const first = PHASES.map((name) => phases.find((phase) => phase.phase === name)).find(Boolean);
  return unitSeconds(spec) / Math.max(1, resources.find((resource) => resource.id === first?.resource)?.capacity ?? 1);
}

/** The most good units a shift of this line could give, and the station that sets it; null when it can't be said yet. */
export function mostPerShift(line, stations) {
  const paces = line.stations.map(({ id, code, name }) => ({ code, name, seconds: idealSeconds(stations[id]) }));
  if (!paces.length || paces.some(({ seconds }) => !(seconds > 0))) return null;
  const slowest = paces.reduce((a, b) => (b.seconds > a.seconds ? b : a));
  const { lengthHours = USUAL_SHIFT.lengthHours, breakMinutes = USUAL_SHIFT.breakMinutes } = line.production ?? {};
  const minutes = lengthHours * 60 - breakMinutes;
  return { ...slowest, seconds: round(slowest.seconds), minutes, units: Math.floor((minutes * 60) / slowest.seconds + 1e-9) };
}
