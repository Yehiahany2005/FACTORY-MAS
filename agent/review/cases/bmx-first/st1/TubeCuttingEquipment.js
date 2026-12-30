import * as THREE from 'three';
import {
  box, cylinder, cylinderBetween, cylinderGeometry, group, hose, addMesh, roundedBox,
} from '../../../kit/Geometry.js';
import { createKitMaterials } from '../../../kit/Materials.js';
import { createStationBase } from '../../../kit/StationBase.js';
import { createStackLight, createStationSign } from '../../../kit/Equipment.js';
import { createControlPanel } from '../../../kit/ControlPanel.js';
import { createScaraRobot } from '../../../kit/Robots.js';
import { LinePath } from '../../../kit/LineLayout.js';
import { createLineConveyor } from '../../../kit/LineConveyor.js';
import { createTubeTray } from '../product/index.js';
import { ST1, STATE_COLORS } from './TubeCuttingDefinition.js';

function createMaterials() {
  const kit = createKitMaterials();
  const standard = (p) => new THREE.MeshStandardMaterial(p);
  const hood = kit.safetyYellow.clone();
  hood.side = THREE.DoubleSide;
  return {
    ...kit,
    hood,
    legGrey: standard({ color: 0x7c8590, metalness: 0.4, roughness: 0.5 }),
    stockSteel: standard({ color: 0xc9ced4, metalness: 0.9, roughness: 0.25 }),
    bladeSteel: standard({ color: 0xdfe3e8, metalness: 0.95, roughness: 0.2 }),
    slotMark: standard({ color: 0x1d2024, metalness: 0, roughness: 0.9 }),
    drawer: standard({ color: 0x3b3f45, metalness: 0.3, roughness: 0.6 }),
  };
}

const rb = (parent, size, pos, material, name, radius = 0.004) => roundedBox(parent, size, pos, material, name, radius, 1);

function stockTube(parent, materials, name) {
  const geometry = cylinderGeometry(0.014, 1, { axis: 'x', segments: 20 });
  return addMesh(parent, geometry, materials.stockSteel, name);
}

/** Places a stock tube (unit-length cylinder scaled along X): rear end at `rear`, length `length`. */
export function setStock(mesh, rear, length, y, z) {
  mesh.scale.x = length;
  mesh.position.set(rear + length / 2, y, z);
}

function buildMagazine(root, materials) {
  const mag = group(root, 'TrayMagazine');
  [-1.22, -0.38].forEach((x) => [-0.25, 0.25].forEach((z) => {
    rb(mag, [0.05, 1.4, 0.05], [x, 0.7, z], materials.legGrey, 'Magazine post', 0.004);
  }));
  rb(mag, [0.9, 0.04, 0.04], [-0.8, 1.4, 0.25], materials.legGrey, 'Top frame front', 0.003);
  rb(mag, [0.9, 0.04, 0.04], [-0.8, 1.4, -0.25], materials.legGrey, 'Top frame rear', 0.003);
  [-1.22, -0.38].forEach((x) => rb(mag, [0.04, 0.04, 0.5], [x, 1.4, 0], materials.legGrey, 'Top frame side', 0.003));
  rb(mag, [0.9, 0.02, 0.5], [-0.8, 0.89, 0], materials.brushed, 'Shelf plate', 0.003);
  const trays = [];
  for (let i = 0; i < ST1.magazine.trays; i += 1) {
    const tray = createTubeTray(`Magazine tray ${i + 1}`);
    tray.position.set(-0.8, 0.9 + ST1.magazine.stackStep * i, 0);
    mag.add(tray);
    trays.push(tray);
  }
  // Pusher: pneumatic cylinder on a pedestal, rod and plate.
  box(mag, [0.08, 0.91, 0.08], [-1.3, 0.455, 0], materials.legGrey, 'Pusher pedestal');
  cylinder(mag, 0.03, 0.1, [-1.3, 0.94, 0], materials.machineBlue, 'Pusher cylinder', { axis: 'x', segments: 20 });
  const rod = addMesh(mag, cylinderGeometry(0.01, 1, { axis: 'x', segments: 12 }), materials.chrome, 'Pusher rod');
  const plate = rb(mag, [0.01, 0.07, 0.36], [ST1.magazine.plateRestX, 0.94, 0], materials.aluminium, 'Pusher plate', 0.002);
  const valve = rb(mag, [0.06, 0.06, 0.06], [-1.275, 1.1, -0.25], materials.machineGrey, 'Air valve', 0.004);
  hose(mag, [[-1.34, 0.965, 0], [-1.36, 1.05, -0.1], [-1.3, 1.1, -0.2], [-1.3, 1.1, -0.22]], 0.004, materials.airLine, 'Pusher air line');
  void valve;
  const setPlate = (x) => {
    plate.position.x = x;
    const length = Math.max(0.001, x - ST1.magazine.rodBaseX);
    rod.scale.x = length;
    rod.position.set(ST1.magazine.rodBaseX + length / 2, 0.94, 0);
  };
  setPlate(ST1.magazine.plateRestX);
  return { root: mag, trays, setPlate };
}

