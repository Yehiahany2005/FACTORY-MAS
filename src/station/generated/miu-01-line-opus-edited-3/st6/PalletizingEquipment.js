// src/station/generated/miu-01-line-opus-edited-3/st6/PalletizingEquipment.js
import * as THREE from 'three';
import { box, canvasTexture, cylinder, group, hose, roundedBox, addMesh } from '../../../kit/Geometry.js';
import { createKitMaterials, createLampMaterial, setLamp, textLabel } from '../../../kit/Materials.js';
import { createStationBase } from '../../../kit/StationBase.js';
import { createStackLight, createStationSign } from '../../../kit/Equipment.js';
import { createControlPanel } from '../../../kit/ControlPanel.js';
import { createSixAxisArm } from '../../../kit/Robots.js';
import { createLineConveyor } from '../../../kit/LineConveyor.js';
import { LinePath } from '../../../kit/LineLayout.js';
import { createPallet } from '../product/index.js';
import { PALLETIZING, STATE_COLORS } from './PalletizingDefinition.js';

function createMaterials() {
  const standard = (parameters) => new THREE.MeshStandardMaterial(parameters);
  const materials = { ...createKitMaterials() };
  materials.film = standard({ color: 0xdfeff5, metalness: 0, roughness: 0.15, transparent: true, opacity: 0.45 });
  materials.lampGreen = createLampMaterial('#3ad16b');
  materials.chain = standard({ color: 0x1b1d20, metalness: 0.5, roughness: 0.5 });
  const workerTexture = canvasTexture(512, 128, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#f2c21b';
    ctx.font = 'bold 92px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('WORKER', w / 2, h / 2);
  });
  materials.workerMark = standard({ map: workerTexture, transparent: true, roughness: 0.8 });
  materials.wrapperLabel = standard({ map: textLabel({ width: 512, height: 128, background: '#1f2a44', color: '#ffffff', lines: [{ text: 'STRETCH WRAPPER', size: 56, y: 0.5 }] }), roughness: 0.6 });
  return materials;
}

/** Floor line (yellow, 4 cm wide), a few mm above the slab. */
function floorLine(parent, materials, [x0, z0], [x1, z1], name) {
  const length = Math.hypot(x1 - x0, z1 - z0);
  const along = Math.abs(x1 - x0) > Math.abs(z1 - z0);
  box(parent, along ? [length + 0.04, 0.003, 0.04] : [0.04, 0.003, length + 0.04], [(x0 + x1) / 2, 0.0035, (z0 + z1) / 2], materials.safetyYellow, name);
}

/** The short pallet roller conveyor at the stacking position: 14 rollers, two rails, 4 legs. */
function createRollerConveyor(materials) {
  const d = PALLETIZING.rollers;
  const root = group(null, 'PalletConveyor');
  const rollers = [];
  for (let x = d.from, i = 1; x <= d.to + 1e-6; x += d.pitch, i += 1) {
    const roller = cylinder(root, d.radius, d.length, [x, d.axisY, 0], materials.chrome, `Conveyor roller ${i}`, { axis: 'z', segments: 14 });
    rollers.push(roller);
  }
  [-1, 1].forEach((side) => {
    roundedBox(root, [1.4, 0.06, 0.04], [0, 0.3, side * d.railZ], materials.aluminium, side < 0 ? 'Conveyor rail rear' : 'Conveyor rail front', 0.005, 2);
    [-1, 1].forEach((end) => {
      box(root, [0.05, 0.25, 0.05], [end * d.legX, 0.145, side * d.railZ], materials.frame, 'Conveyor leg');
      box(root, [0.07, 0.02, 0.07], [end * d.legX, 0.01, side * d.railZ], materials.rubber, 'Conveyor foot');
    });
  });
  // Drive motor under the rear rail, chained to the rollers.
  cylinder(root, 0.05, 0.16, [0.55, 0.2, -0.35], materials.motor, 'Roller drive motor', { axis: 'z', segments: 16 });
  box(root, [1.3, 0.02, 0.02], [0, 0.32, -0.45], materials.chain, 'Roller drive chain');
  return {
    root,
    spin(distance) { rollers.forEach((r) => { r.rotation.z -= distance / d.radius; }); },
  };
}

