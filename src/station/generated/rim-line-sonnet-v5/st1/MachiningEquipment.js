import * as THREE from 'three';
import { box, cylinder, group, roundedBox } from '../../../kit/Geometry.js';
import { createKitMaterials, createLampMaterial, setLamp } from '../../../kit/Materials.js';
import { createStationBase } from '../../../kit/StationBase.js';
import { createStackLight, createStationSign } from '../../../kit/Equipment.js';
import { createControlPanel } from '../../../kit/ControlPanel.js';
import { createSixAxisArm } from '../../../kit/Robots.js';
import { createLineConveyor } from '../../../kit/LineConveyor.js';
import { LinePath } from '../../../kit/LineLayout.js';
import { MACHINING } from './MachiningDefinition.js';

const standard = (parameters) => new THREE.MeshStandardMaterial(parameters);

function createMaterials() {
  return {
    ...createKitMaterials(),
    cncPanel: standard({ color: 0xcfd3d6, metalness: 0.2, roughness: 0.6 }),
    cncBlue: standard({ color: 0x2c6fa8, metalness: 0.3, roughness: 0.5 }),
    brass: standard({ color: 0xc9a227, metalness: 0.8, roughness: 0.35 }),
    chip: standard({ color: 0xdfe3e8, metalness: 1, roughness: 0.25 }),
    gripperSteel: standard({ color: 0x9aa0a6, metalness: 0.9, roughness: 0.3 }),
    doorFrame: standard({ color: 0x0a0a0c, metalness: 0.3, roughness: 0.45 }),
    doorGlass: new THREE.MeshPhysicalMaterial({
      color: 0xf2fafc, metalness: 0, roughness: 0.05, transparent: true, opacity: 0.2, depthWrite: false,
    }),
  };
}

function beltConveyor(materials, name, [from, to], { height, width }) {
  const path = new LinePath([{ kind: 'line', from: [from, 0], to: [to, 0] }]);
  return createLineConveyor({ materials, path, beltHeight: height, width, name });
}

/** The expanding bore gripper: a round body with three fingers that press out on the bore wall. */
function createRimGripper(materials, tool) {
  const root = group(tool, 'RimGripper');
  cylinder(root, 0.05, 0.06, [0, 0.14, 0], materials.gripperSteel, 'Gripper body', { segments: 24 });
  cylinder(root, 0.035, 0.03, [0, 0.185, 0], materials.frameDark, 'Gripper neck', { segments: 18 });
  const led = createLampMaterial(0x39d353);
  cylinder(root, 0.008, 0.006, [0.052, 0.14, 0], led, 'Grip LED', { axis: 'x', segments: 12 });
  const fingers = [90, 210, 330].map((deg, i) => {
    const a = (deg * Math.PI) / 180;
    const finger = group(root, `Finger ${i + 1}`);
    roundedBox(finger, [0.012, 0.12, 0.02], [0, 0.06, 0], materials.frameDark, 'Finger', 0.003, 1);
    box(finger, [0.004, 0.025, 0.02], [0.007, 0.0125, 0], materials.rubber, 'Finger pad');
    finger.rotation.y = a;
    return { finger, a };
  });
  const api = {
    root,
    /** Finger gap = span across the fingertips (0.10 closed, 0.14 pressed on the bore). */
    setGap(gap) {
      fingers.forEach(({ finger, a }) => {
        const r = gap / 2 - 0.006;
        finger.position.set(r * Math.cos(a), 0, -r * Math.sin(a));
      });
    },
    setHolding(on) { setLamp(led, on, 1.8); },
  };
  api.setGap(MACHINING.gripper.closed);
  api.setHolding(false);
  return api;
}

