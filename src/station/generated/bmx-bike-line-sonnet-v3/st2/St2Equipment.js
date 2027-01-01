// src/station/generated/bmx-bike-line-sonnet-v3/st2/St2Equipment.js
import * as THREE from 'three';
import { addMesh, box, cylinder, cylinderBetween, group, hose, roundedBox } from '../../../kit/Geometry.js';
import { createKitMaterials } from '../../../kit/Materials.js';
import { createStationBase } from '../../../kit/StationBase.js';
import { createStackLight, createStationSign } from '../../../kit/Equipment.js';
import { createControlPanel } from '../../../kit/ControlPanel.js';
import { createScaraRobot, createSixAxisArm } from '../../../kit/Robots.js';
import { createCarrier, createOverheadRail, railPath } from '../../../kit/Overhead.js';
import { createLineConveyor } from '../../../kit/LineConveyor.js';
import { LinePath } from '../../../kit/LineLayout.js';
import { SMALL_PARTS, TUBE_RADIUS, createSmallPart } from '../product/index.js';
import { CLAMPS, RESTS, ST2, inFrame } from './St2Definition.js';

function createMaterials() {
  const standard = (parameters) => new THREE.MeshStandardMaterial(parameters);
  return {
    ...createKitMaterials(),
    table: standard({ color: 0x3a3e44, metalness: 0.5, roughness: 0.5 }),
    clampGrey: standard({ color: 0x8a9096, metalness: 0.6, roughness: 0.4 }),
    magazine: standard({ color: 0x8a9096, metalness: 0.4, roughness: 0.5, side: THREE.DoubleSide }),
    nozzle: standard({ color: 0xb8733a, metalness: 0.8, roughness: 0.35 }),
    torch: standard({ color: 0x777c82, metalness: 0.6, roughness: 0.4 }),
    glow: standard({ color: 0x5aaeff, emissive: 0x2f8cff, emissiveIntensity: 4, transparent: true, opacity: 1 }),
    spark: standard({ color: 0xff9a20, emissive: 0xff6a00, emissiveIntensity: 3 }),
  };
}

const R = TUBE_RADIUS;
const PIVOT = 0.06; // a clamp's pivot stands this far beside its tube

