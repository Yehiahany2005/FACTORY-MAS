import * as THREE from 'three';
import { box, cylinder, cylinderBetween, disposeTree, group, hose, roundedBox } from '../../../kit/Geometry.js';
import { createKitMaterials } from '../../../kit/Materials.js';
import { createStationBase } from '../../../kit/StationBase.js';
import { createStackLight, createStationSign } from '../../../kit/Equipment.js';
import { createControlPanel } from '../../../kit/ControlPanel.js';
import { createCartesianGantry } from '../../../kit/Robots.js';
import { ST1 } from './St1Definition.js';

function createMaterials() {
  const standard = (parameters) => new THREE.MeshStandardMaterial(parameters);
  return {
    ...createKitMaterials(),
    roller: standard({ color: 0xc9ced3, metalness: 0.85, roughness: 0.3 }),
    mark: standard({ color: 0x23272b, metalness: 0.2, roughness: 0.6 }),
    extractor: standard({ color: 0x8a9096, metalness: 0.3, roughness: 0.55 }),
    bitBand: standard({ color: 0x6b7077, metalness: 0.9, roughness: 0.35 }),
  };
}

/** Roller conveyor along X at z = 0: 44 rollers, two side frames, eight legs, a gear motor. */
function createRollerConveyor(materials) {
  const { rollerRadius, rollerLength, rollerCount, rollerX0, rollerPitch } = ST1.conveyor;
  const root = group(null, 'RollerConveyor');
  const rollers = [];
  for (let k = 0; k < rollerCount; k += 1) {
    const roller = cylinder(root, rollerRadius, rollerLength, [rollerX0 + rollerPitch * k, 0.82, 0], materials.roller, `Roller ${k + 1}`, { axis: 'z', segments: 12 });
    // Two dark marks near the ends, outside the table's width, show the roller turning.
    [-1, 1].forEach((side) => box(roller, [0.012, 0.006, 0.02], [0, rollerRadius, side * 0.44], materials.mark, `Roller mark ${k + 1}`));
    rollers.push(roller);
  }
  [-1, 1].forEach((side) => {
    roundedBox(root, [4.4, 0.12, 0.05], [0, 0.78, side * 0.5], materials.aluminium, side > 0 ? 'Side frame front' : 'Side frame rear', 0.004, 1);
    [-2.0, -1.0, 1.0, 2.0].forEach((x) => {
      box(root, [0.05, 0.7, 0.05], [x, 0.37, side * 0.5], materials.frame, 'Conveyor leg');
      roundedBox(root, [0.07, 0.02, 0.07], [x, 0.01, side * 0.5], materials.rubber, 'Rubber foot', 0.004, 1);
    });
  });
  const motor = group(root, 'GearMotor', [-1.9, 0.66, 0]);
  roundedBox(motor, [0.2, 0.12, 0.14], [0, 0, 0], materials.machineGrey, 'Gear motor body', 0.01, 1);
  cylinder(motor, 0.03, 0.06, [0, 0.07, 0], materials.motor, 'Gear motor cap', { segments: 12 });
  box(root, [0.04, 0.04, 1.0], [-1.9, 0.62, 0], materials.aluminium, 'Motor cross bar');
  return {
    root,
    /** Turns the rollers so their tops move along +X by `distance`. */
    advance(distance) {
      rollers.forEach((roller) => { roller.rotation.z -= distance / rollerRadius; });
    },
  };
}

/** Pneumatic stop pin between two rollers. */
function createTableStop(materials) {
  const { x, topUp, topDown } = ST1.stop;
  const root = group(null, 'TableStop', [x, 0, 0]);
  box(root, [0.04, 0.04, 1.0], [0, 0.64, 0], materials.aluminium, 'Stop cross bar');
  cylinder(root, 0.02, 0.12, [0, 0.72, 0], materials.aluminium, 'Stop air cylinder', { segments: 14 });
  const pin = cylinder(root, 0.012, 0.2, [0, topDown - 0.1, 0], materials.chrome, 'Stop pin', { segments: 12 });
  return { root, set(t) { pin.position.y = topDown - 0.1 + (topUp - topDown) * t; } };
}

