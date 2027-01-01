/*
 * What a built 3D line shows, as plain numbers measured from its objects: its stations, where they stand
 * and which belts join them. For layout-diff.mjs, and for the locked-down check of an edit
 * (agent/editor/check-line.mjs), which may load nothing else of the documents.
 *
 *   sceneOf(line)   line: the ProductionLine (src/sim/headless.js openLine, or a line runtime's `line`)
 */
import * as THREE from 'three';

const round = (value, digits = 3) => Number(value.toFixed(digits));

/** `place`: where the line's belts join it, which at a station standing several times is where its lanes meet. */
function sceneOfStation(station, spec, place = spec.ports) {
  station.root.updateWorldMatrix(true, false);
  const at = new THREE.Vector3();
  station.root.getWorldPosition(at);
  const facing = new THREE.Vector3(1, 0, 0).transformDirection(station.root.matrixWorld);
  const world = (point) => { const v = new THREE.Vector3(...point).applyMatrix4(station.root.matrixWorld); return [round(v.x), round(v.z)]; };
  return { code: spec.id, takes: spec.takes, gives: spec.gives, position: [round(at.x), round(at.z)], height: round(at.y + spec.ports.input.at[1]), heading: round((Math.atan2(-facing.z, facing.x) * 180) / Math.PI, 1), input: world(place.input.at), output: world(place.output.at), ...extras(station) };
}

/** Only where there are any: the copies, by how far each stands to the side, and how many reject gates. */
function extras(station) {
  const all = (station.copies ?? []).map((copy) => copy.station);
  const gates = (all.length ? all : [station]).filter((one) => one.gate).length;
  return { ...(all.length ? { copies: all.map(({ root }) => round(root.position.z)) } : {}), ...(gates ? { gates } : {}) };
}

export function sceneOf(line) {
  const { places } = line;
  const stations = line.stations.map((station, i) => sceneOfStation(station, line.specs[i], places?.[i]));
  const near = (point, key) => stations.find((station) => Math.hypot(station[key][0] - point.x, station[key][1] - point.z) <= 0.05)?.code ?? null;
  return {
    stations,
    runSize: line.runSize,
    // Which stations a belt joins is read from where it lies, not from the list it came from.
    belts: line.belts.map((belt) => ({ from: near(belt.path.pointAt(0), 'output'), to: near(belt.path.pointAt(belt.length), 'input'), length: round(belt.length), capacity: belt.capacity, ...(belt.kind === 'belt' ? {} : { kind: belt.kind }) })),
  };
}
