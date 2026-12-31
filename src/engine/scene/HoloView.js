import * as THREE from 'three';

/*
 * The Holo View: an X-ray of whatever is in the way. Everything keeps its own look; only the walls,
 * doors and roofs that hide a robot or the travelling product from the camera fade to a faint ghost,
 * and come back when the camera or the product has moved on.
 *
 *   const holo = new HoloView({ scene, camera, floor, isRobot: (object) => Boolean(robotOf(object)) });
 *   holo.watch(root);          the station or line that is shown
 *   holo.set(true) / toggle()  on and off
 *   holo.update(seconds)       every frame, before drawing
 *
 * It isn't told what the product is: whatever has travelled TRAVELS metres is one, and so is
 * everything else of that name.
 */
const ENOUGH = 0.6; // of a robot or product seen: nothing needs to fade (the reviewer's pictures use the same share)
const GHOST = 0.12; // how solid a faded piece stays
const NEAR = 2.5; // metres in front of what it hides: a wall around it, not a machine further along the line
const TRAVELS = 1; // metres
const POINTS = 12; // looked at on each robot or product
const SCAN = 0.25; // seconds between two looks at what there is
const HOLD = 0.7; // seconds a piece stays faded once it isn't in the way
const FADE = 0.3; // seconds
const BUDGET = 3; // milliseconds a frame for looking

const list = (material) => (Array.isArray(material) ? material : [material]);
const isSolid = (material) => list(material).some((one) => one.visible !== false && !(one.transparent && one.opacity < ENOUGH));
const keyOf = (mesh) => `${mesh.parent?.name ?? ''}/${mesh.name}`;

function boxOf(mesh, into) {
  if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
  return into.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld);
}

/** Walls, doors, posts and roofs: thin, long, and standing or overhead. Not tables, belts or what the work is done on. */
function isCover(box) {
  const size = box.getSize(new THREE.Vector3());
  const sides = [size.x, size.y, size.z];
  return Math.min(...sides) <= 0.15 && Math.max(...sides) >= 0.5 && (size.y >= 0.25 || box.min.y >= 1.3);
}

/** Whether two covers are pieces of one wall: side by side in the same plane. */
function sameWall(a, b) {
  const size = a.getSize(new THREE.Vector3());
  const [thin, next] = ['x', 'y', 'z'].sort((one, other) => size[one] - size[other]);
  if (size[next] < 0.25) return false; // a post has no plane of its own
  return Math.abs(a.min[thin] + a.max[thin] - b.min[thin] - b.max[thin]) / 2 < 0.05 && b.max[thin] - b.min[thin] <= 0.15;
}

export class HoloView {
  constructor({ scene, camera, floor, isRobot, toggleButton, modeElement }) {
    this.scene = scene;
    this.camera = camera;
    this.floor = floor;
    this.isRobot = isRobot;
    this.toggleButton = toggleButton;
    this.modeElement = modeElement;
    this.isOn = false;
    this.root = null;
    this.originalBackground = scene.background.clone();
    this.originalFog = scene.fog ? { color: scene.fog.color.clone() } : null;
    this.ray = new THREE.Raycaster();
    this.frustum = new THREE.Frustum();
    this.toggleButton?.addEventListener('click', () => this.toggle());
    this.clear();
    this.updateUi();
  }

  clear() {
    this.firstSeen = new WeakMap(); // mesh → where it was first
    this.travellers = new Set(); // the names of what travels
    this.targets = new Map(); // a robot, or a product's group → { points, blockers }
    this.solids = []; // what can be in the way: { mesh, box }
    this.queue = [];
    this.faded = new Map(); // mesh → { original, ghost, castShadow, level, unused }
    this.sinceScan = SCAN;
  }

  /** The station or line that is shown now. */
  watch(root) {
    this.faded.forEach((fade, mesh) => this.restore(mesh, fade));
    this.clear();
    this.root = root;
  }

  set(on) {
    this.isOn = Boolean(on);
    this.sinceScan = SCAN;
    this.updateUi();
  }

  toggle() { this.set(!this.isOn); }

  updateUi() {
    if (this.toggleButton) this.toggleButton.textContent = 'Switch View';
    if (this.modeElement) this.modeElement.textContent = this.isOn ? 'Holo View' : 'CAD View';
  }

  // The environment changed: the floor's own look, and the colours around it.
  setFloorMaterial(material) { if (this.floor) this.floor.material = material; }

  setBaseColors(background, fog) {
    this.scene.background.copy(background);
    this.scene.fog?.color.copy(fog);
  }

  update(seconds) {
    if (!this.root) return;
    this.sinceScan += seconds;
    if (this.sinceScan >= SCAN) {
      this.sinceScan = 0;
      this.scan();
    }
    if (this.isOn) this.lookAround();
    this.fade(seconds);
  }

