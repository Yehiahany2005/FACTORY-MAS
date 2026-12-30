import * as THREE from 'three';
import { box, cylinder, cylinderBetween, group, hose, roundedBox } from '../../../kit/Geometry.js';
import { createKitMaterials, createLampMaterial, setLamp, textLabel } from '../../../kit/Materials.js';
import { createStationBase } from '../../../kit/StationBase.js';
import { createStackLight, createStationSign } from '../../../kit/Equipment.js';
import { createControlPanel } from '../../../kit/ControlPanel.js';
import { createSixAxisArm } from '../../../kit/Robots.js';
import { LinePath } from '../../../kit/LineLayout.js';
import { createLineConveyor } from '../../../kit/LineConveyor.js';
import { MACHINING } from './MachiningDefinition.js';

function createMaterials() {
  const standard = (parameters) => new THREE.MeshStandardMaterial(parameters);
  const translucent = standard({ color: 0xd5d9dd, metalness: 0.1, roughness: 0.5, transparent: true, opacity: 0.32, side: THREE.DoubleSide });
  return {
    ...createKitMaterials(),
    panel: standard({ color: 0xc9cdd1, metalness: 0.2, roughness: 0.55 }),
    roofPanel: translucent,
    cabinet: standard({ color: 0x2c6fa8, metalness: 0.3, roughness: 0.45 }),
    brass: standard({ color: 0xc9a24a, metalness: 0.8, roughness: 0.35 }),
    chip: standard({ color: 0xdfe3e8, metalness: 1, roughness: 0.2 }),
  };
}

function describe(status) {
  return {
    rows: [
      ['Unit', status.unit],
      ['Arm', status.arm],
      ['CNC door', status.door],
      ['CNC', status.cnc],
      ['Rims machined', status.completed],
    ],
    bar: { fraction: status.holes / status.holesTotal, label: `Bolt holes ${status.holes}/${status.holesTotal}   ·   Speed ${status.speed}×` },
  };
}

/** A belt of the line's kind along z = 0 from x0 to x1, named by the spec's id. */
function createBelt(materials, name, [x0, x1], belt) {
  const conveyor = createLineConveyor({
    materials,
    path: new LinePath([{ kind: 'line', from: [x0, 0], to: [x1, 0] }]),
    beltHeight: belt.height,
    width: belt.width,
    name,
  });
  return conveyor;
}

/** The stop pin with its air cylinder under the belt; `set(0–1)` raises it. */
function createStopPin(parent, materials, { pin, belt }) {
  const root = group(parent, 'Stop pin', [pin.x, 0, 0]);
  const rod = cylinder(root, pin.radius, pin.height, [0, belt.height - pin.height / 2, 0], materials.stainless, 'Stop pin rod', { segments: 12 });
  cylinder(root, 0.025, 0.2, [0, belt.height - 0.2, 0], materials.stainless, 'Stop pin air cylinder', { segments: 14 });
  box(root, [0.08, 0.02, 0.08], [0, belt.height - 0.31, 0], materials.frameDark, 'Stop pin bracket');
  cylinderBetween(root, [0.025, belt.height - 0.2, 0], [0.09, belt.height - 0.31, 0.06], 0.004, materials.airLine, 'Stop pin air line', 6);
  return { root, set(k) { rod.position.y = belt.height - pin.height / 2 + pin.height * k; } };
}

/**
 * The CNC cell: cabinet, rotary table with chuck jaws, enclosure with a sliding door, the spindle
 * head hung from a rail (cutter + drill), chips, door lamps. Positions are the spec's.
 */
