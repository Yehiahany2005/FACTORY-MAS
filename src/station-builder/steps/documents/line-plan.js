// The whole line on the floor, seen from above, before anything is built: worked out from the
// documents by the same layout code the 3D line runs (layoutLine), so the sketch is where the
// stations will really stand. Plain numbers in metres (x right, z towards the operator side).
//
//   linePlan(line, stationSpecs) → { waiting: [codes] }        a station has no footprint or ports yet
//     or { stations, belts, input, output, bounds, size, floor, fits, problems }
import { layoutLine, toLine } from '../../../station/kit/LineLayout.js';
import { bufferAfter, fitsOn, layoutOptions, layoutStations } from '../../../spec/lineLayout.js';

const STEP = 0.1; // metres between two points of a drawn belt
const round = (v) => Math.round(v * 100) / 100;

/** A box of the station's own frame as four corners on the line's floor. */
const corners = (place, [cx, cz], [w, d]) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, z]) => toLine(place.position, place.heading, [cx + (x * w) / 2, cz + (z * d) / 2]));

function pointsOf(path) {
  const count = Math.max(1, Math.ceil(path.length / STEP));
  return Array.from({ length: count + 1 }, (_, i) => { const { x, z } = path.pointAt((path.length * i) / count); return [x, z]; });
}

export function linePlan(line, stationSpecs) {
  const waiting = line.stations.filter(({ id }) => { const layout = stationSpecs[id]?.layout; return !layout?.footprint || !layout.ports?.input?.edge || !layout.ports?.output?.edge; }).map(({ code }) => code);
  if (waiting.length || !line.stations.length) return { waiting };
  const placed = layoutStations(line, stationSpecs);
  const layout = layoutLine(placed, layoutOptions(line));
  if (!layout.stations.length) return { waiting: [], problems: layout.problems };
  const overlapping = new Set(layout.problems.flatMap((text) => (/overlap/.test(text) ? text.match(/\d+/g).map((n) => Number(n) - 1) : [])));
  const { minX, maxX, minZ, maxZ } = layout.bounds;
  const size = [round(maxX - minX), round(maxZ - minZ)];
  const [first, last] = [0, placed.length - 1];
  const on = (i, point) => toLine(layout.stations[i].position, layout.stations[i].heading, [point[0], point[2]]);
  return {
    waiting: [],
    stations: line.stations.map(({ id, code, name }, i) => {
      const place = layout.stations[i];
      const equipment = (stationSpecs[id].equipment ?? []).filter((item) => item.kind !== 'floor' && Array.isArray(item.position) && Array.isArray(item.size));
      return {
        id, code, name, overlaps: overlapping.has(i),
        corners: corners(place, placed[i].footprint.center, placed[i].footprint.size),
        center: toLine(place.position, place.heading, placed[i].footprint.center),
        equipment: equipment.map((item) => ({ name: item.name ?? item.id, corners: corners(place, [item.position[0], item.position[2]], [item.size[0], item.size[2]]) })),
      };
    }),
    belts: layout.joins.map((join, i) => {
      const fits = fitsOn(join.travel.length, line.belt.pitch);
      return { from: line.stations[i].code, to: line.stations[i + 1].code, points: pointsOf(join.belt), length: round(join.travel.length), places: Math.min(fits, bufferAfter(line, line.stations[i].id)?.capacity ?? fits) };
    }),
    input: on(first, placed[first].input.edge),
    output: on(last, placed[last].output.edge),
    bounds: layout.bounds,
    size,
    floor: line.layout.floor ?? null,
    fits: !line.layout.floor || (size[0] <= line.layout.floor[0] && size[1] <= line.layout.floor[1]),
    problems: layout.problems,
  };
}