  /** What there is: the robots, what travels, and what can stand in front of them. */
  scan() {
    const targets = new Map();
    const solids = [];
    const at = new THREE.Vector3();
    const add = (owner, mesh) => {
      if (!targets.has(owner)) targets.set(owner, []);
      targets.get(owner).push(mesh);
    };
    const visit = (object, robot) => {
      if (!object.visible) return;
      const owner = robot ?? (this.isRobot?.(object) ? object : null);
      if (object.isMesh && !object.isInstancedMesh && object.geometry?.attributes.position?.count) {
        const first = this.firstSeen.get(object);
        at.setFromMatrixPosition(object.matrixWorld);
        if (!first) this.firstSeen.set(object, at.clone());
        else if (!owner && object.name && first.distanceTo(at) > TRAVELS) this.travellers.add(keyOf(object));
        if (owner) add(owner, object);
        else if (this.travellers.has(keyOf(object))) add(object.parent, object);
        else if (this.isOn && isSolid(this.faded.get(object)?.original ?? object.material)) {
          const box = boxOf(object, new THREE.Box3());
          if (isCover(box)) solids.push({ mesh: object, box });
        }
      }
      object.children.forEach((child) => visit(child, owner));
    };
    visit(this.root, null);
    if (!this.isOn) return;
    this.solids = solids;
    const known = this.targets;
    this.targets = new Map([...targets].map(([owner, meshes]) => [owner, { meshes, blockers: known.get(owner)?.blockers ?? new Set() }]));
    this.queue = this.queue.filter((owner) => this.targets.has(owner));
    const waiting = new Set(this.queue);
    this.targets.forEach((_, owner) => { if (!waiting.has(owner)) this.queue.push(owner); });
  }

  /** As many robots and products as fit in the frame's time, taking turns. */
  lookAround() {
    const { camera } = this;
    camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const started = performance.now();
    for (let left = this.queue.length; left > 0 && performance.now() - started < BUDGET; left -= 1) {
      const owner = this.queue.shift();
      this.queue.push(owner);
      const target = this.targets.get(owner);
      if (target) target.blockers = this.blockersOf(target.meshes);
    }
  }

  /** What hides these meshes from the camera, when too little of them is seen; else nothing. */
  blockersOf(meshes) {
    const blockers = new Set();
    const eye = new THREE.Vector3().setFromMatrixPosition(this.camera.matrixWorld);
    const box = new THREE.Box3();
    const hit = new THREE.Vector3();
    const way = new THREE.Vector3();
    const every = Math.max(1, meshes.length / POINTS);
    let looked = 0;
    let hidden = 0;
    for (let i = 0; i < meshes.length; i += every) {
      const point = boxOf(meshes[Math.floor(i)], box).getCenter(new THREE.Vector3());
      if (!this.frustum.containsPoint(point)) continue;
      looked += 1;
      const distance = way.copy(point).sub(eye).length();
      this.ray.set(eye, way.divideScalar(distance));
      this.ray.far = distance - 0.01;
      let blocked = false;
      this.solids.forEach(({ mesh, box: around }) => {
        if (!around.containsPoint(eye) && !this.ray.ray.intersectBox(around, hit)) return;
        const [first] = this.ray.intersectObject(mesh, false);
        if (!first || distance - first.distance > NEAR) return;
        blocked = true;
        blockers.add(mesh);
      });
      if (blocked) hidden += 1;
    }
    if (!looked || 1 - hidden / looked >= ENOUGH) return new Set();
    // A wall fades whole, not the one strip that was in the way.
    const walls = this.solids.filter(({ mesh }) => blockers.has(mesh));
    this.solids.forEach(({ mesh, box: piece }) => { if (walls.some((one) => one.mesh.parent === mesh.parent && sameWall(one.box, piece))) blockers.add(mesh); });
    return blockers;
  }

  fade(seconds) {
    const wanted = new Set();
    if (this.isOn) this.targets.forEach(({ blockers }) => blockers.forEach((mesh) => wanted.add(mesh)));
    wanted.forEach((mesh) => { if (!this.faded.has(mesh)) this.start(mesh); });
    this.faded.forEach((fade, mesh) => {
      if (mesh.material !== fade.ghost) { this.restore(mesh, fade); return; } // the station gave it another look
      fade.unused = wanted.has(mesh) ? 0 : fade.unused + seconds;
      const back = !this.isOn || fade.unused > HOLD;
      fade.level = THREE.MathUtils.clamp(fade.level + (back ? -seconds : seconds) / FADE, 0, 1);
      if (back && fade.level === 0) { this.restore(mesh, fade); return; }
      list(fade.ghost).forEach((ghost, i) => {
        const { opacity, transparent } = list(fade.original)[i];
        const from = transparent ? opacity : 1;
        ghost.opacity = THREE.MathUtils.lerp(from, Math.min(from, GHOST), fade.level);
      });
    });
  }

  start(mesh) {
    const ghosts = list(mesh.material).map((material) => Object.assign(material.clone(), { transparent: true, depthWrite: false }));
    const ghost = Array.isArray(mesh.material) ? ghosts : ghosts[0];
    this.faded.set(mesh, { original: mesh.material, ghost, castShadow: mesh.castShadow, level: 0, unused: 0 });
    mesh.material = ghost;
    mesh.castShadow = false; // what is behind it is lit as well
  }

  restore(mesh, fade) {
    if (mesh.material === fade.ghost) mesh.material = fade.original;
    mesh.castShadow = fade.castShadow;
    list(fade.ghost).forEach((ghost) => ghost.dispose());
    this.faded.delete(mesh);
  }
}