/** Magazine of empty pallets with its pusher (in front of the stacking position). */
function createMagazine(materials) {
  const d = PALLETIZING.magazine;
  const p = PALLETIZING.pallet;
  const root = group(null, 'PalletMagazine');
  root.position.set(0, 0, 0);
  [-1, 1].forEach((sx) => d.postZ.forEach((z) => {
    roundedBox(root, d.postSize, [sx * d.postX, d.postSize[1] / 2, z], materials.safetyYellow, 'Magazine post', 0.006, 2);
    box(root, [0.1, 0.01, 0.1], [sx * d.postX, 0.005, z], materials.frameDark, 'Magazine post foot');
  }));
  // Roller bed under the lowest pallet (rollers across X, the pallet leaves along -Z).
  [-1, 1].forEach((sx) => {
    roundedBox(root, [0.04, 0.06, 0.82], [sx * 0.52, 0.29, p.magazineZ], materials.aluminium, 'Magazine bed rail', 0.005, 1);
    [0.85, 1.55].forEach((z) => box(root, [0.04, 0.26, 0.04], [sx * 0.52, 0.13, z], materials.frame, 'Magazine bed leg'));
  });
  d.rollerZ.forEach((z, i) => cylinder(root, 0.03, 1.0, [0, 0.32, z], materials.chrome, `Magazine roller ${i + 1}`, { axis: 'x', segments: 12 }));
  // Pusher: grey plate driven by a telescopic ram from a cylinder behind the magazine.
  const pusher = group(root, 'Pallet pusher');
  roundedBox(pusher, d.pusher.size, [0, 0, 0], materials.machineGrey, 'Pusher plate', 0.01, 2);
  pusher.position.set(0, d.pusher.y, d.pusher.homeZ);
  const ramBody = cylinder(root, 0.04, 0.2, [0, d.pusher.y, d.pusher.homeZ + 0.13], materials.machineBlue, 'Pusher cylinder', { axis: 'z', segments: 16 });
  box(root, [0.12, d.pusher.y - 0.04, 0.08], [0, (d.pusher.y - 0.04) / 2, d.pusher.homeZ + 0.13], materials.frameDark, 'Pusher cylinder stand');
  hose(root, [[0.04, d.pusher.y, d.pusher.homeZ + 0.2], [0.12, d.pusher.y - 0.1, d.pusher.homeZ + 0.22], [0.2, 0.02, d.pusher.homeZ + 0.15]], 0.006, materials.airLine, 'Pusher air line');
  const ramGeometry = new THREE.CylinderGeometry(0.018, 0.018, 1, 12);
  ramGeometry.rotateX(Math.PI / 2);
  ramGeometry.translate(0, 0, 0.5);
  const ram = addMesh(root, ramGeometry, materials.chrome, 'Pusher ram', [0, d.pusher.y, d.pusher.homeZ + 0.03]);
  ram.scale.z = 0.001;
  void ramBody;
  // Waiting pallets (the lowest becomes the unit's pallet each cycle).
  const spares = [];
  for (let k = 1; k <= d.spares; k += 1) {
    const spare = createPallet();
    spare.name = `Spare pallet ${k}`;
    spare.getObjectByName('WoodPallet').name = `Spare pallet ${k} wood`;
    spare.traverse((o) => { if (o.isMesh) o.name = `Spare pallet ${k} ${o.name}`; });
    root.add(spare);
    spares.push(spare);
  }
  const levelY = (level) => p.rollerTop + p.height / 2 + level * p.height;
  return {
    root,
    pusher,
    levelY,
    /** Pusher at `stroke` metres from home (−Z). */
    setPusher(stroke) {
      pusher.position.z = d.pusher.homeZ - stroke;
      ram.scale.z = Math.max(0.001, stroke);
      ram.position.z = d.pusher.homeZ + 0.03 - stroke;
    },
    /** Spare k (0-based) stands at level k + `lift` (0: the lowest place). */
    setStack(lift) { spares.forEach((s, k) => s.position.set(0, levelY(k + lift), p.magazineZ)); },
  };
}

