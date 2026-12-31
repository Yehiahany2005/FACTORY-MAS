import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { HoloView } from './HoloView.js';

/** A robot at the middle, a wall in front of it, a wall behind it, and a machine further along. */
function setup({ robot = true } = {}) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('grey');
  const root = new THREE.Group();
  scene.add(root);
  const box = (name, size, at, parent = root) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), new THREE.MeshStandardMaterial({ color: 'white' }));
    mesh.name = name;
    mesh.position.set(...at);
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const arm = new THREE.Group();
  root.add(arm);
  box(robot ? 'Arm' : 'Rim', [0.3, 1, 0.3], [0, 1, 0], arm);
  const front = box('Front wall', [2, 2, 0.05], [0, 1, 1]);
  const above = box('Front wall top', [2, 0.4, 0.05], [0, 2.2, 1]);
  const table = box('Table', [0.6, 0.9, 0.6], [0, 0.6, 0.6]);
  const back = box('Back wall', [2, 2, 0.05], [0, 1, -1]);
  const far = box('Other machine', [2, 2, 0.05], [0, 1, 5]);
  const camera = new THREE.PerspectiveCamera(45, 1.6, 0.1, 100);
  const holo = new HoloView({ scene, camera, isRobot: (object) => robot && object === arm });
  const look = (z, seconds = 2) => {
    camera.position.set(0, 1, z);
    camera.lookAt(0, 1, 0);
    for (let i = 0; i < seconds * 20; i += 1) { scene.updateMatrixWorld(true); holo.update(0.05); }
  };
  holo.watch(root);
  return { holo, look, front, above, table, back, far, arm };
}

describe('the Holo View', () => {
  it('fades only what hides a robot, and gives it its own look back', () => {
    const { holo, look, front, above, table, back, far } = setup();
    const own = front.material;
    look(8);
    expect(front.material).toBe(own);
    holo.set(true);
    look(8);
    expect(front.material.opacity).toBeCloseTo(0.12);
    expect(front.castShadow).toBe(false);
    expect(above.material.opacity).toBeCloseTo(0.12); // the same wall
    expect(table.material.transparent).toBe(false);
    expect(back.material.transparent).toBe(false);
    expect(far.material.transparent).toBe(false);
    look(-8); // seen from behind
    expect(front.material).toBe(own);
    expect(front.castShadow).toBe(true);
    expect(back.material.opacity).toBeCloseTo(0.12);
    holo.set(false);
    look(-8);
    expect(back.material.transparent).toBe(false);
    expect(holo.faded.size).toBe(0);
  });

  it('finds the product by its travelling', () => {
    const { holo, look, front, arm } = setup({ robot: false });
    holo.set(true);
    look(8);
    expect(front.material.transparent).toBe(false);
    arm.position.x = -1.5;
    look(8, 1);
    arm.position.x = 0;
    look(8);
    expect(front.material.opacity).toBeCloseTo(0.12);
  });

  it('leaves a look that the station changed meanwhile', () => {
    const { holo, look, front } = setup();
    holo.set(true);
    look(8);
    const lamp = new THREE.MeshStandardMaterial({ color: 'red' });
    front.material = lamp;
    holo.set(false);
    look(8);
    expect(front.material).toBe(lamp);
  });
});