/** Two mirrored side clamps that close on the table's long edges. */
function createClamps(materials) {
  const { openFace, closedFace, y, padLength, cylinderZ } = ST1.clamp;
  const root = group(null, 'LocatingClamps');
  const sides = [-1, 1].map((side) => {
    const clamp = group(root, side > 0 ? 'Clamp front' : 'Clamp rear');
    const [z0, z1] = cylinderZ;
    cylinder(clamp, 0.025, z1 - z0, [0, y, side * (z0 + z1) / 2], materials.aluminium, 'Clamp air cylinder', { axis: 'z', segments: 16 });
    roundedBox(clamp, [0.12, 0.1, 0.01], [0, y - 0.04, side * 0.53], materials.frameDark, 'Clamp bracket plate', 0.002, 1);
    const rod = cylinder(clamp, 0.006, 1, [0, y, 0], materials.chrome, 'Clamp rod', { axis: 'z', segments: 10 });
    const pad = roundedBox(clamp, [padLength, 0.03, 0.01], [0, y, 0], materials.rubber, 'Clamp pad', 0.002, 1);
    const place = (t) => {
      const face = openFace + (closedFace - openFace) * t;
      pad.position.z = side * (face + 0.005);
      const length = z0 - (face + 0.01);
      rod.scale.z = length;
      rod.position.z = side * (z0 + face + 0.01) / 2;
    };
    place(0);
    return place;
  });
  return { root, set(t) { sides.forEach((place) => place(t)); } };
}

/** Drill head on the gantry's tool: motor, chuck, bit, chip hood and dust hose. Tool origin = bit tip. */
function addDrillHead(tool, materials) {
  const head = group(tool, 'DrillHead');
  cylinder(head, 0.035, 0.2, [0, 0.22, 0], materials.machineBlue, 'Spindle motor', { segments: 20 });
  cylinder(head, 0.015, 0.05, [0, 0.095, 0], materials.chrome, 'Chuck', { segments: 14 });
  cylinder(head, 0.03, 0.03, [0, 0.335, 0], materials.machineGrey, 'Spindle mount', { segments: 14 });
  const bit = group(head, 'Drill bit', [0, 0, 0]);
  cylinder(bit, 0.005, 0.1, [0, 0.05, 0], materials.chrome, 'Bit shank', { segments: 8 });
  [0.012, 0.03, 0.048, 0.066].forEach((h, i) => cylinder(bit, 0.0056, 0.008, [0, h, 0], materials.bitBand, `Bit spiral ${i + 1}`, { segments: 8 }));
  box(bit, [0.003, 0.05, 0.003], [0.0052, 0.03, 0], materials.bitBand, 'Bit flute');
  cylinder(head, 0.07, 0.06, [0, 0.07, 0], materials.guard, 'Chip hood', { segments: 24, openEnded: true });
  roundedBox(head, [0.14, 0.01, 0.14], [0, 0.105, 0], materials.plasticBlack, 'Hood plate', 0.003, 1);
  cylinder(head, 0.015, 0.04, [0.09, 0.07, 0], materials.plasticBlack, 'Hood port', { axis: 'x', segments: 12 });
  cylinder(head, 0.02, 0.025, [0.075, 0.36, 0], materials.plasticBlack, 'Ram collar fitting', { axis: 'x', segments: 12 });
  hose(head, [[0.11, 0.07, 0], [0.13, 0.14, 0], [0.13, 0.28, 0], [0.09, 0.36, 0]], 0.015, materials.hose, 'Dust hose', { segments: 16, radialSegments: 8 });
  return { head, bit };
}

function createDustExtractor(materials) {
  const root = group(null, 'DustExtractor', ST1.extractor.position);
  roundedBox(root, [0.5, 0.7, 0.4], [0, 0.45, 0], materials.extractor, 'Extractor body', 0.015, 1);
  [-1, 1].forEach((sx) => [-1, 1].forEach((sz) => cylinder(root, 0.03, 0.1, [sx * 0.2, 0.05, sz * 0.14], materials.rubber, 'Extractor foot', { segments: 12 })));
  cylinder(root, 0.125, 0.1, [0, 0.85, 0], materials.machineBlue, 'Extractor motor', { segments: 24 });
  cylinder(root, 0.04, 0.1, [-0.2, 0.85, 0], materials.plasticBlack, 'Inlet stub', { segments: 14 });
  roundedBox(root, [0.3, 0.2, 0.01], [0, 0.4, 0.205], materials.darkPanel, 'Extractor door', 0.004, 1);
  box(root, [0.1, 0.02, 0.02], [0, 0.48, 0.22], materials.chrome, 'Extractor handle');
  return root;
}

