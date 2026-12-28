import * as THREE from 'three';
import { box, cylinder, cylinderBetween, group, roundedBox } from '../../../kit/Geometry.js';
import { createKitMaterials } from '../../../kit/Materials.js';
import { createStationBase } from '../../../kit/StationBase.js';
import { createStackLight, createStationSign } from '../../../kit/Equipment.js';
import { createControlPanel } from '../../../kit/ControlPanel.js';
import { createSixAxisArm } from '../../../kit/Robots.js';
import { createCarrier, createOverheadRail, railPath } from '../../../kit/Overhead.js';
import { BENCH_X, ST4 } from './PartsAssemblyDefinition.js';

/*
 * Tree:
 *   root
 *   ├ StationBase, StationSign, ControlPanel, StackLight
 *   ├ HookConveyor (main rail, a siding over each bench, posts)
 *   └ per bench k: Arm{k} (Gripper{k}), DriverArm{k} (Driver{k}), Stand{k} (cradle, jaws), PartsRack{k} (kit shelf), Hook carrier {k}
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

/** The way of a bike on its hook: in on the main rail, onto the bench's siding, and back. */
function benchPath(x) {
  const corners = [[ST4.ports.input.at[0], 0], ...ST4.rail.siding.map(([dx, z]) => [x + dx, z]), [ST4.ports.output.at[0] + 0.04, 0]];
  return railPath(corners.filter((corner, i) => i === 0 || Math.hypot(corner[0] - corners[i - 1][0], corner[1] - corners[i - 1][1]) > 0.01), ST4.rail.radius);
}

function createHookConveyor(materials) {
  const { minX, maxX } = ST4.bounds;
  return createOverheadRail({
    materials,
    paths: [railPath([[minX, 0], [maxX, 0]]), ...BENCH_X.map((x) => railPath(ST4.rail.siding.map(([dx, z]) => [x + dx, z]), ST4.rail.radius))],
    // A post at the front of each bench reaches over the main rail to the siding.
    posts: [{ x: minX + 0.1, z: 0, side: 0.6 }, ...BENCH_X.map((x) => ({ x: x + 0.2, z: ST4.stand.z, side: 0.6 - ST4.stand.z }))],
    name: 'HookConveyor',
  });
}

/** The bench stand: a cradle under the bottom bracket, and jaws that slide in and hold the seat tube. */
function createStand(materials, k, x) {
  const g = group(null, `Stand${k}`, [x, 0, ST4.stand.z]);
  const bracket = ST4.stand.workY + 0.27; // the bottom bracket's height
  box(g, [0.5, 0.02, 0.5], [-0.08, 0.01, 0.06], materials.rackGrey, 'Stand base plate');
  box(g, [0.06, bracket - 0.064, 0.06], [0, (bracket - 0.064) / 2 + 0.02, 0], materials.rackGrey, 'Stand post');
  box(g, [0.075, 0.02, 0.08], [0, bracket - 0.035, 0], materials.frameDark, 'Stand cradle');
  [-1, 1].forEach((side) => { box(g, [0.012, 0.022, 0.04], [side * 0.031, bracket - 0.022, 0], materials.frameDark, 'Cradle cheek'); });
  // Seat tube at the jaws: 0.23 above the bracket on its slope.
  const [jx, jy] = [-0.2 * (0.23 / 0.37), bracket + 0.23];
  box(g, [0.05, jy - 0.02, 0.05], [jx - 0.1, (jy - 0.02) / 2 + 0.02, 0.24], materials.rackGrey, 'Jaw column');
  box(g, [0.16, 0.05, 0.05], [jx - 0.045, jy, 0.24], materials.rackGrey, 'Jaw bracket');
  const slide = group(g, `Jaws ${k}`, [jx, jy, 0]);
  slide.rotation.z = Math.atan2(0.37, -0.2) - Math.PI / 2;
  cylinder(slide, 0.012, 0.2, [0, 0, 0.17], materials.chrome, 'Jaw rod', { axis: 'z', segments: 12 });
  box(slide, [0.09, 0.05, 0.03], [0, 0, 0.066], materials.driverBlue, 'Jaw body');
  const jaws = [-1, 1].map((side) => {
    const jaw = group(slide, side < 0 ? 'Jaw left' : 'Jaw right');
    box(jaw, [0.012, 0.045, 0.08], [0, 0, 0.012], materials.frameDark, 'Jaw plate');
    return { jaw, side };
  });
  const api = {
    root: g,
    /** slide 0 back … 1 at the tube; grip 0 open … 1 closed on it. */
    set(inAmount, grip) {
      slide.position.z = ST4.stand.jawBack * (1 - inAmount);
      jaws.forEach(({ jaw, side }) => { jaw.position.x = side * (0.0225 + 0.014 * (1 - grip)); });
    },
  };
  api.set(0, 0);
  return api;
}

