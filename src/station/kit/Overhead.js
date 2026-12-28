import * as THREE from 'three';
import { addMesh, box, cylinder, cylinderBetween, group, roundedBox } from './Geometry.js';

/**
 * An overhead hook conveyor: one I-beam rail that every station and every join of a line shares, and
 * carriers that run on it. A carrier is a trolley with a chain hoist and a J-hook, so the same carrier
 * that carries a product can lower it onto a stand and lift it off again: nothing hangs in the air.
 *
 *   OVERHEAD = { railY, hookY }      the beam's middle, and the height a product's hook point travels at
 *   railPath([[x, z], …], radius)    → { length, points, pointAt(s) → { x, z, heading } }; corners are rounded
 *   createOverheadRail({ materials, paths, posts, name })  → group; `posts`: [{ x, z, side }], a column
 *                                    `side` metres in z from the rail, with an arm over the rail (`heading`: where the rail
 *                                    runs along there, when that isn't +X)
 *   createCarrier({ materials, name }) → { root, set({ x, z, heading, hookY, sway, turn }) }
 *                                    hookY = height of the hook point (the middle of the tube it holds),
 *                                    sway = metres the hook stands off sideways (+z) while it goes under or
 *                                    leaves a tube, turn = the swivel's angle (a product turned on its hook)
 *
 * The hook goes round a tube of up to 34 mm that runs along the carrier's x axis.
 */
export const OVERHEAD = Object.freeze({ railY: 2.3, hookY: 1.8 });
const BEAM = Object.freeze({ height: 0.12, width: 0.1, flange: 0.014, web: 0.016 });
const PIVOT = 0.2; // the hoist's chain outlet, below the beam's middle
const BLOCK = 0.15; // the hook block, above the hook point

export function railPath(corners, radius = 0.35) {
  const points = [new THREE.Vector2(...corners[0])];
  for (let i = 1; i < corners.length - 1; i += 1) {
    const at = new THREE.Vector2(...corners[i]);
    const before = new THREE.Vector2(...corners[i - 1]).sub(at);
    const after = new THREE.Vector2(...corners[i + 1]).sub(at);
    const angle = Math.acos(THREE.MathUtils.clamp(before.dot(after) / (before.length() * after.length()), -1, 1));
    const cut = Math.min(radius / Math.tan(angle / 2), before.length() * 0.49, after.length() * 0.49);
    const from = before.setLength(cut).add(at);
    const to = after.setLength(cut).add(at);
    for (let n = 0; n <= 6; n += 1) {
      const t = n / 6;
      points.push(new THREE.Vector2(
        (1 - t) ** 2 * from.x + 2 * t * (1 - t) * at.x + t * t * to.x,
        (1 - t) ** 2 * from.y + 2 * t * (1 - t) * at.y + t * t * to.y,
      ));
    }
  }
  points.push(new THREE.Vector2(...corners.at(-1)));
  const reach = [0];
  for (let i = 1; i < points.length; i += 1) reach.push(reach[i - 1] + points[i].distanceTo(points[i - 1]));
  return {
    points,
    length: reach.at(-1),
    pointAt(s) {
      const at = Math.min(Math.max(s, 0), reach.at(-1));
      let i = 1;
      while (i < points.length - 1 && reach[i] < at) i += 1;
      const [a, b] = [points[i - 1], points[i]];
      const t = (at - reach[i - 1]) / Math.max(1e-9, reach[i] - reach[i - 1]);
      return { x: a.x + (b.x - a.x) * t, z: a.y + (b.y - a.y) * t, heading: Math.atan2(-(b.y - a.y), b.x - a.x) };
    },
  };
}

/** A kit LinePath as the corners' points of a rail (its curves in short pieces). */
function pointsOf(path) {
  if (path.points) return path.points;
  const count = path.segments.every((segment) => segment.kind === 'line') ? path.segments.length : Math.ceil(path.length / 0.1);
  return Array.from({ length: count + 1 }, (_, n) => { const { x, z } = path.pointAt((n / count) * path.length); return new THREE.Vector2(x, z); });
}

