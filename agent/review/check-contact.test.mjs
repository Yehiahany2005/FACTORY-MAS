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
async function measure(name, build, move = '', { steps = null, equipment = [], label = "'Working'", completed = 0 } = {}) {
  const folder = path.join(root, name, 'st1');
  mkdirSync(folder, { recursive: true });
  writeFileSync(path.join(folder, 'spec.json'), JSON.stringify({ equipment, ...(steps ? { process: { steps, recipes: {} } } : {}), products: [{ id: 'Bike', name: 'bike', frame: { originAtWork: [0, 0, 0] }, parts: [{ id: 'Wheel', name: 'wheel', size: [0.2, 0.2, 0.2] }, { id: 'Seat', name: 'seat', size: [0.1, 0.1, 0.1] }] }], layout: { ports: { input: { at: [-9, 0, 0] }, output: { at: [9, 0, 0] } } } }));
  writeFileSync(path.join(folder, 'manifest.js'), `
import * as THREE from 'three';
export default { create: () => {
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
return { root, listen(tell) { this.tell = tell; }, show() {}, setSpeed() {}, start() {}, update(delta) { time += delta; move(time); this.tell({ state: 'WORKING', step: ${label}, completed: ${completed} }); } };
} };
`);
  return checkContact(folder, { limit: 20 });
}

const real = ({ findings }) => findings.filter(({ confirmed }) => confirmed).map(({ kind, where }) => `${kind} ${where}`);
const check = async (...args) => real(await measure(...args));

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

  it('finds a thin thing something passes through quicker than it looks', async ({ expect }) => {
    // 0.4 m in 0.2 s, through a post 20 mm thick, between two regular looks.
    expect(await check('quick', "add('Wheel', [0.1, 0.1, 0.1], [-0.3, 0.85, 0]); add('Post', [0.02, 0.2, 0.05], [0, 0.9, 0]);", 'parts.Wheel.position.x = -0.3 + Math.min(0.6, Math.max(0, time - 5.1) * 2);')).toEqual(['through Wheel']);
  });

  const step = (id, name, duration, movement) => ({ id, name, duration, phase: 'work', state: 'WORKING', action: 'custom', ...(movement ? { movement } : {}) });
  const label = "time < 6 ? 'Wheel moving in' : time < 12 ? 'Wheel worked on' : 'Wheel waiting'";
  const steps = (to = 0.3) => [
    step('in', 'Wheel moving in', 6, { what: 'Wheel', from: [-0.3, 0.9, 0], to: [to, 0.9, 0], movedBy: ['Belt'], heldBy: { start: ['Table'] } }),
    step('work', 'Wheel worked on', 6, { what: 'Wheel', from: [to, 0.9, 0], heldBy: { start: ['Table'] } }),
  ];
  const wheel = "add('Wheel', [0.2, 0.2, 0.2], [-0.3, 0.9, 0]);";
  const table = { id: 'Table', name: 'table', kind: 'custom', position: [0, 0, 0] };
  const drive = 'parts.Wheel.position.x = Math.min(0.3, -0.3 + time * 0.1);';

  it('leaves a station alone that does what its document says', async ({ expect }) => {
    const result = await measure('follows', wheel, drive, { steps: steps(), equipment: [table], label });
    expect(real(result)).toEqual([]);
    expect(result.steps['Wheel worked on'][0]).toBeCloseTo(6, 0);
    expect(result.unchecked).toEqual([]);
  });

  it('finds a product that is not where the document puts it, and what does not hold it', async ({ expect }) => {
    const { findings } = await measure('elsewhere', wheel, drive, { steps: steps(0.2), equipment: [table], label });
    expect(findings.filter(({ kind }) => kind === 'place').map(({ mm }) => mm)).toEqual([100, 100, 100]);
    const jaw = { id: 'Vice', name: 'vice', kind: 'custom', position: [0, 0, 0], pieces: [{ id: 'Jaw', name: 'jaw', shape: 'box', size: [0.1, 0.1, 0.1], at: [0.5, 0.9, 0], holds: 'clamps' }] };
    const held = steps();
    held[1].movement.heldBy.start = ['Table', 'Jaw'];
    expect(await check('unheld', `${wheel} add('Jaw', [0.1, 0.1, 0.1], [0.6, 0.85, 0.42]); add('Stand', [0.2, 0.8, 0.2], [0.6, 0.4, 0.42]);`, drive, { steps: held, equipment: [table, jaw], label })).toEqual(['held Wheel', 'held Wheel']);
  });

  it('tells a step that takes another time than the document says apart', async ({ expect }) => {
    const slow = steps();
    slow[1].duration = 3;
    const { findings } = await measure('slow', wheel, drive, { steps: slow, equipment: [table], label });
    expect(findings.map(({ kind, where, off }) => [kind, where, off])).toEqual([['time', 'work', 2.95]]);
  });

  it('allows a fit the document names, only along its way', async ({ expect }) => {
    const spigot = { ...table, pieces: [{ id: 'Spigot', name: 'spigot', shape: 'cylinder', size: [0.05, 0.08, 0.05], at: [0, 0.84, 0], enters: { what: 'Wheel', along: 'y' } }] };
    const build = "add('Spigot', [0.05, 0.08, 0.05], [0, 0.84, 0]);";
    const down = 'parts.Wheel.position.y = Math.max(0.9, 1.2 - time * 0.1);';
    const fits = async (name, at, how) => (await check(name, `${build} add('Wheel', [0.2, 0.2, 0.2], ${at}); const lift = group('Lift'); add('Lift post', [0.05, 2, 0.05], [0, 1, -0.6], lift); add('Lift cup', [0.05, 0.05, 0.6], [0, 1.02, -0.3], lift);`, how, { equipment: [spigot] })).filter((one) => one.startsWith('through') && one.includes('Wheel'));
    expect(await fits('lowered', '[0, 1.2, 0]', `${down} parts['Lift cup'].position.y = parts.Wheel.position.y + 0.125;`)).toEqual([]);
    expect(await fits('pushed', '[-0.4, 0.9, 0]', 'parts.Wheel.position.x = Math.min(0, -0.4 + time * 0.1);')).toEqual(['through Wheel']);
  });
});