/** The kit rack: a shelf that sinks into its cabinet when it is empty and comes up with the next bike's parts. */
function createRack(materials, k, x) {
  const { dx, z, size: [w, d], shelf } = ST4.rack;
  const g = group(null, `PartsRack${k}`, [x + dx, 0, z]);
  const wall = shelf + 0.01;
  [-1, 1].forEach((side) => {
    box(g, [w, wall - 0.03, 0.012], [0, (wall + 0.03) / 2, side * (d / 2 - 0.006)], materials.rackGrey, side < 0 ? 'Rack back' : 'Rack front');
    box(g, [0.012, wall - 0.03, d - 0.024], [side * (w / 2 - 0.006), (wall + 0.03) / 2, 0], materials.rackGrey, 'Rack side');
  });
  box(g, [w, 0.03, d], [0, 0.015, 0], materials.frameDark, 'Rack floor');
  const kit = group(g, `Kit shelf ${k}`);
  box(kit, [w - 0.03, 0.02, d - 0.03], [0, shelf - 0.01, 0], materials.trayBlack, 'Shelf plate');
  const at = (px, y, pz) => [px - dx, shelf + y, pz - z];
  // Two forks hold each wheel upright, two pins the chain, a socket the stem and the seat post.
  [-0.76, -0.95].forEach((px) => [-0.13, 0.13].forEach((off) => [-1, 1].forEach((side) => box(kit, [0.008, 0.09, 0.03], at(px + side * 0.032, 0.045, -1.85 + off), materials.chrome, 'Wheel fork'))));
  [-0.17, 0.17].forEach((off) => [-1, 1].forEach((side) => box(kit, [0.006, 0.05, 0.02], at(-1.16 + side * 0.012, 0.025, -1.85 + off), materials.chrome, 'Chain pin')));
  [[-1.07, -1.86, 0.017], [-1.31, -2.07, 0.015]].forEach(([px, pz, r]) => [0, 1, 2].forEach((n) => {
    const a = (n / 3) * Math.PI * 2 + 0.5;
    cylinder(kit, 0.003, 0.06, at(px + Math.cos(a) * (r + 0.001), 0.03, pz + Math.sin(a) * (r + 0.001)), materials.chrome, 'Post pin', { segments: 6 });
  }));
  return { root: g, kit, sink(amount) { kit.position.y = -ST4.rack.sink * amount; } };
}

/** The second arm's only tool: a right-angle nutrunner. Its socket reaches `reach` along tool-local +x at the tool point's height. */
function createDriver(materials, k) {
  const { reach, shaft } = ST4.tightener;
  const d = group(null, `Driver${k}`);
  cylinder(d, 0.034, 0.024, [0, 0.158 + shaft, 0], materials.frameDark, 'Driver mount', { segments: 18 });
  cylinder(d, 0.015, shaft, [0, 0.146 + shaft / 2, 0], materials.chrome, 'Driver shaft', { segments: 14 });
  cylinder(d, 0.024, 0.125, [0, 0.084, 0], materials.driverBlue, 'Driver motor', { segments: 16 });
  roundedBox(d, [0.05, 0.04, 0.036], [0.006, 0.004, 0], materials.driverGrey, 'Angle head', 0.008, 1);
  const bit = group(d, `Driver bit ${k}`);
  cylinderBetween(bit, [0.03, 0, 0], [reach - 0.016, 0, 0], 0.006, materials.chrome, 'Socket shaft', 10);
  cylinderBetween(bit, [reach - 0.018, 0, 0], [reach, 0, 0], 0.0115, materials.chrome, 'Socket', 6);
  return { root: d, bit };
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
  sign.root.position.set(-0.1, 0, -2.5);
  root.add(sign.root);

  const controlPanel = createControlPanel({
    materials,
    title: 'ST4 · PARTS ASSEMBLY',
    describe: (s) => ({
      rows: [['Unit', s.unit], ['Fitting arm', s.robot], ['Nutrunner', s.driver], ['Gripper', s.gripper], ['Parts fitted', `${s.installed} / ${s.total}`], ['Bikes built', s.completed]],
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
    const { fitter, tightener } = ST4;
    const arm = createSixAxisArm({ materials, position: [x + fitter.dx, 0, fitter.z], heading: -Math.PI / 2, maxGap: fitter.maxGap, name: `Arm${k}` });
    arm.gripper.root.name = `Gripper${k}`;
    root.add(arm.root);
    const helper = createSixAxisArm({ materials, position: [x + tightener.dx, 0, tightener.z], heading: -Math.PI / 2, fingerLength: 0.12 + tightener.shaft, name: `DriverArm${k}`, bodyMaterial: materials.driverBlue });
    helper.gripper.root.removeFromParent();
    const driver = createDriver(materials, k);
    helper.tool.add(driver.root);
    root.add(helper.root);
    const stand = createStand(materials, k, x);
    root.add(stand.root);
    const rack = createRack(materials, k, x);
    root.add(rack.root);
    const hook = createCarrier({ materials, name: `Hook carrier ${k}` });
    root.add(hook.root);
    return { k, x, arm, helper, driver, stand, rack, hook, path: benchPath(x) };
  });

  return { root, materials, controlPanel, stackLight, benches };
}