export function createOverheadRail({ materials, paths, posts = [], railY = OVERHEAD.railY, name = 'OverheadRail' }) {
  const root = group(null, name);
  paths.forEach((path, index) => {
    const points = pointsOf(path);
    const beam = group(root, `Rail beam ${index + 1}`);
    for (let i = 1; i < points.length; i += 1) {
      const [a, b] = [points[i - 1], points[i]];
      const length = a.distanceTo(b);
      const piece = group(beam, `Rail piece ${i}`, [(a.x + b.x) / 2, railY, (a.y + b.y) / 2]);
      piece.rotation.y = Math.atan2(-(b.y - a.y), b.x - a.x);
      const long = length + (points.length > 2 ? 0.012 : 0);
      const { height, width, flange, web } = BEAM;
      box(piece, [long, flange, width], [0, (height - flange) / 2, 0], materials.aluminium, 'Rail top flange');
      box(piece, [long, flange, width], [0, -(height - flange) / 2, 0], materials.aluminium, 'Rail bottom flange');
      box(piece, [long, height - 2 * flange, web], [0, 0, 0], materials.aluminium, 'Rail web');
    }
  });
  const armY = railY + BEAM.height / 2 + 0.05;
  posts.forEach(({ x, z, side, heading = 0 }, index) => {
    const post = group(root, `Rail post ${index + 1}`, [x, 0, z]);
    post.rotation.y = heading;
    box(post, [0.24, 0.016, 0.24], [0, 0.008, side], materials.frameDark, 'Post foot');
    box(post, [0.1, armY + 0.05, 0.1], [0, (armY + 0.05) / 2, side], materials.safetyYellow, 'Post');
    box(post, [0.1, 0.1, Math.abs(side) + 0.05], [0, armY, side / 2 - Math.sign(side) * 0.025], materials.safetyYellow, 'Post arm');
  });
  return root;
}

export function createCarrier({ materials, railY = OVERHEAD.railY, name = 'Hook carrier' }) {
  const root = group(null, name);
  const trolley = group(root, 'Trolley', [0, railY, 0]);
  const run = -BEAM.height / 2 + BEAM.flange; // the wheels run on the bottom flange, either side of the web
  [-1, 1].forEach((side) => {
    roundedBox(trolley, [0.15, 0.13, 0.012], [0, -0.055, side * 0.068], materials.machineGrey, 'Trolley plate', 0.004, 1);
    [-0.045, 0.045].forEach((x) => cylinder(trolley, 0.02, 0.022, [x, run + 0.02, side * 0.038], materials.plasticBlack, 'Trolley wheel', { axis: 'z', segments: 12 }));
  });
  roundedBox(trolley, [0.2, 0.1, 0.148], [0, -0.145, 0], materials.machineBlue, 'Hoist body', 0.012, 1);
  cylinder(trolley, 0.038, 0.09, [-0.135, -0.145, 0], materials.motor, 'Hoist motor', { axis: 'x', segments: 14 });

  // What hangs: it swings about the chain's outlet and turns on the hook's swivel.
  const swing = group(root, 'Hanger', [0, railY - PIVOT, 0]);
  const chain = addMesh(swing, new THREE.CylinderGeometry(0.0055, 0.0055, 1, 6), materials.chrome, 'Hoist chain');
  const hook = group(swing, 'Hook');
  roundedBox(hook, [0.05, 0.05, 0.036], [0, BLOCK, 0], materials.safetyYellow, 'Hook block', 0.008, 1);
  const line = new THREE.CatmullRomCurve3([[0, 0.125, 0], [0, 0.09, 0.006], [0, 0.05, 0.026], [0, 0.0, 0.0265], [0, -0.019, 0.0185], [0, -0.0265, 0], [0, -0.019, -0.0185], [0, 0.0, -0.0265], [0, 0.014, -0.031]].map((p) => new THREE.Vector3(...p)));
  addMesh(hook, new THREE.TubeGeometry(line, 26, 0.0075, 7), materials.chrome, 'J-hook');
  cylinderBetween(hook, [0, 0.12, 0], [0, 0.135, 0], 0.011, materials.chrome, 'Hook neck', 8);

  const carrier = {
    root,
    state: { x: 0, z: 0, heading: 0, hookY: OVERHEAD.hookY, sway: 0, turn: 0 },
    set(change = {}) {
      const s = Object.assign(carrier.state, change);
      root.position.set(s.x, 0, s.z);
      trolley.rotation.y = s.heading;
      const drop = railY - PIVOT - s.hookY;
      const length = Math.hypot(drop, s.sway);
      swing.rotation.set(-Math.atan2(s.sway, drop), 0, 0);
      const chainLength = Math.max(0.01, length - BLOCK);
      chain.scale.y = chainLength;
      chain.position.y = -chainLength / 2;
      hook.position.y = -length;
      hook.rotation.y = s.turn;
      return carrier;
    },
  };
  return carrier.set();
}