function createCnc(materials) {
  const [ox, , oz] = MACHINING.cnc.origin;
  const P = (x, y, z) => [x - ox, y, z - oz];
  const root = group(null, 'CncMachine', MACHINING.cnc.origin);

  // Cabinet on four rubber feet; its top at y 0.86 is the bed.
  roundedBox(root, [2.4, 0.83, 1.06], P(0.2, 0.445, -1.67), materials.cncBlue, 'Cabinet', 0.02, 2);
  [[-0.9, -2.1], [1.3, -2.1], [-0.9, -1.24], [1.3, -1.24]].forEach(([x, z], i) => {
    cylinder(root, 0.05, 0.03, P(x, 0.015, z), materials.rubber, `Cabinet foot ${i + 1}`, { segments: 12 });
  });
  roundedBox(root, [2.0, 0.02, 0.8], P(0.2, 0.87, -1.67), materials.brushed, 'Machine bed', 0.005, 1);

  // Rotary table with the chuck jaws.
  const table = group(root, 'Rotary table', P(MACHINING.chuck.x, 0.88, MACHINING.chuck.z));
  cylinder(table, 0.3, 0.04, [0, 0, 0], materials.stainless, 'Table disc', { segments: 32 });
  const jaws = [90, 210, 330].map((deg, i) => {
    const a = (deg * Math.PI) / 180;
    const jaw = box(table, [0.025, 0.05, 0.025], [0, 0.045, 0], materials.chrome, `Chuck jaw ${i + 1}`);
    return { jaw, a };
  });
  const setJaws = (f) => jaws.forEach(({ jaw, a }) => {
    const r = MACHINING.cnc.jaws.radius + MACHINING.cnc.jaws.slide * f;
    jaw.position.set(r * Math.cos(a), 0.045, -r * Math.sin(a));
    jaw.rotation.y = a;
  });
  setJaws(0);

  // Enclosure.
  roundedBox(root, [2.28, 1.18, 0.06], P(0.2, 1.45, -2.17), materials.cncPanel, 'Back wall', 0.005, 1);
  [-0.97, 1.37].forEach((x, i) => roundedBox(root, [0.06, 1.18, 0.97], P(x, 1.45, -1.715), materials.cncPanel, `Side wall ${i + 1}`, 0.005, 1));
  roundedBox(root, [2.4, 0.06, 1.06], P(0.2, 2.07, -1.67), materials.cncPanel, 'Roof', 0.005, 1);
  roundedBox(root, [0.6, 1.18, 0.06], P(-0.7, 1.45, -1.2), materials.cncPanel, 'Front wall left', 0.005, 1);
  roundedBox(root, [0.6, 1.18, 0.06], P(1.1, 1.45, -1.2), materials.cncPanel, 'Front wall right', 0.005, 1);
  roundedBox(root, [1.2, 0.14, 0.06], P(0.2, 1.97, -1.2), materials.cncPanel, 'Lintel', 0.005, 1);
  // Door track rails and sliding glass leaves.
  box(root, [2.2, 0.03, 0.03], P(0.2, 1.93, -1.155), materials.aluminium, 'Door track top');
  box(root, [2.2, 0.03, 0.03], P(0.2, 0.87, -1.155), materials.aluminium, 'Door track bottom');
  const leaves = [-1, 1].map((side) => {
    const leaf = group(root, side < 0 ? 'Door leaf left' : 'Door leaf right');
    const frame = group(leaf, 'Door frame');
    box(frame, [0.6, 0.05, 0.03], [0, 0.495, 0], materials.doorFrame, 'Door frame top');
    box(frame, [0.6, 0.05, 0.03], [0, -0.495, 0], materials.doorFrame, 'Door frame bottom');
    box(frame, [0.05, 0.94, 0.03], [-0.275, 0, 0], materials.doorFrame, 'Door frame left');
    box(frame, [0.05, 0.94, 0.03], [0.275, 0, 0], materials.doorFrame, 'Door frame right');
    const glass = box(leaf, [0.5, 0.94, 0.012], [0, 0, 0], materials.doorGlass, 'Door glass');
    glass.castShadow = false;
    glass.renderOrder = 1;
    return { leaf, side };
  });
  const setDoor = (open) => leaves.forEach(({ leaf, side }) => {
    const closedX = side < 0 ? MACHINING.cnc.door.closedX[0] : MACHINING.cnc.door.closedX[1];
    leaf.position.set(...P(closedX + side * MACHINING.cnc.door.slide * open, 1.38, MACHINING.cnc.door.z));
  });
  setDoor(1);
  const lamp = createLampMaterial(0x39d353);
  cylinder(root, 0.025, 0.012, P(0.2, 1.97, -1.165), lamp, 'Door lamp', { axis: 'z', segments: 16 });
  setLamp(lamp, false);

  // Spindle rail and head.
  roundedBox(root, [2.0, 0.12, 0.12], P(0.2, 1.95, -2.05), materials.frameDark, 'Spindle rail', 0.01, 1);
  const head = group(root, 'Spindle head');
  roundedBox(head, [0.46, 0.34, 0.26], [0, 1.72, -1.99 - oz], materials.machineGrey, 'Head body', 0.02, 2);
  roundedBox(head, [0.46, 0.08, 0.26], [0, 1.51, -1.73 - oz], materials.frameDark, 'Nose plate', 0.01, 1);
  cylinder(head, 0.03, 0.1, [0, 1.65, -1.99 - oz], materials.motor, 'Head motor', { segments: 14 });
  const cutterQuill = group(head, 'Cutter quill', [-0.1, 0, MACHINING.chuck.z - oz]);
  cylinder(cutterQuill, 0.05, 0.22, [0, 1.36, 0], materials.machineBlue, 'Cutting spindle', { segments: 20 });
  const cutter = group(cutterQuill, 'FaceCutter', [0, 1.235, 0]);
  cylinder(cutter, 0.045, 0.03, [0, 0, 0], materials.gripperSteel, 'Cutter head', { segments: 24 });
  [0, 1, 2, 3].forEach((i) => {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    box(cutter, [0.012, 0.012, 0.012], [0.04 * Math.cos(a), -0.012, -0.04 * Math.sin(a)], materials.brass, `Cutter insert ${i + 1}`);
  });
  const drillQuill = group(head, 'Drill quill', [0.1, 0, MACHINING.chuck.z - oz]);
  cylinder(drillQuill, 0.035, 0.18, [0, 1.38, 0], materials.machineBlue, 'Drill spindle', { segments: 16 });
  cylinder(drillQuill, 0.014, 0.03, [0, 1.275, 0], materials.chrome, 'Drill chuck', { segments: 12 });
  cylinder(drillQuill, 0.008, 0.1, [0, 1.24, 0], materials.chrome, 'BoltDrill', { segments: 8 });
  const setHead = (x) => { head.position.x = x - ox; };
  setHead(MACHINING.cnc.head.park);
  const setCutter = (f) => { cutterQuill.position.y = -MACHINING.cnc.cutterDrop * f; };
  const setDrill = (f) => { drillQuill.position.y = -MACHINING.cnc.drillDrop * f; };

  // Chip spray while cutting.
  const chips = group(root, 'Chips', P(MACHINING.chuck.x, 0.95, MACHINING.chuck.z));
  const chipMeshes = Array.from({ length: 10 }, (_, i) => box(chips, [0.008, 0.002, 0.012], [0, 0, 0], materials.chip, `Chip ${i + 1}`));
  chips.visible = false;
  const setChips = (visible, t) => {
    chips.visible = visible;
    if (!visible) return;
    chipMeshes.forEach((chip, i) => {
      const phase = (t * 1.3 + i / chipMeshes.length) % 1;
      const a = i * 2.4 + t * 3;
      chip.position.set(Math.cos(a) * (0.1 + 0.18 * phase), 0.15 * Math.sin(Math.PI * phase), -Math.sin(a) * (0.1 + 0.18 * phase));
      chip.rotation.set(a, t * 8 + i, 0);
    });
  };

  return {
    root, table, setJaws, setDoor, lamp, setLamp: (on) => setLamp(lamp, on), setHead, setCutter, setDrill, setChips,
    setTable: (theta) => { table.rotation.y = theta; },
  };
}

