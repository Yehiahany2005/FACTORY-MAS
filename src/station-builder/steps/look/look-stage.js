// The studio the look room shows things in (docs/planning/Scene and Review Plan.md, parts 2 and 3): one
// renderer, its light and its camera. The product stands on a lit turntable; a station or the line
// stands on a dark floor. The camera goes round, and the light goes with it, so it looks as if the
// turntable turns: highlights slide over the paint.
//
//   const stage = new LookStage(container)
//   stage.setInsets({ left, right, top, bottom })   px covered by cards: things are framed between them
//   stage.show(root, box, { plinth })               what stands there, and its box
//   stage.fit(box, { fly })                         the camera glides so that the box fills the view
//   stage.sweep(old, next, box)                     the next thing is built up through the old one
//   stage.render(seconds) · stage.dispose()
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { ViewportPicker } from '../../../engine/scene/RigHelpers.js';

const TEAL = '#00c1b6';
const SWEEP_SECONDS = 1.15;
const REST_MS = 5000; // the view turns again this long after it was touched
const HOME = new THREE.Vector3(0.75, 0.42, 1).normalize();
const FRONT = new THREE.Vector3(0.35, 0.5, 1).normalize(); // a station or a line, from its front
const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

/** White in the middle, gone at the edge: `solid` is how far out it stays whole. */
function haloTexture(solid = 0) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d');
  const glow = ctx.createRadialGradient(128, 128, 40, 128, 128, 128);
  if (solid) glow.addColorStop(solid, 'rgba(255,255,255,1)');
  glow.addColorStop(0, solid ? 'rgba(255,255,255,1)' : 'rgba(255,255,255,0.55)');
  glow.addColorStop(solid ? (solid + 1) / 2 : 0.55, solid ? 'rgba(255,255,255,0.4)' : 'rgba(255,255,255,0.16)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 256, 256);
  return new THREE.CanvasTexture(canvas);
}

