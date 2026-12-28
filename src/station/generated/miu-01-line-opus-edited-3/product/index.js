import * as THREE from 'three';
import { addMesh, box, cylinder, disposeTree, group, roundedBox, roundedBoxGeometry } from '../../../kit/Geometry.js';
import { textLabel } from '../../../kit/Materials.js';
import { productHandle } from '../../../kit/Ports.js';

/**
 * The MIU 01 line's product: a red toy coupe (MiuCar) that is molded, painted, assembled, boxed,
 * packed 4 to a carton and stacked 16 cartons to a wrapped pallet. Product only: no machines, no
 * motion. A product changes only when a station calls setStage() (or attaches a part made here).
 *
 * Frames (each stage family keeps the frame its station spec gives):
 *   raw … assembled : origin at the middle of the car's underside, on the belt. +X the car's nose
 *                     (flow), +Y up, +Z the car's left (operator) side.
 *   boxed           : origin at the middle of the box's (black base's) underside.
 *   cartoned        : origin at the middle of the carton's underside.
 *   palletized      : origin at the middle of the pallet's TOP deck (ST6's frame).
 *   moved, stored   : origin at the middle of the pallet's underside (ST7, ST8).
 * The root group is always named 'MiuCar'.
 */
export const STAGES = Object.freeze(['raw', 'body', 'painted', 'assembled', 'boxed', 'cartoned', 'palletized', 'moved', 'stored']);

const PI2 = Math.PI / 2;
const has = typeof document !== 'undefined';

/** The car's numbers (product frame of the car stages, metres). */
export const CAR = Object.freeze({
  size: [0.12, 0.035, 0.05],
  bodyAt: [0, 0.0175, 0],
  shoulder: 0.022,
  roof: 0.035,
  cabin: { size: [0.06, 0.013, 0.03], x: -0.005 },
  wheel: { radius: 0.011, width: 0.01 },
  colors: { gray: 0x8a8d90, red: 0xd0101c, white: 0xf5f5f5 },
});

/** Every car part: its size and where its origin sits in the car frame when fitted. */
export const CAR_PARTS = Object.freeze({
  Stripes: { size: [0.11, 0.006, 0.042], at: [0, 0.0335, 0] },
  RoofText: { size: [0.05, 0.003, 0.022], at: [-0.01, 0.0365, 0] },
  WindowInsert: { size: [0.07, 0.012, 0.044], at: [-0.005, 0.028, 0] },
  WheelFrontNear: { size: [0.022, 0.022, 0.01], at: [0.034, 0.011, 0.022] },
  WheelFrontFar: { size: [0.022, 0.022, 0.01], at: [0.034, 0.011, -0.022] },
  WheelRearNear: { size: [0.022, 0.022, 0.01], at: [-0.034, 0.011, 0.022] },
  WheelRearFar: { size: [0.022, 0.022, 0.01], at: [-0.034, 0.011, -0.022] },
  HeadlightNear: { size: [0.008, 0.01, 0.012], at: [0.058, 0.014, 0.016] },
  HeadlightFar: { size: [0.008, 0.01, 0.012], at: [0.058, 0.014, -0.016] },
  TaillightNear: { size: [0.008, 0.01, 0.012], at: [-0.058, 0.014, 0.016] },
  TaillightFar: { size: [0.008, 0.01, 0.012], at: [-0.058, 0.014, -0.016] },
  Spoiler: { size: [0.016, 0.012, 0.044], at: [-0.05, 0.029, 0] },
});

const PAINTED_PARTS = ['Stripes', 'RoofText'];
const ASSEMBLY_PARTS = Object.keys(CAR_PARTS).filter((id) => !PAINTED_PARTS.includes(id));

/** The box (boxed stage frame). */
export const BOX = Object.freeze({
  size: [0.15, 0.07, 0.08],
  base: { size: [0.15, 0.01, 0.08], at: [0, 0.005, 0] },
  cover: { size: [0.15, 0.06, 0.08], at: [0, 0.04, 0] },
  carAt: [0, 0.0275, 0],
});

/** The carton (cartoned stage frame). Boxed cars lie across X, their long side along Z. */
export const CARTON = Object.freeze({
  size: [0.17, 0.16, 0.18],
  at: [0, 0.08, 0],
  tape: { size: [0.17, 0.003, 0.048], at: [0, 0.1615, 0] },
  boxedCar: { size: [0.08, 0.07, 0.15] },
  slots: [[-0.042, 0.038, 0], [0.042, 0.038, 0], [-0.042, 0.108, 0], [0.042, 0.108, 0]],
});

