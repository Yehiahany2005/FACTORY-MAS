/*
 * Spreading a product's parts (docs/planning/Scene and Review Plan.md, part 3), worked out from where
 * they sit: the builder writes nothing for it. Plain geometry on boxes, tested in Node.
 *
 *   partsOf(root)          → [{ name, objects, box }] the parts of a product as it stands: what hangs
 *                            from its root, one level further down while that is a single group. Parts
 *                            on one axle move as one
 *   spreadOf(parts)        → [Vector3] how far each part moves when fully spread, in the root's frame
 *   bestStage(stages, size) → the stage to open on: the last one of the product's own size (a packed
 *                            car is not the car any more)
 *
 * Each part moves away from the biggest one, along the axis where it is clear soonest, and only
 * until it is clear of what it would pass, plus a gap. So nothing changes places: what was above
 * stays above. The whole stays within MOST times its normal size.
 */
import * as THREE from 'three';

const GAP = 0.1; // of the product's size, between two spread parts
export const MOST = 1.5;
const AXES = ['x', 'y', 'z'];

const shownMeshes = (object) => {
  const found = [];
  object.traverseVisible((one) => { if (one.isMesh && !one.userData.helper && [one.material].flat().some((material) => material.visible)) found.push(one); });
  return found;
};

/** The box of what is drawn of `object`, in `root`'s frame. */
export function boxIn(object, root) {
  root.updateMatrixWorld(true);
  const back = new THREE.Matrix4().copy(root.matrixWorld).invert();
  const box = new THREE.Box3();
  shownMeshes(object).forEach((mesh) => {
    mesh.geometry.boundingBox ?? mesh.geometry.computeBoundingBox();
    box.union(mesh.geometry.boundingBox.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(back, mesh.matrixWorld)));
  });
  return box;
}

const sizeOf = (box) => box.getSize(new THREE.Vector3());
const centreOf = (box) => box.getCenter(new THREE.Vector3());
const others = (axis) => AXES.filter((one) => one !== axis);

/** The long axis of a rod (three times longer than it is thick), or null. */
function rodAxis(box) {
  const size = sizeOf(box);
  const axis = AXES.reduce((long, one) => (size[one] > size[long] ? one : long));
  return others(axis).every((one) => size[axis] > size[one] * 3) && Math.abs(size[others(axis)[0]] - size[others(axis)[1]]) < size[axis] * 0.05 ? axis : null;
}

/** On the rod's own axis, and touching it: a wheel on its axle. */
function sitsOn(box, rod, axis) {
  const [a, b] = [centreOf(box), centreOf(rod)];
  return box.intersectsBox(rod) && others(axis).every((one) => Math.abs(a[one] - b[one]) < sizeOf(rod)[one] * 0.6);
}

export function partsOf(root) {
  let from = root;
  let children = [];
  for (let depth = 0; depth < 6; depth += 1) {
    children = from.children.filter((child) => !child.userData.helper && child.visible && shownMeshes(child).length);
    if (children.length !== 1 || children[0].isMesh || !children[0].children.length) break;
    [from] = children;
  }
  const parts = children.map((object) => ({ name: object.name, objects: [object], box: boxIn(object, root) }));
  parts.filter(({ box }) => rodAxis(box)).forEach((rod) => {
    const axis = rodAxis(rod.box);
    parts.filter((part) => part !== rod && !part.gone && !rodAxis(part.box) && sitsOn(part.box, rod.box, axis)).forEach((part) => {
      rod.objects.push(...part.objects);
      rod.box = rod.box.clone().union(part.box);
      part.gone = true;
    });
  });
  return parts.filter((part) => !part.gone);
}

const wholeBox = (boxes) => boxes.reduce((whole, box) => whole.union(box), new THREE.Box3());
const crosses = (a, b, axis) => others(axis).every((one) => a.min[one] < b.max[one] && b.min[one] < a.max[one]);

