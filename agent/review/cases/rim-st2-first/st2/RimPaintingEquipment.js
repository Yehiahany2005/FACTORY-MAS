import * as THREE from 'three';
import { addMesh, box, cylinder, cylinderBetween, cylinderGeometry, group, hose, lathe, roundedBox } from '../../../kit/Geometry.js';
import { createKitMaterials, createLampMaterial } from '../../../kit/Materials.js';
import { createStationBase } from '../../../kit/StationBase.js';
import { createStackLight, createStationSign, createTable } from '../../../kit/Equipment.js';
import { createControlPanel } from '../../../kit/ControlPanel.js';
import { createSixAxisArm } from '../../../kit/Robots.js';
import { createLineConveyor } from '../../../kit/LineConveyor.js';
import { LinePath } from '../../../kit/LineLayout.js';
import { FINISHES } from '../product/index.js';
import { PAINTING } from './RimPaintingDefinition.js';

/** Kit materials plus this station's own finishes. The paint colour comes from the product. */
function createMaterials() {
  const standard = (parameters) => new THREE.MeshStandardMaterial(parameters);
  return {
    ...createKitMaterials(),
    boothGrey: standard({ color: 0xc4c8cc, metalness: 0.2, roughness: 0.55 }),
    cabinet: standard({ color: 0x3b4046, metalness: 0.3, roughness: 0.55 }),
    doorDark: standard({ color: 0x24282c, metalness: 0.4, roughness: 0.4 }),
    gunGrey: standard({ color: 0x40454b, metalness: 0.5, roughness: 0.4 }),
    trigger: standard({ color: 0xc0281f, metalness: 0.1, roughness: 0.5 }),
    paintBlack: standard({ color: FINISHES.painted.color, metalness: FINISHES.painted.metalness, roughness: FINISHES.painted.roughness }),
    sprayCone: standard({ color: FINISHES.painted.color, transparent: true, opacity: 0.35, roughness: 0.8, depthWrite: false }),
    pusherBlue: standard({ color: 0x2f6fb0, metalness: 0.4, roughness: 0.4 }),
    standYellow: standard({ color: 0xb9ae6a, metalness: 0.3, roughness: 0.55 }),
    ringLamp: createLampMaterial(0xffffff),
  };
}

function wallBox(parent, size, position, material, name) {
  return roundedBox(parent, size, position, material, name, 0.004, 1);
}

/** Wall pieces either side of a door slot (rear part, front part); the front one has a window. */
function createJamb(materials, id, x, side, withWindow) {
  const root = group(null, id, [x, 0, side * 0.825]);
  if (!withWindow) {
    wallBox(root, [0.1, 2.6, 0.75], [0, 1.3, 0], materials.boothGrey, 'Jamb panel');
    return root;
  }
  wallBox(root, [0.1, 1.35, 0.75], [0, 0.675, 0], materials.boothGrey, 'Jamb lower panel');
  wallBox(root, [0.1, 0.95, 0.75], [0, 2.125, 0], materials.boothGrey, 'Jamb upper panel');
  [-1, 1].forEach((s) => wallBox(root, [0.1, 0.3, 0.225], [0, 1.5, s * 0.2625], materials.boothGrey, 'Jamb window post'));
  addMesh(root, new THREE.BoxGeometry(0.02, 0.3, 0.3), materials.sightGlass, 'Jamb window glass', [0, 1.5, 0], { castShadow: false });
  return root;
}

/** Fixed lintel over a door slot and the sliding panel; `set(open)` raises the panel into the lintel. */
function createDoor(materials, id, x, booth) {
  const root = group(null, id, [x, 0, 0]);
  wallBox(root, [0.1, 1.2, booth.doorSlot], [0, 2.0, 0], materials.boothGrey, 'Door lintel');
  const panel = group(root, `${id} panel`);
  const centreY = booth.doorBottom + booth.doorLift / 2;
  wallBox(panel, [0.08, booth.doorLift, booth.doorSlot - 0.01], [0, centreY, 0], materials.doorDark, 'Door panel body');
  [-1, 1].forEach((s) => addMesh(panel, new THREE.BoxGeometry(0.01, 0.3, 0.7), materials.sightGlass, 'Door panel glass', [s * 0.0425, centreY, 0], { castShadow: false }));
  return { root, panel, set: (open) => { panel.position.y = booth.doorLift * open; } };
}

