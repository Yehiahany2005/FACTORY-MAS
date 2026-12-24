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
  leg: { size: [0.07, 0.71, 0.07], dowel: { radius: 0.015, height: 0.03 } },
});
/** Hole centres on the tabletop's upper face while upside down (product frame, y = 0.04). */
export const HOLE_POINTS = Object.freeze([[-0.7, 0.04, -0.3], [0.7, 0.04, -0.3], [0.7, 0.04, 0.3], [-0.7, 0.04, 0.3]]);
/** Where Leg_1..Leg_4 (centres) stand once fitted, upside-down frame. */
export const LEG_POINTS = Object.freeze([[0.6, 0.395, -0.25], [-0.6, 0.395, -0.25], [0.6, 0.395, 0.25], [-0.6, 0.395, 0.25]]);
export const UPRIGHT_NAMES = Object.freeze(['LegFL', 'LegFR', 'LegRL', 'LegRR']);
/** Where the upright legs' centres are (upright frame), in the order LegFL, LegFR, LegRL, LegRR. */
export const UPRIGHT_LEG_POINTS = Object.freeze([[-0.74, 0.355, 0.34], [0.74, 0.355, 0.34], [-0.74, 0.355, -0.34], [0.74, 0.355, -0.34]]);
export const UPRIGHT_TOP_POINT = Object.freeze([0, 0.73, 0]);

const UPSIDE = ['Tabletop', 'Hole 1', 'Hole 2', 'Hole 3', 'Hole 4', 'Leg_1', 'Leg_2', 'Leg_3', 'Leg_4'];

function legMesh(parent, name, mat, withDowel) {
  const g = group(parent, name);
  roundedBox(g, TABLE.leg.size, [0, 0, 0], mat, `${name} body`, 0.004, 1);
  if (withDowel) {
    const d = TABLE.leg.dowel;
    cylinder(g, d.radius, d.height, [0, -TABLE.leg.size[1] / 2 - d.height / 2, 0], mat, `${name} dowel`, { segments: 8 });
  }
  return g;
}

/** One loose leg (index 0..3 gives Leg_1..Leg_4), origin at its centre, foot (dowel) end at local -Y. Own material. */
export function createLeg(index) {
  const mat = new THREE.MeshStandardMaterial({ color: OAK, roughness: 0.7 });
  return legMesh(null, `Leg_${index + 1}`, mat, true);
}

/** Centre of hole `index` (0..3) on the upside-down tabletop, product frame. */
export function holePoint(index) { return new THREE.Vector3(...HOLE_POINTS[index]); }
/** Centre of leg `index` (0..3) once fitted, upside-down frame. */
export function legPoint(index) { return new THREE.Vector3(...LEG_POINTS[index]); }

/** Shows the parts the table has at `stage` and sets `product.stage`. 'upright' and 'finished' also reset root rotation. */
export function setStage(product, stage) {
  const i = STAGES.indexOf(stage);
  if (i < 0) throw new Error(`Unknown stage ${stage}`);
  const root = product.root;
  const upright = i >= 3;
  const show = (name, v) => { const o = root.getObjectByName(name); if (o) o.visible = v; };
  UPSIDE.forEach((n) => show(n, false));
  ['TableTop', ...UPRIGHT_NAMES].forEach((n) => show(n, false));
  if (!upright) {
    show('Tabletop', true);
    for (let k = 1; k <= 4; k += 1) {
      show(`Hole ${k}`, i >= 1);
      show(`Leg_${k}`, i >= 2);
    }
  } else {
    root.rotation.set(0, 0, 0);
    ['TableTop', ...UPRIGHT_NAMES].forEach((n) => show(n, true));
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
  HOLE_POINTS.forEach((p, k) => {
    cylinder(top, 0.015, 0.002, [p[0], 0.02 + 0.003, p[2]], holeMat, `Hole ${k + 1}`, { segments: 10 });
  });
  LEG_POINTS.forEach((p, k) => {
    const leg = legMesh(root, `Leg_${k + 1}`, oak, true);
    leg.position.set(...p);
  });
  // Upright set (frame: origin at the bottom centre, leg feet on the belt).
  box(root, TABLE.top.size, UPRIGHT_TOP_POINT, finish, 'TableTop');
  UPRIGHT_NAMES.forEach((n, k) => {
    const leg = legMesh(root, n, finish, false);
    leg.position.set(...UPRIGHT_LEG_POINTS[k]);
  });
  const product = productHandle(root, { serial, stage, data: { materials: { oak, finish, hole: holeMat } }, materials: [oak, finish, holeMat] });
  setStage(product, stage);
  return product;
}
