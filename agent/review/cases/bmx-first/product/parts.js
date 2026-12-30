import * as THREE from 'three';
import { addMesh, box, cylinder, cylinderBetween, group, roundedBox } from '../../../kit/Geometry.js';

/** Shapes of the BMX bike's parts. Each `create…` makes one loose part, named by its id, at its own origin. */

export const COLORS = Object.freeze({ silver: 0xb8bcc2, cut: 0xf2f4f6, red: 0xd4141c, black: 0x1b1c1e, tray: 0x8a8f94, foam: 0x2a2d30, green: 0x22d65a, steel: 0x9aa0a6 });

// Materials shared by every bike (never disposed with a bike).
let cache = null;
export function mats() {
  cache ??= {
    silver: new THREE.MeshStandardMaterial({ color: COLORS.silver, metalness: 0.8, roughness: 0.35 }),
    cut: new THREE.MeshStandardMaterial({ color: COLORS.cut, metalness: 0.6, roughness: 0.25 }),
    red: new THREE.MeshStandardMaterial({ color: COLORS.red, metalness: 0.3, roughness: 0.15 }),
    black: new THREE.MeshStandardMaterial({ color: COLORS.black, metalness: 0.1, roughness: 0.7 }),
    grip: new THREE.MeshStandardMaterial({ color: COLORS.red, metalness: 0, roughness: 0.6 }),
    tray: new THREE.MeshStandardMaterial({ color: COLORS.tray, metalness: 0.2, roughness: 0.6 }),
    foam: new THREE.MeshStandardMaterial({ color: COLORS.foam, metalness: 0, roughness: 0.95 }),
    green: new THREE.MeshStandardMaterial({ color: COLORS.green, emissive: COLORS.green, emissiveIntensity: 0.6, metalness: 0, roughness: 0.5 }),
  };
  return cache;
}

/** Straight tube along X whose two ends are cut at 30 degrees (slants lean the same way seen from above). */
function tube(parent, length, radius, name) {
  const geometry = new THREE.CylinderGeometry(radius, radius, length, 12, 1, false);
  geometry.rotateZ(Math.PI / 2);
  const p = geometry.attributes.position;
  const slant = Math.tan(Math.PI / 6);
  for (let i = 0; i < p.count; i += 1) {
    if (Math.abs(Math.abs(p.getX(i)) - length / 2) < 1e-6) p.setX(i, p.getX(i) + p.getZ(i) * slant);
  }
  p.needsUpdate = true;
  const m = mats();
  return addMesh(parent, geometry, [m.silver, m.cut, m.cut], name);
}

export const CUT_TUBES = Object.freeze([
  { id: 'TopTube', length: 0.34, at: [-0.2, 0.026, -0.12] },
  { id: 'DownTube', length: 0.34, at: [-0.2, 0.026, -0.06] },
  { id: 'SeatTube', length: 0.28, at: [-0.2, 0.026, 0] },
  { id: 'HeadTube', length: 0.14, at: [-0.2, 0.026, 0.06] },
  { id: 'ChainStayL', length: 0.32, at: [-0.2, 0.026, 0.12] },
  { id: 'ChainStayR', length: 0.32, at: [0.2, 0.026, -0.12] },
  { id: 'SeatStayL', length: 0.3, at: [0.2, 0.026, -0.06] },
  { id: 'SeatStayR', length: 0.3, at: [0.2, 0.026, 0] },
  { id: 'ForkLegL', length: 0.34, at: [0.2, 0.026, 0.06] },
  { id: 'ForkLegR', length: 0.34, at: [0.2, 0.026, 0.12] },
]);

/** Station 2's six tubes: size and end pose (in the weld-jig frame, swing in degrees about Z). */
export const WELD_TUBES = Object.freeze([
  { id: 'SeatTube', length: 0.44, at: [-0.06, 0.41, 0], swing: 106 },
  { id: 'RearStay', length: 0.38, at: [-0.19, 0.2, 0], swing: 0 },
  { id: 'DownTube', length: 0.49, at: [0.195, 0.35, 0], swing: 38 },
  { id: 'TopTube', length: 0.54, at: [0.15, 0.62, 0], swing: 0 },
  { id: 'HeadTube', length: 0.14, at: [0.42, 0.57, 0], swing: 75 },
  { id: 'ForkTube', length: 0.39, at: [0.425, 0.31, 0], swing: -80 },
]);

export function createCutTube(id) {
  const spec = CUT_TUBES.find((t) => t.id === id);
  if (!spec) throw new Error(`Unknown cut tube ${id}`);
  return tube(null, spec.length, 0.014, id);
}

export function createWeldTube(id) {
  const spec = WELD_TUBES.find((t) => t.id === id);
  if (!spec) throw new Error(`Unknown weld tube ${id}`);
  return tube(null, spec.length, 0.0175, id);
}