/** Booth shell: back wall, glass front, jambs, doors, roof with extraction. */
function createBooth(materials, root, booth) {
  const back = group(root, 'BoothBackWall', [0, 0, -1.225]);
  wallBox(back, [2.5, 2.6, 0.05], [0, 1.3, 0], materials.boothGrey, 'Back wall panel');
  box(back, [0.6, 0.14, 0.01], [0, 2.3, 0.03], materials.frameDark, 'Extraction louvre');

  const front = group(root, 'BoothFrontWall', [0, 0, 1.225]);
  wallBox(front, [2.5, 0.9, 0.05], [0, 0.45, 0], materials.boothGrey, 'Front wall lower strip');
  wallBox(front, [2.5, 0.5, 0.05], [0, 2.35, 0], materials.boothGrey, 'Front wall upper strip');
  [[-1.15, 0.2], [0, 0.1], [1.15, 0.2]].forEach(([x, w], index) => wallBox(front, [w, 1.2, 0.05], [x, 1.5, 0], materials.boothGrey, `Front wall post ${index + 1}`));
  [-0.55, 0.55].forEach((x, index) => addMesh(front, new THREE.BoxGeometry(1.0, 1.2, 0.02), materials.sightGlass, `Front window glass ${index + 1}`, [x, 1.5, 0], { castShadow: false }));

  root.add(createJamb(materials, 'EntryJambBack', -booth.doorX, -1, false));
  root.add(createJamb(materials, 'EntryJambFront', -booth.doorX, 1, true));
  root.add(createJamb(materials, 'ExitJambBack', booth.doorX, -1, false));
  root.add(createJamb(materials, 'ExitJambFront', booth.doorX, 1, true));
  // Grommet where the paint hose enters the rear entry wall.
  lathe(root, [[0.02, -0.06], [0.04, -0.06], [0.04, 0.06], [0.02, 0.06], [0.02, -0.06]], [-booth.doorX, 1.0, -0.9], materials.plasticBlack, 'Hose grommet', { axis: 'x', segments: 14 });

  const entryDoor = createDoor(materials, 'EntryDoor', -booth.doorX, booth);
  const exitDoor = createDoor(materials, 'ExitDoor', booth.doorX, booth);
  root.add(entryDoor.root, exitDoor.root);

  const roof = group(root, 'BoothRoof', [0, 0, 0]);
  wallBox(roof, [2.5, 0.1, 2.5], [0, 2.65, 0], materials.boothGrey, 'Roof slab');
  cylinder(roof, 0.15, 0.35, [0.6, 2.875, -0.6], materials.brushed, 'Extraction duct', { segments: 24 });
  cylinder(roof, 0.19, 0.15, [0.6, 3.125, -0.6], materials.frameDark, 'Fan housing', { segments: 24 });
  cylinder(roof, 0.06, 0.04, [0.6, 3.22, -0.6], materials.motor, 'Fan motor cap', { segments: 12 });
  return { entryDoor, exitDoor };
}

/** Turntable: fixed drum, a top that turns, and three clamp jaws that open into the rim's hole. */
function createTurntable(materials, root) {
  const table = group(root, 'Turntable');
  cylinder(table, 0.27, 0.02, [0, 0.01, 0], materials.frameDark, 'Turntable base plate', { segments: 28 });
  cylinder(table, 0.22, 0.8, [0, 0.42, 0], materials.stainless, 'Turntable drum', { segments: 32 });
  roundedBox(table, [0.14, 0.2, 0.1], [0.24, 0.35, 0], materials.motor, 'Turntable drive motor', 0.01, 1);
  const top = group(table, 'Turntable top');
  cylinder(top, 0.32, 0.08, [0, 0.86, 0], materials.brushed, 'Turntable disc', { segments: 36 });
  lathe(top, [[0.26, 0], [0.31, 0], [0.31, 0.003], [0.26, 0.003], [0.26, 0]], [0, 0.8985, 0], materials.rubber, 'Turntable rubber ring', { segments: 36 });
  cylinder(top, 0.035, 0.08, [0, 0.94, 0], materials.chrome, 'Hub spigot', { segments: 16 });
  const jaws = [0, 1, 2].map((index) => {
    const pivot = group(top, `Clamp jaw ${index + 1}`);
    pivot.rotation.y = (index * Math.PI * 2) / 3;
    const body = roundedBox(pivot, [0.016, 0.1, 0.022], [0.03, 1.03, 0], materials.plasticBlack, `Clamp jaw ${index + 1} body`, 0.003, 1);
    return body;
  });
  return { root: table, top, setClamp: (open) => jaws.forEach((jaw) => { jaw.position.x = 0.036 * open; }) };
}