function createCnc(materials, definition) {
  const { center, cutterDrop, drillDrop, doorTravel } = definition.cnc;
  const [cx, cz] = center;
  const root = group(null, 'CncMachine');

  // Cabinet on four rubber feet; its top (y 0.86) is the machine bed.
  roundedBox(root, [2.4, 0.8, 1.06], [0.2, 0.46, -1.67], materials.cabinet, 'Cabinet', 0.02, 2);
  [[-0.9, -2.05], [1.3, -2.05], [-0.9, -1.29], [1.3, -1.29]].forEach(([x, z], i) => {
    cylinder(root, 0.04, 0.06, [x, 0.03, z], materials.rubber, `Cabinet foot ${i + 1}`, { segments: 10 });
  });
  roundedBox(root, [0.5, 0.4, 0.04], [-0.5, 0.45, -1.12], materials.darkPanel, 'Cabinet service door', 0.006, 1);
  roundedBox(root, [0.3, 0.2, 0.06], [1.0, 0.5, -1.13], materials.machineGrey, 'Electrical box', 0.008, 1);
  hose(root, [[1.15, 0.5, -1.13], [1.3, 0.45, -1.1], [1.4, 0.3, -1.3]], 0.012, materials.hose, 'Cable to cabinet');
  box(root, [2.4, 0.01, 1.06], [0.2, 0.865, -1.67], materials.frameDark, 'Machine bed plate');

  // Rotary table with three chuck jaws.
  const table = group(root, 'Rotary table', [cx, 0.88, cz]);
  cylinder(table, 0.3, 0.04, [0, 0, 0], materials.stainless, 'Table disc', { segments: 36 });
  cylinder(table, 0.06, 0.012, [0, 0.026, 0], materials.brushed, 'Chuck base', { segments: 20 });
  const jaws = [90, 210, 330].map((deg, i) => {
    const a = (deg * Math.PI) / 180;
    const jaw = roundedBox(table, [0.025, 0.05, 0.025], [0.05 * Math.cos(a), 0.045, -0.05 * Math.sin(a)], materials.stainless, `Chuck jaw ${i + 1}`, 0.003, 1);
    return { jaw, a };
  });
  const setJaws = (k) => jaws.forEach(({ jaw, a }) => {
    const r = 0.05 + 0.015 * k;
    jaw.position.x = r * Math.cos(a);
    jaw.position.z = -r * Math.sin(a);
  });
  setJaws(0);

  // Enclosure.
  const wall = (size, position, name, material = materials.panel) => roundedBox(root, size, position, material, name, 0.004, 1);
  wall([2.28, 1.18, 0.06], [0.2, 1.45, -2.17], 'Back wall');
  wall([0.06, 1.18, 0.97], [-0.97, 1.45, -1.715], 'Left wall');
  wall([0.06, 1.18, 0.97], [1.37, 1.45, -1.715], 'Right wall');
  wall([2.4, 0.06, 1.06], [0.2, 2.07, -1.67], 'Roof', materials.roofPanel);
  wall([0.6, 1.18, 0.06], [-0.7, 1.45, -1.2], 'Front wall left');
  wall([0.6, 1.18, 0.06], [1.1, 1.45, -1.2], 'Front wall right');
  wall([1.2, 0.14, 0.06], [0.2, 1.97, -1.2], 'Door lintel');
  const sill = box(root, [1.2, 0.02, 0.06], [0.2, 0.87, -1.17], materials.stainless, 'Door sill');
  sill.castShadow = false;
  // Door tracks.
  box(root, [2.4, 0.02, 0.02], [0.2, 1.915, -1.145], materials.aluminium, 'Door track top');
  box(root, [2.4, 0.02, 0.02], [0.2, 0.875, -1.145], materials.aluminium, 'Door track bottom');

  // Sliding door: two glass leaves; closed at x -0.1 and 0.5, open 0.55 m apart.
  const makeLeaf = (name, closedX, side) => {
    const leaf = group(root, name, [closedX, 1.38, -1.155]);
    [-1, 1].forEach((s) => box(leaf, [0.04, 1.04, 0.03], [s * 0.28, 0, 0], materials.frameDark, `${name} stile`));
    [-1, 1].forEach((s) => box(leaf, [0.6, 0.04, 0.03], [0, s * 0.5, 0], materials.frameDark, `${name} rail`));
    roundedBox(leaf, [0.52, 0.96, 0.012], [0, 0, 0], materials.sightGlass, `${name} sight glass`, 0.002, 1);
    box(leaf, [0.02, 0.2, 0.02], [-side * 0.25, 0, 0.02], materials.brushed, `${name} handle`);
    return { leaf, closedX, side };
  };
  const leaves = [makeLeaf('Door leaf left', -0.1, -1), makeLeaf('Door leaf right', 0.5, 1)];
  /** k: 0 open, 1 closed. */
  const setDoor = (k) => leaves.forEach(({ leaf, closedX, side }) => { leaf.position.x = closedX + side * doorTravel * (1 - k); });
  setDoor(0);

  // Door lamps on the lintel.
  const green = createLampMaterial(0x35d05a);
  const red = createLampMaterial(0xe0392b);
  cylinder(root, 0.03, 0.02, [0.3, 1.97, -1.16], green, 'Door lamp green', { axis: 'z', segments: 14 });
  cylinder(root, 0.03, 0.02, [0.1, 1.97, -1.16], red, 'Door lamp red', { axis: 'z', segments: 14 });
  const setLamps = (closed) => { setLamp(green, closed); setLamp(red, !closed); };
  setLamps(false);
  const labelMaterial = new THREE.MeshStandardMaterial({
    map: textLabel({ width: 256, height: 64, background: '#1b2733', color: '#e8eef2', lines: [{ text: 'CNC 5-AXIS CELL', size: 30, y: 0.5 }] }),
  });
  roundedBox(root, [0.4, 0.1, 0.01], [-0.7, 1.9, -1.165], labelMaterial, 'CNC label plate', 0.002, 1);

  // Spindle rail and head.
  box(root, [2.0, 0.12, 0.12], [0.2, 1.95, -2.05], materials.aluminium, 'Spindle rail');
  const head = group(root, 'SpindleHead', [definition.cnc.parkX, 0, 0]);
  roundedBox(head, [0.46, 0.34, 0.26], [0, 1.72, -1.99], materials.machineGrey, 'Head body', 0.02, 2);
  roundedBox(head, [0.3, 0.05, 0.18], [0, 1.9, -1.99], materials.frameDark, 'Head carriage', 0.006, 1);
  roundedBox(head, [0.46, 0.08, 0.26], [0, 1.51, -1.73], materials.machineGrey, 'Nose plate', 0.01, 1);
  cylinder(head, 0.03, 0.12, [-0.15, 1.72, -1.84], materials.motor, 'Spindle motor', { segments: 14 });
  // Cutter on its spindle: slides down (cutterDrop) while cutting.
  const cutterSlide = group(head, 'CutterSlide', [-0.1, 0, cz]);
  cylinder(cutterSlide, 0.05, 0.22, [0, 1.36, 0], materials.stainless, 'Cutting spindle', { segments: 20 });
  const cutter = group(cutterSlide, 'FaceCutter', [0, 1.235, 0]);
  cylinder(cutter, 0.045, 0.03, [0, 0, 0], materials.stainless, 'Cutter head', { segments: 24 });
  [0, 1, 2, 3].forEach((i) => {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    box(cutter, [0.012, 0.012, 0.012], [0.04 * Math.cos(a), -0.015, -0.04 * Math.sin(a)], materials.brass, `Cutter insert ${i + 1}`);
  });
  // Drill on its spindle.
  const drillSlide = group(head, 'DrillSlide', [0.1, 0, cz]);
  cylinder(drillSlide, 0.035, 0.18, [0, 1.38, 0], materials.stainless, 'Drill spindle', { segments: 16 });
  cylinder(drillSlide, 0.012, 0.03, [0, 1.275, 0], materials.brushed, 'Drill chuck', { segments: 12 });
  const drill = group(drillSlide, 'BoltDrill', [0, 1.24, 0]);
  cylinder(drill, 0.008, 0.1, [0, 0, 0], materials.chrome, 'Drill bit', { segments: 10 });
  hose(root, [[0.45, 1.72, -2.05], [0.8, 1.85, -2.08], [1.2, 1.7, -2.12]], 0.015, materials.hose, 'Head cable');

  // Chips.
  const chipGeometry = new THREE.BoxGeometry(0.008, 0.003, 0.008);
  const chips = new THREE.InstancedMesh(chipGeometry, materials.chip, 40);
  chips.name = 'Chips';
  chips.castShadow = false;
  chips.visible = false;
  root.add(chips);
  const matrix = new THREE.Matrix4();
  const chipsAt = (x, time) => {
    for (let i = 0; i < 40; i += 1) {
      const s = i / 40;
      const life = (time * 1.3 + s) % 1;
      const angle = s * 37.7;
      const r = 0.015 + life * 0.14;
      const y = Math.max(0.905, 1.1 + 0.28 * life - 1.1 * life * life);
      matrix.makeRotationY(angle * 3).setPosition(x + Math.cos(angle) * r, y, cz + Math.sin(angle) * r);
      chips.setMatrixAt(i, matrix);
    }
    chips.instanceMatrix.needsUpdate = true;
  };

  return {
    root,
    table,
    head,
    setJaws,
    setDoor,
    setLamps,
    setHeadX(x) { head.position.x = x; },
    setCutter(k) { cutterSlide.position.y = -cutterDrop * k; },
    setDrill(k) { drillSlide.position.y = -drillDrop * k; },
    /** Chips fly while `active`; `x` is the cutter's x. */
    setChips(active, x, time) {
      chips.visible = active;
      if (active) chipsAt(x, time);
    },
  };
}