function buildRack(root, materials) {
  const rack = group(root, 'TubeRack');
  [-2.25, -1.4, -0.55].forEach((x) => [-1.05, -0.75].forEach((z) => rb(rack, [0.05, 0.82, 0.05], [x, 0.41, z], materials.legGrey, 'Rack leg', 0.004)));
  [-1.05, -0.75].forEach((z) => box(rack, [1.7, 0.05, 0.06], [-1.4, 0.845, z], materials.aluminium, 'Rack rail'));
  [-2.1, -1.7, -1.1, -0.7].forEach((x) => {
    box(rack, [0.06, 0.02, 0.2], [x, 0.87, -0.95], materials.frameDark, 'Stand beam');
    rb(rack, [0.06, 0.06, 0.2], [x, 0.91, -0.9], materials.frame, 'V-roller stand', 0.004);
    cylinder(rack, 0.03, 0.04, [x, 0.956, -0.9], materials.chrome, 'Roller', { axis: 'z', segments: 16 });
  });
  const feed = [1, 2, 3].map((n) => stockTube(root, materials, `Stock tube ${n}`));
  // Feed carriage on the front rail with a yellow clamp arm.
  const carriage = group(rack, 'Feed carriage', [-2.3, 0.92, -0.75]);
  rb(carriage, [0.1, 0.1, 0.09], [0, 0, 0], materials.machineGrey, 'Carriage block', 0.005);
  rb(carriage, [0.04, 0.04, 0.14], [0.03, 0.08, -0.07], materials.safetyYellow, 'Clamp arm', 0.003);
  return { root: rack, feed, carriage };
}

