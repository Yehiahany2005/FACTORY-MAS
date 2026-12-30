import * as THREE from 'three';

/*
 * A view from which the camera really sees what the picture is of (step 1 of the review plan).
 * A close-up was always taken from the same side, so a robot's arm in front of the saw hid it in
 * every review. Plain geometry, no drawing, so it runs in the tests as well.
 *
 *   seenShare(root, target, eye, { hidden })   → { share, blockers }   0..1 of the target's near
 *                                                side that `eye` sees, and what stands in front
 *   findClearView(root, target, { place, first })  → { name, back, closer, share, seen, hidden }
 *        place(back, closer) gives the eye for a direction; `hidden` are objects to leave out of
 *        this one picture, when no side sees enough
 *   fadeMeshes(meshes)  → a function that gives them their own look back. An X-ray picture: what is in
 *        the way becomes a faint ghost, everything else keeps its colours
 */

/** Below this share of the target seen, another side is tried. */
export const ENOUGH = 0.6;
const POINTS = 60;
const MOST_HIDDEN = 12;

/** The sides that are tried, the asked one first: the front half before the back, then from above. */
const SIDES = Object.freeze([
  ['the front right', [1, 0.7, 1]],
  ['the front left', [-1, 0.7, 1]],
  ['the front', [0, 0.45, 1]],
  ['the front right, higher', [1, 1.7, 1]],
  ['the front left, higher', [-1, 1.7, 1]],
  ['the right', [1, 0.45, 0.1]],
  ['the left', [-1, 0.45, 0.1]],
  ['the back right', [1, 0.7, -1]],
  ['the back left', [-1, 0.7, -1]],
  ['the front, low', [0.3, 0.1, 1]],
  ['above', [0.05, 1, 0.12]],
]);

function shownMeshes(object, visit) {
  object.traverseVisible((mesh) => { if (mesh.isMesh && mesh.geometry?.attributes.position?.count) visit(mesh); });
}

const isSolid = (mesh) => {
  const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  return material?.visible !== false && !(material?.transparent && material.opacity < 0.6);
};

function isUnder(object, parent) {
  for (let node = object; node; node = node.parent) if (node === parent) return true;
  return false;
}

/** Points spread evenly over the target's surface, with the way the surface faces. */
export function surfacePoints(target, count = POINTS) {
  const triangles = [];
  let total = 0;
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  shownMeshes(target, (mesh) => {
    const { position } = mesh.geometry.attributes;
    const index = mesh.geometry.index;
    const corners = index ? index.count : position.count;
    const corner = (into, i) => into.fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(mesh.matrixWorld);
    for (let i = 0; i + 2 < corners; i += 3) {
      corner(a, i); corner(b, i + 1); corner(c, i + 2);
      const normal = b.clone().sub(a).cross(c.clone().sub(a));
      const area = normal.length() / 2;
      if (area < 1e-10) continue;
      total += area;
      triangles.push({ a: a.clone(), b: b.clone(), c: c.clone(), normal: normal.normalize(), upTo: total });
    }
  });
  const points = [];
  let at = 0;
  // Twice as many as are used, since about half face away.
  for (let i = 0; i < count * 2 && triangles.length; i += 1) {
    const goal = ((i + 0.5) / (count * 2)) * total;
    while (at < triangles.length - 1 && triangles[at].upTo < goal) at += 1;
    const one = triangles[at];
    let u = ((i + 1) * 0.7548776662466927) % 1;
    let v = ((i + 1) * 0.5698402909980532) % 1;
    if (u + v > 1) { u = 1 - u; v = 1 - v; }
    points.push({ at: one.a.clone().addScaledVector(one.b.clone().sub(one.a), u).addScaledVector(one.c.clone().sub(one.a), v), normal: one.normal });
  }
  return points;
}