/** The turntable, one metre across its radius: a dark plate, a lit ring, and marks like a dial's. */
function buildPlinth() {
  const plinth = new THREE.Group();
  const plate = new THREE.Mesh(new THREE.CylinderGeometry(1, 1.012, 0.035, 160), new THREE.MeshStandardMaterial({ color: '#191d21', metalness: 0.3, roughness: 0.62, envMapIntensity: 0.4 }));
  plate.position.y = -0.0185;
  plate.receiveShadow = true;
  const flat = (inner, outer, material, y) => {
    const ring = new THREE.Mesh(new THREE.RingGeometry(inner, outer, 160), material);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = y;
    return ring;
  };
  const light = new THREE.MeshBasicMaterial({ color: TEAL, toneMapped: false });
  const marks = [];
  for (let i = 0; i < 144; i += 1) {
    const angle = (i / 144) * Math.PI * 2;
    const from = i % 12 ? 0.9 : 0.868;
    marks.push(Math.cos(angle) * from, 0.001, Math.sin(angle) * from, Math.cos(angle) * 0.925, 0.001, Math.sin(angle) * 0.925);
  }
  const dial = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(marks, 3)), new THREE.LineBasicMaterial({ color: '#8fe9e2', transparent: true, opacity: 0.32 }));
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 4.4), new THREE.MeshBasicMaterial({ map: haloTexture(), color: TEAL, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  halo.rotation.x = -Math.PI / 2;
  halo.position.y = -0.037;
  plinth.add(plate, flat(0.955, 0.962, light, 0.0012), dial, halo);
  plinth.userData.halo = halo;
  return plinth;
}

export class LookStage {
  constructor(container) {
    this.container = container;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    Object.assign(this.renderer, { outputColorSpace: THREE.SRGBColorSpace, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.08 });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.domElement.classList.add('lk-canvas');
    container.append(this.renderer.domElement);

    this.scene = new THREE.Scene();
    const maker = new THREE.PMREMGenerator(this.renderer);
    this.environment = maker.fromScene(new RoomEnvironment(), 0.04).texture;
    maker.dispose();
    this.scene.environment = this.environment;
    this.scene.environmentIntensity = 0.55;

    this.rig = new THREE.Group();
    this.key = new THREE.DirectionalLight('#fff3e4', 2.7);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048, 2048);
    Object.assign(this.key.shadow, { bias: -0.0002, normalBias: 0.02, radius: 5 });
    // Low and from behind: it draws an edge, and leaves the colours on top as they are.
    const rim = new THREE.DirectionalLight('#bff3ef', 0.9);
    rim.position.set(-6, 0.9, -7);
    const back = new THREE.DirectionalLight('#cfe4ff', 1.1);
    back.position.set(7, 4, -5);
    this.rig.add(this.key, this.key.target, rim, back, new THREE.HemisphereLight('#d9ecff', '#14181c', 0.45));

    this.plinth = buildPlinth();
    this.floor = new THREE.Group();
    this.ground = new THREE.Mesh(new THREE.CircleGeometry(1, 96), new THREE.MeshStandardMaterial({ color: '#1a2024', map: haloTexture(0.08), roughness: 0.95, metalness: 0, envMapIntensity: 0.2, transparent: true }));
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.position.y = -0.006;
    this.ground.receiveShadow = true;
    this.floor.add(this.ground);
    this.stand = new THREE.Group(); // what is looked at
    this.marks = new THREE.Group(); // the ghost, the lines and the sizes round it
    this.scene.add(this.rig, this.plinth, this.floor, this.stand, this.marks);

    this.camera = new THREE.PerspectiveCamera(30, 1, 0.01, 100);
    this.camera.position.copy(HOME);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.07, maxPolarAngle: Math.PI * 0.495, autoRotateSpeed: 0.9 });
    this.picker = new ViewportPicker({ domElement: this.renderer.domElement, camera: this.camera });
    this.insets = { left: 0, right: 0, top: 0, bottom: 0 };
    this.turning = true;
    this.touchedAt = -Infinity;
    this.radius = 1;
    this.table = { now: 1, to: 1 };
    const touch = () => { this.touchedAt = performance.now(); this.flight = null; };
    ['pointerdown', 'wheel'].forEach((type) => this.renderer.domElement.addEventListener(type, touch, { passive: true }));
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(container);
    this.resize();
  }

  // ---- What stands there ------------------------------------------------------------------------

  show(root, box, { plinth = true } = {}) {
    this.sweeping = null;
    this.stand.clear();
    if (root) this.stand.add(root);
    this.setPlace(box, { plinth });
  }

  /** The turntable or the floor, as big as what stands on it needs. */
  setPlace(box, { plinth = true, now = false } = {}) {
    const size = box.getSize(new THREE.Vector3());
    const reach = Math.max(0.01, Math.hypot(size.x, size.z) / 2);
    this.plinth.visible = plinth;
    this.floor.visible = !plinth;
    this.table.to = Math.max(reach * 1.28, size.y * 0.42);
    if (now || !this.placed) this.table.now = this.table.to;
    this.placed = true;
    if (!plinth) this.ground.scale.setScalar(reach * 5);
    this.light(Math.max(reach, size.y));
  }

  light(reach) {
    const wide = reach * 1.7;
    this.key.position.set(0.55, 1.15, 0.75).normalize().multiplyScalar(reach * 5);
    Object.assign(this.key.shadow.camera, { left: -wide, right: wide, top: wide, bottom: -wide, near: reach * 0.5, far: reach * 11 });
    this.key.shadow.camera.updateProjectionMatrix();
    this.key.shadow.normalBias = reach * 0.012;
  }

  /**
   * The next thing takes the place of the old one from the floor up, behind a line of light. Both are
   * drawn whole, each cut off at the line, so nothing is done to their materials.
   */
  sweep(old, next, box) {
    const top = Math.max(new THREE.Box3().setFromObject(old).max.y, box.max.y);
    this.stand.clear();
    this.stand.add(old, next);
    this.sweeping = { old, next, at: 0, top: top * 1.02 };
    this.setPlace(box);
    this.line ??= (() => {
      const line = new THREE.Mesh(new THREE.RingGeometry(0.985, 1, 128), new THREE.MeshBasicMaterial({ color: '#7ff5ec', transparent: true, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      const veil = new THREE.Mesh(new THREE.CircleGeometry(0.985, 128), new THREE.MeshBasicMaterial({ color: TEAL, transparent: true, opacity: 0.1, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      line.add(veil);
      line.rotation.x = -Math.PI / 2;
      this.scene.add(line);
      return line;
    })();
    return new Promise((resolve) => { this.sweeping.done = resolve; });
  }

  endSweep() {
    const { old, done } = this.sweeping ?? {};
    if (!old) return;
    old.removeFromParent();
    this.sweeping = null;
    this.line.visible = false;
    done?.();
  }

  // ---- The camera -------------------------------------------------------------------------------

  /** How far the camera stands to see a ball of this size in the free part of the view. */
  reachFor(radius) {
    const { clientWidth: w, clientHeight: h } = this.container;
    const { left, right, top, bottom } = this.insets;
    const free = Math.max(120, Math.min(w - left - right, h - top - bottom));
    return (radius / Math.sin(THREE.MathUtils.degToRad(this.camera.fov / 2))) * (h / free);
  }

  /** The same for a long thing, seen along `back`: its corners must fit, not a ball round it. */
  reachOf(box, centre, back) {
    const { clientWidth: w, clientHeight: h } = this.container;
    const { left, right, top, bottom } = this.insets;
    const right3 = new THREE.Vector3(0, 1, 0).cross(back).normalize();
    const up = back.clone().cross(right3);
    const tan = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const [tall, wide] = [tan * (Math.max(120, h - top - bottom) / h), tan * (Math.max(120, w - left - right) / h)];
    let reach = 0.1;
    for (let i = 0; i < 8; i += 1) {
      const corner = new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).sub(centre);
      reach = Math.max(reach, corner.dot(back) + Math.max(Math.abs(corner.dot(right3)) / wide, Math.abs(corner.dot(up)) / tall));
    }
    return reach * 1.04;
  }

  /** `from`: the side to look from. `exact`: as close as its corners allow, for a station or a line. */
  fit(box, { fly = true, seconds = 1.1, home = false, tight = 0.76, exact = false, from = null } = {}) {
    Object.assign(this, { box: box.clone(), boxLook: { home, tight, exact, from } });
    const target = box.getCenter(new THREE.Vector3());
    const radius = (box.getSize(new THREE.Vector3()).length() / 2) * tight;
    this.radius = radius;
    const direction = from ? from.clone() : home ? (exact ? FRONT : HOME).clone() : this.camera.position.clone().sub(this.controls.target).normalize();
    const position = target.clone().addScaledVector(direction, exact ? this.reachOf(box, target, direction) : this.reachFor(radius));
    Object.assign(this.camera, { near: radius / 60, far: radius * 90 });
    this.camera.updateProjectionMatrix();
    Object.assign(this.controls, { minDistance: radius * 0.35, maxDistance: radius * 14 });
    if (!fly) {
      this.camera.position.copy(position);
      this.controls.target.copy(target);
      this.flight = null;
      return;
    }
    this.flight = { from: { position: this.camera.position.clone(), target: this.controls.target.clone() }, to: { position, target }, at: 0, seconds };
  }

  /** The view moves in or out with what it shows, and keeps the user's own zoom and side. */
  follow(box, tight = 0.76) {
    const radius = (box.getSize(new THREE.Vector3()).length() / 2) * tight;
    const target = box.getCenter(new THREE.Vector3());
    this.box = box.clone();
    if (this.flight) {
      // On its way there already: it arrives where the thing is by then.
      const { to } = this.flight;
      const out = to.position.clone().sub(to.target).multiplyScalar(radius / this.radius);
      Object.assign(to, { target, position: target.clone().add(out) });
      this.radius = radius;
      return;
    }
    const offset = this.camera.position.clone().sub(this.controls.target).multiplyScalar(radius / this.radius);
    this.radius = radius;
    this.controls.maxDistance = radius * 14;
    this.controls.target.copy(target);
    this.camera.position.copy(target).add(offset);
  }

  setInsets(insets) {
    const before = this.reachFor(1);
    this.insets = { ...this.insets, ...insets };
    const change = this.reachFor(1) / before;
    this.resize();
    if (Math.abs(change - 1) < 0.005) return;
    if (this.flight && this.box) { this.fit(this.box, this.boxLook); return; }
    const { target } = this.controls;
    const position = target.clone().add(this.camera.position.clone().sub(target).multiplyScalar(change));
    this.flight = { from: { position: this.camera.position.clone(), target: target.clone() }, to: { position, target: target.clone() }, at: 0, seconds: 0.7 };
  }

  resize() {
    const { clientWidth: w, clientHeight: h } = this.container;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.place(this.insets);
  }

  /** The middle of the picture moves to the middle of what the cards leave free. */
  place({ left, right, top, bottom }) {
    const { clientWidth: w, clientHeight: h } = this.container;
    this.camera.setViewOffset(w, h, (right - left) / 2, (bottom - top) / 2, w, h);
    this.camera.updateProjectionMatrix();
  }

  /** A point of the scene in the container's pixels. */
  onScreen(point) {
    const p = point.clone().project(this.camera);
    return { x: (p.x * 0.5 + 0.5) * this.container.clientWidth, y: (0.5 - p.y * 0.5) * this.container.clientHeight, visible: p.z > -1 && p.z < 1 };
  }

  get azimuth() {
    return this.controls.getAzimuthalAngle();
  }

  render(seconds) {
    if (this.flight) {
      const f = this.flight;
      f.at = Math.min(1, f.at + seconds / f.seconds);
      const k = ease(f.at);
      this.camera.position.lerpVectors(f.from.position, f.to.position, k);
      this.controls.target.lerpVectors(f.from.target, f.to.target, k);
      if (f.at >= 1) this.flight = null;
      this.camera.lookAt(this.controls.target);
    } else {
      this.controls.autoRotate = this.turning && performance.now() - this.touchedAt > REST_MS;
      this.controls.update(seconds);
    }
    this.table.now += (this.table.to - this.table.now) * (1 - Math.exp(-seconds * 7));
    this.plinth.scale.setScalar(this.table.now);
    // The light stays with the viewer: the thing turns, not the room.
    this.rig.rotation.y = this.azimuth - Math.atan2(HOME.x, HOME.z);
    this.scene.environmentRotation.y = this.rig.rotation.y;

    const { sweeping, renderer } = this;
    if (!sweeping) {
      renderer.clippingPlanes = [];
      renderer.render(this.scene, this.camera);
      return;
    }
    sweeping.at = Math.min(1, sweeping.at + seconds / SWEEP_SECONDS);
    const y = ease(sweeping.at) * sweeping.top;
    this.line.visible = true;
    this.line.position.y = y;
    this.line.scale.setScalar(this.table.now * 0.72);
    this.line.material.opacity = Math.sin(Math.PI * sweeping.at) ** 0.4;
    const parts = [this.plinth, this.floor, this.marks, this.line];
    const shown = parts.map((part) => part.visible);
    // The room and the new thing up to the line, then what is left of the old one above it.
    sweeping.old.visible = false;
    this.line.visible = false;
    renderer.clippingPlanes = [new THREE.Plane(new THREE.Vector3(0, -1, 0), y)];
    renderer.render(this.scene, this.camera);
    renderer.autoClear = false;
    parts.forEach((part) => { part.visible = false; });
    sweeping.next.visible = false;
    sweeping.old.visible = true;
    renderer.clippingPlanes = [new THREE.Plane(new THREE.Vector3(0, 1, 0), -y)];
    renderer.render(this.scene, this.camera);
    sweeping.old.visible = false;
    this.line.visible = true;
    renderer.clippingPlanes = [];
    renderer.render(this.scene, this.camera);
    renderer.autoClear = true;
    parts.forEach((part, i) => { part.visible = shown[i]; });
    sweeping.next.visible = true;
    sweeping.old.visible = true;
    if (sweeping.at >= 1) this.endSweep();
  }

  dispose() {
    this.observer.disconnect();
    this.controls.dispose();
    this.environment.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}
