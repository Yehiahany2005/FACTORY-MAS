// src/station/generated/miu-01-line-opus-edited-3/st5/CartonPackingEquipment.js
import * as THREE from 'three';
import { box, cylinder, cylinderBetween, group, hose, roundedBox } from '../../../kit/Geometry.js';
import { createKitMaterials, createLampMaterial, setLamp, textLabel } from '../../../kit/Materials.js';
import { createStationBase } from '../../../kit/StationBase.js';
import { createStackLight, createStationSign } from '../../../kit/Equipment.js';
import { createControlPanel } from '../../../kit/ControlPanel.js';
import { createCartesianGantry } from '../../../kit/Robots.js';
import { createLineConveyor } from '../../../kit/LineConveyor.js';
import { LinePath } from '../../../kit/LineLayout.js';
import { CARTON_PACKING, CARTON_STATE_COLORS } from './CartonPackingDefinition.js';

/** Kit materials plus this station's own finishes. */
function createCartonPackingMaterials() {
  const standard = (parameters) => new THREE.MeshStandardMaterial(parameters);
  return {
    ...createKitMaterials(),
    cardboard: standard({ color: 0xa87a4a, metalness: 0, roughness: 0.85 }),
    cardboardEdge: standard({ color: 0x8c6238, metalness: 0, roughness: 0.9 }),
    tapeRoll: standard({ color: 0xd9b98a, metalness: 0.05, roughness: 0.35 }),
    cup: standard({ color: 0x111214, metalness: 0, roughness: 0.6 }),
  };
}

/**
 * The carton erector behind the belt: cabinet, magazine of flat blanks, pick arm with vacuum
 * cups, forming frame and pusher (spec CartonErector).
 */