/** Swaps the kit's finger pair for the spec's expanding three-finger bore gripper. */
function createRimGripper(arm, materials) {
  const root = arm.gripper.root;
  root.name = 'RimGripper';
  ['Gripper body', 'Finger rail', 'Finger front', 'Finger rear'].forEach((name) => root.getObjectByName(name)?.removeFromParent());
  cylinder(root, 0.05, 0.06, [0, 0.15, 0], materials.stainless, 'Gripper hub', { segments: 20 });
  cylinder(root, 0.035, 0.02, [0, 0.12, 0], materials.frameDark, 'Gripper collar', { segments: 14 });
  const led = root.getObjectByName('Grip LED');
  if (led) led.position.set(0.052, 0.15, 0);
  const fingers = [90, 210, 330].map((deg, i) => {
    const pivot = group(root, `Gripper finger ${i + 1}`);
    pivot.rotation.y = -(deg * Math.PI) / 180;
    const finger = group(pivot, `Gripper finger ${i + 1} blade`);
    roundedBox(finger, [0.012, 0.12, 0.02], [0, 0.06, 0], materials.frameDark, `Finger ${i + 1}`, 0.002, 1);
    box(finger, [0.004, 0.03, 0.02], [0.008, 0.015, 0], materials.rubber, `Finger pad ${i + 1}`);
    return finger;
  });
  const setGap = (gap) => fingers.forEach((finger) => { finger.position.x = gap / 2 - 0.007; });
  setGap(MACHINING.rim.closedGap);
  return { setGap };
}

