import * as THREE from 'three';
import { box, cylinder, cylinderBetween, group, roundedBox } from '../../../kit/Geometry.js';
import { createKitMaterials } from '../../../kit/Materials.js';
import { createStationBase } from '../../../kit/StationBase.js';
import { createStackLight, createStationSign } from '../../../kit/Equipment.js';
import { createControlPanel } from '../../../kit/ControlPanel.js';
import { createSixAxisArm } from '../../../kit/Robots.js';
import { createLeg } from '../product/index.js';
import { LEG_ASSEMBLY as D } from './LegAssemblyDefinition.js';

function createMaterials() {
  return {
    ...createKitMaterials(),
    roller: new THREE.MeshStandardMaterial({ color: 0xa9b0b6, metalness: 0.8, roughness: 0.35 }),
    mark: new THREE.MeshStandardMaterial({ color: 0x2c3136, metalness: 0.3, roughness: 0.6 }),
    cradle: new THREE.MeshStandardMaterial({ color: 0x3b6e8f, metalness: 0.4, roughness: 0.5 }),
    pad: new THREE.MeshStandardMaterial({ color: 0x1f2326, roughness: 0.8 }),
  };
}

/** 46 rollers, side rails, legs, drive motor with chain, and the stop flap. */
function createRollerConveyor(m) {
  const b = D.belt;
  const root = group(null, 'RollerConveyor');
  const rollers = [];
  for (let k = 0; k < b.count; k += 1) {
    const x = b.firstX + b.pitch * k;
    const roller = cylinder(root, b.rollerRadius, b.rollerLength, [x, b.height - b.rollerRadius, 0], m.roller, `Roller ${k + 1}`, { axis: 'z', segments: 12 });
    box(roller, [0.012, 0.012, 0.2], [0, b.rollerRadius - 0.005, 0.2 * ((k % 3) - 1)], m.mark, `Roller mark ${k + 1}`);
    rollers.push(roller);
  }
  [-1, 1].forEach((side) => {
    roundedBox(root, [4.6, 0.1, 0.06], [0, 0.8, side * b.railZ], m.aluminium, side < 0 ? 'Rear side rail' : 'Front side rail', 0.004, 1);
    [-2, -1, 0, 1, 2].forEach((x) => {
      box(root, [0.05, 0.75, 0.05], [x, 0.375, side * b.railZ], m.frame, `Conveyor leg ${x} ${side < 0 ? 'rear' : 'front'}`);
      box(root, [0.1, 0.012, 0.1], [x, 0.006, side * b.railZ], m.frameDark, `Conveyor foot ${x} ${side < 0 ? 'rear' : 'front'}`);
    });
  });
  [-2, -1, 0, 1, 2].forEach((x) => box(root, [0.04, 0.04, 0.88], [x, 0.3, 0], m.frame, `Conveyor cross tie ${x}`));
  const motor = roundedBox(root, [0.2, 0.14, 0.14], [2.0, 0.5, 0.3], m.motor, 'Drive motor', 0.01, 1);
  cylinder(motor, 0.025, 0.06, [0, 0.1, 0], m.chrome, 'Motor sprocket', { segments: 12 });
  cylinderBetween(root, [2.0, 0.6, 0.3], [2.05, 0.8, 0.3], 0.005, m.hose, 'Drive chain', 8);
  box(root, [0.04, 0.2, 0.04], [2.0, 0.64, 0.4], m.frame, 'Motor bracket');
  const flap = box(root, [D.flap.thickness, D.flap.height, D.flap.length], [D.flap.x, 0, 0], m.stainless, 'Stop flap');
  const setFlap = (f) => { flap.position.y = D.flap.loweredTop - D.flap.height / 2 + (D.flap.raisedTop - D.flap.loweredTop) * f; };
  setFlap(0);
  return {
    root,
    setFlap,
    advance(distance) { rollers.forEach((r) => { r.rotation.z -= distance / b.rollerRadius; }); },
  };
}

/** The leg rack: 4 posts, two trays, four legs on the upper one, eight spares below. */
function createLegRack(m) {
  const root = group(null, 'LegRack');
  [-1.4, -0.75].forEach((x) => [0.6, 1.35].forEach((z) => {
    roundedBox(root, [0.05, 0.8, 0.05], [x, 0.4, z], m.frame, `Rack post ${x} ${z}`, 0.004, 1);
  }));
  const trays = [[0.69, 'Upper tray'], [0.44, 'Lower tray']];
  trays.forEach(([y, name]) => {
    roundedBox(root, [0.7, 0.02, 0.8], [-1.075, y, 0.975], m.frameDark, name, 0.004, 1);
    [-1, 1].forEach((s) => box(root, [0.7, 0.03, 0.02], [-1.075, y + 0.025, 0.975 + s * 0.39], m.frame, `${name} lip ${s < 0 ? 'rear' : 'front'}`));
  });
  const laid = (leg, name, x, y, z) => {
    leg.name = name;
    leg.position.set(x, y, z);
    leg.rotation.set(0, D.rackYaw, D.rackSwing, 'YZX');
    root.add(leg);
    return leg;
  };
  const rackLegs = D.legs.map((def, i) => laid(createLeg(i), `Rack leg ${i + 1}`, def.rack[0], def.rack[1], def.rack[2]));
  let spare = 0;
  [0.485, 0.555].forEach((y) => [-1.3, -1.15, -1.0, -0.85].forEach((x) => {
    spare += 1;
    laid(createLeg(0), `Spare leg ${spare}`, x, y, 0.98);
  }));
  return { root, rackLegs };
}