/** The spray gun that replaces the gripper (tool space: +Y up from the nozzle = tool point). */
function createSprayGun(materials, arm) {
  arm.gripper.root.visible = false;
  const gun = group(arm.tool, 'SprayGun');
  cylinder(gun, 0.006, 0.03, [0, 0.015, 0], materials.chrome, 'Spray nozzle', { segments: 10 });
  roundedBox(gun, [0.05, 0.14, 0.05], [0, 0.1, 0], materials.gunGrey, 'Gun body', 0.008, 1);
  roundedBox(gun, [0.012, 0.035, 0.02], [0.03, 0.09, 0], materials.trigger, 'Gun trigger', 0.003, 1);
  cylinder(gun, 0.01, 0.03, [-0.03, 0.16, 0], materials.chrome, 'Gun hose fitting', { axis: 'x', segments: 10 });
  hose(gun, [[-0.045, 0.16, 0], [-0.1, 0.18, 0], [-0.12, 0.28, 0], [-0.07, 0.34, 0], [-0.03, 0.3, 0]], 0.008, materials.hose, 'Gun paint hose');
  cylinder(gun, 0.012, 0.03, [-0.03, 0.285, 0], materials.chrome, 'Gun hose return fitting', { axis: 'y', segments: 10 });
  cylinderBetween(gun, [0, 0.17, 0], [-0.03, 0.27, 0], 0.006, materials.chrome, 'Gun hose bracket', 8);
  const cone = addMesh(gun, cylinderGeometry(0.003, 0.1, { radiusBottom: 0.045, segments: 16 }), materials.sprayCone, 'Spray cone', [0, -0.05, 0], { castShadow: false });
  cone.visible = false;
  return { root: gun, cone };
}

function createSupply(materials, root) {
  const supply = group(root, 'PaintSupply', [-1.9, 0, -1.2]);
  [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([sx, sz], index) => cylinder(supply, 0.03, 0.04, [sx * 0.3, 0.02, sz * 0.24], materials.rubber, `Supply foot ${index + 1}`, { segments: 10 }));
  roundedBox(supply, [0.7, 0.81, 0.6], [0, 0.445, 0], materials.cabinet, 'Supply cabinet', 0.01, 1);
  cylinder(supply, 0.15, 0.35, [-0.1, 1.025, 0], materials.paintBlack, 'Paint drum', { segments: 28 });
  cylinder(supply, 0.155, 0.02, [-0.1, 1.2, 0], materials.brushed, 'Paint drum lid', { segments: 28 });
  cylinder(supply, 0.06, 0.14, [-0.15, 0.4, 0.37], materials.motor, 'Pump motor', { axis: 'z', segments: 18 });
  cylinder(supply, 0.045, 0.02, [0.18, 0.55, 0.31], materials.stainless, 'Gauge body', { axis: 'z', segments: 18 });
  cylinder(supply, 0.036, 0.004, [0.18, 0.55, 0.322], materials.machineWhite, 'Gauge dial', { axis: 'z', segments: 18 });
  cylinder(supply, 0.014, 0.05, [0.25, 0.875, 0.1], materials.chrome, 'Supply outlet fitting', { segments: 10 });
  return supply;
}

/** Paint hose from the supply, through the wall grommet, to the robot's base. */
function addPaintHose(materials, root) {
  cylinder(root, 0.016, 0.04, [-1.65, 0.87, -1.1], materials.chrome, 'Paint hose supply fitting', { segments: 10 });
  hose(root, [[-1.65, 0.89, -1.1], [-1.65, 1.15, -1.0], [-1.45, 1.1, -0.9], [-1.2, 1.0, -0.9], [-0.95, 0.85, -0.92], [-0.6, 0.5, -0.95], [-0.36, 0.3, -0.95], [-0.3, 0.3, -0.95]], 0.01, materials.hose, 'Paint hose');
  roundedBox(root, [0.05, 0.06, 0.06], [-0.275, 0.3, -0.95], materials.chrome, 'Robot paint inlet fitting', 0.005, 1);
}