/**
 * MachiningStation
 * ├── StationBase · StationSign · ControlPanel · StackLight
 * ├── InfeedConveyor (… Stop pin) · OutfeedConveyor
 * ├── LoaderArm (kit six-axis arm › Tool › RimGripper)
 * └── CncMachine (cabinet, Rotary table › Chuck jaws, enclosure, door leaves, SpindleHead › FaceCutter, BoltDrill)
 */
export function buildMachining(definition = MACHINING) {
  const materials = createMaterials();
  const root = group(null, `${definition.code} ${definition.title}`);
  const base = createStationBase({ materials, bounds: definition.bounds, walkwayZ: definition.walkwayZ });
  base.root.name = 'StationBase';
  root.add(base.root);

  const infeed = createBelt(materials, 'InfeedConveyor', definition.belt.infeed, definition.belt);
  const outfeed = createBelt(materials, 'OutfeedConveyor', definition.belt.outfeed, definition.belt);
  root.add(infeed.root, outfeed.root);
  const pin = createStopPin(infeed.root, materials, definition);

  const arm = createSixAxisArm({ materials, name: 'LoaderArm', position: definition.arm.position, heading: definition.arm.heading, maxGap: definition.arm.maxGap });
  root.add(arm.root);
  const gripper = createRimGripper(arm, materials);

  const cnc = createCnc(materials, definition);
  root.add(cnc.root);

  const sign = createStationSign(materials, { code: definition.code, title: definition.title, color: definition.color });
  sign.root.name = 'StationSign';
  sign.root.position.set(-2, 0, -2.05);
  root.add(sign.root);

  const controlPanel = createControlPanel({
    materials,
    title: `${definition.code} · ${definition.title.toUpperCase()}`,
    describe,
    stateColors: { INFEED: '#4fb3e8', LOADING: '#e3a52b', MACHINING: '#5d8de0', UNLOADING: '#d6e4ec', OUTFEED: '#39c46a', WAITING: '#f2a516', HOLDING: '#f2a516', IDLE: '#f2a516' },
  });
  controlPanel.root.name = 'ControlPanel';
  controlPanel.root.position.set(-1.6, 0, 1.15);
  controlPanel.root.rotation.y = (17.2 * Math.PI) / 180;
  root.add(controlPanel.root);

  const stackLight = createStackLight(materials);
  stackLight.root.name = 'StackLight';
  stackLight.root.position.set(2.6, 0, -0.9);
  root.add(stackLight.root);

  return { root, materials, infeed, outfeed, pin, arm, gripper, cnc, controlPanel, stackLight };
}