function describe(status) {
  return {
    rows: [['Unit', status.unit], ['Arm', status.arm], ['CNC door', status.door], ['CNC', status.cnc], ['Rims machined', status.completed]],
    bar: { fraction: status.holes / status.holesTotal, label: `Bolt holes ${status.holes}/${status.holesTotal}   ·   Speed ${status.speed}×` },
  };
}

/**
 * MachiningStation
 * ├── StationBase · StationSign · ControlPanel · StackLight
 * ├── InfeedConveyor (+ Stop pin, air cylinder) · OutfeedConveyor
 * ├── LoaderArm (kit six-axis arm; its tool carries RimGripper)
 * └── CncMachine (cabinet, Rotary table + jaws, enclosure, door leaves, Spindle head with FaceCutter and BoltDrill)
 */
export function buildMachining(definition = MACHINING) {
  const materials = createMaterials();
  const root = group(null, `${definition.code} ${definition.title}`);
  const base = createStationBase({ materials, bounds: definition.bounds, walkwayZ: 0.9 });
  base.root.name = 'StationBase';
  root.add(base.root);

  const { height, width } = definition.belt;
  const infeed = beltConveyor(materials, 'InfeedConveyor', definition.belt.infeed, { height, width });
  const pin = cylinder(infeed.root, definition.pin.radius, definition.pin.height, [definition.pin.x, height - 0.06, 0], materials.stainless, 'Stop pin', { segments: 12 });
  cylinder(infeed.root, 0.025, 0.09, [definition.pin.x, height - 0.1, 0], materials.machineGrey, 'Pin air cylinder', { segments: 12 });
  // Lowered its top is at the belt top (0.9); raised at 1.02.
  const setPin = (f) => { pin.position.y = height - definition.pin.height / 2 + definition.pin.height * f; };
  setPin(0);
  root.add(infeed.root);
  const outfeed = beltConveyor(materials, 'OutfeedConveyor', definition.belt.outfeed, { height, width });
  root.add(outfeed.root);

  const arm = createSixAxisArm({ materials, ...definition.arm, name: 'LoaderArm' });
  arm.gripper.root.removeFromParent();
  const rimGripper = createRimGripper(materials, arm.tool);
  root.add(arm.root);

  const cnc = createCnc(materials);
  root.add(cnc.root);

  const sign = createStationSign(materials, { code: definition.code, title: definition.title, color: '#2c7fb8' });
  sign.root.position.set(-2, 0, -2.05);
  root.add(sign.root);
  const controlPanel = createControlPanel({
    materials, title: 'ST1 · MACHINING', describe,
    stateColors: { INFEED: '#4fb3e8', LOADING: '#e3a52b', MACHINING: '#5d8de0', UNLOADING: '#d6e4ec', OUTFEED: '#39c46a', WAITING: '#f2a516', HOLDING: '#f2a516' },
  });
  controlPanel.root.position.set(-1.6, 0, 1.15);
  controlPanel.root.rotation.y = 0.3;
  root.add(controlPanel.root);
  const stackLight = createStackLight(materials);
  stackLight.root.position.set(2.6, 0, -0.9);
  root.add(stackLight.root);

  return { root, materials, infeed, outfeed, setPin, arm, rimGripper, cnc, controlPanel, stackLight };
}
