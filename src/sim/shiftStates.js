/**
 * What each station is doing at any moment of a shift, read from its twinlog (sim/FORMAT.md): for
 * the Simulation step's 3D view (station colours, compare mode's "differs" outlines, the station
 * panel). Code only reads the log's events; it computes no KPI (those come from SimPy's timeline,
 * sim/twinsim/timeline.py).
 *
 *   const states = stationStates(log)
 *   stateAt(states, i, t)          'down' | 'break' | 'blocked' | 'working' | 'starved' | 'idle'
 *   statesAt(states, t)            every station's, in line order
 *   differing(a, b, t)             the stations whose state differs between two shifts at t
 *   firstSplit(a, b, from)         the first moment two shifts differ at any station, or null
 *   countUpTo(times, t)            how many sorted times are ≤ t (cars out so far, scrap so far)
 *
 * One state at a time, by priority: a breakdown beats everything, then the break, then working,
 * blocked (a finished unit with nowhere to go), starved (waiting for a unit), else idle. So a station
 * with two machines is working while one of them is, and down only while both are.
 *
 * A station that packs is starved while it waits for the rest of its pack; collectedAt() says how much
 * of it is there, for "Collecting 7 of 16".
 */
export const STATES = ['working', 'starved', 'blocked', 'down', 'break', 'idle'];
const ORDER = ['down', 'break', 'working', 'blocked', 'starved'];

/** Sorted, merged [start, end] pairs as two flat arrays (fast to search). */
function merged(intervals) {
  intervals.sort((a, b) => a[0] - b[0]);
  const starts = [];
  const ends = [];
  intervals.forEach(([a, b]) => {
    if (!(b > a)) return;
    if (starts.length && a <= ends[ends.length - 1] + 1e-9) ends[ends.length - 1] = Math.max(ends[ends.length - 1], b);
    else { starts.push(a); ends.push(b); }
  });
  return { starts, ends };
}

