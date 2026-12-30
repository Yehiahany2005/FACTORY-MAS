// Small pictures of a product's stages and parts, drawn once each by a little renderer of their own.
//
//   const portraits = new Portraits();              or { width, height } for another shape: then the thing
//                                                   fills the picture, seen from `from`
//   portraits.of(object) → Promise<data URL>     one after another, between the frames of the page
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

const SIZE = 264;
const FROM = new THREE.Vector3(0.8, 0.5, 1).normalize();

/** The picture without the empty border round the thing. */
function trimmed(canvas) {
  const { width, height } = canvas;
  const flat = Object.assign(document.createElement('canvas'), { width, height });
  const ink = flat.getContext('2d', { willReadFrequently: true });
  ink.drawImage(canvas, 0, 0);
  const { data } = ink.getImageData(0, 0, width, height);
  let [left, right, top, bottom] = [width, 0, height, 0];
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] < 12) continue;
    const x = ((i - 3) / 4) % width;
    const y = Math.floor((i - 3) / 4 / width);
    if (x < left) left = x;
    if (x > right) right = x;
    if (y < top) top = y;
    if (y > bottom) bottom = y;
  }
  if (right <= left || bottom <= top) return canvas;
  const cut = Object.assign(document.createElement('canvas'), { width: right - left + 1, height: bottom - top + 1 });
  cut.getContext('2d').drawImage(flat, -left, -top);
  return cut;
}

export class Portraits {
  constructor({ width = SIZE, height = SIZE, from = null } = {}) {
    Object.assign(this, { width, height, from });
    this.waiting = Promise.resolve();
  }

  open() {
    if (this.renderer) return;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.renderer.setSize(this.width, this.height, false);
    Object.assign(this.renderer, { toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.2 });
    this.scene = new THREE.Scene();
    const maker = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = maker.fromScene(new RoomEnvironment(), 0.04).texture;
    maker.dispose();
    this.scene.environmentIntensity = 0.75;
    const key = new THREE.DirectionalLight('#fff3e4', 2.4);
    key.position.set(1, 2, 1.6);
    const rim = new THREE.DirectionalLight('#d6f5f2', 1.1);
    rim.position.set(-2, 0.4, -2);
    this.scene.add(key, rim, new THREE.HemisphereLight('#d9ecff', '#1a1f24', 0.6));
    this.camera = new THREE.PerspectiveCamera(24, this.width / this.height, 0.001, 1000);
  }

  /** How far away the whole box still fits the picture, seen from `from`. */
  distance(box, centre, from) {
    const side = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), from).normalize();
    const up = new THREE.Vector3().crossVectors(from, side);
    const tall = Math.tan(THREE.MathUtils.degToRad(12));
    const wide = tall * this.camera.aspect;
    let away = 0;
    for (let i = 0; i < 8; i += 1) {
      const corner = new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).sub(centre);
      away = Math.max(away, corner.dot(from) + Math.max(Math.abs(corner.dot(side)) / wide, Math.abs(corner.dot(up)) / tall));
    }
    return away * 1.04;
  }

  /**
   * `make()` gives the objects to draw; they are drawn as copies, so nothing in the view moves. With
   * `own` they are nobody else's (a whole station, which can't be copied) and are drawn themselves.
   */
  of(make, { own = false } = {}) {
    const picture = this.waiting.then(() => new Promise((resolve) => { setTimeout(resolve, 0); })).then(() => {
      if (this.closed) return null;
      this.open();
      const group = new THREE.Group();
      make().forEach((object) => {
        if (own) { object.traverse((node) => { if (node.userData.helper) node.visible = false; }); group.add(object); return; }
        object.updateWorldMatrix(true, false);
        const copy = object.clone(true);
        copy.matrixWorld.copy(object.matrixWorld).decompose(copy.position, copy.quaternion, copy.scale);
        const helpers = [];
        copy.traverse((node) => { if (node.userData.helper) helpers.push(node); });
        helpers.forEach((node) => node.removeFromParent());
        group.add(copy);
      });
      this.scene.add(group);
      const box = new THREE.Box3().setFromObject(group);
      const centre = box.getCenter(new THREE.Vector3());
      const radius = Math.max(1e-4, box.getSize(new THREE.Vector3()).length() / 2);
      const away = this.from ? this.distance(box, centre, this.from) : (radius * 0.94) / Math.sin(THREE.MathUtils.degToRad(12));
      Object.assign(this.camera, { near: away / 50, far: away * 4 });
      this.camera.position.copy(centre).addScaledVector(this.from ?? FROM, away);
      this.camera.lookAt(centre);
      this.camera.updateProjectionMatrix();
      this.renderer.render(this.scene, this.camera);
      group.removeFromParent();
      return (this.from ? trimmed(this.renderer.domElement) : this.renderer.domElement).toDataURL('image/webp', 0.9);
    });
    this.waiting = picture.catch(() => null);
    return picture;
  }

  dispose() {
    this.closed = true;
    this.renderer?.dispose();
    this.renderer?.forceContextLoss();
  }
}
