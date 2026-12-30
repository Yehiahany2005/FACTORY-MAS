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

/** Triangles in a leaf of the tree. */
const LEAF = 6;

/**
 * A tree over a shape's triangles, so that a question to it skips what is far away: `order` holds the
 * triangles, and node n is nodes[n * 3] = first, + 1 = count (0: not a leaf), + 2 = its second child
 * (the first one follows it). It is made once; its boxes are measured where the mesh stands (boxesOf).
 */
function treeOf(corners) {
  const count = corners.length / 9;
  const middle = (t, axis) => corners[t * 9 + axis] + corners[t * 9 + 3 + axis] + corners[t * 9 + 6 + axis];
  const nodes = [];
  const split = (list) => {
    const at = nodes.length;
    nodes.push(0, 0, 0);
    if (list.length <= LEAF) {
      nodes[at] = order.length;
      nodes[at + 1] = list.length;
      order.push(...list);
      return;
    }
    let axis = 0;
    let widest = -1;
    for (let each = 0; each < 3; each += 1) {
      let [low, high] = [Infinity, -Infinity];
      for (const t of list) { const value = middle(t, each); if (value < low) low = value; if (value > high) high = value; }
      if (high - low > widest) { widest = high - low; axis = each; }
    }
    list.sort((m, n) => middle(m, axis) - middle(n, axis) || m - n);
    split(list.slice(0, list.length >> 1));
    nodes[at + 2] = nodes.length / 3;
    split(list.slice(list.length >> 1));
  };
  const order = [];
  if (count) split(Array.from({ length: count }, (_, t) => t));
  return { nodes: Int32Array.from(nodes), order: Int32Array.from(order) };
}

