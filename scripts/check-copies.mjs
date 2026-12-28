// Does a station draw a part of the product itself, or write its paint in its own code?
// (src/verify/ProductCopies.js). npm run verify runs it for a line's station; on its own:
//
//   node --no-warnings scripts/check-copies.mjs <station folder> [--seconds 40]
//     e.g. … src/station/generated/bmx-bike-line-sonnet/st3
//
// The station plays without drawing and is compared, second by second, with every stage of the
// product. Prints one line of JSON: { colours: [{ file, line, colour }], parts: [{ name, part, stage, time }] }.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as THREE from 'three';
import { coloursCopied, partsCopied } from '../src/verify/ProductCopies.js';

const STEP = 1 / 30;
// Labels and belts draw on canvases; their pixels don't matter here.
const context = new Proxy({}, { get: (_, key) => (key === 'measureText' ? () => ({ width: 1 }) : () => ({ addColorStop() {} })), set: () => true });
globalThis.document ??= { createElement: () => ({ width: 1, height: 1, getContext: () => context }) };

const args = process.argv.slice(2);
const at = args.indexOf('--seconds');
const seconds = at >= 0 ? Number(args.splice(at, 2)[1]) : 40;
const folder = path.resolve(args[0]);
const line = path.dirname(folder);
const productFile = path.join(line, 'product/index.js');
if (!existsSync(productFile)) {
  console.log(JSON.stringify({ colours: [], parts: [] }));
  process.exit(0);
}
const files = Object.fromEntries(readdirSync(folder).filter((file) => file.endsWith('.js')).map((file) => [file, readFileSync(path.join(folder, file), 'utf8')]));
const colours = coloursCopied(readFileSync(productFile, 'utf8'), files);

// Which shapes the product's own code makes (its exported makers too): three.js gives every geometry an
// id from four random numbers, and the first one is remembered when product/ is on the call stack.
const made = new Set();
const random = Math.random;
const inProduct = `${path.basename(line)}/product/`;
Math.random = () => {
  const value = random();
  Error.stackTraceLimit = 25;
  if (decodeURI(new Error().stack).includes(inProduct)) made.add((value * 0xffffffff) | 0);
  Error.stackTraceLimit = 10;
  return value;
};
const firstOf = (uuid) => parseInt(uuid.slice(0, 8).match(/../g).reverse().join(''), 16) | 0;
const follows = (mesh) => made.has(firstOf(mesh.geometry.uuid));

const module = await import(pathToFileURL(productFile).href);
const stages = module.STAGES.map((stage) => ({ stage, root: module.createProduct({ stage, serial: 1 }).root }));
const { default: manifest } = await import(pathToFileURL(path.join(folder, 'manifest.js')).href);
const runtime = await manifest.create({ scene: new THREE.Scene(), renderer: null, cameraManager: null, controls: null });
await runtime.show();
runtime.setSpeed(1);
runtime.start();
const parts = new Map();
for (let i = 0; i < seconds / STEP; i += 1) {
  if (i % 30 === 0) {
    stages.forEach(({ stage, root }) => partsCopied(root, runtime.root, follows).forEach((one) => { if (!parts.has(one.name)) parts.set(one.name, { ...one, stage, time: Math.round(i * STEP) }); }));
  }
  runtime.update(STEP);
}
console.log(JSON.stringify({ colours, parts: [...parts.values()].slice(0, 20) }));
process.exit(0);