/** The pallet load. `slots` and `at` values are in ST6's frame (origin on the deck top). */
export const PALLET = Object.freeze({
  size: [1.2, 0.144, 0.8],
  deckTop: 0.144,
  at: [0, -0.072, 0],
  carton: { size: [0.18, 0.16, 0.17] },
  slotX: [-0.27, -0.09, 0.09, 0.27],
  slotZ: [-0.285, -0.095, 0.095, 0.285],
  cartonY: 0.08,
  film: { size: [0.78, 0.18, 0.8], at: [0, 0.09, 0] },
  layerAtUnderside: [0, 0.224, 0],
});

// ---------------------------------------------------------------- materials (shared, never disposed)
let shared = null;
function std(color, roughness = 0.6, metalness = 0, extra = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
}
function texture(options) {
  return has ? textLabel(options) : null;
}
function materials() {
  if (shared) return shared;
  const cartonSide = texture({ width: 256, height: 256, background: '#a87a4a', color: '#111', lines: [{ text: 'MIU', size: 120, y: 0.5 }] });
  const roofText = texture({ width: 256, height: 112, background: 'rgba(0,0,0,0)', color: '#ffffff', lines: [{ text: 'MIU 01', size: 84, y: 0.52 }] });
  const label = texture({ width: 256, height: 180, background: '#ffffff', color: '#111', border: '#111', lines: [{ text: 'MIU 01', size: 52, y: 0.25 }, { text: '64 PCS · 16 CTN', size: 30, y: 0.52 }, { text: '|||| ||| || |||| | |||', size: 40, y: 0.8, bold: false }] });
  const tag = texture({ width: 256, height: 128, background: '#1f9d55', color: '#ffffff', lines: [{ text: 'STORED', size: 64, y: 0.5 }] });
  const hidden = new THREE.MeshBasicMaterial({ visible: false });
  const cardboard = std(0xa87a4a, 0.95);
  const cardboardSide = std(0xffffff, 0.95, 0, { map: cartonSide, color: cartonSide ? 0xffffff : 0xa87a4a });
  cardboardSide.side = THREE.DoubleSide;
  const cardboardInside = std(0x9a6e40, 0.95, 0, { side: THREE.DoubleSide });
  shared = {
    hidden,
    gray: std(CAR.colors.gray, 0.92),
    red: std(CAR.colors.red, 0.22, 0.15),
    white: std(CAR.colors.white, 0.3),
    roofText: std(0xffffff, 0.55, 0, { map: roofText, transparent: false, alphaTest: roofText ? 0.5 : 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    glass: std(0x16202c, 0.08, 0.3),
    tyre: std(0x141414, 0.9),
    rim: std(0xc8ccd0, 0.3, 0.85),
    headlight: std(0xffffff, 0.1, 0, { emissive: 0x666666 }),
    taillight: std(0xc4001a, 0.15, 0, { emissive: 0x300000 }),
    taillightGlow: std(0xff2a3a, 0.2, 0, { emissive: 0xff1020, emissiveIntensity: 0.7 }),
    reverseLamp: std(0xf2f2f2, 0.15, 0, { emissive: 0x555555 }),
    blackPlastic: std(0x111111, 0.5),
    base: std(0x121212, 0.6),
    cover: std(0xffffff, 0.05, 0, { transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide }),
    packed: std(0xd8dde2, 0.2, 0, { transparent: true, opacity: 0.5 }),
    pellets: std(0x9a9da0, 0.8),
    cardboard,
    // Box faces: +x, -x, +y, -y, +z, -z.
    cartonOpen: [cardboardSide, cardboardSide, hidden, cardboardInside, cardboardSide, cardboardSide],
    cartonClosed: [cardboardSide, cardboardSide, cardboard, cardboard, cardboardSide, cardboardSide],
    flap: std(0xa87a4a, 0.95, 0, { side: THREE.DoubleSide }),
    tape: std(0xd9b98a, 0.35),
    wood: std(0xd8b98a, 0.85),
    film: std(0xe8f4ff, 0.1, 0, { transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide }),
    label: std(0xffffff, 0.6, 0, { map: label }),
    tag: std(tag ? 0xffffff : 0x1f9d55, 0.6, 0, { map: tag }),
  };
  return shared;
}

// ---------------------------------------------------------------- car parts
const sub = (a, b) => a.map((value, index) => value - b[index]);

const BODY_BEVEL = 0.002;

function bodyShape() {
  // Side outline (x, y) in the car frame: flat underside with two round wheel arches, curved nose and tail.
  const shape = new THREE.Shape();
  shape.moveTo(-0.0215, 0);
  shape.lineTo(0.0215, 0);
  shape.absellipse(0.034, 0, 0.0125, 0.0225, Math.PI, 0, true);
  shape.quadraticCurveTo(0.06, 0, 0.06, 0.007);
  shape.bezierCurveTo(0.06, 0.016, 0.056, 0.022, 0.046, 0.022);
  shape.bezierCurveTo(0.034, 0.022, 0.028, 0.035, 0.012, 0.035);
  shape.lineTo(-0.03, 0.035);
  shape.bezierCurveTo(-0.045, 0.035, -0.056, 0.024, -0.06, 0.007);
  shape.quadraticCurveTo(-0.06, 0, -0.0465, 0);
  shape.absellipse(-0.034, 0, 0.0125, 0.0225, Math.PI, 0, true);
  shape.closePath();
  return shape;
}

function narrowTop(geometry) {
  // The upper body narrows towards the roof, so the shell reads as one curved piece.
  const position = geometry.getAttribute('position');
  for (let index = 0; index < position.count; index += 1) {
    const y = position.getY(index) + CAR.bodyAt[1];
    const t = Math.min(1, Math.max(0, (y - 0.02) / 0.015));
    position.setZ(index, position.getZ(index) * (1 - 0.15 * t));
  }
  geometry.computeVertexNormals();
  return geometry;
}

function roundedExtrude(shape, width) {
  const depth = width - 2 * BODY_BEVEL;
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: BODY_BEVEL,
    bevelSize: BODY_BEVEL,
    bevelOffset: -BODY_BEVEL,
    bevelSegments: 3,
    curveSegments: 12,
  });
  geometry.translate(0, -CAR.bodyAt[1], -depth / 2);
  return geometry;
}

