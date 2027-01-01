import * as THREE from 'three';
import { disposeTree, group } from '../../../kit/Geometry.js';
import { productHandle } from '../../../kit/Ports.js';
import {
  COLORS, buildFrame, createLongTube, createPassTag, mats,
} from './parts.js';

import * as parts from './parts.js';

export const CUT_TUBES = parts.CUT_TUBES;
export const SMALL_PARTS = parts.SMALL_PARTS;
export const JOINTS = parts.JOINTS;
/** Radius of every frame tube, and the product's own materials (a bead a station lays is the same steel). */
export const TUBE_RADIUS = parts.TUBE_RADIUS;
export const productMaterials = parts.mats;
export const createCutTube = parts.createCutTube;
export const createSmallPart = parts.createSmallPart;
export const createBead = parts.createBead;
export const createTubeTray = parts.createTubeTray;
export const createPaintedFrame = parts.createPaintedFrame;
export const createWheel = parts.createWheel;
export const createPedal = parts.createPedal;
export const createChain = parts.createChain;
export const createBrake = parts.createBrake;
export const createSeat = parts.createSeat;
export const createHandlebar = parts.createHandlebar;

/**
 * The line's product: a BMX bike. Product only (no machines, no motion): a station changes it by calling
 * setStage / setPaint or by attaching the loose parts it makes. See PRODUCT.md.
 */
export const PRODUCT_ID = 'BmxBike';
export const STAGES = Object.freeze(['long-tubes', 'cut-set', 'welded', 'painted', 'assembled', 'tested']);
export const SIZE = Object.freeze([1.5, 0.95, 0.72]);
/** The two paint colours a bike gets: booth A blue, booth B red. */
export const PAINT_COLORS = Object.freeze({ blue: COLORS.blue, red: COLORS.red });

/** Where each part of the finished bike stands: the assembled and tested frame (origin under the bottom bracket, on the ground). */
export const BIKE = Object.freeze({
  bottomBracket: [0, 0.27, 0],
  wheelY: 0.254,
  wheelX: 0.5,
  parts: {
    PaintedFrame: { at: [0, 0.27, 0], yaw: 0 },
    RearWheel: { at: [-0.5, 0.254, 0], yaw: 0 },
    FrontWheel: { at: [0.5, 0.254, 0], yaw: 0 },
    LeftPedal: { at: [0.1, 0.27, 0.175], yaw: 0 },
    RightPedal: { at: [-0.1, 0.27, -0.175], yaw: 0 },
    Chain: { at: [-0.25, 0.27, -0.08], yaw: 0 },
    RearBrake: { at: [-0.317, 0.497, 0], yaw: 0 },
    FrontBrake: { at: [0.46, 0.545, 0], yaw: 0 },
    Seat: { at: [-0.2, 0.57, 0], yaw: 0 },
    Handlebar: { at: [0.405, 0.675, 0], yaw: 90 },
    PassTag: { at: [0.1, 0.5, 0.032], yaw: 0 },
  },
});
/** The welded and painted frame hangs from the hook point (origin = middle of the top tube). */
export const HOOK_FRAME = Object.freeze({ at: [0, -0.13, 0], inner: [-0.04, -0.18, 0] });
/** Where the overhead hook holds the bike, in its root's frame: the top tube, straight above the middle of its weight. */
export const HOOK_POINT = Object.freeze({ welded: [0, 0, 0], painted: [0, 0, 0], assembled: [0.04, 0.58, 0], tested: [0.04, 0.58, 0] });
/** Where the tray's tubes lie in the tray frame (origin: middle of the tray's underside). */
export const TRAY = Object.freeze({ size: [0.8, 0.1, 0.4] });

function pose(object, { at, yaw = 0, swing = 0 }) {
  object.position.set(...at);
  object.rotation.set(0, THREE.MathUtils.degToRad(yaw), THREE.MathUtils.degToRad(swing), 'YZX');
  return object;
}

function placed(make, key) {
  return () => pose(make(), BIKE.parts[key]);
}

function frameFork(product) {
  const g = group(null, 'FrameFork');
  g.position.set(...HOOK_FRAME.at);
  const inner = group(g, 'Frame tubes', HOOK_FRAME.inner);
  buildFrame(inner, product.data.paintMaterial);
  return g;
}