/** Turntable stretch wrapper: pedestal, turning table, mast with film carriage and roll. */
function createWrapper(materials) {
  const d = PALLETIZING.wrapper;
  const root = group(null, 'StretchWrapper');
  root.position.set(d.x, 0, 0);
  cylinder(root, d.pedestal.radius, d.pedestal.height, [0, d.pedestal.height / 2, 0], materials.stainless, 'Wrapper pedestal', { segments: 28 });
  cylinder(root, d.pedestal.radius + 0.03, 0.02, [0, 0.01, 0], materials.frameDark, 'Wrapper foot ring', { segments: 28 });
  const turntable = group(root, 'Turntable');
  const discH = d.turntable.y1 - d.turntable.y0 - 0.003;
  cylinder(turntable, d.turntable.radius, discH, [0, d.turntable.y0 + discH / 2, 0], materials.stainless, 'Turntable disc', { segments: 32 });
  const chord = 2 * Math.sqrt(d.turntable.radius ** 2 - d.turntable.chainZ ** 2) - 0.04;
  [-1, 1].forEach((s) => box(turntable, [chord, 0.012, 0.04], [0, d.turntable.y1 - 0.006, s * d.turntable.chainZ], materials.chain, s < 0 ? 'Turntable chain rear' : 'Turntable chain front'));
  // Mast at the rear.
  roundedBox(root, d.plate, [0, d.plate[1] / 2, d.mastZ], materials.frameDark, 'Mast base plate', 0.005, 2);
  roundedBox(root, d.mastSize, [0, d.plate[1] + d.mastSize[1] / 2, d.mastZ], materials.machineBlue, 'Mast', 0.015, 2);
  box(root, [0.22, 0.02, 0.22], [0, d.plate[1] + d.mastSize[1] + 0.01, d.mastZ], materials.frameDark, 'Mast cap');
  box(root, [0.03, 1.0, 0.02], [0, 0.65, d.mastZ + 0.105], materials.chrome, 'Mast guide rail');
  const label = addMesh(root, new THREE.PlaneGeometry(0.18, 0.045), materials.wrapperLabel, 'Wrapper label', [0.101, 1.1, d.mastZ]);
  label.rotation.y = Math.PI / 2;
  // Control box on the rear face with a green lamp.
  roundedBox(root, [0.3, 0.4, 0.15], [0, 1.0, d.mastZ - 0.1 - 0.075], materials.darkPanel, 'Wrapper control box', 0.01, 2);
  const lamp = cylinder(root, 0.02, 0.02, [0.08, 1.15, d.mastZ - 0.26], materials.lampGreen, 'Wrapper lamp', { axis: 'z', segments: 12 });
  void lamp;
  hose(root, [[-0.1, 0.8, d.mastZ - 0.2], [-0.16, 0.4, d.mastZ - 0.22], [-0.17, 0.05, d.mastZ - 0.1]], 0.01, materials.hose, 'Wrapper power cable');
  // Carriage with film roll and pre-stretch roller.
  const carriage = group(root, 'Film carriage');
  roundedBox(carriage, d.carriage.size, [0, 0, 0], materials.machineGrey, 'Carriage body', 0.01, 2);
  cylinder(carriage, 0.035, 0.12, [0.09, 0.05, 0.09], materials.motor, 'Carriage motor', { axis: 'x', segments: 14 });
  box(carriage, [0.2, 0.02, 0.2], [0, -0.16, d.roll.z - d.carriage.z - 0.02], materials.frameDark, 'Roll bracket');
  const roll = group(carriage, 'Film roll');
  roll.position.set(0, 0, d.roll.z - d.carriage.z);
  cylinder(roll, d.roll.radius, d.roll.height, [0, 0, 0], materials.film, 'Film on roll', { segments: 24 });
  cylinder(roll, 0.025, d.roll.height + 0.03, [0, 0, 0], materials.machineWhite, 'Film core', { segments: 12 });
  box(roll, [0.01, d.roll.height - 0.01, 0.005], [d.roll.radius - 0.004, 0, 0], materials.machineWhite, 'Roll mark');
  cylinder(carriage, 0.03, d.roll.height, [0.12, 0, d.roll.z - d.carriage.z - 0.03], materials.machineGrey, 'Pre-stretch roller', { segments: 14 });
  carriage.position.set(0, d.carriage.low, d.carriage.z);
  return {
    root,
    turntable,
    setCarriage(y, rollAngle) { carriage.position.y = y; roll.rotation.y = rollAngle; },
    lamp(on) { setLamp(materials.lampGreen, on); },
  };
}

/** Out-stand: roller stand with two marked pallet places along Z. */
function createOutStand(materials) {
  const d = PALLETIZING.outStand;
  const root = group(null, 'OutStand');
  root.position.set(d.x, 0, 0);
  const [z0, z1] = d.z;
  const length = z1 - z0;
  const zc = (z0 + z1) / 2;
  [-1, 1].forEach((s) => {
    roundedBox(root, [0.04, 0.06, length], [s * d.railX, 0.3, zc], materials.aluminium, s < 0 ? 'Out-stand rail left' : 'Out-stand rail right', 0.005, 2);
    [z0 + 0.05, zc, z1 - 0.05].forEach((z) => {
      box(root, [0.05, 0.27, 0.05], [s * d.railX, 0.135, z], materials.frame, 'Out-stand leg');
      box(root, [0.07, 0.02, 0.07], [s * d.railX, 0.01, z], materials.rubber, 'Out-stand foot');
    });
  });
  for (let i = 0; i < 25; i += 1) {
    cylinder(root, d.rollerRadius, d.rollerLength, [0, d.rollerTop - d.rollerRadius, -0.6 + i * 0.1], materials.chrome, `Out-stand roller ${i + 1}`, { axis: 'x', segments: 12 });
  }
  // Floor marking round each place, and the worker's mark in the walkway.
  d.places.forEach((z, i) => {
    const [xa, xb, za, zb] = [-0.5, 0.5, z - 0.62, z + 0.62];
    floorLine(root, materials, [xa, za], [xb, za], `Place ${i + 1} marking`);
    floorLine(root, materials, [xa, zb], [xb, zb], `Place ${i + 1} marking`);
    floorLine(root, materials, [xa, za], [xa, zb], `Place ${i + 1} marking`);
    floorLine(root, materials, [xb, za], [xb, zb], `Place ${i + 1} marking`);
    const number = addMesh(root, new THREE.PlaneGeometry(0.16, 0.16), new THREE.MeshStandardMaterial({ map: textLabel({ width: 128, height: 128, background: '#f2c21b', color: '#111', lines: [{ text: String(i + 1), size: 90, y: 0.5 }] }) }), `Place ${i + 1} number`, [0.6, 0.004, z]);
    number.rotation.x = -Math.PI / 2;
  });
  const mark = addMesh(root, new THREE.PlaneGeometry(0.8, 0.2), materials.workerMark, 'WORKER marking', [0, 0.004, 1.95], { castShadow: false });
  mark.rotation.x = -Math.PI / 2;
  return { root };
}