/** Joins non-indexed geometries (position, normal, uv) into one. */
function mergeFlat(geometries) {
  const merged = new THREE.BufferGeometry();
  [['position', 3], ['normal', 3], ['uv', 2]].forEach(([name, size]) => {
    const arrays = geometries.map((geometry) => geometry.getAttribute(name).array);
    const data = new Float32Array(arrays.reduce((total, array) => total + array.length, 0));
    let offset = 0;
    arrays.forEach((array) => { data.set(array, offset); offset += array.length; });
    merged.setAttribute(name, new THREE.BufferAttribute(data, size));
  });
  return merged;
}

function makeBody(mat) {
  // One piece: the curved shell and the block between the arches (0.034 wide), merged.
  const parts = [
    narrowTop(roundedExtrude(bodyShape(), CAR.size[2])),
    roundedBoxGeometry([0.112, 0.0195, 0.034], 0.004, 2).toNonIndexed().translate(0, 0.00975 - CAR.bodyAt[1], 0),
  ];
  const geometry = mergeFlat(parts);
  parts.forEach((part) => part.dispose());
  return addMesh(null, geometry, mat, 'Body');
}

function stripeGeometry() {
  const top = [[0.055, 0.0195], [0.046, 0.022], [0.036, 0.0235], [0.028, 0.028], [0.02, 0.0335], [0.012, 0.035], [-0.03, 0.035], [-0.042, 0.0335], [-0.05, 0.028], [-0.055, 0.0205]];
  const y0 = CAR_PARTS.Stripes.at[1];
  const shape = new THREE.Shape();
  top.forEach(([x, y], index) => (index ? shape.lineTo(x, y + 0.002 - y0) : shape.moveTo(x, y + 0.002 - y0)));
  [...top].reverse().forEach(([x, y]) => shape.lineTo(x, y - 0.001 - y0));
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: 0.008, bevelEnabled: false });
  geometry.translate(0, 0, -0.004);
  return geometry;
}

function windowGeometry() {
  const [l, , w] = CAR_PARTS.WindowInsert.size;
  const rect = (path, a, b) => { path.moveTo(-a / 2, -b / 2); path.lineTo(a / 2, -b / 2); path.lineTo(a / 2, b / 2); path.lineTo(-a / 2, b / 2); path.closePath(); return path; };
  const shape = rect(new THREE.Shape(), l, w);
  shape.holes.push(rect(new THREE.Path(), 0.062, 0.032));
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: CAR_PARTS.WindowInsert.size[1], bevelEnabled: false });
  geometry.rotateX(-PI2);
  geometry.translate(0, -CAR_PARTS.WindowInsert.size[1] / 2, 0);
  return geometry;
}

