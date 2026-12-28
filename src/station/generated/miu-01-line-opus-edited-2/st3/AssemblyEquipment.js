// src/station/generated/miu-01-line-opus-edited-2/st3/AssemblyEquipment.js
import * as THREE from 'three';
import { box, cylinder, cylinderBetween, group, hose, roundedBox } from '../../../kit/Geometry.js';
import { createKitMaterials, createLampMaterial, setLamp, textLabel } from '../../../kit/Materials.js';
import { createStationBase } from '../../../kit/StationBase.js';
import { createStackLight, createStationSign, createTable } from '../../../kit/Equipment.js';
import { createControlPanel } from '../../../kit/ControlPanel.js';
import { createScaraRobot } from '../../../kit/Robots.js';
import { createLineConveyor } from '../../../kit/LineConveyor.js';
import { LinePath } from '../../../kit/LineLayout.js';
import { createCarPart } from '../product/index.js';
import { ASSEMBLY, STATE_COLORS } from './AssemblyDefinition.js';

/** Kit materials plus this station's own finishes. */
function createAssemblyMaterials() {
  const standard = (parameters) => new THREE.MeshStandardMaterial(parameters);
  return {
    ...createKitMaterials(),
    tray: standard({ color: 0xc9ccd0, metalness: 0.02, roughness: 0.7 }),
    traySlot: standard({ color: 0x8f949a, metalness: 0.02, roughness: 0.8 }),
    visionLamp: createLampMaterial(0xdff3ff),
  };
}

/**
 * The car locating fixture (CarFixture), origin on the belt top at the work position: a stop pin
 * that rises through the belt, its yellow base plate, and two guide bars on brackets from the
 * belt's side rails. Returns { root, pin, setPin(raised 0–1) }.
 */
function createCarFixture(materials, definition) {
  const { pin, guide, plate } = definition.fixture;
  const root = group(null, 'CarFixture', definition.fixture.position);
  // The plate is let into the belt: its top stands 1 mm proud of the belt top.
  box(root, plate, [pin.x, 0.001 - plate[1] / 2, 0], materials.safetyYellow, 'Stop pin base plate');
  const stopPin = cylinder(root, pin.radius, pin.height, [pin.x, pin.height / 2, 0], materials.chrome, 'Stop pin', { segments: 14 });
  // The pin's air cylinder hangs under the belt.
  cylinder(root, 0.018, 0.09, [pin.x, -0.07, 0], materials.aluminium, 'Stop pin cylinder', { segments: 16 });
  cylinder(root, 0.022, 0.012, [pin.x, -0.022, 0], materials.frameDark, 'Stop pin cylinder flange', { segments: 16 });
  hose(root, [[pin.x + 0.018, -0.1, 0], [pin.x + 0.06, -0.12, 0.02], [pin.x + 0.1, -0.06, 0.12], [pin.x + 0.1, -0.02, 0.135]], 0.003, materials.airLine, 'Stop pin air line', { segments: 10, radialSegments: 5 });
  [-1, 1].forEach((side) => {
    const z = side * guide.z;
    const label = side > 0 ? 'near' : 'far';
    roundedBox(root, [guide.length, guide.height, guide.width], [0, guide.height / 2, z], materials.chrome, `Guide bar ${label}`, 0.002, 1);
    // Two brackets carry each bar from the belt's side rail.
    [-0.07, 0.07].forEach((x, index) => {
      box(root, [0.02, 0.006, 0.06], [x, guide.height + 0.003, side * (guide.z + 0.025)], materials.aluminium, `Guide bracket ${label} ${index + 1}`);
      box(root, [0.02, 0.04, 0.006], [x, guide.height - 0.014, side * (guide.z + 0.058)], materials.aluminium, `Guide bracket ${label} ${index + 1} upright`);
    });
  });
  const setPin = (raised) => { stopPin.position.y = pin.height / 2 - pin.sunk * (1 - raised); };
  return { root, pin: stopPin, setPin };
}

/** One parts tray, origin at the centre of its underside, with a slot pad per part. */
function createTray(materials, definition, trayDef, slots) {
  const { height, floor, rim, depth } = definition.tray;
  const length = trayDef.length;
  const root = group(null, trayDef.id, [trayDef.x, definition.table.height, definition.trayZ]);
  roundedBox(root, [length, floor, depth], [0, floor / 2, 0], materials.tray, `${trayDef.id} floor`, 0.003, 1);
  [-1, 1].forEach((side) => {
    box(root, [length, height - floor, rim], [0, floor + (height - floor) / 2, side * (depth / 2 - rim / 2)], materials.tray, `${trayDef.id} rim ${side > 0 ? 'front' : 'rear'}`);
    box(root, [rim, height - floor, depth - 2 * rim], [side * (length / 2 - rim / 2), floor + (height - floor) / 2, 0], materials.tray, `${trayDef.id} rim ${side > 0 ? 'right' : 'left'}`);
  });
  const labelMaterial = new THREE.MeshStandardMaterial({ map: textLabel({ width: 256, height: 64, lines: [{ text: trayDef.id.replace('Tray', ''), size: 40, y: 0.55 }] }) });
  // The label text is on the front face only (box face order +X, −X, +Y, −Y, +Z, −Z).
  const faces = [materials.tray, materials.tray, materials.tray, materials.tray, labelMaterial, materials.tray];
  box(root, [Math.min(length - 0.02, 0.08), 0.02, 0.003], [0, height * 0.55, depth / 2 + 0.0015], faces, `${trayDef.id} label`);
  // Waiting copies: one in each slot, named apart from the part ids.
  const copies = {};
  slots.forEach((part, index) => {
    const x = part.start[0] - trayDef.x;
    box(root, [0.03, 0.002, 0.05], [x, floor + 0.001, 0], materials.traySlot, `${trayDef.id} slot ${index + 1}`);
    const copy = createCarPart(part.id);
    copy.name = `Tray ${part.name.toLowerCase()}`;
    copy.position.set(x, part.start[1] - definition.table.height, part.start[2] - definition.trayZ);
    root.add(copy);
    copies[part.id] = copy;
  });
  return { root, copies };
}

