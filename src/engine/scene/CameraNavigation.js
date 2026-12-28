import * as THREE from 'three';

/**
 * Moving round a 3D view by hand, on top of OrbitControls (left: turn, right: slide, wheel: zoom).
 *
 *   The view stays under the hand.  OrbitControls' damping gives each frame a few per cent of a movement,
 *                                   so the picture trails the hand by half a second: it is off here.
 *   What is held stays held.        Turning and sliding go by the distance to the orbit's target. Each
 *                                   press first puts the target at the depth of what is under the
 *                                   pointer, so a slide is one to one, near or far.
 *   Zoom goes to what is pointed at, by a share of the distance to it, down to `closest` metres. So
 *                                   it feels the same on a line of 3 stations and of 12.
 *
 *   const navigation = new CameraNavigation({ camera, controls, domElement, pickables: () => [root] });
 *   navigation.update(seconds);     every frame, before controls.update()
 *   navigation.stop();              the camera is about to be placed by something else
 */
const ZOOM_PER_PIXEL = 0.0019; // a mouse wheel's notch (100) is a sixth of the way
const PINCH = 7; // a trackpad pinch sends small numbers
const LARGEST_STEP = 0.6;
const EASE = 22; // a zoom step is over in about a tenth of a second
const SAME_PLACE = 6; // pixels
const GESTURE_MS = 250;
const LINE_PIXELS = 33;

export class CameraNavigation {
  constructor({ camera, controls, domElement, pickables, closest = 0.2, floor = 0 }) {
    Object.assign(this, { camera, controls, domElement, pickables, closest, floor });
    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.forward = new THREE.Vector3();
    this.zoom = null; // { point, left (what is still to do, as a logarithm), x, y, at }
    controls.enableDamping = false;
    controls.zoomToCursor = false;
    controls.screenSpacePanning = true;
    this.onDown = (event) => { if (event.pointerType !== 'touch') this.hold(event); };
    this.onWheel = (event) => this.wheel(event);
    // Before OrbitControls' own listeners, which start from the target as it is then.
    domElement.addEventListener('pointerdown', this.onDown, { capture: true });
    domElement.addEventListener('wheel', this.onWheel, { capture: true, passive: false });
  }

  /** What is under the pointer: the nearest visible part, else the floor, else null (the sky). */
  pointAt({ clientX, clientY }) {
    const box = this.domElement.getBoundingClientRect();
    this.pointer.set(((clientX - box.left) / box.width) * 2 - 1, -((clientY - box.top) / box.height) * 2 + 1);
    this.camera.updateMatrixWorld();
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const seen = (object) => { for (let node = object; node; node = node.parent) if (!node.visible) return false; return true; };
    const hit = this.raycaster.intersectObjects(this.pickables(), true).find(({ object }) => object.isMesh && seen(object));
    if (hit) return hit.point.clone();
    const { origin, direction } = this.raycaster.ray;
    const away = (this.floor - origin.y) / direction.y;
    return away > 0 && away < this.controls.maxDistance * 2 ? origin.clone().addScaledVector(direction, away) : null;
  }

  /** The orbit's target straight ahead, as far as `point` is: the picture doesn't change. */
  aim(point) {
    const { camera, controls, forward } = this;
    camera.getWorldDirection(forward);
    const depth = point.clone().sub(camera.position).dot(forward);
    const { minDistance, maxDistance } = controls;
    controls.target.copy(camera.position).addScaledVector(forward, Math.min(Math.max(depth, minDistance, 0.05), maxDistance));
  }

  hold(event) {
    if (!this.controls.enabled) return;
    this.stop();
    const point = this.pointAt(event);
    if (point) this.aim(point);
  }

  wheel(event) {
    if (!this.controls.enabled || !this.controls.enableZoom) return;
    event.preventDefault();
    event.stopImmediatePropagation(); // OrbitControls would zoom as well
    const unit = event.deltaMode === 1 ? LINE_PIXELS : event.deltaMode === 2 ? this.domElement.clientHeight : 1;
    const amount = event.deltaY * unit * (event.ctrlKey ? PINCH : 1) * ZOOM_PER_PIXEL;
    if (!amount) return;
    const now = event.timeStamp;
    const { zoom } = this;
    const same = zoom && now - zoom.at < GESTURE_MS && Math.hypot(event.clientX - zoom.x, event.clientY - zoom.y) < SAME_PLACE;
    const point = same ? zoom.point : this.pointAt(event) ?? this.controls.target.clone();
    this.zoom = { point, left: (same ? zoom.left : 0) + Math.min(LARGEST_STEP, Math.max(-LARGEST_STEP, amount)), x: event.clientX, y: event.clientY, at: now };
  }

  update(seconds = 1 / 60) {
    const { zoom, camera, controls } = this;
    if (!zoom || !zoom.left) return;
    const step = Math.abs(zoom.left) < 0.002 ? zoom.left : zoom.left * (1 - Math.exp(-seconds * EASE));
    zoom.left -= step;
    const away = camera.position.distanceTo(zoom.point);
    const next = Math.min(Math.max(away * Math.exp(step), Math.min(away, this.closest)), Math.max(away, controls.maxDistance));
    if (next === away) { zoom.left = 0; return; }
    camera.position.sub(zoom.point).multiplyScalar(next / away).add(zoom.point);
    this.aim(zoom.point);
  }

  stop() {
    this.zoom = null;
  }

  dispose() {
    this.domElement.removeEventListener('pointerdown', this.onDown, { capture: true });
    this.domElement.removeEventListener('wheel', this.onWheel, { capture: true });
  }
}