function createCamera(materials, root) {
  const camera = group(root, 'PaintCamera');
  const post = group(root, 'CameraPost');
  roundedBox(post, [0.3, 0.02, 0.3], [2.62, 0.01, -0.45], materials.frameDark, 'Camera post base plate', 0.004, 1);
  roundedBox(post, [0.15, 1.8, 0.15], [2.65, 0.9, -0.45], materials.machineGrey, 'Camera post column', 0.008, 1);
  roundedBox(camera, [0.55, 0.06, 0.06], [2.3, 1.7, -0.45], materials.machineGrey, 'Camera arm beam', 0.004, 1);
  roundedBox(camera, [0.06, 0.06, 0.42], [2.05, 1.7, -0.27], materials.machineGrey, 'Camera arm cross beam', 0.004, 1);
  box(camera, [0.04, 0.07, 0.04], [2.05, 1.635, -0.1], materials.frameDark, 'Camera hanger');
  roundedBox(camera, [0.12, 0.1, 0.1], [2.05, 1.55, -0.1], materials.gunGrey, 'Camera body', 0.008, 1);
  cylinder(camera, 0.03, 0.02, [2.05, 1.49, -0.1], materials.lens, 'Camera lens', { segments: 16 });
  [0, 1, 2, 3].forEach((i) => {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    cylinderBetween(camera, [2.05, 1.5, -0.1], [2.05 + Math.cos(a) * 0.15, 1.47, -0.1 + Math.sin(a) * 0.15], 0.004, materials.frameDark, `Ring light strut ${i + 1}`, 6);
  });
  const ring = addMesh(camera, new THREE.TorusGeometry(0.15, 0.012, 8, 28), materials.ringLamp, 'Ring light', [2.05, 1.47, -0.1], { castShadow: false });
  ring.rotation.x = Math.PI / 2;
  return { root: camera, ring, setCheck: (on, intensity = 1.8) => {
    materials.ringLamp.userData.baseColor.set(on ? 0x44ff77 : 0xffffff);
    materials.ringLamp.emissive.copy(materials.ringLamp.userData.baseColor);
    materials.ringLamp.emissiveIntensity = on ? intensity : 0.25;
    materials.ringLamp.color.copy(materials.ringLamp.userData.baseColor).multiplyScalar(on ? 1 : 0.7);
  } };
}

function createPusher(materials, root, def) {
  const stand = group(root, 'PusherStand', [2, 0, -1.1]);
  roundedBox(stand, [0.4, 0.02, 0.5], [0, 0.01, 0], materials.standYellow, 'Stand base plate', 0.004, 1);
  [-1, 1].forEach((s) => roundedBox(stand, [0.06, 0.9, 0.06], [s * 0.12, 0.47, 0.18], materials.standYellow, 'Stand post', 0.004, 1));
  [-1, 1].forEach((s) => roundedBox(stand, [0.06, 0.9, 0.06], [s * 0.12, 0.47, -0.18], materials.standYellow, 'Stand post', 0.004, 1));
  roundedBox(stand, [0.3, 0.02, 0.45], [0, 0.92, 0], materials.standYellow, 'Stand top plate', 0.004, 1);
  roundedBox(stand, [0.14, 0.02, 0.5], [0, 0.94, -0.05], materials.frameDark, 'Cylinder mount bracket', 0.004, 1);
  const pusher = group(root, 'RejectPusher');
  cylinder(pusher, 0.04, 0.7, [def.x, 1.0, -1.15], materials.pusherBlue, 'Pusher cylinder body', { axis: 'z', segments: 20 });
  cylinder(pusher, 0.045, 0.03, [def.x, 1.0, -1.49], materials.frameDark, 'Pusher cylinder cap', { axis: 'z', segments: 20 });
  const rodGeometry = cylinderGeometry(0.015, 1, { axis: 'z', segments: 12 });
  rodGeometry.translate(0, 0, 0.5);
  const rod = addMesh(pusher, rodGeometry, materials.chrome, 'Pusher rod', [def.x, 1.0, -1.0]);
  const plate = roundedBox(pusher, [0.3, 0.14, 0.02], [def.x, 1.0, def.restFace - 0.01], materials.machineGrey, 'Pusher plate', 0.004, 1);
  const set = (face) => {
    plate.position.z = face - 0.01;
    const back = face - 0.02;
    rod.position.z = -1.05;
    rod.scale.z = back + 1.05;
  };
  set(def.restFace);
  return { root: pusher, plate, set };
}