function buildSaw(root, materials) {
  const saw = group(root, 'TubeSaw');
  rb(saw, [0.8, 0.9, 0.6], [0, 0.45, -0.9], materials.machineBlue, 'Saw cabinet', 0.01);
  rb(saw, [0.3, 0.2, 0.02], [-0.2, 0.5, -0.59], materials.drawer, 'Scrap drawer front', 0.003);
  box(saw, [0.12, 0.02, 0.02], [-0.2, 0.56, -0.575], materials.chrome, 'Drawer handle');
  rb(saw, [0.1, 0.086, 0.12], [-0.22, 0.943, -0.9], materials.stainless, 'V-block', 0.004);
  [-1, 1].forEach((s) => box(saw, [0.1, 0.02, 0.008], [-0.22, 0.996, -0.9 + s * 0.024], materials.stainless, 'V-block cheek'));
  // Clamp (moves with a cut).
  const clamp = group(saw, 'Clamp');
  cylinder(clamp, 0.025, 0.15, [-0.22, 1.105, -0.9], materials.legGrey, 'Clamp cylinder', { segments: 20 });
  rb(clamp, [0.08, 0.03, 0.05], [-0.22, 1.03, -0.9], materials.frameDark, 'Clamp foot', 0.003);
  // Column and saw head.
  rb(saw, [0.2, 0.02, 0.16], [0, 0.91, -1.12], materials.frameDark, 'Column base plate', 0.003);
  rb(saw, [0.1, 0.4, 0.1], [0, 1.1, -1.12], materials.legGrey, 'Column', 0.005);
  const head = group(saw, 'SawHead');
  rb(head, [0.06, 0.06, 0.1], [0, 1.15, -1.08], materials.machineGrey, 'Head arm', 0.004);
  rb(head, [0.1, 0.1, 0.14], [0, 1.15, -1.02], materials.motor, 'Saw motor', 0.006);
  cylinder(head, 0.012, 0.06, [0, 1.15, -0.93], materials.chrome, 'Blade arbor', { axis: 'z', segments: 12 });
  const blade = group(head, 'SawBlade', [ST1.saw.x, ST1.saw.restY, ST1.saw.z]);
  blade.rotation.y = ST1.saw.angle;
  const spin = group(blade, 'Blade spin');
  cylinder(spin, 0.1, 0.005, [0, 0, 0], materials.bladeSteel, 'Blade disc', { axis: 'z', segments: 40 });
  cylinder(spin, 0.02, 0.01, [0, 0, 0], materials.chrome, 'Blade hub', { axis: 'z', segments: 12 });
  const teeth = new THREE.InstancedMesh(new THREE.BoxGeometry(0.012, 0.014, 0.006), materials.bladeSteel, 24);
  teeth.name = 'Blade teeth';
  const m = new THREE.Matrix4();
  for (let i = 0; i < 24; i += 1) {
    const a = (i / 24) * Math.PI * 2;
    m.compose(new THREE.Vector3(Math.cos(a) * 0.1, Math.sin(a) * 0.1, 0), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), a), new THREE.Vector3(1, 1, 1));
    teeth.setMatrixAt(i, m);
  }
  spin.add(teeth);
  // Yellow half hood over the upper half of the blade.
  const hoodGeometry = new THREE.CylinderGeometry(0.115, 0.115, 0.03, 24, 1, true, Math.PI / 2, Math.PI);
  hoodGeometry.rotateX(Math.PI / 2);
  const hood = addMesh(blade, hoodGeometry, materials.hood, 'Blade hood', [0, 0, 0], { castShadow: false });
  void hood;
  // Cable from column to cabinet.
  hose(saw, [[0.04, 1.0, -1.17], [0.08, 0.96, -1.19], [0.1, 0.9, -1.15]], 0.005, materials.hose, 'Saw cable');
  // Outfeed strip.
  box(saw, [0.3, 0.074, 0.1], [0.2, 0.937, -0.9], materials.legGrey, 'Outfeed stand');
  box(saw, [0.3, 0.012, 0.05], [0.2, 0.98, -0.9], materials.rubber, 'Outfeed strip');
  return { root: saw, head, blade, spin, clamp };
}

function buildTable(root, materials) {
  const table = group(root, 'CollectTable');
  rb(table, [0.55, 0.03, 0.7], [0.675, 0.885, -0.63], materials.stainless, 'Table top', 0.004);
  [0.44, 0.91].forEach((x) => [-0.95, -0.31].forEach((z) => rb(table, [0.04, 0.87, 0.04], [x, 0.435, z], materials.legGrey, 'Table leg', 0.003)));
  const ramp = group(table, 'Ramp', [0.48, 0.943, -0.9]);
  ramp.rotation.z = -Math.atan2(0.086, 0.16);
  box(ramp, [0.19, 0.01, 0.1], [0, 0, 0], materials.brushed, 'Ramp plate');
  [-1, 1].forEach((s) => box(ramp, [0.19, 0.02, 0.01], [0, 0.01, s * 0.055], materials.brushed, 'Ramp rail'));
  rb(table, [0.02, 0.06, 0.7], [0.94, 0.93, -0.63], materials.frameDark, 'Stop rail', 0.003);
  for (let i = 0; i < 10; i += 1) box(table, [0.34, 0.003, 0.003], [0.76, 0.9015, -0.36 - 0.06 * i], materials.slotMark, `Slot mark ${i + 1}`);
  // Pusher bar on thin arms, driven by a servo carriage under the top.
  const bar = group(table, 'Pusher bar', [0.75, 0, ST1.table.barRestZ]);
  rb(bar, [0.36, 0.05, 0.02], [0, 0.925, 0], materials.brushed, 'Pusher bar plate', 0.002);
  [-0.15, 0.0].forEach((dx) => box(bar, [0.02, 0.1, 0.02], [dx, 0.87, 0], materials.aluminium, 'Pusher arm'));
  rb(bar, [0.3, 0.06, 0.06], [-0.075, 0.8, 0], materials.machineBlue, 'Servo carriage', 0.004);
  return { root: table, bar };
}