/** The box of every node, for triangles that stand at `corners`. */
function boxesOf({ nodes, order }, corners) {
  const boxes = new Float64Array(nodes.length * 2);
  for (let n = nodes.length / 3 - 1; n >= 0; n -= 1) {
    const [first, count, second] = [nodes[n * 3], nodes[n * 3 + 1], nodes[n * 3 + 2]];
    for (let axis = 0; axis < 3; axis += 1) {
      let [low, high] = [Infinity, -Infinity];
      if (count) {
        for (let i = first; i < first + count; i += 1) {
          for (let corner = 0; corner < 9; corner += 3) {
            const value = corners[order[i] * 9 + corner + axis];
            if (value < low) low = value;
            if (value > high) high = value;
          }
        }
      } else {
        low = Math.min(boxes[(n + 1) * 6 + axis], boxes[second * 6 + axis]);
        high = Math.max(boxes[(n + 1) * 6 + 3 + axis], boxes[second * 6 + 3 + axis]);
      }
      boxes[n * 6 + axis] = low;
      boxes[n * 6 + 3 + axis] = high;
    }
  }
  return boxes;
}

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
  const shape = { corners, points: Float64Array.from(points), tree: treeOf(corners) };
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
  let boxes = null;
  return {
    mesh,
    box,
    get tree() { return shapeOf(mesh.geometry).tree; },
    get boxes() { boxes ??= boxesOf(this.tree, this.corners); return boxes; },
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

const waiting = new Int32Array(128); // the nodes still to look at

/** Metres from `point` to the nearest triangle of `to`, or `limit` when none is nearer. */
function distanceTo(to, limit) {
  const { corners, boxes, tree: { nodes, order } } = to;
  const { x: px, y: py, z: pz } = point;
  let best = limit;
  const away = (n) => {
    const at = n * 6;
    const dx = Math.max(boxes[at] - px, 0, px - boxes[at + 3]);
    const dy = Math.max(boxes[at + 1] - py, 0, py - boxes[at + 4]);
    const dz = Math.max(boxes[at + 2] - pz, 0, pz - boxes[at + 5]);
    return dx * dx + dy * dy + dz * dz;
  };
  let left = 0;
  if (nodes.length) waiting[left++] = 0;
  while (left) {
    const n = waiting[--left];
    if (away(n) > best * best) continue;
    const count = nodes[n * 3 + 1];
    if (!count) {
      // The nearer half first: it makes the other one easier to skip.
      const [one, two] = [n + 1, nodes[n * 3 + 2]];
      const oneFirst = away(one) <= away(two);
      waiting[left++] = oneFirst ? two : one;
      waiting[left++] = oneFirst ? one : two;
      continue;
    }
    for (let i = nodes[n * 3]; i < nodes[n * 3] + count; i += 1) {
      setTriangle(corners, order[i] * 9);
      triangle.closestPointToPoint(point, closest);
      // A triangle without a surface (the tip of a lathe) has no nearest point.
      const distance = closest.distanceTo(point);
      if (distance < best) best = distance;
    }
  }
  return best;
}

/** Inside a closed shape: a ray out crosses its surface an odd number of times, whichever way it goes. */
function isInside({ corners, boxes, tree: { nodes, order } }) {
  const { x: px, y: py, z: pz } = point;
  return DIRECTIONS.every(({ x: dx, y: dy, z: dz }) => {
    const crossings = new Set();
    let left = 0;
    if (nodes.length) waiting[left++] = 0;
    while (left) {
      const n = waiting[--left];
      const at = n * 6;
      // Does the ray meet the node's box at all?
      const x1 = (boxes[at] - 1e-7 - px) / dx; const x2 = (boxes[at + 3] + 1e-7 - px) / dx;
      const y1 = (boxes[at + 1] - 1e-7 - py) / dy; const y2 = (boxes[at + 4] + 1e-7 - py) / dy;
      const z1 = (boxes[at + 2] - 1e-7 - pz) / dz; const z2 = (boxes[at + 5] + 1e-7 - pz) / dz;
      const enter = Math.max(Math.min(x1, x2), Math.min(y1, y2), Math.min(z1, z2), 0);
      if (enter > Math.min(Math.max(x1, x2), Math.max(y1, y2), Math.max(z1, z2))) continue;
      const count = nodes[n * 3 + 1];
      if (!count) { waiting[left++] = nodes[n * 3 + 2]; waiting[left++] = n + 1; continue; }
      // Möller and Trumbore's test, written out: this is where nearly all the time of a check goes.
      for (let i = nodes[n * 3]; i < nodes[n * 3] + count; i += 1) {
        const t = order[i] * 9;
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
    }
    return crossings.size % 2 === 1;
  });
}

/** `near` 0 only asks how deep, which is quicker. `where` (a Box3) grows round every point that touches. */
export function between(a, b, near = 0.01, where = null) {
  const result = { gap: Infinity, depth: 0, at: null, into: [0, 0] };
  if (!b.box.clone().expandByScalar(near).intersectsBox(a.box)) return result;
  [[a, b], [b, a]].forEach(([from, to], side) => {
    const limits = to.box.clone().expandByScalar(near);
    // Only the points that can matter, and of those a spread when there are many.
    const close = [];
    for (let i = 0; i < from.points.length; i += 3) if (limits.containsPoint(point.fromArray(from.points, i))) close.push(i);
    const every = Math.max(1, close.length / (near ? MAX_CLOSE : MAX_CLOSE / 3));
    for (let n = 0; n < close.length; n += every) {
      point.fromArray(from.points, close[Math.floor(n)]);
      if (to.box.containsPoint(point) && isInside(to)) {
        const depth = distanceTo(to, 1);
        result.into[side] = Math.max(result.into[side], depth);
        if (depth > result.depth) Object.assign(result, { depth, at: point.toArray() });
        result.gap = 0;
        where?.expandByPoint(point);
      } else if (near && where) {
        const gap = distanceTo(to, near);
        result.gap = Math.min(result.gap, gap);
        if (gap < near) where.expandByPoint(point);
      } else if (near && result.gap > 0) result.gap = Math.min(result.gap, distanceTo(to, Math.min(near, result.gap)));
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
  return some((to) => distanceTo(to, near) < near) || some((to) => to.box.containsPoint(point) && isInside(to));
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
