/*
 * A line's documents as layoutLine() (src/station/kit/LineLayout.js) takes them. The one place they
 * are read for the layout: the checks (validateLineSpec.js), the line's files, the matching report
 * and the sketch on the Documents step all use it, so all of them see the same line. Plain code.
 */
import { gateSize, groupLayout, laneKind, withGate } from '../station/kit/GroupLayout.js';
import { joinAfter } from './lineJoins.js';

/** A footprint of any shape (station-spec.schema.json) as the box layoutLine() places. */
export function footprintBox(footprint) {
  if (footprint?.shape === 'rectangle') return { center: footprint.center, size: footprint.size };
  if (footprint?.shape === 'circle') return { center: footprint.center, size: [2 * footprint.radius, 2 * footprint.radius] };
  if (footprint?.shape === 'polygon') {
    const xs = footprint.points.map((point) => point[0]);
    const zs = footprint.points.map((point) => point[1]);
    const [minX, maxX, minZ, maxZ] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
    return { center: [(minX + maxX) / 2, (minZ + maxZ) / 2], size: [maxX - minX, maxZ - minZ] };
  }
  return null;
}

/** The line's stations as layoutLine() takes them: { footprint, input, output } in station frames. */
export function layoutStations(line, stations) {
  return line.stations.map((entry, index) => groupAt(line, stations, index)?.layout ?? gated(line, index, alone(stations[entry.id])));
}

/** The last station's gate needs floor of its own; the others have theirs along the belt (layoutOptions). */
const gated = (line, index, place) => (index === line.stations.length - 1 && place.footprint && place.output && gateAt(line, index) ? withGate(place, gateAt(line, index)) : place);

/**
 * The reject gate behind a station (`gate` in the line spec), as gateSize() gives it, or null. What carries the
 * units there says how big they are; at the end of the line, what brought them.
 */
export function gateAt(line, index) {
  if (!line.stations[index].gate) return null;
  for (let at = Math.min(index, line.stations.length - 2); at >= 0; at -= 1) {
    const join = joinAfter(line, line.stations[at].id);
    if (join?.kind === 'carried') return gateSize({ pitch: join.width ?? line.belt.pitch, width: join.width ?? line.belt.width });
    if (join?.kind !== 'direct') return gateSize({ pitch: (join?.kind ? join.pitch : null) ?? line.belt.pitch, width: join?.width ?? line.belt.width });
  }
  return gateSize(line.belt);
}

const alone = (spec) => ({ footprint: footprintBox(spec.layout?.footprint), input: spec.layout?.ports?.input, output: spec.layout?.ports?.output });

/**
 * A station the line has several times side by side (`machines`): { machines, before, after, layout }, with
 * what its lanes are like and where the copies stand (kit/GroupLayout.js); null for a station that stands once.
 */
export function groupAt(line, stations, index) {
  const { id, machines = 1, feed } = line.stations[index];
  const station = machines > 1 && stations[id] ? alone(stations[id]) : null;
  if (!station?.footprint || !station.input || !station.output) return null;
  const before = index > 0 ? laneKind(joinAfter(line, line.stations[index - 1].id), line.belt) : null;
  const after = index < line.stations.length - 1 ? laneKind(joinAfter(line, id), line.belt) : null;
  return { machines, before, after, layout: groupLayout(station, { machines, aisle: line.layout.aisle, before, after, gate: gateAt(line, index)?.room ?? 0, feed }) };
}

/** The layout options of a line spec, as layoutLine() takes them. */
export function layoutOptions(line) {
  const { template, gap, radius, aisle, turnAfter } = line.layout;
  // A belt with a length of its own (line.buffers): one entry per belt, null for the usual gap.
  const gaps = line.stations.slice(0, -1).map((station, index) => ownGap(line, index));
  return { template, gap, radius, aisle, ...(turnAfter === undefined ? {} : { turnAfter }), ...(gaps.some((own) => own !== null) ? { gaps } : {}) };
}

/** The gap of its own a belt has: what the line spec says, or more where a reject gate needs the straight belt. */
function ownGap(line, index) {
  const { id, machines = 1 } = line.stations[index];
  const own = bufferAfter(line, id)?.gap ?? null;
  const { template, turnAfter = Math.ceil(line.stations.length / 2) - 1, gap } = line.layout;
  // A group has its gates inside. A belt that turns is straight for half its gap first.
  const room = machines > 1 ? 0 : (gateAt(line, index)?.room ?? 0) * (template !== 'straight' && index === turnAfter ? 2 : 1);
  return room > (own ?? gap) ? room : own;
}

/** The metres between two stations that their belt is laid out with. */
export const gapAfter = (line, index) => ownGap(line, index) ?? line.layout.gap;

/** What the line spec says about the belt that leaves this station, or null. */
export const bufferAfter = (line, id) => (line.buffers ?? []).find((buffer) => buffer.after === id) ?? null;

/** How many products fit on a belt of this length (ProductionLine counts the same way). */
export const fitsOn = (length, pitch) => Math.max(1, Math.floor(length / pitch + 1e-9));
