/*
 * What stands between two stations of a line, for everything that asks: the 3D line (kit/Line.js),
 * the checks, the line's files, the simulation's inputs and the matching report. Plain code.
 *
 *   belt     the line's belt (every join of a line that says nothing)
 *   rollers  a conveyor with its own height, width, speed and pitch, for a big or low product
 *   overhead a rail overhead with hooks: the product hangs, one hook each, and never stands on anything
 *   direct   nothing: the product stays where the first station left it until the next one takes it
 *   carried  a shuttle of the line takes one product at a time across, to the next one's height
 *
 *   joinAfter(line, id)              the line spec's own entry for the join that leaves a station, or null
 *   joinNumbers(join, belt, length)  → { kind, speed, pitch, most, travelSeconds, spacingSeconds }
 *   joinAt(line, index, length)      the same for the join after station `index` of a line spec, with
 *                                    `places`: the products it may hold (its buffer's, when it says fewer)
 *
 * The simulation has one block for all of them (twinsim's Belt): `most` places, `travelSeconds` from
 * one station to the next, and one more unit every `spacingSeconds`. A shuttle waits where it last
 * set a product down, so it fetches the next one first: its travel is the way twice.
 */
export const JOIN_KINDS = Object.freeze(['belt', 'rollers', 'overhead', 'direct', 'carried']);

export const joinAfter = (line, id) => (line.joins ?? []).find((join) => join.after === id) ?? null;

export function joinNumbers(join, belt, length) {
  const kind = join?.kind ?? 'belt';
  if (kind === 'direct') return { kind, speed: belt.speed, pitch: length, most: 1, travelSeconds: 0, spacingSeconds: 0 };
  const speed = (kind === 'belt' ? null : join.speed) ?? belt.speed;
  if (kind === 'carried') return { kind, speed, pitch: length, most: 1, travelSeconds: (2 * length) / speed, spacingSeconds: 0 };
  const pitch = (kind === 'belt' ? null : join.pitch) ?? belt.pitch;
  return { kind, speed, pitch, most: Math.max(1, Math.floor(length / pitch + 1e-9)), travelSeconds: length / speed, spacingSeconds: pitch / speed };
}

export function joinAt(line, index, length) {
  const { id } = line.stations[index];
  const numbers = joinNumbers(joinAfter(line, id), line.belt, length);
  const own = (line.buffers ?? []).find((buffer) => buffer.after === id)?.capacity;
  return { ...numbers, places: Math.min(numbers.most, own ?? numbers.most) };
}
