/*
 * Do two things in the 3D view touch, and does one cut into the other? Plain geometry on meshes,
 * for the checks of a replaced part (D47): points spread over both surfaces, measured against the
 * other's triangles. Exact to about a millimetre, which is what a gripper check needs.
 *
 *   const a = solid(mesh);                a mesh where it stands now (world space)
 *   between(a, b, near)  → { gap, depth, at }   metres: the gap between them (Infinity when it is
 *                          more than `near`), or how deep one is inside the other
 *                          (`into`: how deep a is in b, and b in a)
 *   isClosed(mesh)       → whether its surface has no open edge, so there is an inside
 *   joined(a, b, near)   → only whether they are nearer than that, which is much quicker
 */
import * as THREE from 'three';

const MAX_POINTS = 1200;
const MAX_CLOSE = 250;
const shapes = new WeakMap();

/** A geometry's triangles, and points spread evenly over them, in its own space. */
function shapeOf(geometry) {
  if (shapes.has(geometry)) return shapes.get(geometry);
  const { position } = geometry.attributes;
  const index = geometry.index;
  const count = index ? index.count : position.count;
  const corners = new Float64Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    const at = index ? index.getX(i) : i;
    corners[i * 3] = position.getX(at);
    corners[i * 3 + 1] = position.getY(at);
    corners[i * 3 + 2] = position.getZ(at);
  }
  const [a, b, c, side] = [0, 1, 2, 3].map(() => new THREE.Vector3());
  const areas = [];
  let total = 0;
  for (let t = 0; t < corners.length; t += 9) {
    a.fromArray(corners, t); b.fromArray(corners, t + 3); c.fromArray(corners, t + 6);
    total += side.crossVectors(b.clone().sub(a), c.clone().sub(a)).length() / 2;
    areas.push(total);
  }
  const points = [];
  const wanted = Math.min(MAX_POINTS, Math.max(200, count));
  // Evenly by area, with a fixed low-discrepancy sequence: the same points every time.
  let t = 0;
  for (let i = 0; i < wanted && total > 0; i += 1) {
    const goal = ((i + 0.5) / wanted) * total;
    while (areas[t] < goal) t += 1;
    let u = ((i + 1) * 0.7548776662466927) % 1;
    let v = ((i + 1) * 0.5698402909980532) % 1;
    if (u + v > 1) { u = 1 - u; v = 1 - v; }
    a.fromArray(corners, t * 9); b.fromArray(corners, t * 9 + 3); c.fromArray(corners, t * 9 + 6);
    points.push(a.x + (b.x - a.x) * u + (c.x - a.x) * v, a.y + (b.y - a.y) * u + (c.y - a.y) * v, a.z + (b.z - a.z) * u + (c.z - a.z) * v);
  }
  // The corners too: an edge often is what touches.
  const every = Math.max(1, Math.floor(count / MAX_POINTS));
  for (let i = 0; i < count; i += every) points.push(corners[i * 3], corners[i * 3 + 1], corners[i * 3 + 2]);
  const shape = { corners, points: Float64Array.from(points) };
  shapes.set(geometry, shape);
  return shape;
}