function createCartonErector(materials, definition) {
  const root = group(null, 'CartonErector');
  box(root, [0.7, 0.03, 0.5], [0, 0.015, -1.0], materials.frameDark, 'Erector base plate');
  roundedBox(root, [0.64, 0.72, 0.44], [0, 0.39, -1.0], materials.machineBlue, 'Erector cabinet', 0.02, 2);
  box(root, [0.5, 0.012, 0.36], [0, 0.756, -1.0], materials.brushed, 'Cabinet top plate');
  // Front doors and a grille, for detail.
  [-0.155, 0.155].forEach((x, i) => {
    box(root, [0.28, 0.5, 0.006], [x, 0.4, -0.777], materials.machineBlue, `Cabinet door ${i + 1}`);
    box(root, [0.02, 0.08, 0.012], [x + (i ? -0.11 : 0.11), 0.42, -0.772], materials.plasticBlack, `Door handle ${i + 1}`);
  });
  [-0.2, 0.2].forEach((x, i) => [-0.25, 0.25].forEach((dz, j) => cylinder(root, 0.02, 0.02, [x * 1.4, 0.04, -1.0 + dz * 0.8], materials.rubber, `Erector foot ${i * 2 + j + 1}`, { segments: 8 })));

  // Magazine: a stack of flat blanks lying on the cabinet top between two guide plates.
  const { magazine } = definition.erector;
  const [mx, my, mz] = magazine.center;
  const [sx, sy, sz] = magazine.size;
  const magazineGroup = group(root, 'Blank magazine');
  const pitch = sy / magazine.blanks;
  const blanks = [];
  for (let i = 0; i < magazine.blanks; i += 1) {
    const y = my - sy / 2 + pitch * (i + 0.5);
    blanks.push(box(magazineGroup, [sx, pitch * 0.82, sz], [mx, y, mz], i % 2 ? materials.cardboard : materials.cardboardEdge, `Flat blank ${i + 1}`));
  }
  [-0.19, 0.19].forEach((x, i) => box(magazineGroup, [0.01, 0.34, 0.2], [x, 0.92, mz], materials.stainless, `Magazine guide plate ${i + 1}`));

  // Pick arm on a pivot; its post stands behind the stack.
  const { arm: armDef } = definition.erector;
  const [px, py, pz] = armDef.pivot;
  cylinder(root, 0.015, 0.42, [px, 0.96, -1.18], materials.aluminium, 'Pick arm post', { segments: 12 });
  box(root, [0.04, 0.03, 0.26], [px, 1.18, -1.06], materials.aluminium, 'Pick arm bracket');
  const arm = group(root, 'Pick arm', [px, py, pz]);
  cylinder(arm, 0.03, 0.06, [0, 0, 0], materials.motor, 'Pick arm pivot', { segments: 16 });
  box(arm, [armDef.length, 0.03, 0.03], [-armDef.length / 2, 0, 0], materials.machineGrey, 'Pick arm bar');
  const cupX = -armDef.length + 0.02;
  [-0.025, 0.025].forEach((dz, i) => {
    cylinder(arm, 0.004, 0.03, [cupX, -0.03, dz], materials.chrome, `Vacuum cup stem ${i + 1}`, { segments: 6 });
    cylinder(arm, 0.02, 0.012, [cupX, -0.05, dz], materials.cup, `Vacuum cup ${i + 1}`, { radiusBottom: 0.014, segments: 12 });
  });
  hose(root, [[px, 1.15, pz], [px, 1.2, -1.0], [px, 1.19, -1.16]], 0.004, materials.airLine, 'Vacuum line');

  // Forming frame: four bars around the opening, on two brackets from the cabinet top.
  const { frame } = definition.erector;
  const [fx, fy, fz] = frame.center;
  const [ow, oh] = frame.opening;
  const t = frame.bar;
  const frameGroup = group(root, 'Forming frame');
  box(frameGroup, [ow + 2 * t, t, t], [fx, fy + oh / 2 + t / 2, fz], materials.aluminium, 'Forming frame top bar');
  box(frameGroup, [ow + 2 * t, t, t], [fx, fy - oh / 2 - t / 2 - 0.004, fz], materials.aluminium, 'Forming frame bottom bar');
  [-1, 1].forEach((side) => {
    box(frameGroup, [t, oh, t], [fx + side * (ow / 2 + t / 2), fy, fz], materials.aluminium, side < 0 ? 'Forming frame left bar' : 'Forming frame right bar');
    box(frameGroup, [t, fy - oh / 2 - 0.75, 0.04], [fx + side * (ow / 2 + t / 2), (fy - oh / 2 + 0.75) / 2 - 0.01, fz - 0.01], materials.frameDark, `Forming frame bracket ${side < 0 ? 1 : 2}`);
  });
  box(frameGroup, [ow, 0.006, 0.07], [fx, 0.897, -0.785], materials.stainless, 'Bottom flap folder plate');

  // Pusher: a plate on a rod from a pneumatic cylinder beside the frame.
  const { pusher: pusherDef } = definition.erector;
  const pusherRestZ = definition.carton.formZ - 0.09 - pusherDef.size[2] / 2;
  // The rod runs straight back through the opening into a short telescopic cylinder.
  const rodBase = -0.87;
  cylinder(root, 0.024, 0.07, [0, pusherDef.y, rodBase - 0.035], materials.machineGrey, 'Pusher cylinder', { axis: 'z', segments: 16 });
  box(root, [0.03, pusherDef.y - 0.024 - 0.756, 0.03], [0, (pusherDef.y - 0.024 + 0.762) / 2, rodBase - 0.035], materials.frameDark, 'Pusher cylinder bracket');
  const pusher = group(root, 'Pusher', [0, pusherDef.y, pusherRestZ]);
  box(pusher, pusherDef.size, [0, 0, 0], materials.stainless, 'Pusher plate');
  cylinder(pusher, 0.02, 0.012, [0, 0, -0.008], materials.aluminium, 'Pusher boss', { axis: 'z', segments: 12 });
  const rod = cylinder(pusher, 0.008, 1, [0, 0, -0.5], materials.chrome, 'Pusher rod', { axis: 'z', segments: 10 });
  const setPusher = (z) => {
    pusher.position.z = z;
    const length = Math.max(0.005, z - 0.014 - rodBase);
    rod.scale.z = length;
    rod.position.z = -0.014 - length / 2;
  };
  setPusher(pusherRestZ);

  // Control box with its green lamp.
  roundedBox(root, [0.2, 0.15, 0.1], [0.25, 0.55, -0.73], materials.plasticBlack, 'Erector control box', 0.008, 1);
  const lamp = createLampMaterial(0x39c46a);
  cylinder(root, 0.012, 0.012, [0.25, 0.58, -0.674], lamp, 'Erector ready lamp', { axis: 'z', segments: 12 });
  setLamp(lamp, true);
  hose(root, [[0.3, 0.5, -0.69], [0.3, 0.35, -0.7], [0.3, 0.2, -0.775]], 0.006, materials.hose, 'Control box cable');

  return { root, arm, blanks, pusher, setPusher, pusherRestZ, topBlank: blanks.at(-1) };
}

