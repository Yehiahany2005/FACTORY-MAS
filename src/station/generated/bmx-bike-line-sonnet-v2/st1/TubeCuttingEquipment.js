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
import { TUBE_RADIUS, createTubeTray } from '../product/index.js';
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
  const geometry = cylinderGeometry(TUBE_RADIUS, 1, { axis: 'x', segments: 20 });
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
  // The refill box: new trays come down out of it onto the stack.
  rb(mag, [0.88, 0.2, 0.5], [-0.8, 1.41, 0], materials.machineBlue, 'Tray refill box', 0.006);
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
  const { rack: R } = ST1;
  [-2.25, -1.4, -0.55].forEach((x) => [-1.05, -0.75].forEach((z) => rb(rack, [0.05, 0.82, 0.05], [x, 0.41, z], materials.legGrey, 'Rack leg', 0.004)));
  box(rack, [1.7, 0.05, 0.06], [-1.4, 0.845, -1.05], materials.aluminium, 'Rack rear rail');
  box(rack, [1.9, 0.05, 0.06], [-1.36, 0.872, -0.75], materials.aluminium, 'Feed rail');
  [-2.1, -1.7, -1.1, -0.7].forEach((x) => {
    box(rack, [0.06, 0.02, 0.24], [x, 0.86, -0.92], materials.frameDark, 'Stand beam');
    rb(rack, [0.05, 0.05, 0.12], [x, 0.895, -0.9], materials.frame, 'Roller stand', 0.004);
    cylinder(rack, 0.03, 0.05, [x, 0.954, -0.9], materials.chrome, 'Roller', { axis: 'z', segments: 16 });
    cylinder(rack, 0.004, 0.1, [x, 0.955, -0.879], materials.chrome, 'Guide pin', { segments: 8 });
  });
  // Sloping bars with the waiting tubes; the upper end is under a hood, where new ones are put on.
  const low = [R.firstZ + 0.03, R.firstY - TUBE_RADIUS - 0.019];
  const high = [-1.5, low[1] + (-1.5 - low[0]) * (R.stepY / R.stepZ)];
  const slopeLength = Math.hypot(high[0] - low[0], high[1] - low[1]);
  [-2.0, -1.4, -0.8].forEach((x) => {
    const bar = box(rack, [0.03, 0.016, slopeLength], [x, (low[1] + high[1]) / 2, (low[0] + high[0]) / 2], materials.brushed, 'Slope bar');
    bar.rotation.x = Math.atan2(high[1] - low[1], low[0] - high[0]);
    box(rack, [0.04, high[1] - 0.01, 0.04], [x, (high[1] - 0.01) / 2, high[0] + 0.02], materials.legGrey, 'Slope leg');
    box(rack, [0.03, low[1] - 0.86, 0.03], [x, 0.86 + (low[1] - 0.86) / 2, -1.04], materials.legGrey, 'Slope strut');
  });
  const hoodDepth = 1.52 + R.hoodZ;
  box(rack, [1.84, 0.01, hoodDepth], [-1.4, 1.2, R.hoodZ - hoodDepth / 2], materials.machineBlue, 'Refill hood top');
  box(rack, [1.84, 0.22, 0.01], [-1.4, 1.095, -1.52], materials.machineBlue, 'Refill hood back');
  box(rack, [1.84, 0.075, 0.01], [-1.4, 1.165, R.hoodZ], materials.machineBlue, 'Refill hood lip');
  [-2.315, -0.485].forEach((x) => box(rack, [0.01, 0.2, hoodDepth], [x, 1.1, R.hoodZ - hoodDepth / 2], materials.machineBlue, 'Refill hood side'));
  // One gate per outer bar holds the first tube back until the feed line is free.
  const gate = group(rack, 'Tube gate');
  [-2.0, -0.8].forEach((x) => box(gate, [0.02, 0.05, 0.006], [x + 0.03, R.firstY - 0.012, R.firstZ + 0.022], materials.safetyYellow, 'Gate finger'));

  const stock = Array.from({ length: R.slots + 1 }, (_, n) => stockTube(root, materials, `Stock tube ${n + 1}`));
  // The feed carriage on the front rail pushes the tube from behind.
  const carriage = group(rack, 'Feed carriage', [-2.3, 0.92, -0.75]);
  rb(carriage, [0.09, 0.075, 0.09], [0, 0.022, 0], materials.machineGrey, 'Carriage block', 0.005);
  rb(carriage, [0.03, 0.04, 0.17], [0.03, 0.08, -0.07], materials.safetyYellow, 'Push arm', 0.003);
  return { root: rack, stock, carriage, gate };
}

