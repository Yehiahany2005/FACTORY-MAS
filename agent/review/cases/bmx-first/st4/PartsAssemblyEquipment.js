import * as THREE from 'three';
import { box, cylinder, group, roundedBox } from '../../../kit/Geometry.js';
import { createKitMaterials } from '../../../kit/Materials.js';
import { createStationBase } from '../../../kit/StationBase.js';
import { createStackLight, createStationSign } from '../../../kit/Equipment.js';
import { createControlPanel } from '../../../kit/ControlPanel.js';
import { createSixAxisArm } from '../../../kit/Robots.js';
import { BENCH_X, ST4 } from './PartsAssemblyDefinition.js';

/*
 * Tree:
 *   root
 *   ├ StationBase, StationSign, ControlPanel, StackLight
 *   ├ HookConveyor (I-beam rail, five posts with brackets)
 *   └ per bench k: Arm{k} (Gripper{k}, Driver{k}), Stand{k}, PartsRack{k}
 */

export function createMaterials() {
  const standard = (parameters) => new THREE.MeshStandardMaterial(parameters);
  return {
    ...createKitMaterials(),
    rackGrey: standard({ color: 0x6b7178, metalness: 0.5, roughness: 0.5 }),
    postGrey: standard({ color: 0x8a9096, metalness: 0.4, roughness: 0.55 }),
    trayBlack: standard({ color: 0x1b1d20, metalness: 0.1, roughness: 0.8 }),
    driverGrey: standard({ color: 0x9aa0a6, metalness: 0.5, roughness: 0.4 }),
    driverBlue: standard({ color: 0x2b5fb5, metalness: 0.3, roughness: 0.45 }),
    railSteel: standard({ color: 0xaab0b6, metalness: 0.7, roughness: 0.4 }),
  };
}

function createHookConveyor(materials) {
  const { rail } = ST4;
  const g = group(null, 'HookConveyor');
  const y = rail.underside;
  box(g, [rail.length, 0.02, 0.12], [0, y + 0.09, 0], materials.railSteel, 'Rail top flange');
  box(g, [rail.length, 0.06, 0.02], [0, y + 0.05, 0], materials.railSteel, 'Rail web');
  box(g, [rail.length, 0.02, 0.12], [0, y + 0.01, 0], materials.railSteel, 'Rail bottom flange');
  rail.postX.forEach((x, i) => {
    box(g, [0.08, y - 0.1, 0.08], [x, (y - 0.1) / 2, rail.postZ], materials.postGrey, `Rail post ${i + 1}`);
    box(g, [0.14, 0.03, 0.14], [x, 0.015, rail.postZ], materials.postGrey, `Rail post foot ${i + 1}`);
    box(g, [0.16, 0.04, 0.12], [x, y - 0.07, rail.postZ / 2], materials.postGrey, `Rail bracket ${i + 1}`);
    box(g, [0.1, 0.02, 0.1], [x, y - 0.1, rail.postZ], materials.postGrey, `Rail post cap ${i + 1}`);
  });
  return g;
}

/** A hook trolley: two wheels on the rail, a body, a hanger rod that stretches down to `bottomY`. */
export function createTrolley(materials, name) {
  const g = group(null, name);
  const y = ST4.rail.underside;
  roundedBox(g, [0.14, 0.05, 0.08], [0, y - 0.03, 0], materials.frameDark, 'Trolley body', 0.01, 1);
  [-0.045, 0.045].forEach((dx, i) => cylinder(g, 0.02, 0.016, [dx, y + 0.012, 0.054], materials.chrome, `Trolley wheel ${i + 1}`, { axis: 'z', segments: 10 }));
  [-0.045, 0.045].forEach((dx, i) => cylinder(g, 0.02, 0.016, [dx, y + 0.012, -0.054], materials.chrome, `Trolley wheel ${i + 3}`, { axis: 'z', segments: 10 }));
  const rod = cylinder(g, 0.006, 1, [0, y - 0.1, 0], materials.chrome, 'Hanger rod', { segments: 6 });
  const hook = cylinder(g, 0.006, 0.07, [0, y - 0.3, 0], materials.chrome, 'J-hook cradle', { axis: 'z', segments: 6 });
  /** Frame hanging from the J-hook: the rod runs down to the top tube at `topY`. */
  g.userData.hang = (x, topY, withRod = true) => {
    g.position.x = x;
    rod.visible = withRod;
    hook.visible = withRod;
    const length = Math.max(0.02, y - 0.05 - topY);
    rod.scale.y = length;
    rod.position.y = y - 0.05 - length / 2;
    hook.position.y = topY - 0.008;
  };
  g.userData.hang(0, y - 0.3);
  return g;
}

function createStand(materials, k, x) {
  const g = group(null, `Stand${k}`);
  g.position.set(x, 0, ST4.stand.z);
  box(g, [0.3, 0.02, 0.3], [0, 0.01, 0], materials.rackGrey, 'Stand base plate');
  box(g, [0.1, 0.56, 0.1], [0, 0.3, 0], materials.rackGrey, 'Stand post');
  roundedBox(g, [0.16, 0.04, 0.12], [0, 0.6, 0], materials.frameDark, 'Stand cradle', 0.008, 1);
  return g;
}