/** Stainless transfer plate from the erector front to the carton belt (spec CartonTransfer). */
function createCartonTransfer(materials) {
  const root = group(null, 'CartonTransfer');
  box(root, [0.22, 0.02, 0.64], [0, 0.89, -0.43], materials.stainless, 'Transfer plate');
  [-0.1, 0.1].forEach((x, i) => box(root, [0.01, 0.03, 0.64], [x, 0.915, -0.43], materials.machineGrey, `Transfer guide rail ${i + 1}`));
  [-0.08, 0.08].forEach((x) => [-0.65, -0.2].forEach((z) => box(root, [0.04, 0.86, 0.04], [x, 0.43, z], materials.frame, `Transfer leg ${x < 0 ? 'left' : 'right'} ${z < -0.4 ? 'rear' : 'front'}`)));
  box(root, [0.2, 0.03, 0.03], [0, 0.3, -0.65], materials.frame, 'Transfer leg tie rear');
  box(root, [0.2, 0.03, 0.03], [0, 0.3, -0.2], materials.frame, 'Transfer leg tie front');
  return { root };
}

/** Flap folder straddling the carton belt at x = 1.0 (spec FlapFolder). */
function createFlapFolder(materials, definition) {
  const { x, paddle: pd, arm: ad } = definition.folder;
  const root = group(null, 'FlapFolder');
  [-1, 1].forEach((side) => {
    const name = side < 0 ? 'rear' : 'front';
    box(root, [0.36, 0.03, 0.12], [x, 0.015, side * 0.27], materials.machineGrey, `Folder foot plate ${name}`);
    roundedBox(root, [0.06, 1.2, 0.06], [x, 0.63, side * 0.27], materials.machineGrey, `Folder column ${name}`, 0.008, 1);
  });
  roundedBox(root, [0.1, 0.06, 0.6], [x, 1.26, 0], materials.machineGrey, 'Folder top beam', 0.008, 1);
  box(root, [0.36, 0.02, 0.04], [x, 1.22, 0], materials.aluminium, 'Paddle slide rail');
  cylinder(root, 0.03, 0.1, [x, 1.32, 0.18], materials.motor, 'Folder drive motor', { segments: 16 });
  hose(root, [[x, 1.32, 0.23], [x + 0.06, 1.3, 0.28], [x + 0.035, 1.2, 0.3]], 0.005, materials.hose, 'Folder motor cable');

  const paddles = [-1, 1].map((side) => {
    const paddle = group(root, side < 0 ? 'End paddle left' : 'End paddle right', [x + side * pd.out, 0, 0]);
    box(paddle, [0.02, 0.05, 0.12], [0, pd.y, 0], materials.guide, `${paddle.name} plate`);
    box(paddle, [0.03, 0.02, 0.05], [0, 1.2, 0], materials.machineGrey, `${paddle.name} slider`);
    cylinderBetween(paddle, [0, pd.y + 0.025, 0], [0, 1.19, 0], 0.006, materials.chrome, `${paddle.name} hanger`, 8);
    return { side, paddle };
  });
  const arms = [-1, 1].map((side) => {
    const pivot = group(root, side < 0 ? 'Side arm rear' : 'Side arm front', [x, ad.pivotY, side * ad.pivotZ]);
    cylinder(pivot, 0.018, 0.05, [0, 0, 0], materials.motor, `${pivot.name} pivot`, { axis: 'x', segments: 12 });
    box(pivot, [0.02, ad.length, 0.02], [0, -ad.length / 2, 0], materials.aluminium, `${pivot.name} link`);
    box(pivot, [0.18, 0.02, 0.05], [0, -ad.length, 0], materials.guide, `${pivot.name} bar`);
    box(root, [0.03, 0.04, 0.03], [x, ad.pivotY, side * (ad.pivotZ + 0.02)], materials.frameDark, `${pivot.name} bearing block`);
    return { side, pivot };
  });
  const set = (paddleIn, armIn) => {
    paddles.forEach(({ side, paddle }) => { paddle.position.x = x + side * (pd.out + (pd.in - pd.out) * paddleIn); });
    // A positive turn about +X takes −Y towards −Z: the front arm (z > 0) turns positive.
    arms.forEach(({ side, pivot }) => { pivot.rotation.x = side * ad.swing * armIn; });
  };
  set(0, 0);
  return { root, set };
}