function longTubes() {
  return [
    { name: 'LongTube1', make: () => { const t = createLongTube('LongTube1', 1.45); t.position.set(0, 0.014, -0.1); return t; } },
    { name: 'LongTube2', make: () => { const t = createLongTube('LongTube2', 1.5); t.position.set(0, 0.014, 0.1); return t; } },
  ];
}

function wanted(product, stage) {
  const bikeParts = [
    ['PaintedFrame', placed(() => parts.createPaintedFrame(product.data.colour), 'PaintedFrame')],
    ['RearWheel', placed(() => parts.createWheel('RearWheel'), 'RearWheel')],
    ['FrontWheel', placed(() => parts.createWheel('FrontWheel'), 'FrontWheel')],
    ['LeftPedal', placed(() => parts.createPedal('LeftPedal'), 'LeftPedal')],
    ['RightPedal', placed(() => parts.createPedal('RightPedal'), 'RightPedal')],
    ['Chain', placed(parts.createChain, 'Chain')],
    ['RearBrake', placed(() => parts.createBrake('RearBrake'), 'RearBrake')],
    ['FrontBrake', placed(() => parts.createBrake('FrontBrake'), 'FrontBrake')],
    ['Seat', placed(parts.createSeat, 'Seat')],
    ['Handlebar', placed(parts.createHandlebar, 'Handlebar')],
  ].map(([name, make]) => ({ name, make }));
  switch (stage) {
    case 'long-tubes': return longTubes();
    case 'cut-set': return [
      { name: 'TubeTray', make: () => parts.createTubeTray('TubeTray') },
      ...parts.CUT_TUBES.map((t) => ({ name: t.id, make: () => pose(parts.createCutTube(t.id), { at: t.at }) })),
    ];
    case 'welded': case 'painted': return [{ name: 'FrameFork', make: () => frameFork(product) }];
    case 'assembled': return bikeParts;
    case 'tested': return [...bikeParts, { name: 'PassTag', make: placed(createPassTag, 'PassTag') }];
    default: throw new Error(`Unknown stage ${stage}`);
  }
}

/** The colour the unit is painted in ('red' or 'blue'): set by the booth that sprays it, kept at every later stage. */
export function setColour(product, colour) {
  product.data.colour = colour === 'blue' ? 'blue' : 'red';
}

/** Blends the frame's paint: 0 bare silver steel, 1 glossy bright in the unit's colour (FrameFork of the welded / painted stages). */
export function setPaint(product, amount) {
  const t = THREE.MathUtils.clamp(amount, 0, 1);
  const material = product.data.paintMaterial;
  material.color.set(COLORS.silver).lerp(new THREE.Color(COLORS[product.data.colour]), t);
  material.metalness = 0.8 - 0.5 * t;
  material.roughness = 0.35 - 0.2 * t;
  product.data.paint = t;
}

/** Removes (and frees) the part named `name` from the product, if it has one. */
export function removePart(product, name) {
  const part = product.root.children.find((child) => child.name === name);
  if (part) disposeTree(part);
}

/** Shows exactly the parts the product has at `stage`: parts already there stay, the others come or go. */
export function setStage(product, stage) {
  const list = wanted(product, stage);
  const names = new Set(list.map((entry) => entry.name));
  [...product.root.children].filter((child) => !names.has(child.name)).forEach((child) => disposeTree(child));
  list.forEach(({ name, make }) => {
    const existing = product.root.children.find((child) => child.name === name);
    if (existing) existing.visible = true;
    else product.root.add(make());
  });
  setPaint(product, stage === 'painted' ? 1 : 0);
  product.data.hook = HOOK_POINT[stage] ?? null;
  product.stage = stage;
}

/** A new bike at `stage`, numbered `serial`: { root, serial, stage, data, dispose() } (Ports.js). */
export function createProduct({ stage = 'long-tubes', serial, colour = 'red' } = {}) {
  const paintMaterial = new THREE.MeshStandardMaterial({ color: COLORS.silver, metalness: 0.8, roughness: 0.35 });
  paintMaterial.name = 'Frame paint';
  const root = group(null, PRODUCT_ID);
  const product = productHandle(root, { serial, stage, data: { paintMaterial, paint: 0, colour: colour === 'blue' ? 'blue' : 'red' }, materials: [paintMaterial] });
  mats();
  setStage(product, stage);
  return product;
}