function moved(values, matrix) {
  const e = matrix.elements;
  const out = new Float64Array(values.length);
  for (let i = 0; i < values.length; i += 3) {
    const [x, y, z] = [values[i], values[i + 1], values[i + 2]];
    out[i] = e[0] * x + e[4] * y + e[8] * z + e[12];
    out[i + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
    out[i + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
  }
  return out;
}

/** A mesh where it stands now. Its box is ready; the rest is worked out when it is needed. */
export function solid(mesh) {
  if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
  const box = mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld);
  const matrix = mesh.matrixWorld.clone();
  let corners = null;
  let points = null;
  return {
    mesh,
    box,
    get corners() { corners ??= moved(shapeOf(mesh.geometry).corners, matrix); return corners; },
    get points() { points ??= moved(shapeOf(mesh.geometry).points, matrix); return points; },
  };
}

const triangle = new THREE.Triangle();
const point = new THREE.Vector3();
const closest = new THREE.Vector3();
// Not along an axis, so a ray never runs inside a face of a box.
const DIRECTIONS = [[0.8017, 0.2673, 0.5345], [-0.3235, 0.9059, 0.2733], [0.1741, -0.4352, 0.8833]].map((d) => new THREE.Vector3(...d).normalize());

function setTriangle(corners, t) {
  triangle.a.fromArray(corners, t);
  triangle.b.fromArray(corners, t + 3);
  triangle.c.fromArray(corners, t + 6);
}

function distanceTo(corners, limit) {
  let best = limit;
  for (let t = 0; t < corners.length; t += 9) {
    // Far triangles are skipped by their box, which is most of them.
    let apart = false;
    for (let axis = 0; axis < 3 && !apart; axis += 1) {
      const p = point.getComponent(axis);
      const [a, b, c] = [corners[t + axis], corners[t + 3 + axis], corners[t + 6 + axis]];
      apart = p < Math.min(a, b, c) - best || p > Math.max(a, b, c) + best;
    }
    if (apart) continue;
    setTriangle(corners, t);
    triangle.closestPointToPoint(point, closest);
    // A triangle without a surface (the tip of a lathe) has no nearest point.
    const distance = closest.distanceTo(point);
    if (distance < best) best = distance;
  }
  return best;
}

/** Inside a closed shape: a ray out crosses its surface an odd number of times, whichever way it goes. */
function isInside(corners) {
  const { x: px, y: py, z: pz } = point;
  return DIRECTIONS.every(({ x: dx, y: dy, z: dz }) => {
    const crossings = new Set();
    // Möller and Trumbore's test, written out: this is where nearly all the time of a check goes.
    for (let t = 0; t < corners.length; t += 9) {
      const ax = corners[t]; const ay = corners[t + 1]; const az = corners[t + 2];
      const e1x = corners[t + 3] - ax; const e1y = corners[t + 4] - ay; const e1z = corners[t + 5] - az;
      const e2x = corners[t + 6] - ax; const e2y = corners[t + 7] - ay; const e2z = corners[t + 8] - az;
      const hx = dy * e2z - dz * e2y; const hy = dz * e2x - dx * e2z; const hz = dx * e2y - dy * e2x;
      const det = e1x * hx + e1y * hy + e1z * hz;
      if (det === 0) continue;
      const sx = px - ax; const sy = py - ay; const sz = pz - az;
      const u = (sx * hx + sy * hy + sz * hz) / det;
      if (u < 0 || u > 1) continue;
      const qx = sy * e1z - sz * e1y; const qy = sz * e1x - sx * e1z; const qz = sx * e1y - sy * e1x;
      const v = (dx * qx + dy * qy + dz * qz) / det;
      if (v < 0 || u + v > 1) continue;
      const far = (e2x * qx + e2y * qy + e2z * qz) / det;
      // One crossing on the edge of two triangles is found twice, at one distance.
      if (far >= 0) crossings.add(Math.round(far * 1e6));
    }
    return crossings.size % 2 === 1;
  });
}

/** `near` 0 only asks how deep, which is quicker. `where` (a Box3) grows round every point that touches. */
export function between(a, b, near = 0.01, where = null) {
  const result = { gap: Infinity, depth: 0, at: null, into: [0, 0] };
  if (!b.box.clone().expandByScalar(near).intersectsBox(a.box)) return result;
  [[a, b], [b, a]].forEach(([from, to], side) => {
    const { corners } = to;
    const limits = to.box.clone().expandByScalar(near);
    // Only the points that can matter, and of those a spread when there are many.
    const close = [];
    for (let i = 0; i < from.points.length; i += 3) if (limits.containsPoint(point.fromArray(from.points, i))) close.push(i);
    const every = Math.max(1, close.length / (near ? MAX_CLOSE : MAX_CLOSE / 3));
    for (let n = 0; n < close.length; n += every) {
      point.fromArray(from.points, close[Math.floor(n)]);
      if (to.box.containsPoint(point) && isInside(corners)) {
        const depth = distanceTo(corners, 1);
        result.into[side] = Math.max(result.into[side], depth);
        if (depth > result.depth) Object.assign(result, { depth, at: point.toArray() });
        result.gap = 0;
        where?.expandByPoint(point);
      } else if (near && where) {
        const gap = distanceTo(corners, near);
        result.gap = Math.min(result.gap, gap);
        if (gap < near) where.expandByPoint(point);
      } else if (near && result.gap > 0) result.gap = Math.min(result.gap, distanceTo(corners, Math.min(near, result.gap)));
    }
  });
  if (result.gap >= near && !result.depth) result.gap = Infinity;
  return result;
}

/** Whether two things are nearer than `near`, or in each other: stops at the first point that says so. `all`: tries every point. */
export function joined(a, b, near, { all = false } = {}) {
  const wide = b.box.clone().expandByScalar(near);
  if (!wide.intersectsBox(a.box)) return false;
  const pairs = [[a, b], [b, a]].map(([from, to]) => {
    const limits = to.box.clone().expandByScalar(near);
    const close = [];
    for (let i = 0; i < from.points.length; i += 3) if (limits.containsPoint(point.fromArray(from.points, i))) close.push(i);
    return { from, to, close, every: all ? 1 : Math.max(1, close.length / MAX_CLOSE) };
  });
  const some = (test) => pairs.some(({ from, to, close, every }) => {
    for (let n = 0; n < close.length; n += every) {
      point.fromArray(from.points, close[Math.floor(n)]);
      if (test(to)) return true;
    }
    return false;
  });
  // Near a surface is quick to find; deep inside, away from every surface, is rare and asked last.
  return some((to) => distanceTo(to.corners, near) < near) || some((to) => to.box.containsPoint(point) && isInside(to.corners));
}

const closed = new WeakMap();

/** Whether a mesh's surface has no open edge. A tube without ends, or a sheet, has no inside. */
export function isClosed({ geometry }) {
  if (closed.has(geometry)) return closed.get(geometry);
  const { corners } = shapeOf(geometry);
  const ids = new Map();
  const idOf = (at) => {
    const key = `${Math.round(corners[at] * 1e4)},${Math.round(corners[at + 1] * 1e4)},${Math.round(corners[at + 2] * 1e4)}`;
    if (!ids.has(key)) ids.set(key, ids.size);
    return ids.get(key);
  };
  const edges = new Map();
  for (let t = 0; t < corners.length; t += 9) {
    const [a, b, c] = [idOf(t), idOf(t + 3), idOf(t + 6)];
    if (a === b || b === c || a === c) continue;
    [[a, b], [b, c], [c, a]].forEach(([p, q]) => { const key = p < q ? p * 1e6 + q : q * 1e6 + p; edges.set(key, (edges.get(key) ?? 0) + 1); });
  }
  const result = [...edges.values()].every((count) => count % 2 === 0);
  closed.set(geometry, result);
  return result;
}