export function createLongTube(name, length) {
  const t = tube(null, length, 0.014, name);
  t.geometry.userData.shared = false;
  return t;
}

export function createTubeTray(name = 'TubeTray') {
  const m = mats();
  const tray = group(null, name);
  roundedBox(tray, [0.8, 0.012, 0.4], [0, 0.006, 0], m.tray, 'Tray floor', 0.004, 1);
  roundedBox(tray, [0.8, 0.1, 0.01], [0, 0.05, 0.195], m.tray, 'Tray wall front', 0.004, 1);
  roundedBox(tray, [0.8, 0.1, 0.01], [0, 0.05, -0.195], m.tray, 'Tray wall back', 0.004, 1);
  roundedBox(tray, [0.01, 0.1, 0.38], [0.395, 0.05, 0], m.tray, 'Tray wall right', 0.004, 1);
  roundedBox(tray, [0.01, 0.1, 0.38], [-0.395, 0.05, 0], m.tray, 'Tray wall left', 0.004, 1);
  return tray;
}

export function createTubeFoam() {
  return box(null, [0.76, 0.02, 0.36], [0, 0, 0], mats().foam, 'TubeFoam');
}

/** Frame centre lines in the bike frame (origin: bottom bracket, x forward, y up), z across. */
export const FRAME_LINES = Object.freeze({
  seatTop: [-0.2, 0.37], seatStay: [-0.168, 0.3], topSeat: [-0.167, 0.31], topHead: [0.38, 0.31],
  headBottom: [0.36, 0.17], headTop: [0.4, 0.41], downTop: [0.37, 0.21], crown: [0.39, 0.17],
  rearDropout: [-0.5, -0.016], frontDropout: [0.5, -0.016],
});

/** The welded frame and fork as tubes, in bike frame, into `parent`. */
export function buildFrame(parent, material) {
  const f = FRAME_LINES;
  const v = (xy, z = 0) => [xy[0], xy[1], z];
  const r = 0.016;
  const tubes = [
    ['Seat tube', [0, 0, 0], v(f.seatTop)],
    ['Top tube', v(f.topSeat), v(f.topHead)],
    ['Head tube', v(f.headBottom), v(f.headTop)],
    ['Down tube', v(f.downTop), [0, 0, 0]],
    ['Chain stay L', [0, 0, 0.05], v(f.rearDropout, 0.05)],
    ['Chain stay R', [0, 0, -0.05], v(f.rearDropout, -0.05)],
    ['Seat stay L', v(f.seatStay, 0.05), v(f.rearDropout, 0.05)],
    ['Seat stay R', v(f.seatStay, -0.05), v(f.rearDropout, -0.05)],
    ['Fork leg L', v(f.crown, 0.045), v(f.frontDropout, 0.045)],
    ['Fork leg R', v(f.crown, -0.045), v(f.frontDropout, -0.045)],
    ['Fork crown', v(f.crown, 0.045), v(f.crown, -0.045)],
  ];
  tubes.forEach(([name, a, b]) => cylinderBetween(parent, a, b, r, material, name, 8));
  cylinder(parent, 0.024, 0.1, [0, 0, 0], material, 'Bottom bracket shell', { axis: 'z', segments: 10 });
}

export function createPaintedFrame() {
  const g = group(null, 'PaintedFrame');
  buildFrame(g, mats().red);
  return g;
}

function mergeSpokes(list) {
  const merged = new THREE.BufferGeometry();
  const position = [];
  const normal = [];
  const index = [];
  list.forEach((g) => {
    const base = position.length / 3;
    position.push(...g.attributes.position.array);
    normal.push(...g.attributes.normal.array);
    g.index.array.forEach((i) => index.push(i + base));
  });
  merged.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  merged.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  merged.setIndex(index);
  return merged;
}

export function createWheel(id) {
  const m = mats();
  const wheel = group(null, id);
  addMesh(wheel, new THREE.TorusGeometry(0.225, 0.025, 8, 32), m.black, 'Tire');
  addMesh(wheel, new THREE.TorusGeometry(0.185, 0.014, 6, 32), m.black, 'Rim');
  const spokes = [];
  for (let i = 0; i < 16; i += 1) {
    const g = new THREE.CylinderGeometry(0.003, 0.003, 0.17, 4, 1);
    g.translate(0, 0.105, 0);
    g.rotateZ((i / 16) * Math.PI * 2);
    spokes.push(g);
  }
  const merged = mergeSpokes(spokes);
  spokes.forEach((g) => g.dispose());
  addMesh(wheel, merged, m.silver, 'Spokes');
  cylinder(wheel, 0.02, 0.1, [0, 0, 0], m.silver, 'Hub', { axis: 'z', segments: 10 });
  cylinder(wheel, 0.005, 0.03, [0, 0.19, 0], m.silver, 'Valve stem', { segments: 6 });
  return wheel;
}