/** Tape sealer straddling the carton belt at x = 1.6 (spec CartonSealer). */
function createCartonSealer(materials, definition) {
  const { x, rollY, applicatorX } = definition.sealer;
  const root = group(null, 'CartonSealer');
  [-1, 1].forEach((side) => {
    const name = side < 0 ? 'rear' : 'front';
    box(root, [0.5, 0.03, 0.12], [x, 0.015, side * 0.27], materials.frameDark, `Sealer foot plate ${name}`);
    roundedBox(root, [0.08, 0.67, 0.06], [x, 0.365, side * 0.25], materials.machineGrey, `Sealer column ${name}`, 0.008, 1);
    roundedBox(root, [0.5, 0.5, 0.1], [x, 0.95, side * 0.25], materials.machineBlue, `Sealer side housing ${name}`, 0.012, 2);
    cylinder(root, 0.02, 0.3, [x, 0.95, side * 0.18], materials.rubber, `Pressing roller ${name}`, { segments: 16 });
    [-0.07, 0.07].forEach((dx, i) => box(root, [0.02, 0.02, 0.012], [x + dx, 0.95 + (i ? 0.16 : -0.16), side * 0.194], materials.chrome, `Roller bracket ${name} ${i + 1}`));
  });
  const beam = roundedBox(root, [0.5, 0.05, 0.6], [x, 1.25, 0], materials.machineGrey, 'Sealer top beam', 0.008, 1);
  beam.castShadow = true;
  box(root, [0.48, 0.012, 0.03], [x, 1.219, 0.06], materials.aluminium, 'Tape head rail');
  const label = new THREE.MeshStandardMaterial({ map: textLabel({ width: 512, height: 128, background: '#2f6fb0', color: '#ffffff', lines: [{ text: 'TAPE SEALER', size: 64, y: 0.5 }] }) });
  box(root, [0.3, 0.075, 0.004], [x, 0.95, 0.302], label, 'Sealer label');

  const head = group(root, 'Tape head', [x, rollY, 0]);
  box(head, [0.16, 0.025, 0.08], [0, 0.057, 0.02], materials.aluminium, 'Tape head carriage');
  box(head, [0.22, 0.11, 0.008], [-0.02, 0.0, -0.034], materials.machineGrey, 'Tape head side plate');
  cylinder(head, 0.012, 0.06, [0, 0, -0.003], materials.chrome, 'Tape roll hub', { axis: 'z', segments: 12 });
  cylinder(head, 0.06, 0.05, [0, 0, 0], materials.tapeRoll, 'Tape roll', { axis: 'z', segments: 24 });
  cylinder(head, 0.015, 0.06, [applicatorX, -0.045, 0], materials.stainless, 'Applicator roller', { axis: 'z', segments: 14 });
  const cutter = group(head, 'Tape cutter', [applicatorX - 0.035, -0.02, 0]);
  box(cutter, [0.004, 0.04, 0.05], [0, 0, 0], materials.chrome, 'Cutter blade');
  hose(root, [[x + 0.2, 1.275, 0.1], [x + 0.25, 1.24, 0.2], [x + 0.25, 1.2, 0.25]], 0.005, materials.hose, 'Sealer cable');
  return { root, head, cutter };
}

function describe(status) {
  return {
    rows: [
      ['Unit', status.unit],
      ['Gantry', status.robot],
      ['Gripper', status.gripper],
      ['Boxes in carton', `${status.boxes} / ${status.boxTotal}`],
      ['Cartons done', status.completed],
    ],
    bar: { fraction: status.boxes / status.boxTotal, label: `Carton ${status.boxes}/${status.boxTotal} boxes   ·   Speed ${status.speed}×` },
  };
}

/** A straight belt along z = 0 from `from` to `to`. */
function straightBelt(materials, name, from, to, definition) {
  return createLineConveyor({ materials, name, path: new LinePath([{ kind: 'line', from: [from, 0], to: [to, 0] }]), beltHeight: definition.beltHeight, width: definition.beltWidth });
}