/** Belts: the kit's line conveyors, the outfeed with a guide-free stretch where the pusher works. */
function createBelts(materials, root) {
  const { beltHeight, beltWidth } = PAINTING;
  const make = (name, from, to) => createLineConveyor({ materials, path: new LinePath([{ kind: 'line', from: [from, 0], to: [to, 0] }]), beltHeight, width: beltWidth, name });
  const infeed = make('InfeedBelt', -2.75, -0.4);
  root.add(infeed.root);
  const outfeed = group(root, 'OutfeedBelt');
  const pieces = [make('Outfeed belt part 1', 0.4, 1.8), make('Outfeed belt part 3', 2.2, 2.75)];
  pieces.forEach((piece) => outfeed.add(piece.root));
  // The middle stretch has no side guides, so a rim can be pushed off sideways.
  const beltMaterial = materials.belt.clone();
  beltMaterial.map = materials.belt.map.clone();
  box(outfeed, [0.4, 0.03, beltWidth], [2.0, beltHeight - 0.015, 0], beltMaterial, 'Outfeed belt open stretch top');
  box(outfeed, [0.4, 0.04, 0.04], [2.0, beltHeight - 0.05, beltWidth / 2 - 0.02], materials.aluminium, 'Outfeed open stretch frame rear');
  box(outfeed, [0.4, 0.04, 0.04], [2.0, beltHeight - 0.05, -beltWidth / 2 + 0.02], materials.aluminium, 'Outfeed open stretch frame front');
  return { infeed, outfeed, advance: (distance) => { infeed.advance(distance); pieces.forEach((p) => p.advance(distance)); } };
}

function describe(status) {
  return {
    rows: [['Unit', status.unit], ['Robot', status.robot], ['Spray', status.spray], ['Camera', status.camera], ['Good rims', status.completed], ['Rejected', status.rejects]],
    bar: { fraction: status.passes / status.passTotal, label: `Coats ${status.passes}/${status.passTotal}   ·   Speed ${status.speed}×` },
  };
}

/**
 * PaintingStation
 * ├── StationBase · StationSign · ControlPanel · StackLight
 * ├── InfeedBelt · OutfeedBelt · Turntable (top, clamp jaws)
 * ├── Booth: BoothBackWall, BoothFrontWall, Entry/Exit jambs and doors, BoothRoof
 * ├── PaintRobot (six-axis arm) › SprayGun (spray cone) · PaintSupply › paint hose
 * └── PaintCamera · CameraPost · RejectPusher · PusherStand · RejectTable
 */
export function buildPainting(definition = PAINTING) {
  const materials = createMaterials();
  const root = group(null, `${definition.code} ${definition.title}`);
  const base = createStationBase({ materials, bounds: definition.bounds, walkwayZ: 1.85 });
  base.root.name = 'StationBase';
  root.add(base.root);

  const belts = createBelts(materials, root);
  const turntable = createTurntable(materials, root);
  const { entryDoor, exitDoor } = createBooth(materials, root, definition.booth);

  const robot = createSixAxisArm({ materials, position: definition.robot.position, heading: definition.robot.heading, maxGap: definition.robot.maxGap, name: 'PaintRobot' });
  root.add(robot.root);
  const gun = createSprayGun(materials, robot);

  createSupply(materials, root);
  addPaintHose(materials, root);
  const camera = createCamera(materials, root);
  const pusher = createPusher(materials, root, definition.pusher);

  const table = createTable(materials, { length: 0.8, width: 0.6, height: 0.9, name: 'RejectTable' });
  table.root.position.set(definition.rejectTable.center[0], 0, definition.rejectTable.center[1]);
  root.add(table.root);

  const sign = createStationSign(materials, { code: definition.code, title: definition.title, color: '#7a3fb0' });
  sign.root.name = 'StationSign';
  sign.root.position.set(0, 0, -1.8);
  root.add(sign.root);
  const controlPanel = createControlPanel({
    materials,
    title: 'ST2 · PAINTING',
    describe,
    stateColors: { INFEED: '#4fb3e8', PAINTING: '#a05be0', DRYING: '#e3a52b', INSPECTING: '#d6e4ec', OUTPUT: '#39c46a', REJECTING: '#e05050', WAITING: '#f2a516', HOLDING: '#f2a516' },
  });
  controlPanel.root.name = 'ControlPanel';
  controlPanel.root.position.set(-2.2, 0, 1.45);
  controlPanel.root.rotation.y = 0.3;
  root.add(controlPanel.root);
  const stackLight = createStackLight(materials);
  stackLight.root.name = 'StackLight';
  stackLight.root.position.set(2.5, 0, -1.2);
  root.add(stackLight.root);

  return { root, materials, belts, turntable, entryDoor, exitDoor, robot, gun, camera, pusher, table, controlPanel, stackLight };
}