/** Rear column, lifting carriage, hub, swing arm with the clamping pad. */
function createFlipCradle(m) {
  const c = D.cradle;
  const root = group(null, 'FlipCradle');
  box(root, [0.3, 0.03, 0.3], [c.hubX, 0.015, -0.8], m.frameDark, 'Cradle base plate');
  roundedBox(root, [0.2, 2.3, 0.2], [c.hubX, 1.18, -0.8], m.cradle, 'Cradle column', 0.01, 1);
  const carriage = group(root, 'Cradle carriage');
  roundedBox(carriage, [0.26, 0.3, 0.12], [c.hubX, c.hubY, -0.64], m.machineGrey, 'Carriage block', 0.008, 1);
  roundedBox(carriage, [0.14, 0.16, 0.6], [c.hubX, c.hubY, -0.34], m.machineGrey, 'Carriage beam', 0.008, 1);
  cylinder(carriage, 0.04, 0.21, [c.hubX + 0.105, c.hubY, 0], m.chrome, 'Hub shaft', { axis: 'x', segments: 16 });
  cylinder(carriage, 0.09, 0.03, [-0.975, c.hubY, 0], m.machineBlue, 'Hub flange', { axis: 'x', segments: 20 });
  const swing = group(carriage, 'Swing arm', [0, c.hubY, 0]);
  roundedBox(swing, [0.03, 0.35, 0.1], [-0.945, 0.175, 0], m.machineBlue, 'Swing arm beam', 0.004, 1);
  roundedBox(swing, [0.1, 0.06, 0.6], [-0.885, 0.31, 0], m.machineGrey, 'Pad bracket', 0.004, 1);
  const pad = group(swing, 'Clamp pad', [c.padOpenX, c.padArm, 0]);
  box(pad, [0.02, 0.08, 0.6], [0, 0, 0], m.pad, 'Pad plate');
  box(pad, [0.07, 0.03, 0.06], [-0.045, 0, 0], m.chrome, 'Pad piston');
  box(pad, [0.08, 0.02, 0.5], [0.05, -0.005, 0], m.pad, 'Hold-down tab');
  const lip = box(pad, [0.02, 0.02, 0.5], [0.01, 0.055, 0], m.pad, 'Support lip');
  lip.visible = false;
  const state = { lift: 0, swingAngle: 0, clamp: 0 };
  const apply = () => {
    carriage.position.y = state.lift;
    swing.rotation.x = state.swingAngle;
    pad.position.x = c.padOpenX + (c.padClampX - c.padOpenX) * state.clamp;
    lip.visible = state.clamp > 0.95;
  };
  return {
    root,
    set(values) { Object.assign(state, values); apply(); },
    get state() { return state; },
  };
}

function describe(status) {
  return {
    rows: [['Unit', status.unit], ['Arm', status.robot], ['Gripper', status.gripper], ['Cradle', status.cradle], ['Tables done', status.completed]],
    bar: { fraction: status.legs / status.legTotal, label: `Legs ${status.legs}/${status.legTotal}   ·   Speed ${status.speed}×` },
  };
}

/**
 * LegAssembly (root)
 * ├── StationBase · StationSign · ControlPanel · StackLight
 * ├── RollerConveyor (46 rollers, rails, legs, motor, stop flap)
 * ├── LegArm (kit six-axis arm; gripper renamed LegGripper)
 * ├── LegRack (posts, upper/lower tray, Rack leg 1-4, Spare leg 1-8)
 * └── FlipCradle › Cradle carriage › Swing arm › Clamp pad
 */
export function buildLegAssembly() {
  const materials = createMaterials();
  const root = group(null, `${D.code} ${D.title}`);
  const base = createStationBase({ materials, bounds: D.bounds, walkwayZ: D.walkwayZ });
  base.root.name = 'StationBase';
  root.add(base.root);

  const conveyor = createRollerConveyor(materials);
  root.add(conveyor.root);

  const arm = createSixAxisArm({ materials, position: [...D.arm.position], heading: D.arm.heading, maxGap: D.arm.maxGap, fingerLength: D.arm.fingerLength });
  arm.root.name = 'LegArm';
  arm.gripper.root.name = 'LegGripper';
  root.add(arm.root);

  const rack = createLegRack(materials);
  root.add(rack.root);
  const cradle = createFlipCradle(materials);
  root.add(cradle.root);

  const sign = createStationSign(materials, { code: D.code, title: D.title, color: '#8a5a2b' });
  sign.root.name = 'StationSign';
  sign.root.position.set(0, 0, -1.35);
  root.add(sign.root);
  const controlPanel = createControlPanel({ materials, title: 'ST2 · LEG ASSEMBLY', describe, stateColors: { LEG_FITTING: '#e3a52b', CLAMPING: '#5d8de0', FLIPPING: '#c78bd8', OUTPUT: '#39c46a' } });
  controlPanel.root.name = 'ControlPanel';
  controlPanel.root.position.set(1.6, 0, 1.2);
  controlPanel.root.rotation.y = THREE.MathUtils.degToRad(17.2);
  root.add(controlPanel.root);
  const stackLight = createStackLight(materials, 2.11);
  stackLight.root.name = 'StackLight';
  stackLight.root.position.set(2, 0, -0.9);
  root.add(stackLight.root);

  return { root, materials, conveyor, arm, rack, cradle, controlPanel, stackLight };
}
