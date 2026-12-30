import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { fadeMeshes, findClearView, hiddenNames, seenShare } from './ClearView.js';

const box = (parent, name, size, at, material = new THREE.MeshBasicMaterial()) => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
  mesh.name = name;
  mesh.position.set(...at);
  parent.add(mesh);
  return mesh;
};

function scene() {
  const root = new THREE.Group();
  const saw = new THREE.Group();
  saw.name = 'Saw';
  root.add(saw);
  box(saw, 'Cabinet', [0.4, 0.4, 0.4], [0, 1, 0]);
  return { root, saw };
}
const place = (back, closer) => new THREE.Vector3(0, 1, 0).addScaledVector(new THREE.Vector3(...back).normalize(), 2 * closer);
const view = ({ root, saw }) => { root.updateMatrixWorld(true); return findClearView(root, saw, { place }); };

describe('a clear view', () => {
  it('keeps the usual side when nothing stands in front', () => {
    expect(view(scene())).toMatchObject({ name: 'the front right', closer: 1, share: 1, hidden: [] });
  });

  it('goes to another side when an arm stands in front', () => {
    const one = scene();
    box(one.root, 'Arm', [0.9, 0.9, 0.05], [0.4, 1.3, 0.4]).lookAt(2, 2.4, 2);
    one.root.updateMatrixWorld(true);
    expect(seenShare(one.root, one.saw, place([1, 0.7, 1], 1)).share).toBeLessThan(0.3);
    const found = view(one);
    expect(found.name).not.toBe('the front right');
    expect(found.share).toBeGreaterThanOrEqual(0.6);
    expect(found.hidden).toEqual([]);
  });

  it('leaves out what stands in front when no side sees it, and names it', () => {
    const one = scene();
    const hood = new THREE.Group();
    hood.name = 'Hood';
    one.root.add(hood);
    [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].forEach((way, i) => box(hood, `Side ${i + 1}`, way.map((value) => (value ? 0.02 : 0.8)), [way[0] * 0.4, 1 + way[1] * 0.4, way[2] * 0.4]));
    const found = view(one);
    expect(found.share).toBeGreaterThanOrEqual(0.6);
    expect(hiddenNames(found.hidden, one.root)[0]).toMatch(/^Hood › Side/);
  });

  it('sees through glass, and counts what lies in the object as part of it', () => {
    const one = scene();
    box(one.root, 'Glass', [3, 3, 0.02], [0, 1, 0.5], new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.2 }));
    box(one.root, 'Foam', [0.4, 0.01, 0.4], [0, 1.202, 0]);
    expect(view(one)).toMatchObject({ share: 1, hidden: [] });
  });

  it('fades what is in the way for the X-ray, and gives it its own look back', () => {
    const one = scene();
    const shared = new THREE.MeshBasicMaterial();
    const hood = box(one.root, 'Hood', [1, 1, 1], [0, 1, 0], shared);
    const other = box(one.root, 'Other', [1, 1, 1], [5, 1, 0], shared);
    const restore = fadeMeshes([hood]);
    expect(hood.material).toMatchObject({ transparent: true });
    expect(hood.material.opacity).toBeLessThan(0.3);
    // Another part with the same material stays solid.
    expect(other.material).toBe(shared);
    expect(shared).toMatchObject({ transparent: false, opacity: 1 });
    restore();
    expect(hood.material).toBe(shared);
  });
});