function createRack(materials, k, x) {
  const g = group(null, `PartsRack${k}`);
  g.position.set(x - 0.9, 0, 0.75);
  box(g, [0.9, 0.03, 1.1], [0, 0.485, 0], materials.rackGrey, 'Rack shelf');
  [[-0.43, -0.53], [0.43, -0.53], [-0.43, 0.53], [0.43, 0.53]].forEach(([dx, dz], i) => box(g, [0.04, 0.47, 0.04], [dx, 0.235, dz], materials.rackGrey, `Rack leg ${i + 1}`));
  box(g, [0.9, 0.04, 0.04], [0, 0.2, -0.53], materials.rackGrey, 'Rack rear brace');
  box(g, [0.9, 0.04, 0.04], [0, 0.2, 0.53], materials.rackGrey, 'Rack front brace');
  box(g, [0.9, 0.02, 0.02], [0, 0.51, 0.55], materials.rackGrey, 'Rack lip front');
  box(g, [0.9, 0.02, 0.02], [0, 0.51, -0.55], materials.rackGrey, 'Rack lip rear');
  [-0.45, 0.45].forEach((dx, i) => box(g, [0.02, 0.02, 1.1], [dx, 0.51, 0], materials.rackGrey, `Rack lip side ${i + 1}`));
  // Two wheel slots: guide rod pairs 0.07 apart at world x = bench − 0.85 and − 1.05 (spec: −4.45, −4.65 for bench 1), z = 0.46.
  [0.05, -0.15].forEach((dx, s) => [-0.035, 0.035].forEach((off, r) => cylinder(g, 0.01, 0.5, [dx + off, 0.75, 0.46 - 0.75], materials.chrome, `Wheel slot ${s + 1} rod ${r + 1}`, { segments: 8 })));
  // Shallow black trays for the small parts, one per lane.
  [0.75, 0.9, 1.08, 1.25].forEach((lz, i) => roundedBox(g, [0.84, 0.012, 0.12], [-0.02, 0.506, lz - 0.75], materials.trayBlack, `Lane tray ${i + 1}`, 0.004, 1));
  return g;
}

function createDriver(materials, k) {
  const d = group(null, `Driver${k}`);
  d.position.set(0.13, 0, 0);
  cylinder(d, 0.015, 0.15, [0, 0.12, 0], materials.driverGrey, 'Driver body', { segments: 12 });
  cylinder(d, 0.012, 0.1, [0, 0.245, 0], materials.driverBlue, 'Driver motor', { segments: 12 });
  const bit = cylinder(d, 0.003, 0.06, [0, 0.03, 0], materials.chrome, `Driver bit ${k}`, { segments: 6 });
  box(d, [0.13, 0.016, 0.022], [-0.065, 0.1, 0], materials.driverGrey, 'Driver clip');
  d.userData.bit = bit;
  return d;
}

export function buildPartsAssembly() {
  const materials = createMaterials();
  const root = group(null, 'PartsAssemblyStation');
  const base = createStationBase({ materials, bounds: ST4.bounds, walkwayZ: ST4.walkwayZ });
  base.root.name = 'StationBase';
  root.add(base.root);
  root.add(createHookConveyor(materials));

  const sign = createStationSign(materials, { code: ST4.code, title: ST4.title, color: '#2c8f6a' });
  sign.root.name = 'StationSign';
  sign.root.position.set(0, 0, -1.8);
  root.add(sign.root);

  const controlPanel = createControlPanel({
    materials,
    title: 'ST4 · PARTS ASSEMBLY',
    describe: (s) => ({
      rows: [['Unit', s.unit], ['Arm', s.robot], ['Gripper', s.gripper], ['Parts fitted', `${s.installed} / ${s.total}`], ['Bikes built', s.completed]],
      bar: { fraction: s.total ? s.installed / s.total : 0, label: `Bike ${s.installed}/${s.total} parts` },
    }),
    stateColors: { INFEED: '#4fb3e8', ASSEMBLY: '#e3a52b', FASTENING: '#5d8de0', ADJUSTING: '#d6e4ec', OUTPUT: '#39c46a', WAITING: '#f2a516', HOLDING: '#f2a516' },
  });
  controlPanel.root.name = 'ControlPanel';
  controlPanel.root.position.set(-0.1, 0, 1.8);
  controlPanel.root.rotation.y = THREE.MathUtils.degToRad(17.2);
  root.add(controlPanel.root);

  const stackLight = createStackLight(materials);
  stackLight.root.name = 'StackLight';
  stackLight.root.position.set(4.75, 0, -1);
  root.add(stackLight.root);

  const benches = BENCH_X.map((x, i) => {
    const k = i + 1;
    const arm = createSixAxisArm({ materials, position: [x, 0, ST4.arm.z], heading: ST4.arm.heading });
    arm.root.name = `Arm${k}`;
    arm.gripper.root.name = `Gripper${k}`;
    const driver = createDriver(materials, k);
    arm.tool.add(driver);
    root.add(arm.root);
    const stand = createStand(materials, k, x);
    root.add(stand);
    const rack = createRack(materials, k, x);
    root.add(rack);
    return { k, x, arm, driver, stand, rack };
  });

  return { root, materials, controlPanel, stackLight, benches };
}