/**
 * One loose car part, named by its id (a key of CAR_PARTS), at the origin and unturned: the station
 * carries it, then attaches it to the product (its fitted place is CAR_PARTS[id].at, car frame).
 */
export function createCarPart(id) {
  const m = materials();
  if (id === 'Stripes') {
    const stripes = group(null, 'Stripes');
    addMesh(stripes, stripeGeometry(), m.white, 'Stripe near', [0, 0, 0.017]);
    addMesh(stripes, stripeGeometry(), m.white, 'Stripe far', [0, 0, -0.017]);
    return stripes;
  }
  if (id === 'RoofText') {
    const [length, thickness, width] = CAR_PARTS.RoofText.size;
    const letters = new THREE.PlaneGeometry(length, width);
    letters.rotateX(-PI2);
    letters.translate(0, -thickness / 2 + 0.0001, 0);
    return addMesh(null, letters, m.roofText, 'RoofText', [0, 0, 0], { castShadow: false });
  }
  if (id === 'WindowInsert') return addMesh(null, windowGeometry(), m.glass, 'WindowInsert');
  if (id.startsWith('Wheel')) {
    const wheel = group(null, id);
    cylinder(wheel, CAR.wheel.radius, CAR.wheel.width, [0, 0, 0], m.tyre, `${id} tyre`, { axis: 'z', segments: 32 });
    const side = id.endsWith('Near') ? 1 : -1;
    cylinder(wheel, 0.0078, 0.0012, [0, 0, side * 0.0046], m.rim, `${id} rim`, { axis: 'z', segments: 32 });
    cylinder(wheel, 0.0064, 0.0004, [0, 0, side * 0.0051], m.blackPlastic, `${id} rim recess`, { axis: 'z', segments: 32 });
    for (let spoke = 0; spoke < 5; spoke += 1) {
      const angle = (spoke * 2 * Math.PI) / 5 + PI2;
      const piece = box(wheel, [0.0072, 0.0013, 0.0006], [Math.cos(angle) * 0.0036, Math.sin(angle) * 0.0036, side * 0.0055], m.rim, `${id} spoke ${spoke + 1}`);
      piece.rotation.z = angle;
    }
    cylinder(wheel, 0.002, 0.0008, [0, 0, side * 0.0056], m.rim, `${id} hub`, { axis: 'z', segments: 16 });
    return wheel;
  }
  if (id.startsWith('Headlight')) return box(null, CAR_PARTS[id].size, [0, 0, 0], m.headlight, id);
  if (id.startsWith('Taillight')) {
    const light = group(null, id);
    roundedBox(light, CAR_PARTS[id].size, [0, 0, 0], m.taillight, `${id} lens`, 0.002, 2);
    box(light, [0.0008, 0.0028, 0.0098], [-0.0036, 0.0022, 0], m.taillightGlow, `${id} light bar`);
    box(light, [0.0008, 0.0026, 0.0045], [-0.0036, -0.0028, 0.0025], m.reverseLamp, `${id} reverse lamp`);
    return light;
  }
  if (id === 'Spoiler') {
    const spoiler = group(null, 'Spoiler');
    box(spoiler, [0.016, 0.003, 0.044], [0, 0.0045, 0], m.blackPlastic, 'Spoiler wing');
    box(spoiler, [0.004, 0.009, 0.004], [0, -0.0015, 0.014], m.blackPlastic, 'Spoiler post near');
    box(spoiler, [0.004, 0.009, 0.004], [0, -0.0015, -0.014], m.blackPlastic, 'Spoiler post far');
    return spoiler;
  }
  throw new Error(`MiuCar has no car part '${id}'`);
}

const CAR_STAGE_PARTS = {
  body: [],
  painted: PAINTED_PARTS,
  assembled: [...PAINTED_PARTS, ...ASSEMBLY_PARTS],
};

