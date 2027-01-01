import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { HoloView } from '../engine/scene/HoloView.js';
import { robotOf } from '../station/kit/Robots.js';
import { CameraNavigation } from '../engine/scene/CameraNavigation.js';
import { EnvironmentManager } from '../engine/scene/EnvironmentManager.js';
import { ViewportPicker } from '../engine/scene/RigHelpers.js';
import { DrawBatcher } from './DrawBatcher.js';

/**
 * The 3D view of the Simulation step (batch 8): the twin's own generated line (its manifest, the
 * real stations), in a dark stage of its own, for ShiftPlayer.js to play a SimPy shift on. It adds
 * only what helps read a shift: a soft pad of light under each station in the colour of its state
 * (pulsing when it is down), a ring where compare mode's other scenario differs, a strip under
 * each belt coloured by how full it is, and picking a station with the pointer.
 *
 *   const stage = await ShiftStage.open(container, 'toy-car-line-sonnet')
 *   stage.line                       the ProductionLine
 *   stage.paint({ states, differs, belts: true })   every frame: the stations' states and rings
 *   stage.setInsets({ top, right, bottom, left }) the pixels cards cover: the whole line is framed between them
 *   stage.setTwinView(on)            the Holo View (HoloView: what hides a robot or the product fades)
 *   stage.setHall(on)                the Factory Hall around the line (EnvironmentManager), or the dark stage
 *   stage.anchors()                  each station's label point on screen: [{ x, y, visible }]
 *   stage.onPick = (index) => …      a station clicked (null: the floor)
 *   stage.labelAt = (x, y) => index  the station whose label is at this point of the page, if any: labels
 *                                    let the pointer through, so a drag may start on one
 *   stage.render(seconds, { like }) · stage.dispose()   like: another stage whose camera it takes
 */
const LINES = import.meta.glob('../station/generated/*/line/manifest.js', { import: 'default' });

export const STATE_COLOURS = {
  working: '#00c1b6',
  starved: '#6f7c8a',
  blocked: '#f0b429',
  down: '#ff6b6b',
  break: '#8a93a3',
  idle: '#3a4049',
};
// Shadows are drawn again every third picture: 20 times a second is enough for a robot's arm.
const SHADOW_EVERY = 3;
// Pixels per screen pixel: sharp when the view rests; less while it moves, only on a computer that can't keep up.
const SHARP = Math.min(globalThis.devicePixelRatio || 1, 2);
const MOVING = Math.min(SHARP, 1.25);
const SLOW_MS = 21;
const REST_MS = 220;
const DARK = '#0b0d10'; // the stage's own dark, unless the page around it has another
const FILL = [new THREE.Color('#00c1b6'), new THREE.Color('#f0b429'), new THREE.Color('#ff6b6b')];

export function hasLine(slug) {
  return Boolean(LINES[`../station/generated/${slug}/line/manifest.js`]);
}

