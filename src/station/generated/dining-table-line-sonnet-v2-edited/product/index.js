import * as THREE from 'three';
import { addMesh, box, canvasTexture, cylinder, group, lathe, roundedBox } from '../../../kit/Geometry.js';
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

function hash(i) {
  const s = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/** Grey-scale old, weathered wood: grain, knots, cracks, worn and stained patches. The material colour tints it. */
function oldWoodTexture() {
  return canvasTexture(512, 256, (ctx, w, h) => {
    ctx.fillStyle = '#f0f0f0';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 70; i += 1) {
      const y = hash(i) * h;
      const v = 150 + Math.floor(hash(i + 500) * 70);
      ctx.strokeStyle = `rgba(${v - 60},${v - 60},${v - 60},${0.15 + hash(i + 900) * 0.35})`;
      ctx.lineWidth = 0.6 + hash(i + 200) * 2.2;
      ctx.beginPath();
      for (let x = 0; x <= w; x += 16) {
        const yy = y + Math.sin(x * 0.012 + i) * 4 + Math.sin(x * 0.04 + i * 3) * 1.5;
        if (x === 0) ctx.moveTo(x, yy); else ctx.lineTo(x, yy);
      }
      ctx.stroke();
    }
    [[120, 70, 16], [350, 180, 20], [440, 50, 11]].forEach(([kx, ky, kr]) => {
      for (let r = kr; r > 2; r -= 3) {
        ctx.strokeStyle = `rgba(60,60,60,${0.25 + (kr - r) / kr * 0.4})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.ellipse(kx, ky, r * 2.2, r, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(40,40,40,0.8)';
      ctx.beginPath();
      ctx.ellipse(kx, ky, 4, 2.2, 0, 0, Math.PI * 2);
      ctx.fill();
    });
    for (let i = 0; i < 9; i += 1) {
      let x = hash(i + 1300) * w;
      let y = hash(i + 1400) * h;
      ctx.strokeStyle = 'rgba(30,30,30,0.7)';
      ctx.lineWidth = 0.8 + hash(i + 1500) * 1.2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let s = 0; s < 8; s += 1) {
        x += 10 + hash(i * 20 + s) * 22;
        y += (hash(i * 20 + s + 700) - 0.5) * 7;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    for (let i = 0; i < 14; i += 1) {
      const light = i % 2 === 0;
      ctx.fillStyle = light ? 'rgba(255,255,255,0.28)' : 'rgba(90,90,90,0.22)';
      ctx.beginPath();
      ctx.ellipse(hash(i + 1700) * w, hash(i + 1800) * h, 20 + hash(i + 1900) * 50, 6 + hash(i + 2000) * 16, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let i = 0; i < 500; i += 1) {
      const v = 120 + Math.floor(hash(i + 2100) * 130);
      ctx.fillStyle = `rgba(${v},${v},${v},0.35)`;
      ctx.fillRect(hash(i + 2200) * w, hash(i + 2300) * h, 2, 1);
    }
  });
}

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
  const half = shaft[1] / 2;
  const trunk = [[0, 0], [0.15, 0], [0.1, 0.02], [0.065, 0.05], [0.05, 0.09], [0.043, 0.14], [0.04, 0.22], [0.047, 0.3], [0.041, 0.36], [0.043, 0.44], [0.037, 0.5], [0.035, 0.56], [0.035, 0.68], [0, 0.68]]
    .map(([r, d]) => [r, s * (half - d) + shift]);
  lathe(g, trunk, [0, 0, 0], mat, `${name} shaft`, { segments: 14 });
  [[0.28, 0.045, 0, 0.022], [0.45, -0.02, 0.04, 0.02]].forEach(([d, x, z, k], i) => {
    const knot = addMesh(g, new THREE.SphereGeometry(k, 10, 8), mat, `${name} knot ${i + 1}`, [x, s * (half - d) + shift, z]);
    knot.scale.set(1, 1.4, 1);
  });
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
  const woodMap = oldWoodTexture();
  const topOak = new THREE.MeshStandardMaterial({ color: OAK, map: woodMap, roughness: 0.92 });
  const topFinish = new THREE.MeshStandardMaterial({ color: OAK, map: woodMap, roughness: 0.88 });
  roundedBox(root, TABLE.top.size, [0, 0.02, 0], topOak, 'Tabletop', 0.006, 2);
  const top = root.getObjectByName('Tabletop');
  cylinder(top, 0.015, 0.002, [HOLE_POINT[0], 0.02 + 0.003, HOLE_POINT[2]], holeMat, 'Hole 1', { segments: 10 });
  legMesh(root, 'Leg', oak, false).position.set(...LEG_POINT);
  // Upright set (frame: origin at the bottom centre, leg feet on the belt).
  const upTop = roundedBox(root, TABLE.top.size, UPRIGHT_TOP_POINT, topFinish, 'TableTop', 0.006, 2);
  upTop.onBeforeRender = () => { topFinish.color.copy(finish.color); };
  legMesh(root, UPRIGHT_LEG_NAME, finish, true).position.set(...UPRIGHT_LEG_POINT);
  const product = productHandle(root, { serial, stage, data: { materials: { oak, finish, hole: holeMat } }, materials: [oak, finish, holeMat, topOak, topFinish, woodMap] });
  setStage(product, stage);
  return product;
}