/** Puts the CarBody group into the state of a car stage: finish and fitted parts. */
function shapeCar(root, carBody, stage) {
  const m = materials();
  const body = carBody.getObjectByName('Body');
  const finish = stage === 'body' ? m.gray : m.red;
  body.traverse((object) => { if (object.isMesh) object.material = finish; });
  const wanted = CAR_STAGE_PARTS[stage];
  Object.keys(CAR_PARTS).forEach((id) => {
    let part = root.getObjectByName(id);
    if (!wanted.includes(id)) {
      if (part) disposeTree(part);
      return;
    }
    part ??= createCarPart(id);
    carBody.add(part);
    part.position.set(...sub(CAR_PARTS[id].at, CAR.bodyAt));
    part.rotation.set(0, 0, 0);
  });
}

/**
 * One loose CarBody group (origin at the car's bounding-box centre), as the car is at `stage`
 * ('body' gray and bare, 'painted', or 'assembled' with every part): ST1 makes it in the mould.
 */
export function createCarBody(stage = 'body') {
  const carBody = group(null, 'CarBody');
  carBody.add(makeBody(materials().gray));
  shapeCar(carBody, carBody, stage);
  return carBody;
}

// ---------------------------------------------------------------- box
/** One loose black base, named 'BlackBase' (origin at its centre). */
export function createBlackBase() {
  const base = group(null, 'BlackBase');
  roundedBox(base, [0.15, 0.006, 0.08], [0, -0.002, 0], materials().base, 'Base plate', 0.003, 1);
  box(base, [0.14, 0.004, 0.07], [0, 0.003, 0], materials().base, 'Base rim');
  return base;
}

/** One loose clear cover, named 'ClearCover' (origin at its centre, open side down). */
export function createClearCover() {
  const m = materials();
  const cover = addMesh(null, new THREE.BoxGeometry(...BOX.cover.size), [m.cover, m.cover, m.cover, m.hidden, m.cover, m.cover], 'ClearCover', [0, 0, 0], { castShadow: false });
  return cover;
}

// ---------------------------------------------------------------- carton
/**
 * Folds the carton's four top flaps: `closed` 0 = splayed 60° out (as erected), 1 = flat shut.
 * `carton` is the Carton group (createCarton(), or product.root.getObjectByName('Carton')).
 */
export function setCartonFlaps(carton, closed) {
  const t = Math.min(1, Math.max(0, closed));
  const open = (1 - t) * (Math.PI / 2 + Math.PI / 3);
  carton.getObjectByName('Flap long near').rotation.x = open;
  carton.getObjectByName('Flap long far').rotation.x = -open;
  carton.getObjectByName('Flap short right').rotation.z = -open;
  carton.getObjectByName('Flap short left').rotation.z = open;
}

/** One loose carton, named 'Carton' (origin at its centre), erected with its top flaps open. */
export function createCarton() {
  const m = materials();
  const [l, h, w] = CARTON.size;
  const carton = group(null, 'Carton');
  addMesh(carton, new THREE.BoxGeometry(l, h, w), m.cartonOpen, 'Carton shell');
  const hinge = (name, position, size, offset) => {
    const pivot = group(carton, name, position);
    box(pivot, size, offset, m.flap, `${name} board`);
  };
  hinge('Flap long near', [0, h / 2, w / 2], [l, 0.002, w / 2], [0, 0, -w / 4]);
  hinge('Flap long far', [0, h / 2, -w / 2], [l, 0.002, w / 2], [0, 0, w / 4]);
  hinge('Flap short right', [l / 2, h / 2 + 0.002, 0], [l / 2, 0.002, w], [-l / 4, 0, 0]);
  hinge('Flap short left', [-l / 2, h / 2 + 0.002, 0], [l / 2, 0.002, w], [l / 4, 0, 0]);
  setCartonFlaps(carton, 0);
  return carton;
}

/** One loose strip of tape, named 'Tape' (origin at its centre, running along X). */
export function createTape() {
  return box(null, CARTON.tape.size, [0, 0, 0], materials().tape, 'Tape');
}

/**
 * Wraps a group made at `root`'s `offset` (turned so `root`'s X becomes the group's Z) and takes
 * the root's contents into it, keeping their world place; the group replaces the root in the scene.
 */
function wrapAs(product, name, offsetY) {
  const { root } = product;
  const part = group(root, name, [0, offsetY, 0]);
  part.rotation.y = PI2;
  const inner = group(part, `${name} contents`);
  root.children.filter((child) => child !== part).forEach((child) => inner.attach(child));
  if (root.parent) {
    root.parent.attach(part);
    root.removeFromParent();
  } else {
    part.removeFromParent();
    part.position.set(0, 0, 0);
    part.rotation.set(0, 0, 0);
    inner.position.set(0, -offsetY, 0);
    inner.rotation.set(0, -PI2, 0);
  }
  return part;
}

