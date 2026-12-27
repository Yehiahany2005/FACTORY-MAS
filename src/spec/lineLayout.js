/*
 * A line's documents as layoutLine() (src/station/kit/LineLayout.js) takes them. The one place they
 * are read for the layout: the checks (validateLineSpec.js), the line's files, the matching report
 * and the sketch on the Documents step all use it, so all of them see the same line. Plain code.
 */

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
  return line.stations.map((entry) => {
    const spec = stations[entry.id];
    return { footprint: footprintBox(spec.layout?.footprint), input: spec.layout?.ports?.input, output: spec.layout?.ports?.output };
  });
}

/** The layout options of a line spec, as layoutLine() takes them. */
export function layoutOptions(line) {
  const { template, gap, radius, aisle, turnAfter } = line.layout;
  // A belt with a length of its own (line.buffers): one entry per belt, null for the usual gap.
  const gaps = line.stations.slice(0, -1).map((station) => bufferAfter(line, station.id)?.gap ?? null);
  return { template, gap, radius, aisle, ...(turnAfter === undefined ? {} : { turnAfter }), ...(gaps.some((own) => own !== null) ? { gaps } : {}) };
}

/** What the line spec says about the belt that leaves this station, or null. */
export const bufferAfter = (line, id) => (line.buffers ?? []).find((buffer) => buffer.after === id) ?? null;

/** How many products fit on a belt of this length (ProductionLine counts the same way). */
export const fitsOn = (length, pitch) => Math.max(1, Math.floor(length / pitch + 1e-9));
