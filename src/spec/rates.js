/*
 * What a line's documents say about pace, for the checks: a rate that contradicts another one, or a
 * target no shift could reach, is refused before anything is built. The simulation works out the same
 * numbers from params.json (agent/sim/params.mjs idealMaximum); impossible.test.js holds the two together.
 */
const PHASES = ['intake', 'work', 'output'];
/** The shift the simulation starts with when the documents don't give one (DEFAULT_SHIFT there). */
/** A shift works at least this share of its time: breaks that take more are a mistake in the numbers. */
export const LEAST_WORK = 0.5;
export const USUAL_SHIFT = Object.freeze({ lengthHours: 8, breakMinutes: 30 });

const round = (value) => Math.round(value * 100) / 100;

/** What scrap does to it, in words: '', or ' with 5 % of them scrapped'. */
export const scrapText = (good) => (good < 1 ? `, with ${Math.round((1 - good) * 1000) / 10} % scrapped,` : '');

/** Typical seconds a unit takes in one machine of this station. */
export const unitSeconds = (spec) => (spec.simulation?.phases ?? []).reduce((sum, phase) => sum + (phase.typical || 0), 0);

/** How many machines this station has side by side, each working on a unit of its own. */
export function machinesAt(spec) {
  const { phases = [], resources = [] } = spec.simulation ?? {};
  const first = PHASES.map((name) => phases.find((phase) => phase.phase === name)).find(Boolean);
  return Math.max(1, resources.find((resource) => resource.id === first?.resource)?.capacity ?? 1);
}

/**
 * The most an hour's KPI can promise at one unit every `seconds`. A station that hands on several units
 * at once says how many where it explains the number ("16 × 3600 / 74").
 */
export const mostPerHour = (kpi, seconds) => {
  const batch = Number(String(kpi.how ?? '').match(/(\d+)\s*[×x*]\s*3,?600/)?.[1] ?? 1);
  return seconds > 0 ? Math.round((36000 * batch) / seconds) / 10 : 0;
};

/** A unit's time shared by those machines: the station's ideal pace. */
export const idealSeconds = (spec) => unitSeconds(spec) / machinesAt(spec);

/**
 * The most good units a shift of this line could give, and the station that sets it; null when it can't
 * be said yet. A station's pace counts only the units that are still good at the end of the line: what
 * it or a later station scraps took its time all the same.
 */
export function mostPerShift(line, stations) {
  let each = 1; // released units in one unit, after the stations that pack so far
  const paces = line.stations.map(({ id, code, name, packs = 1, machines = 1 }, i) => ({
    code, name, seconds: idealSeconds(stations[id]) / machines / (each *= packs),
    good: line.stations.slice(i).reduce((share, later) => share * (1 - (stations[later.id].simulation?.scrapRate ?? 0)), 1),
  }));
  if (!paces.length || paces.some(({ seconds }) => !(seconds > 0))) return null;
  const slowest = paces.reduce((a, b) => (b.seconds / b.good > a.seconds / a.good ? b : a));
  const { lengthHours = USUAL_SHIFT.lengthHours, breakMinutes = USUAL_SHIFT.breakMinutes } = line.production ?? {};
  const minutes = lengthHours * 60 - breakMinutes;
  return { ...slowest, seconds: round(slowest.seconds), minutes, units: Math.floor(((minutes * 60) / slowest.seconds) * slowest.good + 1e-6) };
}