/**
 * Turns a boxed product into the loose part 'BoxedCar_<index>' (index 1…4): a group with its
 * origin at the box's centre and the box's long side along its local Z. It takes the product's
 * place in the world (in its root's parent) and the product's root is left empty: don't put that
 * product on: it is spent.
 */
export function toBoxedCar(product, index) {
  return wrapAs(product, `BoxedCar_${index}`, BOX.size[1] / 2);
}

/** One fresh loose boxed car 'BoxedCar_<index>' (as toBoxedCar, for a station on its own). */
export function createBoxedCar(index) {
  return toBoxedCar(createProduct({ stage: 'boxed', serial: 0 }), index);
}

/** Once sealed, a boxed car is drawn as one plain box (the cars inside a carton are not seen). */
function packBoxedCar(part) {
  if (part.userData.packed) return;
  [...part.children].forEach((child) => disposeTree(child));
  box(part, CARTON.boxedCar.size, [0, 0, 0], materials().packed, `${part.name} packed`);
  part.userData.packed = true;
}

// ---------------------------------------------------------------- pallet
/** One loose wooden pallet, named 'Pallet' (origin at its centre; holds 'WoodPallet'). */
export function createPallet() {
  const m = materials();
  const pallet = group(null, 'Pallet');
  const wood = group(pallet, 'WoodPallet');
  [-0.35, 0, 0.35].forEach((z, i) => box(wood, [1.2, 0.022, 0.1], [0, -0.061, z], m.wood, `Bottom board ${i + 1}`));
  let n = 0;
  [-0.5275, 0, 0.5275].forEach((x) => [-0.35, 0, 0.35].forEach((z) => { n += 1; box(wood, [0.145, 0.078, 0.1], [x, -0.011, z], m.wood, `Block ${n}`); }));
  [-0.5275, 0, 0.5275].forEach((x, i) => box(wood, [0.145, 0.022, 0.8], [x, 0.039, 0], m.wood, `Stringer board ${i + 1}`));
  [[-0.3275, 0.145], [-0.16, 0.1], [0, 0.145], [0.16, 0.1], [0.3275, 0.145]].forEach(([z, w], i) => box(wood, [1.2, 0.022, w], [0, 0.061, z], m.wood, `Deck board ${i + 1}`));
  return pallet;
}

const cartonId = (index) => `Carton${String(index).padStart(2, '0')}`;

function closedCarton(parent, name) {
  const m = materials();
  addMesh(parent, new THREE.BoxGeometry(...CARTON.size), m.cartonClosed, `${name} box`);
  box(parent, [CARTON.size[0], 0.003, 0.048], [0, CARTON.size[1] / 2 + 0.0015, 0], m.tape, `${name} tape`);
}

/**
 * Turns a cartoned product into the loose pallet carton 'Carton<NN>' (index 1…16, 'Carton01'):
 * origin at the carton's centre, its 18 cm side along its local X (the carton is turned 90° in it).
 * It takes the product's place in the world (turned so it looks the same) and the product is
 * spent, as with toBoxedCar. Its four boxed cars are dropped (not drawn on a pallet).
 */
export function toPalletCarton(product, index) {
  const name = cartonId(index);
  const part = wrapAs(product, name, CARTON.size[1] / 2);
  const inner = part.getObjectByName(`${name} contents`);
  [...inner.children].forEach((child) => disposeTree(child));
  closedCarton(inner, name);
  return part;
}

/** One fresh loose pallet carton 'Carton<NN>' (closed, taped, 18 cm side along X). */
export function createPalletCarton(index) {
  const name = cartonId(index);
  const part = group(null, name);
  const inner = group(part, `${name} contents`);
  inner.rotation.y = -PI2;
  closedCarton(inner, name);
  return part;
}

/** Where pallet carton `index` (1…16) stands, its centre in the palletized (deck-top) frame. */
export function cartonSlot(index) {
  const i = index - 1;
  return new THREE.Vector3(PALLET.slotX[i % 4], PALLET.cartonY, PALLET.slotZ[Math.floor(i / 4)]);
}