function describe(status) {
  return {
    rows: [
      ['Pallet', status.unit],
      ['Arm', status.robot],
      ['Gripper', status.gripper],
      ['Cartons', `${status.cartons} / ${status.cartonTotal}`],
      ['Wrapper', status.wrap],
      ['Pallets done', status.completed],
    ],
    bar: { fraction: status.cartons / status.cartonTotal, label: `Layer ${status.cartons}/${status.cartonTotal} cartons   ·   Speed ${status.speed}×` },
  };
}

/**
 * ST6 Palletizing
 * ├── StationBase · StationSign · ControlPanel · StackLight
 * ├── CartonBelt (line conveyor) + End stop
 * ├── PalletMagazine (posts, roller bed, Pallet pusher + ram, Spare pallet 1–4)
 * ├── PalletConveyor (14 rollers, rails, legs, drive)
 * ├── PalletArm (six-axis arm › … › CartonGripper)
 * ├── StretchWrapper (pedestal, Turntable, Mast, Film carriage › Film roll, control box)
 * ├── OutStand (25 rollers, rails, place markings)
 * └── MiuCar units (cartons queued on the belt, the pallet being built, pallets on the stand)
 */
export function buildPalletizing(definition = PALLETIZING) {
  const materials = createMaterials();
  const root = group(null, `${definition.code} ${definition.title}`);
  const base = createStationBase({ materials, bounds: definition.bounds, walkwayZ: definition.walkwayZ });
  base.root.name = 'StationBase';
  root.add(base.root);

  const b = definition.belt;
  const belt = createLineConveyor({ materials, path: new LinePath([{ kind: 'line', from: [b.from, 0], to: [b.to, 0] }]), beltHeight: b.height, width: b.width, name: 'CartonBelt' });
  root.add(belt.root);
  roundedBox(belt.root, b.endStop.size, [b.endStop.x, b.height + b.endStop.size[1] / 2, 0], materials.safetyYellow, 'End stop', 0.002, 1);
  box(belt.root, [0.03, 0.04, 0.2], [b.endStop.x + 0.012, b.height + 0.02, 0], materials.frameDark, 'End stop bracket');

  const magazine = createMagazine(materials);
  root.add(magazine.root);
  const rollers = createRollerConveyor(materials);
  root.add(rollers.root);

  const a = definition.arm;
  const arm = createSixAxisArm({ materials, position: a.position, heading: a.heading, maxGap: a.maxGap, fingerLength: a.fingerLength, name: 'PalletArm' });
  arm.gripper.root.name = 'CartonGripper';
  root.add(arm.root);
  roundedBox(root, [0.7, 0.02, 0.7], [a.position[0], 0.01, a.position[2]], materials.frameDark, 'Arm floor plate', 0.005, 1);

  const wrapper = createWrapper(materials);
  root.add(wrapper.root);
  const outStand = createOutStand(materials);
  root.add(outStand.root);

  const sign = createStationSign(materials, { code: definition.code, title: definition.title, color: definition.color });
  sign.root.name = 'StationSign';
  sign.root.position.set(...definition.sign);
  root.add(sign.root);
  const controlPanel = createControlPanel({ materials, title: `${definition.code} · ${definition.title.toUpperCase()}`, describe, stateColors: STATE_COLORS });
  controlPanel.root.name = 'ControlPanel';
  controlPanel.root.position.set(...definition.controlPanel.position);
  controlPanel.root.rotation.y = definition.controlPanel.yaw;
  root.add(controlPanel.root);
  const stackLight = createStackLight(materials);
  stackLight.root.name = 'StackLight';
  stackLight.root.position.set(...definition.stackLight);
  root.add(stackLight.root);

  return { root, materials, belt, magazine, rollers, arm, wrapper, outStand, controlPanel, stackLight };
}