/** Whether t is inside one of the merged intervals (end excluded). */
function inside({ starts, ends }, t) {
  let lo = 0;
  let hi = starts.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (starts[mid] <= t) { found = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return found >= 0 && t < ends[found];
}

export function stationStates(log) {
  const end = log.shift?.end ?? log.summary?.makespan ?? log.events.at(-1)?.t ?? 0;
  const index = new Map(log.stations.map((station, i) => [station.id, i]));
  const raw = log.stations.map(() => ({ down: [], blocked: [], working: [], starved: [] }));
  const open = log.stations.map(() => ({ down: null, downs: new Set(), blocked: new Map(), starved: new Map(), phases: new Map() }));
  const halted = (o, i) => o.downs.has('all') || o.downs.size >= (log.stations[i].machines ?? 1);
  // Stations that pack: how many units make one, and when each came.
  const packs = log.stations.map((station) => (station.packs > 1 ? station.packs : 0));
  const collected = log.stations.map(() => []);
  const exits = [];
  const scraps = [];
  // Counted in released units: a pallet of 64 cars that leaves is 64.
  const sizes = new Map();
  const sizeOf = (unit) => sizes.get(unit) ?? 1;
  log.events.forEach((event) => {
    if (event.kind === 'pack') sizes.set(event.into, sizeOf(event.into) + sizeOf(event.unit));
    if (event.kind === 'exit') for (let n = sizeOf(event.unit); n > 0; n -= 1) exits.push(event.t);
    if (event.kind === 'reject') for (let n = sizeOf(event.unit); n > 0; n -= 1) scraps.push(event.t);
    const i = index.get(event.station);
    if (i === undefined) return;
    const o = open[i];
    const r = raw[i];
    switch (event.kind) {
      case 'down': {
        // One of several machines: the station is down only once all of them are.
        const before = halted(o, i);
        o.downs.add(event.machine ?? 'all');
        if (!before && halted(o, i)) o.down = event.t;
        break;
      }
      case 'up':
        o.downs.delete(event.machine ?? 'all');
        if (o.down != null && !halted(o, i)) { r.down.push([o.down, event.t]); o.down = null; }
        break;
      case 'wait': o.starved.set(event.machine ?? 0, event.t); break;
      case 'arrive': {
        const machine = event.machine ?? 0;
        if (packs[i]) collected[i].push(event.t);
        if (o.starved.has(machine)) { r.starved.push([o.starved.get(machine), event.t]); o.starved.delete(machine); }
        break;
      }
      case 'block': o.blocked.set(event.unit, event.t); break;
      case 'clear':
      case 'leave': if (o.blocked.has(event.unit)) { r.blocked.push([o.blocked.get(event.unit), event.t]); o.blocked.delete(event.unit); } break;
      case 'start': o.phases.set(`${event.unit}:${event.phase}`, event.t); break;
      case 'finish': {
        const key = `${event.unit}:${event.phase}`;
        if (o.phases.has(key)) { r.working.push([o.phases.get(key), event.t]); o.phases.delete(key); }
        break;
      }
      default:
    }
  });
  // Whatever is still open at the end lasts to the end.
  open.forEach((o, i) => {
    if (o.down != null) raw[i].down.push([o.down, end]);
    o.starved.forEach((t) => raw[i].starved.push([t, end]));
    o.blocked.forEach((t) => raw[i].blocked.push([t, end]));
    o.phases.forEach((t) => raw[i].working.push([t, end]));
  });
  const breaks = merged((log.shift?.breaks ?? []).map((b) => [b.start, b.end]));
  return {
    end,
    start: log.shift?.start ?? 0,
    stations: log.stations.map(({ id, code, label, name }) => ({ id, code: code ?? id, label: label ?? code ?? id, name: name ?? label ?? id })),
    breaks,
    lanes: raw.map((r) => ({ down: merged(r.down), blocked: merged(r.blocked), working: merged(r.working), starved: merged(r.starved), break: breaks })),
    packs,
    collected,
    exits,
    scraps,
  };
}

export function stateAt(states, i, t) {
  const lane = states.lanes[i];
  if (!lane) return 'idle';
  return ORDER.find((kind) => inside(lane[kind], t)) ?? 'idle';
}

/** How much of its next pack a waiting station that packs has: { have, of }; null when it isn't collecting. */
export function collectedAt(states, i, t) {
  const of = states.packs?.[i];
  if (!of || stateAt(states, i, t) !== 'starved') return null;
  const have = countUpTo(states.collected[i], t) % of;
  return have ? { have, of } : null;
}

export const statesAt = (states, t) => states.lanes.map((_, i) => stateAt(states, i, t));

export function differing(a, b, t) {
  if (!a || !b) return [];
  const count = Math.min(a.lanes.length, b.lanes.length);
  const out = [];
  for (let i = 0; i < count; i += 1) if (stateAt(a, i, t) !== stateAt(b, i, t)) out.push(i);
  return out;
}

/** Every moment a state can change, of both shifts, sorted. */
function boundaries(...all) {
  const points = [];
  all.forEach((states) => states.lanes.forEach((lane) => ORDER.forEach((kind) => {
    lane[kind].starts.forEach((t) => points.push(t));
    lane[kind].ends.forEach((t) => points.push(t));
  })));
  return Float64Array.from(points).sort();
}

export function firstSplit(a, b, from = 0) {
  if (!a || !b) return null;
  const points = boundaries(a, b);
  const end = Math.min(a.end, b.end);
  for (let k = 0; k < points.length; k += 1) {
    const t = points[k];
    if (t < from - 1e-9 || t >= end) continue;
    const next = k + 1 < points.length ? points[k + 1] : end;
    const probe = next > t ? (t + Math.min(next, end)) / 2 : t;
    if (differing(a, b, probe).length) return t;
  }
  return null;
}

export function countUpTo(times, t) {
  let lo = 0;
  let hi = times.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (times[mid] <= t) lo = mid + 1; else hi = mid;
  }
  return lo;
}