/** The StretchFilm group (origin at its centre) with its wrap grown to `amount` 0…1 from the bottom. */
function makeFilm() {
  const film = group(null, 'StretchFilm');
  const [l, h, w] = PALLET.film.size;
  const geometry = new THREE.BoxGeometry(l, h, w);
  geometry.translate(0, h / 2, 0);
  addMesh(film, geometry, materials().film, 'Stretch film wrap', [0, -h / 2, 0], { castShadow: false });
  return film;
}

/**
 * Wraps the pallet load: the film grows from the bottom, `amount` 0…1 (1 is fully wrapped and
 * closed over the top). Makes the StretchFilm if the product has none yet.
 */
export function setFilm(product, amount) {
  let film = product.root.getObjectByName('StretchFilm');
  if (!film) {
    film = makeFilm();
    const holder = product.root.getObjectByName('WrappedPallet') ?? product.root;
    holder.add(film);
    film.position.set(0, holder === product.root ? PALLET.film.at[1] : PALLET.film.at[1] + PALLET.deckTop, 0);
  }
  film.getObjectByName('Stretch film wrap').scale.y = Math.max(0.001, Math.min(1, amount));
}

// ---------------------------------------------------------------- stages
function ensure(root, name, make, parent, at) {
  let object = root.getObjectByName(name);
  object ??= make();
  if (object.parent !== parent) parent.add(object);
  object.position.set(...at);
  object.rotation.set(0, 0, 0);
  object.scale.set(1, 1, 1);
  return object;
}

/** Removes (and frees) every child of `holder` not in `keep`. */
function prune(holder, keep) {
  [...holder.children].filter((child) => !keep.includes(child)).forEach((child) => disposeTree(child));
}

function shapeRaw(root) {
  const pile = ensure(root, 'Granulate', () => {
    const heap = group(null, 'Granulate');
    cylinder(heap, 0.004, 0.022, [0, 0.011, 0], materials().pellets, 'Granulate heap', { radiusBottom: 0.04, segments: 10 });
    return heap;
  }, root, [0, 0, 0]);
  prune(root, [pile]);
}

function shapeCarStage(root, stage, carAt) {
  if (['BoxedCar_1', 'Carton', 'WrappedPallet'].some((name) => root.getObjectByName(name))) {
    // A carton or a pallet doesn't turn into a car part by part: start a new car.
    prune(root, []);
  }
  const carBody = ensure(root, 'CarBody', () => createCarBody('body'), root, carAt);
  // Car parts a station attached to the root (or anywhere) go into the CarBody.
  shapeCar(root, carBody, stage);
  return carBody;
}

function shapeBoxed(root) {
  const carBody = shapeCarStage(root, 'assembled', BOX.carAt);
  const base = ensure(root, 'BlackBase', createBlackBase, root, BOX.base.at);
  const cover = ensure(root, 'ClearCover', createClearCover, root, BOX.cover.at);
  prune(root, [carBody, base, cover]);
}

function shapeCartoned(root) {
  if (root.getObjectByName('CarBody') && !root.getObjectByName('BoxedCar_1')) {
    // This product is a boxed car itself: it becomes the carton's first boxed car.
    shapeBoxed(root);
    const part = group(root, 'BoxedCar_1', [0, BOX.size[1] / 2, 0]);
    const inner = group(part, 'BoxedCar_1 contents', [0, -BOX.size[1] / 2, 0]);
    inner.rotation.y = -PI2;
    root.children.filter((child) => child !== part).forEach((child) => inner.add(child));
  }
  const keep = [];
  for (let i = 1; i <= 4; i += 1) {
    const part = ensure(root, `BoxedCar_${i}`, () => group(null, `BoxedCar_${i}`), root, CARTON.slots[i - 1]);
    packBoxedCar(part);
    keep.push(part);
  }
  const carton = ensure(root, 'Carton', createCarton, root, CARTON.at);
  setCartonFlaps(carton, 1);
  keep.push(carton, ensure(root, 'Tape', createTape, root, CARTON.tape.at));
  prune(root, keep);
}