/**
 * CartonPackingStation
 * ├── StationBase (slab, markings, rear fence) · StationSign · ControlPanel · StackLight
 * ├── InfeedBelt (boxed cars, stop bar at x −0.96) · CartonBelt (rear rail cut at x ±0.15)
 * ├── CartonErector (cabinet, Blank magazine, Pick arm, Forming frame, Pusher) · CartonTransfer
 * ├── PackGantry (… › Tool › Gripper)
 * └── FlapFolder (End paddles, Side arms) · CartonSealer (Tape head › Tape roll, Applicator roller)
 * Carton units (MiuCar › Carton, BoxedCar_n, Tape) and boxed cars are added by the cycle.
 */
export function buildCartonPacking(definition = CARTON_PACKING) {
  const materials = createCartonPackingMaterials();
  const root = group(null, `${definition.code} ${definition.title}`);
  const base = createStationBase({ materials, bounds: definition.bounds, walkwayZ: definition.walkwayZ });
  base.root.name = 'StationBase';
  root.add(base.root);

  const infeed = straightBelt(materials, 'InfeedBelt', definition.infeed.from, definition.infeed.to, definition);
  root.add(infeed.root);
  box(infeed.root, [0.01, 0.04, definition.beltWidth], [definition.infeed.stopBarX, definition.beltHeight + 0.02, 0], materials.plasticBlack, 'Stop bar');
  [-1, 1].forEach((side) => box(infeed.root, [0.03, 0.05, 0.03], [definition.infeed.stopBarX + 0.012, definition.beltHeight + 0.025, side * (definition.beltWidth / 2 + 0.015)], materials.frameDark, `Stop bar bracket ${side < 0 ? 1 : 2}`));

  const cartonBelt = straightBelt(materials, 'CartonBelt', definition.cartonBelt.from, definition.cartonBelt.to, definition);
  root.add(cartonBelt.root);
  // The rear side rail is cut away where the erector pushes the carton on.
  const rearRail = [];
  cartonBelt.root.traverse((object) => { if (object.isMesh && object.name === 'Side rail' && object.position.z < 0) rearRail.push(object); });
  rearRail.forEach((rail) => {
    const piece = rail.parent;
    const { y, z } = rail.position;
    rail.removeFromParent();
    rail.geometry.dispose();
    const [c0, c1] = definition.cartonBelt.railCut;
    const { from, to } = definition.cartonBelt;
    const mid = (from + to) / 2;
    [[from, c0], [c1, to]].forEach(([a, b], i) => roundedBox(piece, [b - a, 0.07, 0.03], [(a + b) / 2 - mid, y, z], materials.aluminium, `Side rail rear ${i + 1}`, 0.004, 1));
  });

  const erector = createCartonErector(materials, definition);
  root.add(erector.root);
  const transfer = createCartonTransfer(materials);
  root.add(transfer.root);

  const gantry = createCartesianGantry({ materials, x: definition.gantry.x, z: definition.gantry.z, beamY: definition.gantry.beamY, maxGap: definition.gantry.maxGap, name: 'PackGantry' });
  root.add(gantry.root);

  const folder = createFlapFolder(materials, definition);
  root.add(folder.root);
  const sealer = createCartonSealer(materials, definition);
  root.add(sealer.root);

  const sign = createStationSign(materials, { code: definition.code, title: definition.title, color: definition.color });
  sign.root.name = 'StationSign';
  sign.root.position.set(0, 0, -1.15);
  root.add(sign.root);
  const controlPanel = createControlPanel({ materials, title: `${definition.code} · ${definition.title.toUpperCase()}`, describe, stateColors: CARTON_STATE_COLORS });
  controlPanel.root.name = 'ControlPanel';
  controlPanel.root.position.set(-1.4, 0, 1.05);
  controlPanel.root.rotation.y = THREE.MathUtils.degToRad(17.2);
  root.add(controlPanel.root);
  const stackLight = createStackLight(materials);
  stackLight.root.name = 'StackLight';
  stackLight.root.position.set(2.05, 0, -0.9);
  root.add(stackLight.root);

  return { root, materials, infeed, cartonBelt, erector, transfer, gantry, folder, sealer, controlPanel, stackLight };
}
