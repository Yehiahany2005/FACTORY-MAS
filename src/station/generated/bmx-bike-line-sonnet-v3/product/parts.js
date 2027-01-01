import * as THREE from 'three';
import { addMesh, box, cylinder, cylinderBetween, group, roundedBox } from '../../../kit/Geometry.js';

/** Shapes of the BMX bike's parts. Each `create…` makes one loose part, named by its id, at its own origin. */

export const COLORS = Object.freeze({ silver: 0xb8bcc2, cut: 0xf2f4f6, red: 0xd4141c, blue: 0x1f4fd1, black: 0x1b1c1e, tray: 0x8a8f94, foam: 0x2a2d30, green: 0x22d65a, steel: 0x9aa0a6 });

// Materials shared by every bike (never disposed with a bike).
let cache = null;
export function mats() {
  cache ??= {
    silver: new THREE.MeshStandardMaterial({ color: COLORS.silver, metalness: 0.8, roughness: 0.35 }),
    cut: new THREE.MeshStandardMaterial({ color: COLORS.cut, metalness: 0.6, roughness: 0.25 }),
    red: new THREE.MeshStandardMaterial({ color: COLORS.red, metalness: 0.3, roughness: 0.15 }),
    blue: new THREE.MeshStandardMaterial({ color: COLORS.blue, metalness: 0.3, roughness: 0.15 }),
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

/** Frame centre lines in the bike frame (origin: bottom bracket, x forward, y up), z across. */
export const FRAME_LINES = Object.freeze({
  seatTop: [-0.2, 0.37], seatStay: [-0.168, 0.3], topSeat: [-0.167, 0.31], topHead: [0.385, 0.31],
  headBottom: [0.372, 0.235], headTop: [0.405, 0.41], downTop: [0.375, 0.262], crown: [0.385, 0.235],
  rearDropout: [-0.5, -0.016], frontDropout: [0.5, -0.016],
});
export const TUBE_RADIUS = 0.016;

/** The ten tubes of the frame and fork: centre line in the bike frame, how much each end is cut back for the joint. */
const FRAME_TUBES = [
  { id: 'TopTube', a: 'topSeat', b: 'topHead', z: 0, cut: [0.016, 0.027] },
  { id: 'DownTube', a: null, b: 'downTop', z: 0, cut: [0.03, 0.034] },
  { id: 'SeatTube', a: null, b: 'seatTop', z: 0, cut: [0.025, 0] },
  { id: 'HeadTube', a: 'headBottom', b: 'headTop', z: 0, cut: [0.032, 0] },
  { id: 'ChainStayL', a: 'rearDropout', b: null, z: 0.05, cut: [0.03, 0.026] },
  { id: 'ChainStayR', a: 'rearDropout', b: null, z: -0.05, cut: [0.03, 0.026] },
  { id: 'SeatStayL', a: 'rearDropout', b: 'seatStay', z: 0.05, cut: [0.03, 0.01] },
  { id: 'SeatStayR', a: 'rearDropout', b: 'seatStay', z: -0.05, cut: [0.03, 0.01] },
  { id: 'ForkLegL', a: 'crown', b: 'frontDropout', z: 0.045, cut: [0.018, 0] },
  { id: 'ForkLegR', a: 'crown', b: 'frontDropout', z: -0.045, cut: [0.018, 0] },
].map(({ id, a, b, z, cut }) => {
  const from = new THREE.Vector2(...(a ? FRAME_LINES[a] : [0, 0]));
  const to = new THREE.Vector2(...(b ? FRAME_LINES[b] : [0, 0]));
  const along = to.clone().sub(from).normalize();
  from.addScaledVector(along, cut[0]);
  to.addScaledVector(along, -cut[1]);
  const middle = from.clone().add(to).multiplyScalar(0.5);
  // The same tube, described so that it points forward: a gripper never has to turn more than a quarter.
  let angle = Math.atan2(along.y, along.x);
  if (angle > Math.PI / 2) angle -= Math.PI;
  if (angle < -Math.PI / 2) angle += Math.PI;
  return { id, length: Number(from.distanceTo(to).toFixed(3)), inFrame: Object.freeze({ at: Object.freeze([middle.x, middle.y, z]), angle }) };
});

// Seven rows in the tray, two tubes in three of them.
const ROW = 0.052;
const IN_TRAY = {
  TopTube: [-0.115, -3], HeadTube: [0.27, -3], ChainStayL: [-0.15, -2], ForkLegL: [0.24, -2], ChainStayR: [-0.15, -1], ForkLegR: [0.24, -1],
  SeatStayL: [-0.1, 0], SeatStayR: [-0.1, 1], SeatTube: [-0.1, 2], DownTube: [-0.1, 3],
};
/** The ten cut tubes: length, where each lies in the tray (`at`), and where it belongs in the frame (`inFrame`). */
export const CUT_TUBES = Object.freeze(FRAME_TUBES.map((tube) => Object.freeze({ ...tube, at: Object.freeze([IN_TRAY[tube.id][0], 0.012 + TUBE_RADIUS, Number((IN_TRAY[tube.id][1] * ROW).toFixed(3))]) })));

/** The two small turned parts that join them: they come from a bin at the welding station. */
export const SMALL_PARTS = Object.freeze([
  { id: 'BracketShell', radius: 0.024, length: 0.1, at: [0, 0, 0] },
  { id: 'ForkCrown', radius: 0.016, length: 0.1, at: [FRAME_LINES.crown[0], FRAME_LINES.crown[1], 0] },
]);

export function createCutTube(id) {
  const spec = CUT_TUBES.find((t) => t.id === id);
  if (!spec) throw new Error(`Unknown cut tube ${id}`);
  return tube(null, spec.length, TUBE_RADIUS, id);
}

/** A loose bracket shell or fork crown: a short round bar along its own z. */
export function createSmallPart(id, name = id) {
  const spec = SMALL_PARTS.find((part) => part.id === id);
  if (!spec) throw new Error(`Unknown small part ${id}`);
  const part = group(null, name);
  cylinder(part, spec.radius, spec.length, [0, 0, 0], mats().silver, `${name} bar`, { axis: 'z', segments: 14 });
  return part;
}

export function createLongTube(name, length) {
  const t = tube(null, length, TUBE_RADIUS, name);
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

/** Where the weld beads sit: the frame's joints, each with its beads' places in the bike frame. */
export const JOINTS = Object.freeze([
  { name: 'bottom bracket', at: [[0, 0.024, 0], [-0.012, 0.022, 0], [0.018, 0.016, 0]] },
  { name: 'rear stays', at: [[-0.488, -0.01, 0.05], [-0.488, -0.01, -0.05], [-0.024, 0, 0.05], [-0.024, 0, -0.05]] },
  { name: 'seat cluster', at: [[-0.167, 0.31, 0], [-0.168, 0.3, 0.05], [-0.168, 0.3, -0.05]] },
  { name: 'top tube to head tube', at: [[0.383, 0.31, 0]] },
  { name: 'down tube to head tube', at: [[0.374, 0.262, 0]] },
  { name: 'fork to head tube', at: [[0.378, 0.235, 0], [0.39, 0.23, 0.045], [0.39, 0.23, -0.045]] },
]);

export function createBead(material, at, name) {
  const bead = addMesh(null, new THREE.SphereGeometry(0.021, 8, 6), material, name, at);
  return bead;
}

/** The welded frame and fork as tubes, in bike frame, into `parent`. */
export function buildFrame(parent, material) {
  const f = FRAME_LINES;
  const v = (xy, z = 0) => [xy[0], xy[1], z];
  const r = TUBE_RADIUS;
  const leg = [f.crown[0] + 0.006, f.crown[1] - 0.013];
  const tubes = [
    ['Seat tube', [0, 0, 0], v(f.seatTop)],
    ['Top tube', v(f.topSeat), [f.topHead[0] - 0.02, f.topHead[1], 0]],
    ['Head tube', v(f.headBottom), v(f.headTop)],
    ['Down tube', v(f.downTop), [0, 0, 0]],
    ['Chain stay L', [-0.02, 0, 0.05], v(f.rearDropout, 0.05)],
    ['Chain stay R', [-0.02, 0, -0.05], v(f.rearDropout, -0.05)],
    ['Seat stay L', v(f.seatStay, 0.05), v(f.rearDropout, 0.05)],
    ['Seat stay R', v(f.seatStay, -0.05), v(f.rearDropout, -0.05)],
    ['Fork leg L', v(leg, 0.045), v(f.frontDropout, 0.045)],
    ['Fork leg R', v(leg, -0.045), v(f.frontDropout, -0.045)],
    ['Fork crown', v(f.crown, 0.05), v(f.crown, -0.05)],
    ['Seat bridge', v(f.seatStay, 0.05), v(f.seatStay, -0.05)],
  ];
  tubes.forEach(([name, a, b]) => cylinderBetween(parent, a, b, r, material, name, 8));
  cylinder(parent, 0.024, 0.1, [0, 0, 0], material, 'Bottom bracket shell', { axis: 'z', segments: 10 });
  JOINTS.forEach((joint) => joint.at.forEach((at, i) => parent.add(createBead(material, at, `Weld ${joint.name} ${i + 1}`))));
}

/** A loose painted frame in `colour` ('red' or 'blue'); origin the bottom bracket. */
export function createPaintedFrame(colour = 'red') {
  const g = group(null, 'PaintedFrame');
  buildFrame(g, colour === 'blue' ? mats().blue : mats().red);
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
  cylinder(wheel, 0.018, 0.064, [0, 0, 0], m.silver, 'Hub', { axis: 'z', segments: 10 });
  // The axle sticks out through the frame's ends, with a nut on each side.
  cylinder(wheel, 0.006, 0.17, [0, 0, 0], m.silver, 'Axle', { axis: 'z', segments: 8 });
  [-1, 1].forEach((side) => cylinder(wheel, 0.012, 0.012, [0, 0, side * 0.075], m.silver, 'Axle nut', { axis: 'z', segments: 6 }));
  cylinder(wheel, 0.005, 0.03, [0, 0.19, 0], m.silver, 'Valve stem', { segments: 6 });
  return wheel;
}

/** A pedal with its crank and the stub that goes into the bottom bracket. Origin: the pedal body's middle. */
export function createPedal(id) {
  const m = mats();
  const left = id === 'LeftPedal';
  const dx = left ? -0.1 : 0.1; // where the bottom bracket is: the cranks stand level, one forward, one back
  const s = left ? -1 : 1; // towards the bike's middle
  const pedal = group(null, id);
  box(pedal, [0.1, 0.03, 0.09], [0, 0, 0], m.black, 'Pedal body');
  cylinder(pedal, 0.007, 0.04, [0, 0, s * 0.06], m.black, 'Pedal axle', { axis: 'z', segments: 6 });
  cylinderBetween(pedal, [0, 0, s * 0.075], [dx, 0, s * 0.075], 0.009, m.black, 'Crank arm', 6);
  cylinder(pedal, 0.012, 0.045, [dx, 0, s * 0.0975], m.silver, 'Crank stub', { axis: 'z', segments: 8 });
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

/** A caliper brake with the arm that holds it to the frame: on the seat stays, or on the fork crown. */
export function createBrake(id) {
  const m = mats();
  const brake = group(null, id);
  box(brake, [0.07, 0.05, 0.036], [0, 0, 0], m.black, 'Brake caliper');
  cylinder(brake, 0.004, 0.03, [0, 0.035, 0], m.black, 'Brake cable end', { segments: 6 });
  if (id === 'RearBrake') cylinder(brake, 0.009, 0.1, [0.034, -0.036, 0], m.black, 'Brake arm', { axis: 'z', segments: 8 });
  else cylinderBetween(brake, [-0.03, -0.01, 0], [-0.073, -0.036, 0], 0.009, m.black, 'Brake arm', 8);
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

export function createPassTag() {
  const tag = group(null, 'PassTag');
  box(tag, [0.09, 0.11, 0.012], [0, 0, 0], mats().green, 'Green tag');
  return tag;
}
