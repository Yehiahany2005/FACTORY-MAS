// The contact check on small made-up stations: what it must find, and what it must leave alone.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { checkContact } from './check-contact.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let root;
beforeAll(() => { mkdirSync(path.join(REPO, 'src/station/drafts'), { recursive: true }); root = mkdtempSync(path.join(REPO, 'src/station/drafts/contact-test-')); });
afterAll(() => rmSync(root, { recursive: true, force: true }));

/** A station of boxes: `build(add, parts)` makes it, `move(time, parts)` moves it; 20 s of it are looked at. */
async function check(name, build, move = '') {
  const folder = path.join(root, name, 'st1');
  mkdirSync(folder, { recursive: true });
  writeFileSync(path.join(folder, 'spec.json'), JSON.stringify({ products: [{ id: 'Bike', parts: [{ id: 'Wheel' }, { id: 'Seat' }] }], layout: { ports: { input: { at: [-9, 0, 0] }, output: { at: [9, 0, 0] } } } }));
  writeFileSync(path.join(folder, 'manifest.js'), `
import * as THREE from 'three';
const root = new THREE.Group();
const parts = {};
const add = (name, size, at, parent = root) => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), new THREE.MeshBasicMaterial());
  mesh.name = name; mesh.position.set(...at); parent.add(mesh); parts[name] = mesh; return mesh;
};
const group = (name, parent = root) => { const one = new THREE.Group(); one.name = name; parent.add(one); parts[name] = one; return one; };
add('Floor', [6, 0.02, 6], [0, -0.01, 0]).userData.floor = true;
add('Table', [1, 0.8, 1], [0, 0.4, 0]);
${build}
let time = 0;
const move = (time) => { ${move} };
const runtime = { root, listen(tell) { this.tell = tell; }, show() {}, setSpeed() {}, start() {}, update(delta) { time += delta; move(time); this.tell({ state: 'WORKING', step: 'Working', completed: 0 }); } };
export default { create: () => runtime };
`);
  const { findings } = await checkContact(folder, { limit: 20 });
  return findings.filter(({ confirmed }) => confirmed).map(({ kind, where }) => `${kind} ${where}`);
}

describe.concurrent('the contact check', { timeout: 30_000 }, () => {
  it('leaves a part standing on its table alone', async ({ expect }) => {
    expect(await check('rests', "add('Wheel', [0.2, 0.2, 0.2], [0, 0.9, 0]);")).toEqual([]);
  });

  it('finds a part above its table, with the gap', async ({ expect }) => {
    expect(await check('floats', "add('Wheel', [0.2, 0.2, 0.2], [0, 0.93, 0]);")).toEqual(['floating Wheel']);
  });

  it('finds a part that lies on something with one end only, but not one a gripper holds', async ({ expect }) => {
    expect(await check('tips', "add('Wheel', [1, 0.05, 0.05], [0.8, 0.825, 0]);")).toEqual(['floating Wheel']);
    expect(await check('held', "add('Wheel', [1, 0.05, 0.05], [0.8, 0.825, 0]); const post = group('Post'); add('Pole', [0.05, 0.8, 0.05], [1.32, 0.4, 0], post); add('Gripper jaw', [0.05, 0.1, 0.05], [1.32, 0.82, 0], post);")).toEqual([]);
  });

  it('finds a part that passes through a machine, and not a saw in the tube it cuts', async ({ expect }) => {
    expect(await check('through', "add('Wheel', [0.2, 0.2, 0.2], [0, 0.9, 0]); add('Post', [0.1, 1.5, 0.1], [0.3, 0.75, 0]);", 'parts.Wheel.position.x = Math.min(0.3, time * 0.05);')).toEqual(['through Wheel']);
    expect(await check('saw', "add('Wheel', [0.4, 0.1, 0.1], [0, 0.85, 0]); const saw = group('Saw'); add('Stand', [0.1, 1.4, 0.1], [0, 0.7, -0.6], saw); add('Saw blade', [0.01, 0.4, 0.6], [0, 1.4, -0.3], saw);", "parts['Saw blade'].position.y = Math.max(1.05, 1.4 - time * 0.05);")).toEqual([]);
  });

  it('finds a jump, and a part that appears on the product', async ({ expect }) => {
    expect(await check('jumps', "add('Wheel', [0.2, 0.2, 0.2], [-0.3, 0.9, 0]);", 'if (time > 5) parts.Wheel.position.x = 0.3;')).toEqual(['jump Wheel']);
    expect(await check('pops', "const bike = group('Bike'); add('Frame', [0.2, 0.2, 0.2], [0, 0.9, 0], bike); add('Seat', [0.1, 0.1, 0.1], [0, 1.05, 0], bike); parts.Seat.visible = false;", 'if (time > 5) parts.Seat.visible = true;')).toEqual(['pop Seat']);
  });

  it('finds a hook that hangs from nothing', async ({ expect }) => {
    expect(await check('hook', "const hoist = group('Hoist'); add('Post', [0.1, 2, 0.1], [2, 1, 0], hoist); add('Hook', [0.05, 0.2, 0.05], [1.5, 1.5, 0], hoist);")).toEqual(['floating Hoist › Hook']);
  });
});