/** The shortest way out of `core` for a part: { axis, sign }. */
function wayOut(box, core) {
  const [from, at] = [centreOf(core), centreOf(box)];
  const half = sizeOf(core).multiplyScalar(0.5);
  const ways = AXES.map((axis) => {
    const sign = at[axis] >= from[axis] ? 1 : -1;
    const travel = sign > 0 ? core.max[axis] - box.min[axis] : box.max[axis] - core.min[axis];
    // In the middle of an axis there is no way to prefer on it.
    const off = Math.abs(at[axis] - from[axis]) / Math.max(1e-6, half[axis]);
    return { axis, sign, cost: Math.max(0, travel) + (off < 0.12 ? sizeOf(core).length() : 0) };
  });
  return ways.reduce((best, way) => (way.cost < best.cost - 1e-6 ? way : best));
}

/** One try with this gap (metres). */
function pushOut(parts, gap) {
  const volume = ({ box }) => { const s = sizeOf(box); return s.x * s.y * s.z; };
  const core = parts.reduce((big, part) => (volume(part) > volume(big) ? part : big));
  const placed = [{ part: core, box: core.box.clone(), at: 0 }];
  const moves = new Map([[core, new THREE.Vector3()]]);
  const ways = parts.filter((part) => part !== core).map((part) => ({ part, ...wayOut(part.box, core.box) }));
  // The nearest first, so what lies further out is pushed on by it.
  const near = ({ part, axis, sign }) => sign * (sign > 0 ? part.box.min[axis] : part.box.max[axis]) - sign * centreOf(core.box)[axis];
  ways.sort((a, b) => near(a) - near(b)).forEach(({ part, axis, sign }) => {
    const box = part.box.clone();
    let moved = 0;
    for (let round = 0; round < parts.length; round += 1) {
      const inWay = placed.filter((one) => crosses(one.box, box, axis) && (sign > 0 ? box.min[axis] < one.box.max[axis] + gap : box.max[axis] > one.box.min[axis] - gap)
        // Only what it already lay beyond, or is still in: it never jumps over a neighbour.
        && (one.part === core || sign * (centreOf(part.box)[axis] - centreOf(one.part.box)[axis]) >= -1e-6));
      if (!inWay.length) break;
      const step = Math.max(...inWay.map((one) => (sign > 0 ? one.box.max[axis] + gap - box.min[axis] : box.max[axis] - one.box.min[axis] + gap)));
      moved += step;
      box.min[axis] += sign * step;
      box.max[axis] += sign * step;
    }
    placed.push({ part, box });
    moves.set(part, new THREE.Vector3().setComponent(AXES.indexOf(axis), sign * moved));
  });
  return parts.map((part) => moves.get(part));
}

export function spreadOf(parts) {
  if (parts.length < 2) return parts.map(() => new THREE.Vector3());
  const normal = sizeOf(wholeBox(parts.map(({ box }) => box))).length();
  const grown = (moves) => sizeOf(wholeBox(parts.map(({ box }, i) => box.clone().translate(moves[i])))).length() / normal;
  let moves = [];
  for (let gap = GAP * normal; gap > 0.004 * normal; gap *= 0.7) {
    moves = pushOut(parts, gap);
    if (grown(moves) <= MOST) return moves;
  }
  // Clear of each other would take too much room: they come as far as fits.
  let [low, high] = [0, 1];
  for (let i = 0; i < 20; i += 1) {
    const middle = (low + high) / 2;
    if (grown(moves.map((move) => move.clone().multiplyScalar(middle))) <= MOST) low = middle; else high = middle;
  }
  return moves.map((move) => move.multiplyScalar(low));
}

/** `stages`: [{ stage, box }] in order; `size`: the product's own, from its document. */
export function bestStage(stages, size) {
  if (!size) return stages.at(-1).stage;
  const off = ({ box }) => sizeOf(box).toArray().reduce((sum, now, i) => sum + Math.abs(Math.log(Math.max(now, 1e-4) / Math.max(size[i], 1e-4))), 0);
  const least = Math.min(...stages.map(off));
  return stages.findLast((stage) => off(stage) <= least + 0.35).stage;
}
