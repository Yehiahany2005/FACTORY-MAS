import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { DrawBatcher } from './DrawBatcher.js';

const setup = () => {
  const scene = new THREE.Scene();
  const root = new THREE.Group();
  const station = new THREE.Group();
  station.position.x = 5;
  root.add(station);
  scene.add(root);
  const steel = new THREE.MeshStandardMaterial();
  const parts = [0, 1, 2, 3].map((x) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), steel);
    mesh.position.x = x;
    station.add(mesh);
    return mesh;
  });
  const batcher = new DrawBatcher({ scene, root, groups: [station] });
  /** What one picture would draw: the merged meshes' faces, and the parts drawn by themselves. */
  const picture = () => {
    batcher.begin();
    const alone = parts.filter((part) => part.layers.mask !== 0 && part.visible && part.parent);
    const faces = batcher.holder.children.map((mesh) => {
      const { array } = mesh.geometry.index;
      let n = 0;
      for (let i = 0; i < array.length; i += 3) if (array[i] !== array[i + 1]) n += 1;
      return n;
    });
    batcher.end();
    return { alone, faces: faces.reduce((a, b) => a + b, 0), meshes: faces.length };
  };
  return { scene, station, steel, parts, batcher, picture };
};

describe('DrawBatcher', () => {
  it('draws the parts that share a material as one mesh, where they stand, and leaves the parts as they were', () => {
    const { batcher, picture, parts } = setup();
    expect(picture()).toEqual({ alone: [], faces: 48, meshes: 1 });
    const { geometry } = batcher.holder.children[0];
    geometry.computeBoundingBox();
    expect(geometry.boundingBox.min.x).toBeCloseTo(4.95);
    expect(geometry.boundingBox.max.x).toBeCloseTo(8.05);
    expect(parts.every((part) => part.layers.mask === 1)).toBe(true);
  });

  it('draws a part by itself from the moment it moves', () => {
    const { picture, parts } = setup();
    parts[1].position.y = 0.3;
    expect(picture()).toEqual({ alone: [parts[1]], faces: 36, meshes: 1 });
    parts[1].position.y = 0; // back in place: still drawn once
    expect(picture()).toEqual({ alone: [parts[1]], faces: 36, meshes: 1 });
  });

  it('follows a part that is hidden, shown again, or taken away', () => {
    const { picture, parts } = setup();
    parts[0].visible = false;
    expect(picture().faces).toBe(36);
    parts[0].visible = true;
    expect(picture()).toEqual({ alone: [], faces: 48, meshes: 1 });
    parts[3].removeFromParent();
    expect(picture()).toEqual({ alone: [], faces: 36, meshes: 1 });
  });

  it('draws a part with a new material by itself', () => {
    const { picture, parts } = setup();
    parts[2].material = new THREE.MeshStandardMaterial({ color: 'red' });
    expect(picture()).toEqual({ alone: [parts[2]], faces: 36, meshes: 1 });
  });

  it('merges again after a look for the whole line, and never glass', () => {
    const { batcher, picture, parts, station, steel } = setup();
    for (let i = 0; i < 40; i += 1) station.add(new THREE.Mesh(parts[0].geometry, steel));
    const glass = new THREE.Mesh(parts[0].geometry, new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.2 }));
    station.add(glass, glass.clone());
    batcher.rebuild();
    expect(batcher.size).toEqual({ parts: 44, meshes: 1 });
    const holo = new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.86, depthWrite: true });
    station.children.forEach((mesh) => { if (mesh.material === steel) mesh.material = holo; });
    picture();
    expect(batcher.size.parts).toBe(0);
    for (let i = 0; i < 50; i += 1) picture();
    expect(batcher.size).toEqual({ parts: 44, meshes: 1 });
  });
});