/** Builds the wrapped pallet under root: WrappedPallet at y `wrapY` (−0.144 palletized, 0 after). */
function shapePallet(root, stage, wrapY) {
  if (root.getObjectByName('Carton') && !root.getObjectByName('Carton01')) {
    // This product is a carton itself: it becomes the pallet's first carton.
    shapeCartoned(root);
    const part = group(root, 'Carton01', [0, CARTON.at[1], 0]);
    const inner = group(part, 'Carton01 contents', [0, 0, 0]);
    inner.rotation.y = -PI2;
    prune(root, [part]);
    closedCarton(inner, 'Carton01');
  }
  const wrapped = ensure(root, 'WrappedPallet', () => group(null, 'WrappedPallet'), root, [0, wrapY, 0]);
  const keep = [ensure(root, 'Pallet', createPallet, wrapped, [0, PALLET.size[1] / 2, 0])];
  const layer = ensure(root, 'CartonLayer', () => group(null, 'CartonLayer'), wrapped, PALLET.layerAtUnderside);
  keep.push(layer);
  for (let i = 1; i <= 16; i += 1) {
    const slot = cartonSlot(i);
    const holder = ensure(root, `Carton ${i}`, () => group(null, `Carton ${i}`), layer, [slot.x, 0, slot.z]);
    ensure(root, cartonId(i), () => createPalletCarton(i), holder, [0, 0, 0]);
  }
  const film = ensure(root, 'StretchFilm', makeFilm, wrapped, [0, PALLET.film.at[1] + PALLET.deckTop, 0]);
  film.getObjectByName('Stretch film wrap').scale.y = 1;
  keep.push(film);
  const filmFront = PALLET.film.size[2] / 2 + 0.002;
  if (stage === 'moved' || stage === 'stored') {
    keep.push(ensure(root, 'ShippingLabel', () => addMesh(null, new THREE.PlaneGeometry(0.21, 0.15), materials().label, 'ShippingLabel'), wrapped, [0.2, 0.25, filmFront]));
  }
  if (stage === 'stored') {
    keep.push(ensure(root, 'StoredTag', () => box(null, [0.3, 0.004, 0.16], [0, 0, 0], materials().tag, 'StoredTag'), wrapped, [0, PALLET.deckTop + 0.18 + 0.003, 0]));
  }
  prune(wrapped, keep);
  prune(root, [wrapped]);
}

/**
 * Makes the product look as it does at `stage` and sets product.stage. Parts a station already
 * attached (found by name anywhere under the root) are kept and snapped to their place for the
 * stage; missing ones are made; parts the stage doesn't have are removed and freed. When the
 * frame moves (palletized → moved: the origin drops from the deck top to the pallet's underside)
 * the root is moved too, so the load stays where it stands in the world.
 */
export function setStage(product, stage) {
  if (!STAGES.includes(stage)) throw new Error(`MiuCar has no stage '${stage}'`);
  const { root } = product;
  const wasDeckFrame = product.stage === 'palletized' && !!root.getObjectByName('WrappedPallet');
  if (stage === 'raw') shapeRaw(root);
  else if (stage in CAR_STAGE_PARTS) {
    const carBody = shapeCarStage(root, stage, CAR.bodyAt);
    prune(root, [carBody]);
  } else if (stage === 'boxed') shapeBoxed(root);
  else if (stage === 'cartoned') shapeCartoned(root);
  else {
    const wrapY = stage === 'palletized' ? -PALLET.deckTop : 0;
    shapePallet(root, stage, wrapY);
    if (wasDeckFrame && stage !== 'palletized') root.translateY(-PALLET.deckTop);
  }
  product.stage = stage;
}

/**
 * Where part `id`'s origin sits in the product frame at `stage` (a THREE.Vector3), or null when
 * the product has no such part then. Reads the product's own objects, so call it on a product.
 */
export function partPoint(product, id) {
  const part = product.root.getObjectByName(id);
  if (!part) return null;
  product.root.updateMatrixWorld(true);
  return product.root.worldToLocal(part.getWorldPosition(new THREE.Vector3()));
}

/**
 * An empty unit: a port product whose root 'MiuCar' holds nothing yet, at `stage` (the stage it
 * is being built from). ST4 (box), ST5 (carton) and ST6 (pallet) build their new unit in it.
 */
export function createEmptyUnit({ serial, stage }) {
  const root = group(null, 'MiuCar');
  return productHandle(root, { serial, stage });
}

/** One loose wrapped pallet 'WrappedPallet' (origin at the pallet's underside), fully loaded. */
export function createWrappedPallet() {
  const unit = createProduct({ stage: 'moved', serial: 0 });
  const wrapped = unit.root.getObjectByName('WrappedPallet');
  wrapped.removeFromParent();
  return wrapped;
}

/** A new product at `stage`, numbered `serial`: { root, serial, stage, data, dispose() } (Ports.js). */
export function createProduct({ stage = 'raw', serial }) {
  const product = createEmptyUnit({ serial, stage });
  setStage(product, stage);
  return product;
}
