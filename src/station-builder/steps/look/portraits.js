// Small pictures of a product's stages and parts, drawn once each by a little renderer of their own.
//
//   const portraits = new Portraits();
//   portraits.of(object) → Promise<data URL>     one after another, between the frames of the page
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

const SIZE = 264;
const FROM = new THREE.Vector3(0.8, 0.5, 1).normalize();

export class Portraits {
  constructor() {
    this.waiting = Promise.resolve();
  }

  open() {
    if (this.renderer) return;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.renderer.setSize(SIZE, SIZE, false);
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
    this.camera = new THREE.PerspectiveCamera(24, 1, 0.001, 1000);
  }

  /** `make()` gives the objects to draw; they are drawn as copies, so nothing in the view moves. */
  of(make) {
    const picture = this.waiting.then(() => new Promise((resolve) => { setTimeout(resolve, 0); })).then(() => {
      if (this.closed) return null;
      this.open();
      const group = new THREE.Group();
      make().forEach((object) => {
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
      const away = (radius * 0.94) / Math.sin(THREE.MathUtils.degToRad(12));
      Object.assign(this.camera, { near: away / 50, far: away * 4 });
      this.camera.position.copy(centre).addScaledVector(FROM, away);
      this.camera.lookAt(centre);
      this.camera.updateProjectionMatrix();
      this.renderer.render(this.scene, this.camera);
      group.removeFromParent();
      return this.renderer.domElement.toDataURL('image/webp', 0.9);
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