/** `sign` is +1 for the left pedal (crank above... below the bracket height) and -1 for the right. */
export function createPedal(id) {
  const m = mats();
  const left = id === 'LeftPedal';
  const dy = left ? 0.1 : -0.1; // where the bottom bracket is, below/above the pedal
  const dz = left ? -0.17 : 0.17;
  const pedal = group(null, id);
  box(pedal, [0.1, 0.03, 0.1], [0, 0, 0], m.black, 'Pedal body');
  cylinder(pedal, 0.007, 0.06, [0, 0, dz * 0.35], m.black, 'Pedal axle', { axis: 'z', segments: 6 });
  cylinderBetween(pedal, [0, 0, dz * 0.7], [0, dy, dz * 0.7], 0.009, m.black, 'Crank arm', 6);
  return pedal;
}

export function createChain() {
  const m = mats();
  const chain = group(null, 'Chain');
  cylinder(chain, 0.04, 0.012, [-0.25, -0.016, 0], m.silver, 'Rear sprocket', { axis: 'z', segments: 14 });
  cylinder(chain, 0.075, 0.012, [0.25, 0, 0], m.silver, 'Chainring', { axis: 'z', segments: 16 });
  cylinderBetween(chain, [-0.25, 0.024, 0], [0.25, 0.075, 0], 0.005, m.silver, 'Chain upper run', 4);
  cylinderBetween(chain, [-0.25, -0.056, 0], [0.25, -0.075, 0], 0.005, m.silver, 'Chain lower run', 4);
  return chain;
}

export function createBrake(id) {
  const m = mats();
  const brake = group(null, id);
  box(brake, [0.08, 0.06, 0.04], [0, 0, 0], m.black, 'Brake caliper');
  cylinder(brake, 0.004, 0.04, [0.04, 0.03, 0], m.black, 'Brake cable end', { axis: 'x', segments: 6 });
  return brake;
}

export function createSeat() {
  const m = mats();
  const seat = group(null, 'Seat');
  cylinder(seat, 0.012, 0.11, [0, 0.055, 0], m.black, 'Seat post', { segments: 8 });
  roundedBox(seat, [0.26, 0.05, 0.14], [0, 0.135, 0], m.black, 'Seat pad', 0.02, 2);
  return seat;
}

/** Origin: bottom centre of the stem; the bar is 0.72 wide along local x. */
export function createHandlebar() {
  const m = mats();
  const bar = group(null, 'Handlebar');
  cylinder(bar, 0.014, 0.1, [0, 0.05, 0], m.black, 'Stem', { segments: 8 });
  cylinderBetween(bar, [0, 0.1, 0], [-0.06, 0.24, 0], 0.011, m.black, 'Riser L', 6);
  cylinderBetween(bar, [0, 0.1, 0], [0.06, 0.24, 0], 0.011, m.black, 'Riser R', 6);
  cylinder(bar, 0.011, 0.72, [0, 0.24, 0], m.black, 'Bar', { axis: 'x', segments: 8 });
  cylinder(bar, 0.009, 0.12, [0, 0.15, 0], m.black, 'Cross brace', { axis: 'x', segments: 6 });
  cylinder(bar, 0.017, 0.14, [-0.29, 0.24, 0], m.grip, 'Grip L', { axis: 'x', segments: 8 });
  cylinder(bar, 0.017, 0.14, [0.29, 0.24, 0], m.grip, 'Grip R', { axis: 'x', segments: 8 });
  box(bar, [0.09, 0.012, 0.02], [-0.26, 0.255, 0.012], m.black, 'Brake lever L');
  box(bar, [0.09, 0.012, 0.02], [0.26, 0.255, 0.012], m.black, 'Brake lever R');
  return bar;
}

/** Overhead hook and a piece of rail, in the assembled bike frame, around the top tube at x = -0.15. */
export function createHook() {
  const m = mats();
  const hook = group(null, 'Hook');
  cylinder(hook, 0.006, 0.34, [0, 0.74, 0], m.silver, 'Hook rod', { segments: 6 });
  cylinder(hook, 0.006, 0.07, [0, 0.558, 0], m.silver, 'Hook cradle', { axis: 'z', segments: 6 });
  cylinder(hook, 0.012, 0.3, [0, 0.91, 0], m.silver, 'Hook rail', { axis: 'x', segments: 8 });
  return hook;
}

export function createPassTag() {
  const tag = group(null, 'PassTag');
  box(tag, [0.09, 0.11, 0.012], [0, 0, 0], mats().green, 'Green tag');
  return tag;
}
