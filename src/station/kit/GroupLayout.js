/**
 * Where the copies of a station stand when a line has it several times side by side (`machines` in
 * the line spec), and the lanes that bring units to them and back. Plain maths, no three.js: the 3D
 * line (MachineGroup.js), the line's layout and the simulation's inputs all take it from here, so the
 * three can't disagree.
 *
 * Everything is in the station's own frame (flow along +X, belt on z = 0). The first copy stands where
 * the station stood; the others beside it, behind and in front by turns. A unit goes along the line to
 * the cross belt of its copy, across, and on into the copy, always facing the same way (a right-angle
 * transfer). Each pair of copies has a cross belt of its own, so lanes never share one:
 *
 *        ┌───┐ copy 2 ┌───┐
 *   ─────┼───┤ copy 1 ├───┼─────
 *        └───┘ copy 3 └───┘
 *
 *   groupLayout(station, { machines, aisle, before, after, gate, feed })
 *     feed     'middle': units come in at the middle of all copies, so what stands before them is centred on
 *              them; else in line with the first copy
 *     gate     metres a reject gate takes behind each copy (gateSize().room), or 0
 *     station  { footprint: { center, size }, input: { at, edge }, output: { at, edge } }
 *     before   how units come in: { kind, width, speed, pitch }; null at the line's first station, where
 *              every copy has its own supply. after: the same for the way out, null at the last one
 *     → { footprint, input, output,            the whole group's, for the line's layout
 *         turn: { in, out },                   x of the transfer table nearest the line on each side
 *         copies: [{ z }],                     how far each copy stands from the first
 *         lanes: [{ in, out }] }
 *           in   { points: [[x, z]…], length, places }   from input.at to the copy's own; null with no `before`
 *           out  { points, length, places, merge }       from the copy's output to output.at; `merge` metres of
 *                it at the end are shared with the other copies
 */
const MARGIN = 0.25;
const FIRST = 0;

const lengthOf = (points) => points.slice(1).reduce((sum, [x, z], i) => sum + Math.hypot(x - points[i][0], z - points[i][1]), 0);
const tidy = (points) => points.filter(([x, z], i) => !i || Math.hypot(x - points[i - 1][0], z - points[i - 1][1]) > 1e-9);

/** What a lane is like, from the join beside the station (joinNumbers, src/spec/lineJoins.js): { kind, width, speed, pitch }. */
export function laneKind(join, belt) {
  const kind = join?.kind ?? 'belt';
  const width = join?.width ?? belt.width;
  // What a shuttle or nothing at all joins to the line goes on a small car of its own.
  if (kind === 'direct' || kind === 'carried') return { kind: 'car', width, speed: join.speed ?? belt.speed, pitch: Math.max(belt.pitch, width), height: null };
  return { kind, width, speed: (kind === 'belt' ? null : join.speed) ?? belt.speed, pitch: (kind === 'belt' ? null : join.pitch) ?? belt.pitch, height: join?.height ?? null };
}