/** The vision camera over the fixture, on a post at the front right of the belt. */
function createVisionCamera(materials, definition) {
  const [px, , pz] = definition.camera.post;
  const [hx, hy, hz] = definition.camera.head;
  const root = group(null, 'VisionCamera');
  roundedBox(root, [0.16, 0.02, 0.16], [px, 0.01, pz], materials.frameDark, 'Camera post foot', 0.004, 1);
  cylinder(root, 0.025, hy + 0.04, [px, (hy + 0.04) / 2 + 0.02, pz], materials.aluminium, 'Camera post', { segments: 16 });
  cylinderBetween(root, [px, hy + 0.04, pz], [hx, hy + 0.04, hz], 0.012, materials.aluminium, 'Camera arm', 12);
  roundedBox(root, [0.07, 0.05, 0.05], [hx, hy, hz], materials.plasticBlack, 'Camera body', 0.006, 2);
  cylinder(root, 0.016, 0.03, [hx, hy - 0.035, hz], materials.lens, 'Camera lens', { segments: 16 });
  const lamp = cylinder(root, 0.03, 0.006, [hx, hy - 0.052, hz], materials.visionLamp, 'Camera ring light', { segments: 20 });
  hose(root, [[hx + 0.035, hy + 0.01, hz], [hx + 0.12, hy + 0.06, hz + 0.06], [px, hy - 0.05, pz + 0.026]], 0.004, materials.hose, 'Camera cable', { segments: 12, radialSegments: 5 });
  return { root, lamp, setLight: (on) => setLamp(materials.visionLamp, on, 1.4) };
}

function describe(status) {
  return {
    rows: [
      ['Car', status.unit],
      ['Robot', status.robot],
      ['Gripper', status.gripper],
      ['Parts placed', `${status.placed} / ${status.total}`],
      ['Cars assembled', status.completed],
    ],
    bar: { fraction: status.placed / status.total, label: `Car ${status.placed}/${status.total} parts   ·   Speed ${status.speed}×` },
  };
}

/**
 * ST3 Assembly
 * ├── StationBase (slab, markings, rear fence) · StationSign · ControlPanel · StackLight
 * ├── MainBelt (flat line belt along z = 0, edge to edge)
 * ├── CarFixture (stop pin, base plate, guide bars)
 * ├── VisionCamera (post, arm, camera, ring light)
 * ├── AssemblyRobot (J1 › J2 › J3 › J4 › Tool › AssemblyGripper)
 * └── WorkTable · WheelTray · WindowTray · HeadlightTray · TaillightTray · SpoilerTray (waiting copies)
 */
export function buildAssembly(definition = ASSEMBLY) {
  const materials = createAssemblyMaterials();
  const root = group(null, `${definition.code} ${definition.title}`);
  const base = createStationBase({ materials, bounds: definition.bounds, walkwayZ: definition.walkwayZ });
  base.root.name = 'StationBase';
  root.add(base.root);

  const { start, end, height, width } = definition.belt;
  const conveyor = createLineConveyor({ materials, path: new LinePath([{ kind: 'line', from: [start, 0], to: [end, 0] }]), beltHeight: height, width, name: 'MainBelt' });
  root.add(conveyor.root);

  const fixture = createCarFixture(materials, definition);
  root.add(fixture.root);
  const camera = createVisionCamera(materials, definition);
  root.add(camera.root);

  const scara = createScaraRobot({ materials, ...definition.scara, name: 'AssemblyRobot' });
  scara.gripper.root.name = 'AssemblyGripper';
  root.add(scara.root);

  const table = createTable(materials, { length: definition.table.length, width: definition.table.width, height: definition.table.height, name: 'WorkTable' });
  table.root.position.set(...definition.table.position);
  root.add(table.root);
  const copies = {};
  const trays = {};
  definition.trays.forEach((trayDef) => {
    const tray = createTray(materials, definition, trayDef, definition.parts.filter((part) => part.tray === trayDef.id));
    root.add(tray.root);
    trays[trayDef.id] = tray.root;
    Object.assign(copies, tray.copies);
  });

  const sign = createStationSign(materials, { code: definition.code, title: definition.title, color: definition.color });
  sign.root.name = 'StationSign';
  sign.root.position.set(0, 0, definition.sign.z);
  root.add(sign.root);
  const controlPanel = createControlPanel({ materials, title: `${definition.code} · ${definition.title.toUpperCase()}`, describe, stateColors: STATE_COLORS });
  controlPanel.root.name = 'ControlPanel';
  controlPanel.root.position.set(...definition.controlPanel.position);
  controlPanel.root.rotation.y = definition.controlPanel.yaw;
  root.add(controlPanel.root);
  const stackLight = createStackLight(materials);
  stackLight.root.name = 'StackLight';
  stackLight.root.position.set(...definition.stackLight.position);
  root.add(stackLight.root);

  return { root, materials, conveyor, fixture, camera, scara, table, trays, copies, controlPanel, stackLight };
}
