import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CameraNavigation } from './CameraNavigation.js';

/** A view of a box `away` metres in front of the camera, 800 × 600. */
function view(away) {
  const listeners = {};
  const domElement = { clientHeight: 600, getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }), addEventListener: (type, run) => { listeners[type] = run; }, removeEventListener: () => {} };
  const camera = new THREE.PerspectiveCamera(40, 800 / 600, 0.05, 500);
  camera.position.set(0, 2, away);
  camera.lookAt(0, 2, 0);
  const controls = { enabled: true, enableZoom: true, enableDamping: true, minDistance: 0.1, maxDistance: 200, target: new THREE.Vector3(0, 2, away - 0.4) };
  const box = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.MeshBasicMaterial());
  box.position.set(0, 2, -1);
  box.updateMatrixWorld();
  const navigation = new CameraNavigation({ camera, controls, domElement, pickables: () => [box] });
  const wheel = (deltaY, at = {}) => listeners.wheel({ clientX: 400, clientY: 300, deltaY, deltaMode: 0, timeStamp: 0, preventDefault() {}, stopImmediatePropagation() {}, ...at });
  const settle = () => { for (let i = 0; i < 60; i += 1) navigation.update(1 / 60); };
  return { camera, controls, box, navigation, wheel, settle, press: (x = 400, y = 300) => listeners.pointerdown({ clientX: x, clientY: y, pointerType: 'mouse' }) };
}

describe('moving round a 3D view', () => {
  it('has no damping: the view never trails the hand', () => {
    expect(view(10).controls.enableDamping).toBe(false);
  });

  it('a press puts the target at the depth of what is held, without turning the view', () => {
    const { controls, camera, press } = view(30); // the target had come within 0.4 m, where a slide hardly moves
    press();
    expect(controls.target.toArray().map((x) => Number(x.toFixed(4)))).toEqual([0, 2, 0]);
    expect(camera.getWorldDirection(new THREE.Vector3()).z).toBeCloseTo(-1);
  });

  it('zooms by the same share near and far, a long line like a short one', () => {
    const shares = [10, 100].map((away) => {
      const { camera, wheel, settle } = view(away);
      wheel(-100);
      settle();
      return camera.position.z / away;
    });
    expect(shares[0]).toBeCloseTo(shares[1]);
    expect(shares[0]).toBeLessThan(0.85);
  });

  it('gets within a hand of what is pointed at, and no closer', () => {
    const { camera, wheel, settle } = view(100);
    for (let i = 0; i < 45; i += 1) { wheel(-100); settle(); }
    expect(camera.position.z).toBeCloseTo(0.2);
    wheel(100);
    settle();
    expect(camera.position.z).toBeGreaterThan(0.2);
  });

  it('looks past what is hidden, to the floor', () => {
    const { box, navigation } = view(10);
    expect(navigation.pointAt({ clientX: 400, clientY: 300 }).z).toBeCloseTo(0);
    box.visible = false;
    expect(navigation.pointAt({ clientX: 400, clientY: 300 })).toBeNull();
    expect(navigation.pointAt({ clientX: 400, clientY: 500 }).y).toBeCloseTo(0);
  });
});