/** A soft rounded square of light (white: the material tints it). */
function padTexture({ ring = false } = {}) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.translate(size / 2, size / 2);
  const box = (inset, radius) => {
    ctx.beginPath();
    ctx.roundRect(-size / 2 + inset, -size / 2 + inset, size - inset * 2, size - inset * 2, radius);
  };
  if (ring) {
    ctx.shadowColor = 'white';
    ctx.shadowBlur = 18;
    ctx.strokeStyle = 'white';
    ctx.lineWidth = 6;
    box(14, 36);
    ctx.stroke();
  } else {
    // A pool of light wider than the station's base plate, so its rim shows on the floor around it.
    ctx.shadowColor = 'white';
    ctx.shadowBlur = 34;
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    box(30, 34);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.lineWidth = 4;
    box(30, 34);
    ctx.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

const glow = (map) => new THREE.MeshBasicMaterial({ map, color: '#ffffff', transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });

export class ShiftStage {
  static async open(container, slug, { tone = DARK } = {}) {
    const load = LINES[`../station/generated/${slug}/line/manifest.js`];
    if (!load) throw new Error(`The line "${slug}" isn't in src/station/generated/: its 3D scene can't open.`);
    const stage = new ShiftStage(container, tone);
    await stage.build(await load());
    return stage;
  }

  constructor(container, tone = DARK) {
    this.container = container;
    this.tone = tone;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(SHARP);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.pace = { last: 0, ms: 16, movedAt: 0, position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), frame: 0 };
    this.renderer.domElement.classList.add('ag-th-canvas');
    container.append(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(tone);
    this.camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.05, 400);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.maxPolarAngle = Math.PI * 0.47;
    this.controls.minDistance = 0.1;
    // Turning, sliding and zooming go by what is under the pointer, down to a hand's width from it.
    this.navigation = new CameraNavigation({ camera: this.camera, controls: this.controls, domElement: this.renderer.domElement, pickables: () => (this.line ? [this.line.root] : []) });
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = 0.25;
    this.onPick = null;
    this.onHover = null;
    // The station picker remains the default interaction. Part Editor temporarily takes
    // ownership through this same ViewportPicker contract used by the main 3D view.
    this.picker = new ViewportPicker({ domElement: this.renderer.domElement, camera: this.camera });
    this.flight = null;
    this.elapsed = 0;
    this.resize = this.resize.bind(this);
    this.observer = new ResizeObserver(this.resize);
    this.observer.observe(container);
    this.listen();
  }

  async build(manifest) {
    const { scene, renderer } = this;
    // Light: a cool sky, a warm key with soft shadows, and a teal rim from behind. One group, so
    // the Digital Twin View can dim it and the Factory Hall can swap it for its own.
    const studioLights = new THREE.Group();
    studioLights.add(new THREE.HemisphereLight('#d9ecff', '#0b0d10', 0.9));
    const key = new THREE.DirectionalLight('#fff4e6', 2.6);
    key.position.set(6, 11, 7);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.bias = -0.0002;
    key.shadow.normalBias = 0.02;
    const rim = new THREE.DirectionalLight('#00c1b6', 1.4);
    rim.position.set(-6, 4, -8);
    studioLights.add(key, rim);
    scene.add(studioLights);
    this.key = key;

    const runtime = await manifest.create({ scene, renderer, cameraManager: null, controls: null });
    if (!runtime.line) throw new Error('This scene is not a line.');
    this.runtime = runtime;
    this.line = runtime.line;
    // The line itself, not runtime.show(): that would look for a SimPy log of its own (address.js).
    await this.line.show();

    const box = new THREE.Box3().setFromObject(this.line.root);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const span = Math.max(size.x, size.z, 2);
    this.center = center;
    this.size = size;
    this.span = span;

    // A dark floor that fades into the background, with a faint grid. (A plane: the Factory Hall
    // sizes the floor from its width.)
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(span * 6, span * 6), new THREE.MeshStandardMaterial({ color: new THREE.Color(this.tone).lerp(new THREE.Color('#003038'), 0.35).multiplyScalar(0.6), roughness: 0.92, metalness: 0.05 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(center.x, -0.002, center.z);
    floor.receiveShadow = true;
    scene.add(floor);
    this.floor = floor;
    const grid = new THREE.GridHelper(span * 4, Math.round(span * 4 / (span > 12 ? 2 : 0.5)), '#1d3c3b', '#22383b');
    grid.material.transparent = true;
    grid.material.opacity = 0.55;
    grid.position.set(center.x, 0, center.z);
    scene.add(grid);
    this.grid = grid;
    scene.fog = new THREE.Fog(this.tone, span * 1.6, span * 4.2);
    this.stageFog = { near: scene.fog.near, far: scene.fog.far };
    this.keyDirection = key.position.clone().normalize();
    scene.add(key.target);
    this.controls.maxDistance = span * 4;

    // A pad of light under each station, and a ring for "differs".
    const pad = padTexture();
    const ring = padTexture({ ring: true });
    this.pads = this.line.stations.map((station, i) => {
      const { center: c = [0, 0], size: s = [2, 2] } = this.line.specs[i].footprint ?? {};
      // A station that stands there several times has one under each copy, all in the station's colour.
      const copies = this.line.groupAt(i)?.layout.copies ?? [{ z: 0 }];
      const make = (map, y, grow) => {
        const material = glow(map);
        copies.forEach(({ z }) => {
          const mesh = new THREE.Mesh(new THREE.PlaneGeometry(s[0] * grow, s[1] * grow), material);
          mesh.rotation.x = -Math.PI / 2;
          mesh.position.set(c[0], y, c[1] + z);
          mesh.renderOrder = 2;
          mesh.userData.ownLook = true; // the Digital Twin View leaves the state colours alone
          station.root.add(mesh);
        });
        return { material };
      };
      const top = new THREE.Box3().setFromObject(station.root).max.y;
      return { glow: make(pad, 0.004, 1.5), ring: make(ring, 0.006, 1.62), colour: new THREE.Color(STATE_COLOURS.idle), top, differs: 0 };
    });
    this.pads.forEach((p) => { p.ring.material.opacity = 0; });

    // A strip under each belt, coloured by how full it is.
    this.strips = this.line.belts.map((belt) => {
      const points = [];
      for (let s = 0; s <= belt.length + 1e-6; s += Math.max(0.02, belt.length / 40)) points.push(belt.path.pointAt(Math.min(s, belt.length)));
      const width = Math.max(0.12, this.line.belt.width * 2.2);
      const positions = [];
      points.forEach((p) => {
        // Across the belt: the travel direction (cos h, −sin h) turned a quarter.
        const h = p.heading ?? 0;
        const sx = Math.sin(h) * (width / 2);
        const sz = Math.cos(h) * (width / 2);
        positions.push(p.x + sx, 0.005, p.z + sz, p.x - sx, 0.005, p.z - sz);
      });
      const index = [];
      for (let k = 0; k < points.length - 1; k += 1) {
        const a = k * 2;
        index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geometry.setIndex(index);
      const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: FILL[0], transparent: true, opacity: 0.25, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
      mesh.renderOrder = 2;
      mesh.userData.ownLook = true;
      this.line.root.add(mesh);
      return { mesh, belt, colour: FILL[0].clone() };
    });

    // The twin app's two looks, on the same line: the Holo View and the Factory Hall. The
    // stage starts as it is (dark stage, own colours); the theatre's toggles switch them, without
    // changing the twin app's own remembered environment.
    this.view = new HoloView({ scene, camera: this.camera, floor, isRobot: (object) => Boolean(robotOf(object)) });
    this.view.watch(this.line.root);
    this.environment = new EnvironmentManager({ scene, renderer, camera: this.camera, controls: this.controls, floor, studioLights, viewManager: this.view });
    if (this.environment.isHall) {
      this.environment.mode = 'studio';
      this.environment.apply();
    }
    this.environment.fit(this.line.root);
    this.restoreStage();
    this.batcher = new DrawBatcher({ scene, root: this.line.root, groups: this.line.stations.map((station) => station.root).concat(this.line.belts.flatMap((belt) => (belt.conveyor ? [belt.conveyor.root] : []))) });

    this.resize();
    this.frame();
  }

  /** The Holo View on or off; what is in the way fades in and out. */
  setTwinView(on) { this.view.set(on); }

  get hall() { return this.environment?.isHall ?? false; }

  /** The Factory Hall around the line on or off (off: the dark stage). */
  setHall(on) {
    const env = this.environment;
    const mode = on ? 'hall' : 'studio';
    if (!env || env.mode === mode) return;
    env.mode = mode; // not setMode(): that would also change the Station viewer's remembered environment
    env.apply();
    if (!on) this.restoreStage();
    this.frame({ fly: false });
  }

  /** The dark stage's own fog after the hall set its own. */
  restoreStage() {
    if (this.scene.fog) Object.assign(this.scene.fog, this.stageFog);
  }

  /** The part of the picture left free by the cards over it, in pixels. */
  free() {
    const { clientWidth: w, clientHeight: h } = this.container;
    const { top = 0, right = 0, bottom = 0, left = 0 } = this.insets ?? {};
    return w && h ? { w: Math.max(80, w - left - right), h: Math.max(80, h - top - bottom), full: h } : { w: 16, h: 9, full: 9 };
  }

  /**
   * The camera's resting place: three-quarters from the front, as near as the whole line fits, and in the
   * middle. Worked out from the corners of the line's box: each asks for a distance on both sides, and
   * where the two sides ask for the same the line stands centred.
   */
  home() {
    const { w, h, full } = this.free();
    const half = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const tall = half * (h / full) * 0.9; // a margin around it
    const wide = half * (w / full) * 0.92;
    // A long line is seen more from the front: it runs across the picture, not away into a corner.
    const lean = THREE.MathUtils.clamp(0.32 - (this.size.x / Math.max(this.size.z, 0.1) - 3) * 0.045, 0.1, 0.32);
    const back = new THREE.Vector3(lean, 0.55, 1).normalize();
    const right = new THREE.Vector3(0, 1, 0).cross(back).normalize();
    const up = back.clone().cross(right);
    const reach = { right: -Infinity, left: -Infinity, up: -Infinity, down: -Infinity };
    const corner = new THREE.Vector3();
    for (let k = 0; k < 8; k += 1) {
      // The names over the stations need room too.
      corner.set((k & 1 ? 0.5 : -0.5) * this.size.x, k & 2 ? this.size.y / 2 + 0.3 : -this.size.y / 2, (k & 4 ? 0.5 : -0.5) * this.size.z);
      const [x, y, z] = [corner.dot(right), corner.dot(up), corner.dot(back)];
      reach.right = Math.max(reach.right, x / wide + z);
      reach.left = Math.max(reach.left, -x / wide + z);
      reach.up = Math.max(reach.up, y / tall + z);
      reach.down = Math.max(reach.down, -y / tall + z);
    }
    const distance = Math.max((reach.right + reach.left) / 2, (reach.up + reach.down) / 2);
    const target = this.center.clone().addScaledVector(right, (wide * (reach.right - reach.left)) / 2).addScaledVector(up, (tall * (reach.up - reach.down)) / 2);
    return { position: target.clone().addScaledVector(back, distance), target, distance };
  }

  /** Frames the line with a short flight in (the first time) or a glide (later). */
  frame({ fly = true } = {}) {
    const { position, target, distance } = this.home();
    // In a narrow window the camera stands far away: the fog begins behind the line all the same.
    this.stageFog = { near: Math.max(this.span * 1.6, distance + this.span * 0.4), far: Math.max(this.span * 4.2, distance * 2.2) };
    this.controls.maxDistance = Math.max(this.span * 4, distance * 1.6);
    if (!this.hall) this.restoreStage();
    const from = fly && !this.flown
      ? { position: position.clone().sub(target).multiplyScalar(1.9).add(target).add(new THREE.Vector3(0, this.span * 0.8, 0)), target: target.clone() }
      : { position: this.camera.position.clone(), target: this.controls.target.clone() };
    this.flown = true;
    this.navigation.stop();
    this.flight = { from, to: { position, target }, at: 0, seconds: fly ? 2.2 : 0.9 };
    this.camera.position.copy(from.position);
    this.controls.target.copy(from.target);
  }

  /** Glides to one station: near enough to fill the view, from the side the camera is on. */
  focus(index) {
    const station = this.line?.stations[index];
    if (!station) return;
    const { center = [0, 0], size = [2, 2] } = this.line.places[index].footprint ?? {};
    const height = this.pads[index].top;
    const target = station.root.localToWorld(new THREE.Vector3(center[0], 0, center[1])).setY(height * 0.4);
    const { w, h, full } = this.free();
    const half = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * (h / full);
    const aspect = Math.max(0.3, w / h);
    const reach = Math.hypot(size[0], size[1]) / 2;
    const distance = Math.max(reach / (half * aspect), (height / 2 + reach * 0.4) / half) * 1.1;
    const direction = this.camera.position.clone().sub(this.controls.target).normalize();
    this.navigation.stop();
    // From above, never straight down or along the floor: the neighbours don't stand in the way.
    direction.y = 0;
    if (direction.lengthSq() < 1e-4) direction.set(0.3, 0, 1);
    direction.normalize().setY(0.62).normalize();
    this.flight = { from: { position: this.camera.position.clone(), target: this.controls.target.clone() }, to: { position: target.clone().addScaledVector(direction, distance), target }, at: 0, seconds: 0.9 };
  }

  /**
   * Fits the shadows to what is in view: the whole line from afar, one machine up close, so they are
   * sharp there too. In steps, on the shadow map's own grid, so their edges don't crawl.
   */
  fitShadows() {
    const { key, controls, camera } = this;
    const wanted = Math.max(3, camera.position.distanceTo(controls.target) * 1.1);
    let reach = this.span;
    while (reach / 1.5 > wanted) reach /= 1.5;
    if (reach !== this.shadowReach) {
      this.shadowReach = reach;
      this.shadowBack = reach * 1.3 + 12;
      Object.assign(key.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 0.1, far: this.shadowBack * 2 });
      key.shadow.camera.updateProjectionMatrix();
    }
    const step = Math.max(0.25, reach / 8);
    const snap = (value) => Math.round(value / step) * step;
    key.target.position.set(snap(controls.target.x), 0, snap(controls.target.z));
    key.position.copy(key.target.position).addScaledVector(this.keyDirection, this.shadowBack);
  }

  /** Fewer pixels while the camera moves on a computer that can't keep up; all of them once it rests. */
  adapt() {
    const { pace, camera } = this;
    const now = performance.now();
    const took = now - pace.last;
    pace.last = now;
    if (took < 250) pace.ms += (took - pace.ms) * 0.12; // longer: the page was hidden
    if (pace.position.distanceToSquared(camera.position) > 1e-8 || Math.abs(pace.quaternion.dot(camera.quaternion)) < 1 - 1e-9) pace.movedAt = now;
    pace.position.copy(camera.position);
    pace.quaternion.copy(camera.quaternion);
    const moving = now - pace.movedAt < REST_MS;
    const ratio = this.renderer.getPixelRatio();
    if (moving && ratio > MOVING && pace.ms > SLOW_MS) this.renderer.setPixelRatio(MOVING);
    else if (!moving && ratio !== SHARP) {
      this.renderer.setPixelRatio(SHARP);
      pace.ms = 16;
    }
  }

  listen() {
    const el = this.renderer.domElement;
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let down = null;
    const hit = (event) => {
      const r = el.getBoundingClientRect();
      pointer.set(((event.clientX - r.left) / r.width) * 2 - 1, -((event.clientY - r.top) / r.height) * 2 + 1);
      if (!this.line) return null;
      const label = this.labelAt?.(event.clientX, event.clientY) ?? null;
      if (label != null) return label;
      raycaster.setFromCamera(pointer, this.camera);
      const hits = raycaster.intersectObjects(this.line.stations.map((s) => s.root), true);
      for (const h of hits) {
        let node = h.object;
        while (node) {
          const index = this.line.stations.findIndex((s) => s.root === node);
          if (index >= 0) return index;
          node = node.parent;
        }
      }
      return null;
    };
    el.addEventListener('pointerdown', (event) => {
      down = { x: event.clientX, y: event.clientY };
      this.controls.autoRotate = false;
      this.flight = null;
    });
    el.addEventListener('pointerup', (event) => {
      if (!down || Math.hypot(event.clientX - down.x, event.clientY - down.y) > 5) return;
      down = null;
      // A temporary tool such as Part Editor owns the pointer while it is active.
      if (!this.picker.owner) this.onPick?.(hit(event));
    });
    el.addEventListener('pointermove', (event) => {
      if (event.buttons) return;
      if (this.picker.owner) return;
      const index = hit(event);
      el.style.cursor = index == null ? '' : 'pointer';
      this.onHover?.(index);
    });
    el.addEventListener('wheel', () => { this.controls.autoRotate = false; this.flight = null; }, { passive: true });
  }

  resize() {
    const { clientWidth: w, clientHeight: h } = this.container;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    // With cards over the view, the picture's centre moves to the middle of the space between them: the
    // canvas shows a window of a larger frame. The field of view stays the canvas's own.
    const { top = 0, right = 0, bottom = 0, left = 0 } = this.insets ?? {};
    this.camera.aspect = w / h;
    if (Math.abs(left - right) > 1 || Math.abs(top - bottom) > 1) this.camera.setViewOffset(w, h, (right - left) / 2, (bottom - top) / 2, w, h);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
  }

  /** The pixels the cards cover, { top, right, bottom, left }, or null; the camera glides to fit. */
  setInsets(insets) {
    const same = ['top', 'right', 'bottom', 'left'].every((side) => (this.insets?.[side] ?? 0) === (insets?.[side] ?? 0));
    this.insets = insets;
    this.resize();
    if (!same) this.frame({ fly: false });
  }

  /**
   * The stations' states (colours: STATE_COLOURS), the stations to ring (compare mode: the other
   * scenario differs there), and the belts' fill.
   */
  paint({ states = [], differs = [], dt = 1 / 60 } = {}) {
    if (!this.pads) return;
    const ease = 1 - Math.exp(-dt * 9);
    const pulse = 0.5 + 0.5 * Math.sin(this.elapsed * 6);
    this.pads.forEach((p, i) => {
      const state = states[i] ?? 'idle';
      p.colour.lerp(new THREE.Color(STATE_COLOURS[state] ?? STATE_COLOURS.idle), ease);
      p.glow.material.color.copy(p.colour);
      const base = state === 'down' ? 0.55 + 0.4 * pulse : state === 'working' ? 0.62 : state === 'idle' || state === 'break' ? 0.28 : 0.5;
      p.glow.material.opacity += (base - p.glow.material.opacity) * ease;
      p.differs += ((differs.includes(i) ? 1 : 0) - p.differs) * ease;
      p.ring.material.color.set('#ffffff');
      p.ring.material.opacity = p.differs * (0.45 + 0.45 * Math.sin(this.elapsed * 3.2));
    });
    this.strips.forEach((s) => {
      const fill = Math.min(1, s.belt.items.length / Math.max(1, s.belt.capacity));
      const target = fill < 0.6 ? FILL[0].clone().lerp(FILL[1], fill / 0.6) : FILL[1].clone().lerp(FILL[2], (fill - 0.6) / 0.4);
      s.colour.lerp(target, ease);
      s.mesh.material.color.copy(s.colour);
      s.mesh.material.opacity += ((0.16 + fill * 0.7) - s.mesh.material.opacity) * ease;
    });
  }

  /** Each station's label point on the screen, in the container's pixels. */
  anchors() {
    if (!this.line) return [];
    const { clientWidth: w, clientHeight: h } = this.container;
    return this.line.stations.map((station, i) => {
      const p = new THREE.Vector3();
      station.root.getWorldPosition(p);
      p.y = this.pads[i].top + 0.18;
      p.project(this.camera);
      return { x: (p.x * 0.5 + 0.5) * w, y: (-p.y * 0.5 + 0.5) * h, visible: p.z < 1 && p.z > -1 };
    });
  }

  /** `like`: another stage of the same line, whose camera this one takes (two views side by side). */
  render(seconds = 1 / 60, { like = null } = {}) {
    this.elapsed += seconds;
    if (like) {
      this.flight = null;
      this.navigation.stop();
      this.camera.position.copy(like.camera.position);
      this.controls.target.copy(like.controls.target);
    } else if (this.flight) {
      const f = this.flight;
      f.at = Math.min(1, f.at + seconds / f.seconds);
      const k = 1 - (1 - f.at) ** 3;
      this.camera.position.lerpVectors(f.from.position, f.to.position, k);
      this.controls.target.lerpVectors(f.from.target, f.to.target, k);
      if (f.at >= 1) this.flight = null;
    } else {
      this.navigation.update(seconds);
      this.controls.update();
    }
    this.camera.lookAt(this.controls.target);
    this.view?.update(seconds);
    // In the hall the camera stays inside the building (EnvironmentManager clamps it).
    this.environment?.update();
    if (this.grid) this.grid.visible = !this.hall;
    this.adapt();
    this.pace.frame += 1;
    if (this.pace.frame % SHADOW_EVERY === 1) {
      if (this.key) this.fitShadows();
      this.renderer.shadowMap.needsUpdate = true;
    }
    this.batcher?.begin();
    this.renderer.render(this.scene, this.camera);
    this.batcher?.end();
  }

  dispose() {
    this.observer.disconnect();
    this.batcher?.dispose();
    this.navigation.dispose();
    this.controls.dispose();
    this.line?.hide();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