function describe(status) {
  return {
    rows: [
      ['Unit', status.unit],
      ['Saw', status.saw],
      ['Pick arm', status.robot],
      ['Tubes cut', `${status.cuts} / ${status.setTotal}`],
      ['Trays made', status.completed],
    ],
    bar: { fraction: status.placed / status.setTotal, label: `Tray ${status.placed}/${status.setTotal} tubes · Speed ${status.speed}×` },
  };
}

/**
 * TubeCuttingStation
 * ├── StationBase · StationSign · ControlPanel · StackLight
 * ├── OutputBelt (line conveyor, x -0.3 … 2.35)
 * ├── TrayMagazine (posts, shelf, Magazine tray 1-4, pusher)
 * ├── TubeRack (legs, rails, stands, Feed carriage) + Stock tube 1-3
 * ├── TubeSaw (cabinet, V-block, Clamp, column, SawHead › SawBlade, strip)
 * ├── CollectTable (top, ramp, stop rail, Pusher bar)
 * └── PickArm (SCARA › TubeGripper)
 */
export function buildTubeCutting() {
  const materials = createMaterials();
  const root = group(null, 'TubeCuttingStation');
  const base = createStationBase({ materials, bounds: ST1.bounds, walkwayZ: ST1.walkwayZ });
  base.root.name = 'StationBase';
  root.add(base.root);

  const belt = createLineConveyor({
    materials,
    path: new LinePath([{ kind: 'line', from: [ST1.belt.start, 0], to: [ST1.belt.end, 0] }]),
    beltHeight: ST1.belt.height,
    width: ST1.belt.width,
  });
  belt.root.name = 'OutputBelt';
  root.add(belt.root);

  const magazine = buildMagazine(root, materials);
  const rack = buildRack(root, materials);
  const saw = buildSaw(root, materials);
  const table = buildTable(root, materials);

  const arm = createScaraRobot({ materials, position: ST1.arm.position, links: ST1.arm.links, armHeight: ST1.arm.armHeight, maxGap: ST1.arm.maxGap });
  arm.root.name = 'PickArm';
  arm.gripper.root.name = 'TubeGripper';
  root.add(arm.root);

  const sign = createStationSign(materials, { code: ST1.code, title: 'Tube cutting', color: '#2f6fb5' });
  sign.root.name = 'StationSign';
  sign.root.position.set(0, 0, -1.3);
  root.add(sign.root);

  const controlPanel = createControlPanel({ materials, title: 'ST1 · TUBE CUTTING', describe, stateColors: STATE_COLORS });
  controlPanel.root.name = 'ControlPanel';
  controlPanel.root.position.set(-1.7, 0, 1.15);
  controlPanel.root.rotation.y = 0.3;
  root.add(controlPanel.root);

  const stackLight = createStackLight(materials);
  stackLight.root.name = 'StackLight';
  stackLight.root.position.set(2, 0, -0.7);
  root.add(stackLight.root);

  return { root, materials, belt, magazine, rack, saw, table, arm, controlPanel, stackLight };
}

export { cylinderBetween };