function describe(status) {
  return {
    rows: [
      ['Table', status.unit],
      ['Conveyor', status.conveyor],
      ['Clamps', status.clamp],
      ['Drill', status.drill],
      ['Holes', `${status.holes} / ${status.holeTotal}`],
      ['Tables done', status.completed],
    ],
    bar: { fraction: status.holes / status.holeTotal, label: `Holes ${status.holes}/${status.holeTotal}   ·   Speed ${status.speed}×` },
  };
}

/**
 * St1Station
 * ├── StationBase · StationSign · ControlPanel · StackLight
 * ├── RollerConveyor (rollers, side frames, legs, GearMotor) · TableStop · LocatingClamps
 * ├── DrillGantry (kit gantry) › Tool › DrillHead (motor, chuck, Drill bit, hood, dust hose)
 * └── DustExtractor (+ hose from the gantry's right rear post)
 */
export function buildSt1() {
  const materials = createMaterials();
  const root = group(null, `${ST1.code} ${ST1.title}`);
  const base = createStationBase({ materials, bounds: ST1.bounds, walkwayZ: 1.05 });
  base.root.name = 'StationBase';
  root.add(base.root);

  const conveyor = createRollerConveyor(materials);
  root.add(conveyor.root);
  const stop = createTableStop(materials);
  root.add(stop.root);
  const clamps = createClamps(materials);
  root.add(clamps.root);

  let drill = null;
  const gantry = createCartesianGantry({
    materials, name: 'DrillGantry', x: ST1.gantry.x, z: ST1.gantry.z, beamY: ST1.gantry.beamY, minToolY: ST1.gantry.minToolY,
    maxGap: 0.2, fingerLength: ST1.gantry.toolLength,
    extras: (tool) => { drill = addDrillHead(tool, materials); },
  });
  // The drill head replaces the gripper.
  disposeTree(gantry.gripper.root);
  root.add(gantry.root);
  gantry.setTool(ST1.gantry.home);

  const extractor = createDustExtractor(materials);
  root.add(extractor);
  const fitting = cylinder(root, 0.03, 0.04, [1.18, 1.9, -0.72], materials.plasticBlack, 'Post fitting', { axis: 'x', segments: 12 });
  hose(root, [[1.19, 1.9, -0.72], [1.32, 1.8, -0.78], [1.4, 1.4, -0.92], [1.35, 1.05, -0.95], [1.35, 0.9, -0.95]], 0.025, materials.hose, 'Extractor hose', { segments: 24, radialSegments: 8 });
  cylinderBetween(root, [1.16, 1.9, -0.72], [1.2, 1.9, -0.72], 0.034, materials.frameDark, 'Post fitting flange', 12);

  const sign = createStationSign(materials, { code: ST1.code, title: ST1.title, color: '#c8872e' });
  sign.root.name = 'StationSign';
  sign.root.position.set(0, 0, -1.05);
  root.add(sign.root);
  const controlPanel = createControlPanel({
    materials, title: `${ST1.code} · ${ST1.title.toUpperCase()}`, describe,
    stateColors: { INFEED: '#4fb3e8', DRILLING: '#e3a52b', OUTFEED: '#39c46a', WAITING: '#f2a516', HOLDING: '#f2a516' },
  });
  controlPanel.root.name = 'ControlPanel';
  controlPanel.root.position.set(...ST1.panel.position);
  controlPanel.root.rotation.y = THREE.MathUtils.degToRad(ST1.panel.yaw);
  root.add(controlPanel.root);
  const stackLight = createStackLight(materials);
  stackLight.root.name = 'StackLight';
  stackLight.root.position.set(...ST1.stackLight.position);
  root.add(stackLight.root);

  stop.set(0);
  clamps.set(0);
  return { root, materials, conveyor, stop, clamps, gantry, drill, fitting, extractor, controlPanel, stackLight };
}