/** Fixed bars and blocks of the fixture in one mesh: they never move against each other. */
function merged(parent, material, name, build) {
  const work = group(null, 'work');
  build(work);
  work.updateMatrixWorld(true);
  const position = [];
  const normal = [];
  work.traverse((mesh) => {
    if (!mesh.isMesh) return;
    const geometry = (mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone()).applyMatrix4(mesh.matrixWorld);
    position.push(...geometry.attributes.position.array);
    normal.push(...geometry.attributes.normal.array);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  return addMesh(parent, geometry, material, name);
}

/**
 * Weld fixture on a tilting positioner. Its table is described standing up, as the bike stands: x forward, y up,
 * z towards the operator, y = 0 the axis it turns about. Lying flat (−90° about x) that z points up.
 */
function createJig(materials, id) {
  const root = group(null, `WeldJig${id}`);
  const { axisY, below, plate } = ST2.jig;
  [-1, 1].forEach((side) => {
    box(root, [0.1, axisY - 0.07, 0.12], [side * 0.71, (axisY - 0.07) / 2, 0], materials.frameDark, 'Positioner post');
    box(root, [0.22, 0.016, 0.3], [side * 0.71, 0.008, 0], materials.frameDark, 'Post foot');
    roundedBox(root, [0.1, 0.16, 0.16], [side * 0.71, axisY - 0.01, 0], materials.machineBlue, 'Bearing housing', 0.012, 1);
  });
  cylinder(root, 0.055, 0.12, [0.82, axisY, 0], materials.motor, 'Tilt motor', { axis: 'x', segments: 18 });
  const table = group(root, `Fixture ${id}`, [0, axisY, 0]);
  cylinder(table, 0.03, 0.09, [-0.635, 0, 0], materials.chrome, 'Table shaft left', { axis: 'x', segments: 16 });
  cylinder(table, 0.03, 0.09, [0.635, 0, 0], materials.chrome, 'Table shaft right', { axis: 'x', segments: 16 });
  const onTable = ([x, y, z]) => [x, y + below, z];
  merged(table, materials.table, 'Fixture frame', (at) => {
    [-0.6, 0.6].forEach((x) => {
      box(at, [0.03, 0.09, Math.abs(plate) + 0.03], [x, 0, plate / 2], materials.table, 'arm');
      box(at, [0.06, 0.62, 0.04], [x, 0.265, plate - 0.02], materials.table, 'side bar');
    });
    box(at, [1.2, 0.05, 0.04], [0, -0.02, plate - 0.02], materials.table, 'low bar');
    box(at, [1.2, 0.05, 0.04], [0, 0.55, plate - 0.02], materials.table, 'high bar');
    box(at, [1.2, 0.56, 0.012], [0, 0.265, plate - 0.034], materials.table, 'plate');
  });
  // V-blocks under the tubes, cups under the two small parts.
  merged(table, materials.clampGrey, 'Fixture rests', (at) => {
    RESTS.forEach(({ tube, at: along }) => {
      const { angle, point } = inFrame(tube);
      const [x, y, z] = onTable(point(along));
      const rest = group(at, 'rest', [x, y, 0]);
      rest.rotation.z = angle;
      const top = z - R;
      box(rest, [0.024, 0.03, top - plate], [0, 0, (top + plate) / 2], materials.clampGrey, 'post');
      [-1, 1].forEach((side) => box(rest, [0.024, 0.008, 0.02], [0, side * (R + 0.0045), top + 0.006], materials.clampGrey, 'cheek'));
    });
    SMALL_PARTS.forEach(({ id: part, radius, at: middle, length }) => {
      const [x, y] = onTable(middle);
      const top = -length / 2;
      cylinder(at, radius * 0.66, top - plate, [x, y, (top + plate) / 2], materials.clampGrey, 'cup', { axis: 'z', segments: 14 });
      (part === 'BracketShell' ? [270, 80] : [350, 170]).forEach((degrees) => {
        const a = THREE.MathUtils.degToRad(degrees);
        cylinder(at, 0.004, 0.03, [x + Math.cos(a) * (radius + 0.0045), y + Math.sin(a) * (radius + 0.0045), top + 0.012], materials.clampGrey, 'guide pin', { axis: 'z', segments: 6 });
      });
    });
    CLAMPS.forEach(({ tube, at: along, side }) => {
      const { point } = inFrame(tube);
      const [x, y, z] = onTable(point(along, side * PIVOT));
      const top = z + R;
      cylinder(at, 0.011, top - plate, [x, y, (top + plate) / 2], materials.clampGrey, 'pivot post', { axis: 'z', segments: 10 });
    });
  });
  // The swing clamps: an arm on each pivot turns in over its tube.
  const clamps = CLAMPS.map(({ tube, at: along, side, kind, opens = Math.sign(along * side) }, n) => {
    const { angle, point } = inFrame(tube);
    const [x, y, z] = onTable(point(along, side * PIVOT));
    const arm = group(table, `Clamp ${id}${n + 1}`, [x, y, z + R]);
    const height = kind === 'bridge' ? 0.1 - 2 * R - (tube === 'ForkLegR' ? 0.01 : 0) : 0.02;
    const reach = PIVOT + 0.022;
    box(arm, [0.02, reach, height], [0, -reach / 2 + 0.004, height / 2 + 0.0004], materials.safetyYellow, 'Clamp arm');
    cylinder(arm, 0.013, height + 0.004, [0, 0, height / 2 + 0.002], materials.clampGrey, 'Clamp pivot', { axis: 'z', segments: 12 });
    if (kind === 'bridge') [-1, 1].forEach((s) => box(arm, [0.02, 0.006, 0.01], [0, -PIVOT + s * (R + 0.004), height + 0.005], materials.clampGrey, 'Bridge cheek'));
    const closed = angle + (side > 0 ? 0 : Math.PI);
    return { tube, kind, set: (amount) => { arm.rotation.z = closed + (1 - amount) * 1.75 * opens; } };
  });
  return {
    root,
    table,
    clamps,
    /** 0 lying flat … 1 standing up. */
    tilt(amount) { table.rotation.x = -(Math.PI / 2) * (1 - amount); },
  };
}

/** The welding robot's only tool: a swan-neck torch. The tip is the tool point; the neck leans off to tool-local +x. */
function createTorch(materials, id) {
  const root = group(null, `WeldTorch${id}`);
  const tip = group(root, `Torch tip ${id}`);
  cylinderBetween(tip, [0.004, 0.006, 0], [0.022, 0.037, 0], 0.0095, materials.nozzle, 'Torch nozzle', 12);
  hose(root, [[0.02, 0.034, 0], [0.036, 0.062, 0], [0.044, 0.09, 0], [0.03, 0.12, 0], [0, 0.135, 0]], 0.0085, materials.plasticBlack, 'Torch neck', { segments: 16, radialSegments: 8 });
  cylinder(root, 0.026, 0.04, [0, 0.15, 0], materials.torch, 'Torch mount', { segments: 16 });
  const glow = new THREE.Mesh(new THREE.SphereGeometry(0.02, 12, 8), materials.glow);
  glow.name = `Arc glow ${id}`;
  root.add(glow);
  const light = new THREE.PointLight(0xa8d4ff, 6, 2.5);
  light.name = `Arc light ${id}`;
  light.position.set(0, 0.04, 0);
  root.add(light);
  const sparks = new THREE.InstancedMesh(new THREE.SphereGeometry(0.004, 5, 4), materials.spark, 24);
  sparks.name = `Sparks ${id}`;
  sparks.frustumCulled = false;
  root.add(sparks);
  [glow, light, sparks].forEach((object) => { object.visible = false; });
  return { root, glow, light, sparks };
}

/** Two spring magazines in one stand: a new shell or crown comes up out of its hole when one is taken. */
function createPartsBin(materials, id) {
  const { top, spots } = ST2.bin;
  const root = group(null, `PartsBin${id}`);
  box(root, [0.05, top - 0.24, 0.05], [0, (top - 0.24) / 2, 0], materials.frameDark, 'Bin post');
  box(root, [0.24, 0.016, 0.24], [0, 0.008, 0], materials.frameDark, 'Bin foot');
  const parts = {};
  Object.entries(spots).forEach(([part, x]) => {
    const spec = SMALL_PARTS.find((entry) => entry.id === part);
    // A tube with a floor: the next part waits inside it, below its rim.
    const wall = new THREE.CylinderGeometry(spec.radius + 0.008, spec.radius + 0.008, 0.24, 18, 1, true);
    addMesh(root, wall, materials.magazine, `${part} magazine`, [x, top - 0.12, 0]);
    box(root, [0.1, 0.012, 0.09], [x, top - 0.24, 0], materials.frameDark, 'Magazine floor');
    const next = createSmallPart(part, `Spare ${part} ${id}`);
    next.rotation.x = -Math.PI / 2;
    root.add(next);
    parts[part] = { mesh: next, rise: (amount) => { next.position.set(x, top - 0.11 + 0.12 * amount, 0); } };
    parts[part].rise(1);
  });
  return { root, parts };
}

function createHookConveyor(materials, path) {
  const { z } = ST2.jig;
  const root = createOverheadRail({
    materials,
    paths: [path],
    posts: [{ x: -4.32, z, side: -0.5 }, { x: -1.6, z, side: -0.5 }, { x: 1.4, z, side: -0.5 }, { x: 4.36, z: 0, side: 0.5 }],
    name: 'HookConveyor',
  });
  // Empty hooks wait in this box and leave it one by one.
  const store = group(root, 'Hook store', [ST2.rail.storeX, 0, z]);
  roundedBox(store, [0.42, 0.75, 0.012], [0, 2.02, -0.2], materials.machineBlue, 'Store back', 0.004, 1);
  roundedBox(store, [0.42, 0.75, 0.012], [0, 2.02, 0.2], materials.machineBlue, 'Store front', 0.004, 1);
  box(store, [0.42, 0.012, 0.41], [0, 2.4, 0], materials.machineBlue, 'Store top');
  box(store, [0.42, 0.012, 0.41], [0, 1.65, 0], materials.machineBlue, 'Store floor');
  box(store, [0.012, 0.75, 0.41], [-0.205, 2.02, 0], materials.machineBlue, 'Store end');
  return root;
}

/** Where empty trays leave the belt: a lift in a closed housing takes them down. */
function createTrayLift(materials) {
  const root = group(null, 'EmptyTrayLift', [ST2.belt.trayExit, 0, 0]);
  [-1, 1].forEach((side) => box(root, [0.84, 1.16, 0.02], [0, 0.58, side * 0.3], materials.machineBlue, 'Lift side'));
  box(root, [0.84, 0.02, 0.62], [0, 1.17, 0], materials.machineBlue, 'Lift roof');
  box(root, [0.02, 1.16, 0.6], [0.41, 0.58, 0], materials.machineBlue, 'Lift end');
  box(root, [0.02, 0.86, 0.6], [-0.41, 0.43, 0], materials.machineBlue, 'Lift front');
  const deck = group(root, 'Lift deck');
  box(deck, [0.78, 0.02, 0.5], [0, 0.888, 0], materials.frameDark, 'Deck plate');
  return { root, deck };
}

function describe(status) {
  return {
    rows: [
      ['Robot A', `${status.robotA} · ${status.framesA}`],
      ['Robot B', `${status.robotB} · ${status.framesB}`],
      ['Robot C', `${status.robotC} · ${status.framesC}`],
      ['Tubes loaded', `${status.tubes} / ${status.tubeTotal}`],
      ['Joints welded', `${status.joints} / ${status.jointTotal}`],
      ['Weld arc', status.weld],
      ['Frames welded', status.completed],
    ],
    bar: { fraction: status.tubes / status.tubeTotal, label: `Tubes ${status.tubes}/${status.tubeTotal}   ·   Speed ${status.speed}×` },
  };
}

/**
 * Station
 * ├── StationBase · StationSign · Operator panel (HMI) · StackLight
 * ├── TrayBelt (+ stop pins) · EmptyTrayLift · HookConveyor (rail, posts, hook store; one hook per cell)
 * └── per cell: LoadArm › TubeGripper, WeldArm › WeldTorch, WeldJig (posts, tilting Fixture with rests and clamps), PartsBin
 */
export function buildWelding() {
  const materials = createMaterials();
  const root = group(null, `${ST2.code} ${ST2.title}`);
  const base = createStationBase({ materials, bounds: ST2.bounds, walkwayZ: 1.6 });
  base.root.name = 'StationBase';
  root.add(base.root);

  const belt = createLineConveyor({ materials, path: new LinePath([{ kind: 'line', from: [ST2.belt.from, 0], to: [ST2.belt.to, 0] }]), beltHeight: ST2.belt.height, width: ST2.belt.width, name: 'TrayBelt' });
  root.add(belt.root);
  const rail = railPath(ST2.rail.corners, ST2.rail.radius);
  root.add(createHookConveyor(materials, rail));
  const lift = createTrayLift(materials);
  root.add(lift.root);

  const cells = ST2.cells.map((def) => {
    const { loader, welder, jig: J, bin: N } = ST2;
    const load = createScaraRobot({ materials, position: [def.x + loader.dx, 0, loader.z], links: loader.links, armHeight: loader.armHeight, maxGap: loader.maxGap, name: `LoadArm${def.id}` });
    load.gripper.root.name = `TubeGripper${def.id}`;
    root.add(load.root);
    const weld = createSixAxisArm({ materials, position: [def.x, 0, welder.z], heading: -Math.PI / 2, name: `WeldArm${def.id}` });
    // It welds and nothing else: the torch takes the gripper's place on the flange.
    weld.gripper.root.removeFromParent();
    root.add(weld.root);
    const torch = createTorch(materials, def.id);
    weld.tool.add(torch.root);
    const jig = createJig(materials, def.id);
    jig.root.position.set(def.x, 0, J.z);
    root.add(jig.root);
    const bin = createPartsBin(materials, def.id);
    bin.root.position.set(def.x + N.dx, 0, N.z);
    root.add(bin.root);
    // The tray stop: an arm that slides out over the belt from its housing behind the rail.
    const stop = group(root, `Tray stop ${def.id}`, [def.x + loader.dx + 0.412, 0.937, 0]);
    box(stop, [0.05, 0.06, 0.12], [0, 0, -0.36], materials.frameDark, 'Stop housing');
    box(stop, [0.04, 0.907, 0.04], [0, -0.4835, -0.36], materials.frameDark, 'Stop post');
    const pin = group(stop, `Stop arm ${def.id}`);
    box(pin, [0.022, 0.036, 0.24], [0, 0, -0.2], materials.safetyYellow, 'Stop arm bar');
    const hook = createCarrier({ materials, name: `Hook ${def.id}` });
    root.add(hook.root);
    return { ...def, load, weld, torch, jig, bin, pin, hook };
  });

  const sign = createStationSign(materials, { code: ST2.code, title: ST2.title, color: '#e07b39' });
  sign.root.name = 'StationSign';
  sign.root.position.set(-1.3, 0, -2.5);
  root.add(sign.root);
  const controlPanel = createControlPanel({ materials, title: `${ST2.code} · ${ST2.title.toUpperCase()}`, describe, stateColors: ST2.colors });
  controlPanel.root.name = 'ControlPanel';
  controlPanel.root.position.set(-1.6, 0, 1.2);
  controlPanel.root.rotation.y = 0.3;
  root.add(controlPanel.root);
  const stackLight = createStackLight(materials);
  stackLight.root.name = 'StackLight';
  stackLight.root.position.set(4.2, 0, 1.2);
  root.add(stackLight.root);

  return { root, materials, belt, lift, rail, cells, controlPanel, stackLight };
}