export function groupLayout({ footprint, input, output }, { machines, aisle = 1.5, before, after, gate = 0, feed = 'first' }) {
  const [cx, cz] = footprint.center;
  const [sx, sz] = footprint.size;
  const step = sz + aisle;
  // 1st where the station stood, 2nd behind it, 3rd in front, 4th behind the 2nd…
  const copies = Array.from({ length: machines }, (_, n) => ({ z: n === 0 ? FIRST : (n % 2 ? -1 : 1) * Math.ceil(n / 2) * step, rank: Math.ceil(n / 2) }));
  const ranks = copies.at(-1).rank;
  // Where the units come in, and the cross belt each copy takes from there: the nearest one for the nearest copies.
  const middle = before && feed === 'middle' ? (Math.min(...copies.map(({ z }) => z)) + Math.max(...copies.map(({ z }) => z))) / 2 : FIRST;
  const inRank = (z) => Math.max(1, copies.filter((copy) => Math.sign(copy.z - middle) === Math.sign(z - middle) && Math.abs(copy.z - middle) <= Math.abs(z - middle)).length);
  const inRanks = Math.max(...copies.map(({ z }) => inRank(z)));
  const room = (lane) => Math.max(lane.width, lane.pitch) + MARGIN;
  const left = Math.min(input.edge[0], cx - sx / 2);
  const right = Math.max(output.edge[0], cx + sx / 2) + gate;
  // The cross belt of each rank, the nearest one for the nearest copies.
  const inAt = (rank) => left - room(before) * (rank - 0.5);
  const outAt = (rank) => right + room(after) * (rank - 0.5);

  // The line's belts beside the group stay as they are: its ports are as far inside its edges as the station's own.
  const reach = { in: input.at[0] - input.edge[0], out: output.edge[0] - output.at[0] };
  const minX = before ? inAt(inRanks) - Math.max(room(before) / 2, reach.in) : cx - sx / 2;
  const maxX = after ? outAt(ranks) + Math.max(room(after) / 2, reach.out) : gate ? right : cx + sx / 2;
  const at = { in: minX + reach.in, out: maxX - reach.out };

  const lanes = copies.map(({ z, rank }) => {
    const own = Math.max(rank, 1);
    const lane = { in: null, out: null };
    if (before) {
      const cross = inAt(inRank(z));
      const points = tidy([[at.in, middle], [inAt(inRanks), middle], [cross, middle], [cross, z], [input.at[0], z]]);
      // Only what fits behind the copy's own port may wait for it: the cross belts stay free.
      lane.in = { points, length: lengthOf(points), places: Math.max(1, Math.floor((input.at[0] - cross) / before.pitch + 1e-9)) };
    }
    if (after) {
      const points = tidy([[output.at[0], z], [outAt(own), z], ...(z ? [[outAt(own), 0]] : []), [outAt(ranks), 0], [at.out, 0]]);
      const length = lengthOf(points);
      const merge = Math.min(length, at.out - outAt(own) + after.pitch);
      lane.out = { points, length, merge, places: Math.max(1, Math.floor((length - merge) / after.pitch + 1e-9)) };
    }
    return lane;
  });

  const zs = copies.map(({ z }) => z);
  const [minZ, maxZ] = [Math.min(...zs) + cz - sz / 2, Math.max(...zs) + cz + sz / 2];
  return {
    footprint: { center: [(minX + maxX) / 2, (minZ + maxZ) / 2], size: [maxX - minX, maxZ - minZ] },
    input: before ? { at: [at.in, input.at[1], middle], edge: [minX, input.edge[1], middle] } : input,
    output: after ? { at: [at.out, output.at[1], 0], edge: [maxX, output.edge[1], 0] } : output,
    turn: { in: before ? inAt(inRanks) : null, out: after ? outAt(ranks) : null },
    copies: copies.map(({ z }) => ({ z })),
    lanes,
  };
}

/**
 * The reject gate behind a station (RejectGate.js), from what carries the units there: { start, length, depth,
 * width, room }: where it begins behind the belt's end, the bin's own size, the belt's width, and the
 * metres of straight belt it needs.
 */
export function gateSize({ pitch, width }) {
  const length = Math.max(0.3, pitch);
  return { start: 0.1, length, depth: Math.max(0.3, width), width, room: Number((length + 0.2).toFixed(3)) };
}

/** A station at the line's end with its gate behind it: the floor it takes is that much longer. */
export const withGate = (place, size) => {
  const [cx, cz] = place.footprint.center;
  const [sx, sz] = place.footprint.size;
  const end = Math.max(cx + sx / 2, place.output.edge[0] + size.room);
  const start = cx - sx / 2;
  return { ...place, footprint: { center: [(start + end) / 2, cz], size: [end - start, sz] } };
};

/** How many of a lane's places are used: enough to have the next unit there in time, no more. */
export const placesNeeded = ({ length, places }, { speed, cycle, packs = 1 }) => Math.min(places, packs * Math.max(1, Math.ceil(length / speed / Math.max(cycle, 0.1) - 1e-9)));
