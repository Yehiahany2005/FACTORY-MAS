import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Draws a line's many small parts together: the opaque parts of each station that don't move and
 * share a material are drawn as one mesh. A line of 8 stations has about 2,000 parts, and asking
 * the graphics card for them one by one is what makes it slow, not their triangles.
 *
 * Only the drawing changes. The parts stay in the scene as they are: named, hidden and recoloured by
 * the stations, found by the picker, the Part editor and the checks. Before each picture `begin()`
 * compares every part with its copy in the merged mesh and takes the parts drawn there out of the
 * picture; `end()` puts them back. So a part is never drawn where it no longer is:
 *
 *   it moves (even once)          it is cut out of the merged mesh for good and drawn by itself
 *   a station hides or shows it   its copy is hidden or shown
 *   its material or shape is      it is drawn by itself; when many were (the Holo View), the merged
 *   swapped (a lamp, an edit)     meshes are made again once things have been quiet for a moment
 *
 *   const batcher = new DrawBatcher({ scene, root, groups: stationRoots });
 *   batcher.begin(); renderer.render(scene, camera); batcher.end();
 */
const QUIET_FRAMES = 45;
/** Swapped parts that make it worth merging again: a look for the whole line, not one station's lamp. */
const MANY = 40;

/** Solid, or nearly (the Holo View's look): the order parts are drawn in doesn't show. */
const solid = (material) => !material.transparent || (material.depthWrite && material.opacity > 0.8);

const canMerge = (mesh) => mesh.isMesh && !mesh.isInstancedMesh && !mesh.isSkinnedMesh && !mesh.isBatchedMesh
  && !Array.isArray(mesh.material) && solid(mesh.material) && mesh.renderOrder === 0
  && !mesh.customDepthMaterial && !mesh.geometry.morphAttributes?.position
  && mesh.geometry.drawRange.start === 0 && mesh.geometry.drawRange.count === Infinity
  && mesh.onBeforeRender === THREE.Object3D.prototype.onBeforeRender && mesh.layers.mask === 1
  && mesh.matrixWorld.determinant() > 0;

/** What parts must have in common to be one mesh, besides the material. */
const shapeKey = ({ geometry, castShadow, receiveShadow }) => [castShadow, receiveShadow, Boolean(geometry.index), ...Object.entries(geometry.attributes).map(([name, attribute]) => `${name}${attribute.itemSize}${attribute.array.constructor.name}${attribute.normalized}`).sort()].join('|');

export class DrawBatcher {
  /** `groups`: objects whose parts are merged with each other only (stations, belts), so one out of view is skipped whole. */
  constructor({ scene, root, groups }) {
    this.scene = scene;
    this.root = root;
    this.groups = groups;
    this.holder = new THREE.Group();
    this.holder.name = 'Merged parts';
    scene.add(this.holder);
    this.items = new Map(); // part → where its copy is
    this.movers = new WeakSet();
    this.taken = [];
    this.alone = new Map(); // a part that isn't merged → its material then
    this.quiet = 0;
    this.swapped = 0;
    this.frame = 0;
    this.rebuild();
  }

  /** How many parts are drawn merged, and in how many meshes. */
  get size() {
    return { parts: this.items.size, meshes: this.holder.children.length };
  }

  rebuild() {
    this.clear();
    this.root.updateMatrixWorld(true);
    this.groups.forEach((group) => {
      const sets = new Map(); // material → shape → parts
      group.traverse((mesh) => {
        if (!mesh.isMesh || this.movers.has(mesh) || !canMerge(mesh)) return;
        if (!sets.has(mesh.material)) sets.set(mesh.material, new Map());
        const shapes = sets.get(mesh.material);
        const key = shapeKey(mesh);
        if (!shapes.has(key)) shapes.set(key, []);
        shapes.get(key).push(mesh);
      });
      sets.forEach((shapes, material) => shapes.forEach((parts) => { if (parts.length > 1) this.merge(material, parts); }));
    });
    this.groups.forEach((group) => group.traverse((mesh) => { if (mesh.isMesh && !this.items.has(mesh)) this.alone.set(mesh, mesh.material); }));
    this.swapped = 0;
    this.quiet = 0;
  }

  merge(material, parts) {
    const copies = parts.map((part) => {
      const copy = part.geometry.clone().applyMatrix4(part.matrixWorld);
      if (!copy.index) copy.setIndex([...Array(copy.attributes.position.count).keys()]);
      copy.clearGroups();
      return copy;
    });
    const geometry = mergeGeometries(copies);
    copies.forEach((copy) => copy.dispose());
    if (!geometry) return;
    geometry.index.setUsage(THREE.DynamicDrawUsage);
    const merged = new THREE.Mesh(geometry, material);
    merged.name = `${parts.length} parts`;
    merged.castShadow = parts[0].castShadow;
    merged.receiveShadow = parts[0].receiveShadow;
    merged.raycast = () => {}; // the parts themselves are picked
    this.holder.add(merged);
    let start = 0;
    parts.forEach((part, i) => {
      const { count } = copies[i].index;
      this.items.set(part, { index: geometry.index, start, faces: geometry.index.array.slice(start, start + count), material, geometry: part.geometry, version: part.geometry.attributes.position.version, matrix: part.matrixWorld.clone(), shown: true, seen: -1 });
      start += count;
    });
  }

  begin() {
    if (this.swapped >= MANY && (this.quiet += 1) > QUIET_FRAMES) this.rebuild();
    this.scene.updateMatrixWorld();
    this.frame += 1;
    const { frame, items, taken } = this;
    const visit = (object) => {
      if (!object.visible) return;
      const item = object.isMesh ? items.get(object) : undefined;
      if (item) {
        if (!item.matrix.equals(object.matrixWorld)) {
          this.movers.add(object);
          this.leave(object, item);
        } else if (object.material !== item.material || object.geometry !== item.geometry || !solid(object.material) || object.geometry.attributes.position.version !== item.version) {
          this.leave(object, item);
          this.alone.set(object, object.material);
          this.noteSwap();
        } else {
          item.seen = frame;
          if (!item.shown) this.show(item, true);
          object.layers.mask = 0;
          taken.push(object);
        }
      } else if (object.isMesh && this.alone.has(object) && this.alone.get(object) !== object.material) {
        this.alone.set(object, object.material);
        this.noteSwap();
      }
      const { children } = object;
      for (let i = 0; i < children.length; i += 1) visit(children[i]);
    };
    visit(this.root);
    // Hidden by its station, or taken away.
    items.forEach((item) => { if (item.shown && item.seen !== frame) this.show(item, false); });
    // The matrices are up to date: the renderer needn't work them out again.
    this.scene.matrixWorldAutoUpdate = false;
  }

  end() {
    this.taken.forEach((part) => { part.layers.mask = 1; });
    this.taken.length = 0;
    this.scene.matrixWorldAutoUpdate = true;
  }

  /** Shows or hides one part's copy: its faces in the merged mesh, or none. */
  show(item, on) {
    const { index, start, faces } = item;
    item.shown = on;
    if (on) index.array.set(faces, start);
    else index.array.fill(0, start, start + faces.length);
    index.addUpdateRange(start, faces.length);
    index.needsUpdate = true;
  }

  noteSwap() {
    this.swapped += 1;
    this.quiet = 0;
  }

  leave(part, item) {
    this.show(item, false);
    this.items.delete(part);
  }

  clear() {
    this.end();
    [...this.holder.children].forEach((merged) => { merged.removeFromParent(); merged.geometry.dispose(); });
    this.items.clear();
    this.alone.clear();
  }

  dispose() {
    this.clear();
    this.holder.removeFromParent();
  }
}
