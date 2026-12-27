/*
 * The three pictures of one line, compared (step 2.8): what its documents say, what SimPy is told
 * (params.json) and what the 3D scene really built. Plain code; a mismatch is a mistake of the
 * program or of a builder, never a matter of taste.
 *
 *   layoutDiff({ lineSpec, stationSpecs, params, line })  → { rows, mismatches, checked }
 *     line   the built ProductionLine (src/sim/headless.js openLine), or null to leave the 3D out
 *     rows   [{ what, document, simpy, scene, ok }], undefined where that picture doesn't say
 *   sceneOf(line)   → what the scene built, as plain numbers measured from its objects
 *
 * Compared: the stations and their order, the stage each takes and gives, the belts and which
 * stations they join, how many products each belt holds and how long it is, the units in a run,
 * where each station stands and which way it faces, and that each belt starts at one station's
 * output and ends at the next one's input.
 */
import * as THREE from 'three';
import { lineLayout } from '../line-builder/line-files.mjs';
import { bufferAfter, fitsOn } from '../../src/spec/validateLineSpec.js';

/** Metres and degrees within which two numbers of the pictures are the same. */
const NEAR = { m: 0.01, deg: 0.5 };
const round = (value, digits = 3) => Number(value.toFixed(digits));

function sceneOfStation(station, spec) {
  station.root.updateWorldMatrix(true, false);
  const at = new THREE.Vector3();
  station.root.getWorldPosition(at);
  const facing = new THREE.Vector3(1, 0, 0).transformDirection(station.root.matrixWorld);
  const world = (point) => { const v = new THREE.Vector3(...point).applyMatrix4(station.root.matrixWorld); return [round(v.x), round(v.z)]; };
  return { code: spec.id, takes: spec.takes, gives: spec.gives, position: [round(at.x), round(at.z)], heading: round((Math.atan2(-facing.z, facing.x) * 180) / Math.PI, 1), input: world(spec.ports.input.at), output: world(spec.ports.output.at) };
}

export function sceneOf(line) {
  const stations = line.stations.map((station, i) => sceneOfStation(station, line.specs[i]));
  const near = (point, key) => stations.find((station) => Math.hypot(station[key][0] - point.x, station[key][1] - point.z) <= 0.05)?.code ?? null;
  return {
    stations,
    runSize: line.runSize,
    // Which stations a belt joins is read from where it lies, not from the list it came from.
    belts: line.belts.map((belt) => ({ from: near(belt.path.pointAt(0), 'output'), to: near(belt.path.pointAt(belt.length), 'input'), length: round(belt.length), capacity: belt.capacity })),
  };
}

export function layoutDiff({ lineSpec, stationSpecs, params, line = null }) {
  const layout = lineLayout(lineSpec, stationSpecs);
  const code = Object.fromEntries(lineSpec.stations.map((station) => [station.id, station.code]));
  const scene = line ? sceneOf(line) : null;
  const rows = [];
  const row = (what, document, simpy, built, near = 0) => {
    const said = [document, simpy, ...(scene ? [built ?? null] : [])].filter((value) => value !== undefined);
    const same = (a, b) => (near && Array.isArray(a) && Array.isArray(b) ? a.length === b.length && a.every((value, i) => Math.abs(value - b[i]) <= near)
      : near && typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) <= near : JSON.stringify(a) === JSON.stringify(b));
    rows.push({ what, document, simpy, scene: scene ? built : undefined, ok: said.every((value) => same(value, said[0])) });
  };
  row('Stations, in order', lineSpec.stations.map((station) => station.code), params.stations.map((station) => station.code), scene?.stations.map((station) => station.code));
  const joins = lineSpec.stations.slice(1).map((station, i) => `${lineSpec.stations[i].code} → ${station.code}`);
  row('Belts, in order', joins, params.belts.map((belt) => `${code[belt.from]} → ${code[belt.to]}`), scene?.belts.map((belt) => `${belt.from} → ${belt.to}`));
  row('Units in a run', lineSpec.runSize, params.runSize, scene?.runSize);
  lineSpec.stations.forEach((station, i) => {
    const built = scene?.stations[i];
    // SimPy has no floor and no stages of its own: only the document and the 3D say these.
    row(`${station.code}: takes and gives`, [station.takes, station.gives], undefined, built && [built.takes ?? station.takes, built.gives ?? station.gives]);
    const placed = layout.stations[i];
    row(`${station.code}: where it stands (m)`, placed.position.map((value) => round(value)), undefined, built?.position, NEAR.m);
    const turn = (deg) => ((round(deg, 1) % 360) + 360) % 360;
    const [said, faces] = [turn((placed.heading * 180) / Math.PI), built && turn(built.heading)];
    row(`${station.code}: the way it faces (°)`, said, undefined, built && (Math.min(Math.abs(faces - said), 360 - Math.abs(faces - said)) <= NEAR.deg ? said : faces));
  });
  layout.joins.forEach((join, i) => {
    const fits = fitsOn(join.travel.length, lineSpec.belt.pitch);
    const places = Math.min(fits, bufferAfter(lineSpec, lineSpec.stations[i].id)?.capacity ?? fits);
    row(`${joins[i]}: places`, places, params.belts[i]?.capacity, scene?.belts[i]?.capacity);
    row(`${joins[i]}: length (m)`, round(join.travel.length), params.belts[i]?.length, scene?.belts[i]?.length, NEAR.m);
  });
  return { rows, mismatches: rows.filter((item) => !item.ok).length, checked: scene ? 'document, SimPy and 3D' : 'document and SimPy' };
}
