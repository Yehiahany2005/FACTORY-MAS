import * as THREE from 'three';
import { box, cylinder, group, roundedBox } from '../../../kit/Geometry.js';
import { productHandle } from '../../../kit/Ports.js';

/**
 * The dining table (product of the dining-table line). Two part sets share one root:
 * the upside-down set (bare-top, drilled, legged) and the upright set (upright, finished).
 * Product only: no machines, no motion.
 */
export const STAGES = Object.freeze(['bare-top', 'drilled', 'legged', 'upright', 'finished']);
export const OAK = 0xc9a46a;
export const WALNUT = 0x4b2e1a;
export const TABLE = Object.freeze({
  size: [1.6, 0.75, 0.8],
  top: { size: [1.6, 0.04, 0.8], thickness: 0.04 },
  // Wide-base leg: square shaft on a square base plate (local +Y), dowel at the foot (local -Y).
  leg: {
    size: [0.4, 0.74, 0.4],
    shaft: [0.07, 0.68, 0.07],
    base: { size: [0.4, 0.03, 0.4] },
    dowel: { radius: 0.015, height: 0.03 },
  },
});
/** The hole centre on the tabletop's upper face while upside down (product frame, y = 0.04). */
export const HOLE_POINT = Object.freeze([0, 0.04, 0]);
/** Where the leg (centre) stands once fitted, upside-down frame. */
export const LEG_POINT = Object.freeze([0, 0.38, 0]);
export const UPRIGHT_LEG_NAME = 'TableLeg';
/** Where the upright leg's origin is (upright frame): the centre of its bounding box, base plate on the belt. */
export const UPRIGHT_LEG_POINT = Object.freeze([0, 0.355, 0]);
export const UPRIGHT_TOP_POINT = Object.freeze([0, 0.73, 0]);

const UPSIDE = ['Tabletop', 'Hole 1', 'Leg'];

/**
 * The wide-base leg. Upside-down frame (`upright` false): origin at the centre of its height, base
 * plate at local +Y, dowel at local -Y. Upright: base plate down, no dowel (it is inside the top),
 * origin at the centre of what shows.
 */
function legMesh(parent, name, mat, upright) {
  const { shaft, base, dowel } = TABLE.leg;
  const g = group(parent, name);
  const plateY = (TABLE.leg.size[1] - base.size[1]) / 2;
  const s = upright ? -1 : 1;
  const shift = upright ? dowel.height / 2 : 0;
  roundedBox(g, shaft, [0, shift, 0], mat, `${name} shaft`, 0.004, 1);
  roundedBox(g, base.size, [0, s * plateY + shift, 0], mat, `${name} base`, 0.004, 1);
  if (!upright) {
    cylinder(g, dowel.radius, dowel.height, [0, -shaft[1] / 2 - dowel.height / 2, 0], mat, `${name} dowel`, { segments: 8 });
  }
  return g;
}

/** The loose leg, origin at its centre, base plate at local +Y, foot (dowel) end at local -Y. Own material. */
export function createLeg() {
  const mat = new THREE.MeshStandardMaterial({ color: OAK, roughness: 0.7 });
  return legMesh(null, 'Leg', mat, false);
}

/** Centre of the hole on the upside-down tabletop, product frame. */
export function holePoint() { return new THREE.Vector3(...HOLE_POINT); }
/** Centre of the leg once fitted, upside-down frame. */
export function legPoint() { return new THREE.Vector3(...LEG_POINT); }

/** Shows the parts the table has at `stage` and sets `product.stage`. 'upright' and 'finished' also reset root rotation. */
export function setStage(product, stage) {
  const i = STAGES.indexOf(stage);
  if (i < 0) throw new Error(`Unknown stage ${stage}`);
  const root = product.root;
  const upright = i >= 3;
  const show = (name, v) => { const o = root.getObjectByName(name); if (o) o.visible = v; };
  UPSIDE.forEach((n) => show(n, false));
  ['TableTop', UPRIGHT_LEG_NAME].forEach((n) => show(n, false));
  if (!upright) {
    show('Tabletop', true);
    show('Hole 1', i >= 1);
    show('Leg', i >= 2);
  } else {
    root.rotation.set(0, 0, 0);
    ['TableTop', UPRIGHT_LEG_NAME].forEach((n) => show(n, true));
    const color = i === 4 ? WALNUT : OAK;
    product.data.materials.oak.color.setHex(OAK);
    product.data.materials.finish.color.setHex(color);
  }
  product.stage = stage;
}

/** A new table at `stage`, numbered `serial`: { root, serial, stage, data, dispose() } (Ports.js). */
export function createProduct({ stage = 'bare-top', serial } = {}) {
  const oak = new THREE.MeshStandardMaterial({ color: OAK, roughness: 0.7 });
  const finish = new THREE.MeshStandardMaterial({ color: OAK, roughness: 0.55 });
  const holeMat = new THREE.MeshStandardMaterial({ color: 0x2a1a10, roughness: 0.9 });
  const root = group(null, 'DiningTable');
  // Upside-down set (frame: origin at the centre of the face on the belt).
  roundedBox(root, TABLE.top.size, [0, 0.02, 0], oak, 'Tabletop', 0.003, 1);
  const top = root.getObjectByName('Tabletop');
  cylinder(top, 0.015, 0.002, [HOLE_POINT[0], 0.02 + 0.003, HOLE_POINT[2]], holeMat, 'Hole 1', { segments: 10 });
  legMesh(root, 'Leg', oak, false).position.set(...LEG_POINT);
  // Upright set (frame: origin at the bottom centre, leg feet on the belt).
  box(root, TABLE.top.size, UPRIGHT_TOP_POINT, finish, 'TableTop');
  legMesh(root, UPRIGHT_LEG_NAME, finish, true).position.set(...UPRIGHT_LEG_POINT);
  const product = productHandle(root, { serial, stage, data: { materials: { oak, finish, hole: holeMat } }, materials: [oak, finish, holeMat] });
  setStage(product, stage);
  return product;
}
