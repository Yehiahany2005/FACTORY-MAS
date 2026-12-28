import * as THREE from 'three';

/*
 * What is in the scene, by name: is it there, where, how big, which colours. The review loop asks
 * this before it asks anybody to look (agent/review/problems.mjs): "only two trays" and "the clamp is
 * white" are settled by counting and reading, not by an eye.
 */

const round = (value) => Number(value.toFixed(3));

/** Box round the meshes drawn under `object`, and the surface each colour covers (by box size). */
function drawn(object) {
  const box = new THREE.Box3();
  const one = new THREE.Box3();
  const colours = new Map();
  let meshes = 0;
  let glows = false;
  object.traverse((mesh) => {
    if (!mesh.isMesh || !mesh.geometry?.attributes.position) return;
    for (let node = mesh; node && node !== object; node = node.parent) if (!node.visible) return;
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    one.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld);
    box.union(one);
    meshes += 1;
    const { x, y, z } = one.getSize(new THREE.Vector3());
    const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    if (!material?.color || material.opacity === 0) return;
    // What gives light looks whiter than its colour says.
    if (material.isMeshBasicMaterial || (material.emissive && material.emissiveIntensity > 0 && material.emissive.getHex() !== 0)) glows = true;
    const hex = `#${material.color.getHexString()}`;
    colours.set(hex, (colours.get(hex) ?? 0) + x * y + y * z + z * x);
  });
  return { box, meshes, colours, glows };
}

/**
 * One entry per name: { name, found (objects of that name), shown (of those, drawn now), at, size,
 * glows,
 * colours: [{ hex, share }] }, in the station's own space, for the first one shown.
 */
export function sceneFacts(root, names) {
  root.updateMatrixWorld(true);
  const toStation = root.matrixWorld.clone().invert();
  return names.map((name) => {
    const all = [];
    root.traverse((object) => { if (object.name === name) all.push(object); });
    const shown = all.filter((object) => { for (let node = object; node; node = node.parent) if (!node.visible) return false; return true; })
      .map(drawn).filter(({ meshes }) => meshes > 0);
    if (!shown.length) return { name, found: all.length, shown: 0 };
    const { box, colours, glows } = shown[0];
    const total = [...colours.values()].reduce((sum, value) => sum + value, 0) || 1;
    const centre = box.getCenter(new THREE.Vector3()).applyMatrix4(toStation);
    return {
      name,
      found: all.length,
      shown: shown.length,
      at: centre.toArray().map(round),
      size: box.getSize(new THREE.Vector3()).toArray().map(round),
      ...(glows ? { glows } : {}),
      colours: [...colours].map(([hex, value]) => ({ hex, share: round(value / total) })).sort((a, b) => b.share - a.share).slice(0, 5),
    };
  });
}