function buildSaw(root, materials) {
  const saw = group(root, 'TubeSaw');
  const { saw: S, slide, scrap } = ST1;
  rb(saw, [0.8, 0.9, 0.6], [0, 0.45, -0.9], materials.machineBlue, 'Saw cabinet', 0.01);
  rb(saw, [0.1, 0.082, 0.12], [-0.22, 0.941, -0.9], materials.stainless, 'V-block', 0.004);
  [-1, 1].forEach((s) => box(saw, [0.1, 0.02, 0.008], [-0.22, 0.99, -0.9 + s * 0.021], materials.stainless, 'V-block cheek'));
  // Clamp (moves with a cut), on a bracket from the column.
  rb(saw, [0.04, 0.42, 0.04], [-0.22, 1.11, -1.02], materials.legGrey, 'Clamp post', 0.004);
  box(saw, [0.05, 0.03, 0.16], [-0.22, 1.305, -0.96], materials.legGrey, 'Clamp bracket');
  cylinder(saw, 0.026, 0.13, [-0.22, 1.235, -0.9], materials.legGrey, 'Clamp cylinder', { segments: 20 });
  const clamp = group(saw, 'Clamp');
  cylinder(clamp, 0.009, 0.14, [-0.22, 1.1, -0.9], materials.chrome, 'Clamp rod', { segments: 10 });
  rb(clamp, [0.08, 0.02, 0.05], [-0.22, 1.026, -0.9], materials.frameDark, 'Clamp foot', 0.003);
  // The upright slide behind the tube, and the head that runs up and down on it.
  rb(saw, [0.2, 0.02, 0.14], [0.09, 0.91, -1.12], materials.frameDark, 'Column base plate', 0.003);
  rb(saw, [0.09, 0.64, 0.07], [0.09, 1.23, -1.135], materials.legGrey, 'Column', 0.005);
  box(saw, [0.03, 0.58, 0.012], [0.09, 1.23, -1.095], materials.chrome, 'Slide rail');
  const head = group(saw, 'SawHead');
  rb(head, [0.08, 0.12, 0.03], [0.09, S.restY, -1.075], materials.machineGrey, 'Slide carriage', 0.004);
  rb(head, [0.05, 0.06, 0.09], [0.09, S.restY, -1.02], materials.machineGrey, 'Head arm', 0.004);
  const blade = group(head, 'SawBlade', [S.x, S.restY, S.z]);
  blade.rotation.y = S.angle;
  // Motor on the blade's own axis, on the outfeed side and clear above the tube.
  cylinder(blade, 0.046, 0.12, [0, 0, 0.1], materials.motor, 'Saw motor', { axis: 'z', segments: 20 });
  cylinder(blade, 0.014, 0.05, [0, 0, 0.022], materials.chrome, 'Blade arbor', { axis: 'z', segments: 12 });
  const spin = group(blade, 'Blade spin');
  cylinder(spin, S.radius - 0.006, 0.004, [0, 0, 0], materials.bladeSteel, 'Blade disc', { axis: 'z', segments: 48 });
  cylinder(spin, 0.024, 0.01, [0, 0, 0], materials.chrome, 'Blade hub', { axis: 'z', segments: 12 });
  const count = 36;
  const teeth = new THREE.InstancedMesh(new THREE.BoxGeometry(0.012, 0.01, 0.005), materials.bladeSteel, count);
  teeth.name = 'Blade teeth';
  const m = new THREE.Matrix4();
  for (let i = 0; i < count; i += 1) {
    const a = (i / count) * Math.PI * 2;
    m.compose(new THREE.Vector3(Math.cos(a) * (S.radius - 0.006), Math.sin(a) * (S.radius - 0.006), 0), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), a + 0.35), new THREE.Vector3(1, 1, 1));
    teeth.setMatrixAt(i, m);
  }
  spin.add(teeth);
  // Yellow guard over the upper half of the blade.
  const guard = new THREE.CylinderGeometry(S.radius + 0.014, S.radius + 0.014, 0.036, 28, 1, true, Math.PI / 2, Math.PI);
  guard.rotateX(Math.PI / 2);
  addMesh(blade, guard, materials.hood, 'Blade guard', [0, 0, 0], { castShadow: false });
  hose(saw, [[0.09, 1.5, -1.17], [0.18, 1.35, -1.19], [0.2, 0.9, -1.15]], 0.006, materials.hose, 'Saw cable');
  // Outfeed strip: driven rollers that carry the piece to the ramp.
  const from = 0.075;
  box(saw, [slide.stripEnd - from, 0.05, 0.1], [(slide.stripEnd + from) / 2, 0.925, -0.9], materials.legGrey, 'Outfeed stand');
  [0, 1, 2, 3, 4].forEach((n) => cylinder(saw, 0.018, 0.06, [from + 0.022 + n * 0.0453, slide.stripY - 0.018, -0.9], materials.rubber, 'Outfeed roller', { axis: 'z', segments: 14 }));
  [-1, 1].forEach((s) => box(saw, [slide.stripEnd - from, 0.045, 0.006], [(slide.stripEnd + from) / 2, 0.97, -0.9 + s * 0.036], materials.brushed, 'Outfeed side'));
  // Stub ejector: two forks lift the spent stub over the V-block's cheeks; it rolls down two bars into the bin.
  const ejector = group(saw, 'Stub ejector');
  [-0.3, -0.125].forEach((x) => {
    box(ejector, [0.014, 0.05, 0.05], [x, 0.955, -0.9], materials.safetyYellow, 'Ejector fork');
  });
  const chuteFall = [scrap.edgeY - TUBE_RADIUS - 0.006, 1.018 - TUBE_RADIUS - 0.006];
  [-0.33, -0.1].forEach((x) => {
    const bar = box(saw, [0.016, 0.012, 0.262], [x, (chuteFall[0] + chuteFall[1]) / 2, -0.705], materials.brushed, 'Scrap bar');
    bar.rotation.x = Math.atan2(chuteFall[1] - chuteFall[0], 0.25);
    box(saw, [0.016, 0.06, 0.02], [x, 0.925, -0.68], materials.brushed, 'Scrap bar foot');
  });
  const bin = group(root, 'ScrapBin', [-0.35, 0, -0.4325]);
  box(bin, [0.7, 0.01, 0.275], [0, 0.03, 0], materials.drawer, 'Bin floor');
  [-1, 1].forEach((s) => box(bin, [0.7, 0.5, 0.008], [0, 0.28, s * 0.1335], materials.drawer, 'Bin wall'));
  [-1, 1].forEach((s) => box(bin, [0.008, 0.5, 0.275], [s * 0.346, 0.28, 0], materials.drawer, 'Bin end'));
  [[-0.05, 0.05, 0.2], [0.04, 0.06, -0.3], [0, 0.085, 0.1], [-0.07, 0.09, -0.15], [0.06, 0.1, 0.25]].forEach(([z, y, turn], n) => {
    const old = addMesh(bin, cylinderGeometry(TUBE_RADIUS, 0.4 + n * 0.03, { axis: 'x', segments: 10 }), materials.stockSteel, `Old stub ${n + 1}`, [n * 0.03 - 0.06, y, z]);
    old.rotation.y = turn * 0.4;
  });
  return { root: saw, head, blade, spin, clamp, ejector };
}