export function seenShare(root, target, eye, { hidden = [], points = surfacePoints(target), others = null } = {}) {
  const list = others ?? blockersOf(root, target);
  const ray = new THREE.Raycaster();
  const way = new THREE.Vector3();
  const blockers = new Map();
  let facing = 0;
  let seen = 0;
  points.forEach(({ at, normal }) => {
    way.copy(at).sub(eye);
    const distance = way.length();
    way.divideScalar(distance);
    if (normal.dot(way) > -0.05) return; // the far side: no camera sees it from here
    facing += 1;
    ray.set(eye, way);
    ray.near = 0;
    ray.far = distance - 0.004;
    const hit = ray.intersectObjects(list, false).find(({ object }) => !hidden.includes(object));
    if (hit) blockers.set(hit.object, (blockers.get(hit.object) ?? 0) + 1);
    else seen += 1;
  });
  return { share: facing ? seen / facing : 0, blockers };
}

/** What can stand in front of the target. What lies in it (foam in its tray) is part of the picture. */
function blockersOf(root, target) {
  const list = [];
  const inside = new THREE.Box3();
  const box = new THREE.Box3();
  const boxOf = (mesh) => {
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    return box.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld);
  };
  shownMeshes(target, (mesh) => inside.union(boxOf(mesh)));
  inside.expandByScalar(0.01);
  shownMeshes(root, (mesh) => { if (!isUnder(mesh, target) && isSolid(mesh) && !inside.containsBox(boxOf(mesh))) list.push(mesh); });
  return list;
}

export function findClearView(root, target, { place, first = [1, 0.7, 1], enough = ENOUGH, skip = [] }) {
  const points = surfacePoints(target);
  const others = blockersOf(root, target);
  const same = (a, b) => a.every((value, i) => Math.abs(value - b[i]) < 1e-6);
  const sides = [...SIDES].sort((a, b) => Number(same(b[1], first)) - Number(same(a[1], first))).filter(([name]) => !skip.includes(name));
  let best = null;
  const consider = (name, back, closer) => {
    const eye = place(back, closer);
    const { share, blockers } = seenShare(root, target, eye, { points, others });
    if (!best || share > best.share + 0.02) best = { name: closer < 1 ? `${name}, closer` : name, back, closer, share, blockers, eye };
    return share >= enough;
  };
  const found = [1, 0.72].some((closer) => sides.some(([name, back]) => consider(name, back, closer)));
  const hidden = [];
  const seen = best?.share ?? 0;
  if (!found && best) {
    // Nothing sees enough: what stands in front is left out of this one picture, the worst first.
    let { blockers } = best;
    while (best.share < enough && blockers.size && hidden.length < MOST_HIDDEN) {
      hidden.push([...blockers].sort((a, b) => b[1] - a[1])[0][0]);
      const next = seenShare(root, target, best.eye, { points, others, hidden });
      best.share = next.share;
      blockers = next.blockers;
    }
  }
  return best && { name: best.name, back: best.back, closer: best.closer, share: Number(best.share.toFixed(2)), seen: Number(seen.toFixed(2)), hidden };
}

/** How solid a faded piece stays (as in the Holo View, src/engine/scene/HoloView.js). */
const GHOST = 0.12;

export function fadeMeshes(meshes) {
  const faded = meshes.map((mesh) => {
    const own = { mesh, material: mesh.material, castShadow: mesh.castShadow };
    const ghosts = [mesh.material].flat().map((material) => Object.assign(material.clone(), { transparent: true, opacity: Math.min(material.opacity ?? 1, GHOST), depthWrite: false }));
    mesh.material = Array.isArray(mesh.material) ? ghosts : ghosts[0];
    mesh.castShadow = false; // what is behind it is lit as well
    return { ...own, ghosts };
  });
  return () => faded.splice(0).forEach(({ mesh, material, castShadow, ghosts }) => {
    Object.assign(mesh, { material, castShadow });
    ghosts.forEach((ghost) => ghost.dispose());
  });
}

/** What to call the hidden things in the picture's note: the machine and the piece. */
export function hiddenNames(hidden, root) {
  return [...new Set(hidden.map((mesh) => {
    const names = [];
    for (let node = mesh; node && node !== root; node = node.parent) if (node.name) names.unshift(node.name);
    return names.length > 1 ? `${names[0]} › ${names.at(-1)}` : names[0] ?? 'something unnamed';
  }))];
}