function buildTable(root, materials) {
  const table = group(root, 'CollectTable');
  const { slide, table: T } = ST1;
  rb(table, [0.61, 0.03, 0.7], [0.745, 0.885, -0.63], materials.stainless, 'Table top', 0.004);
  [0.48, 1.01].forEach((x) => [-0.95, -0.31].forEach((z) => rb(table, [0.04, 0.87, 0.04], [x, 0.435, z], materials.legGrey, 'Table leg', 0.003)));
  // Ramp from the outfeed strip down to the chains, with a side guide on each side.
  const run = slide.rampEnd - slide.stripEnd;
  const fall = slide.stripY - slide.tableY;
  const length = Math.hypot(run, fall);
  const ramp = group(table, 'Ramp', [slide.stripEnd + run / 2, slide.stripY - fall / 2, T.firstZ]);
  ramp.rotation.z = -Math.atan2(fall, run);
  box(ramp, [length, 0.006, 0.07], [0, -0.003, 0], materials.brushed, 'Ramp plate');
  [-1, 1].forEach((s) => box(ramp, [length, 0.03, 0.006], [0, 0.009, s * 0.036], materials.brushed, 'Ramp guide'));
  rb(table, [0.02, 0.06, 0.7], [T.stopX + 0.01, 0.93, -0.63], materials.frameDark, 'Stop rail', 0.003);
  // Three chains with lugs carry the row one place on after every cut.
  const chainX = [0.6, 0.87, 0.975];
  chainX.forEach((x) => {
    box(table, [0.022, slide.tableY - 0.9, 0.66], [x, (slide.tableY + 0.9) / 2, -0.63], materials.plasticBlack, 'Index chain');
    [-0.96, -0.318].forEach((z) => cylinder(table, 0.03, 0.03, [x, 0.884, z], materials.motor, 'Chain sprocket', { axis: 'x', segments: 14 }));
  });
  const lugs = new THREE.InstancedMesh(new THREE.BoxGeometry(0.018, 0.012, 0.006).translate(0, slide.tableY + 0.004, 0), materials.safetyYellow, chainX.length * 11);
  lugs.name = 'Chain lugs';
  const m = new THREE.Matrix4();
  chainX.forEach((x, c) => { for (let n = 0; n < 11; n += 1) lugs.setMatrixAt(c * 11 + n, m.setPosition(x, 0, T.firstZ - T.rowPitch / 2 + n * T.rowPitch)); });
  table.add(lugs);
  return { root: table, lugs };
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
 * ├── TubeRack (rollers, sloping bars, hood, gate, Feed carriage) + Stock tube 1-9
 * ├── TubeSaw (cabinet, V-block, Clamp, slide, SawHead › SawBlade, outfeed, stub ejector) · ScrapBin
 * ├── CollectTable (top, ramp, stop rail, index chains with lugs)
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
