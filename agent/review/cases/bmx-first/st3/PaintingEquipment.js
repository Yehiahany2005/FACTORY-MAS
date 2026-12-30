import * as THREE from 'three';
import { box, cylinder, cylinderBetween, group, hose, roundedBox, addMesh } from '../../../kit/Geometry.js';
import { createKitMaterials, createLampMaterial, setLamp } from '../../../kit/Materials.js';
import { createStationBase } from '../../../kit/StationBase.js';
import { createStackLight, createStationSign } from '../../../kit/Equipment.js';
import { createControlPanel } from '../../../kit/ControlPanel.js';
import { PAINTING } from './PaintingDefinition.js';

function createMaterials() {
  return {
    ...createKitMaterials(),
    paintRed: new THREE.MeshStandardMaterial({ color: 0xc0201f, metalness: 0.1, roughness: 0.4 }),
    spray: new THREE.MeshStandardMaterial({ color: 0xd4141c, transparent: true, opacity: 0.35, depthWrite: false }),
    lampAmber: createLampMaterial(0xffb020),
  };
}

function describe(status) {
  return {
    rows: [
      ['Unit', status.unit],
      ['Hook', status.hook],
      ['Spray head', status.head],
      ['Side', `${status.pass} / ${status.passes}`],
      ['Paint', `${status.paint} %`],
      ['Frames painted', status.completed],
    ],
    bar: { fraction: status.paint / 100, label: `Paint ${status.paint}%   ·   Speed ${status.speed}×` },
  };
}

/** The overhead rail, its two columns, and (per unit) trolley, swivel, rod and ring. */
function buildHookConveyor(m, def) {
  const root = group(null, 'HookConveyor');
  const { railY, railLength, columnX, columnZ } = def.hook;
  roundedBox(root, [railLength, 0.02, 0.1], [0, railY + 0.05, 0], m.aluminium, 'Rail top flange', 0.003, 1);
  roundedBox(root, [railLength, 0.02, 0.1], [0, railY - 0.05, 0], m.aluminium, 'Rail bottom flange', 0.003, 1);
  box(root, [railLength, 0.08, 0.02], [0, railY, 0], m.aluminium, 'Rail web');
  [-1, 1].forEach((side) => {
    const x = side * columnX;
    roundedBox(root, [0.3, 0.02, 0.3], [x, 0.01, columnZ], m.frameDark, 'Column base plate', 0.004, 1);
    roundedBox(root, [0.1, 2.2, 0.1], [x, 1.1, columnZ], m.frameDark, 'Support column', 0.006, 1);
    roundedBox(root, [0.1, 0.1, 0.25], [x, railY, columnZ + 0.125], m.frameDark, 'Rail arm', 0.004, 1);
  });
  return root;
}

/** One unit's hook: trolley under the rail, swivel, rod and ring round the top tube. Origin (0,0,0) = station floor. */
function createHookUnit(m, def) {
  const { trolleyY, ringRadius, rodRadius } = def.hook;
  const unit = group(null, 'HookUnit');
  const trolley = group(unit, 'Trolley', [0, trolleyY, 0]);
  roundedBox(trolley, [0.16, 0.12, 0.14], [0, 0, 0], m.plasticBlack, 'Trolley body', 0.008, 1);
  [-1, 1].forEach((sx) => [-1, 1].forEach((sz) => {
    cylinder(trolley, 0.02, 0.012, [sx * 0.05, 0.05, sz * 0.077], m.plasticBlack, 'Trolley wheel', { axis: 'z', segments: 10 });
  }));
  const swivel = group(unit, 'HookSwivel', [0, 0, 0]);
  cylinder(swivel, 0.025, 0.03, [0, 1.955, 0], m.plasticBlack, 'Swivel body', { segments: 12 });
  cylinder(swivel, rodRadius, 0.12, [0, 1.88, 0], m.chrome, 'Hook rod', { segments: 8 });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(ringRadius, 0.005, 6, 18), m.plasticBlack);
  ring.name = 'Hook ring';
  ring.rotation.y = Math.PI / 2;
  ring.position.set(0.0, def.ports.hookY, 0);
  swivel.add(ring);
  return { root: unit, swivel };
}

/** The booth with its spray head. Returns the head's control functions. */
function buildBooth(m, def) {
  const { postX, postZ, roofY, headRailY, headRailZ } = def.booth;
  const root = group(null, 'SprayBooth');
  roundedBox(root, [2.2, 0.08, 1.6], [0, 0.04, 0], m.frameDark, 'Booth base plate', 0.005, 1);
  box(root, [2.0, 0.02, 1.4], [0, 0.09, 0], m.stainless, 'Booth grating');
  [-1, 1].forEach((sx) => [-1, 1].forEach((sz) => {
    roundedBox(root, [0.1, 2.42, 0.1], [sx * postX, 1.29, sz * postZ], m.frameDark, 'Booth post', 0.006, 1);
  }));
  roundedBox(root, [2.2, 0.1, 1.6], [0, roofY, 0], m.machineWhite, 'Booth roof', 0.006, 1);
  cylinder(root, 0.2, 0.3, [0, 2.75, 0], m.stainless, 'Extraction duct', { segments: 24 });
  cylinder(root, 0.23, 0.02, [0, 2.91, 0], m.brushed, 'Duct flange', { segments: 24 });
  roundedBox(root, [2.0, 2.42, 0.06], [0, 1.29, -0.77], m.machineWhite, 'Booth back wall', 0.004, 1);
  box(root, [2.0, 2.42, 0.03], [0, 1.29, 0.77], m.sightGlass, 'Booth glass front');
  roundedBox(root, [2.0, 0.08, 0.08], [0, headRailY, headRailZ], m.aluminium, 'Head rail', 0.004, 1);
  roundedBox(root, [1.0, 0.06, 0.08], [0, 2.37, headRailZ], m.plasticBlack, 'Energy chain', 0.004, 1);
  // The chain's paint hose ends in the right rear post; a fitting stands on the post's outer face.
  hose(root, [[0.5, 2.37, -0.72], [0.75, 2.45, -0.72], [1.0, 2.3, -0.74]], 0.012, m.hose, 'Chain hose', { segments: 10, radialSegments: 6 });
  cylinder(root, 0.02, 0.04, [1.1, 2.2, -0.75], m.brushed, 'Hose fitting', { axis: 'x', segments: 10 });
  // Status lamp on the left front post.
  addMesh(root, new THREE.BoxGeometry(0.1, 0.1, 0.1), m.lampAmber, 'Booth status lamp', [-1.05, 2.0, 0.82]);

  // Moving head: carriage on the rail, mast, nozzle block on the mast, arm and nozzle.
  const head = group(root, 'SprayHead', [0, 0, 0]);
  roundedBox(head, [0.16, 0.16, 0.14], [0, headRailY, -0.66], m.machineGrey, 'Head carriage', 0.006, 1);
  roundedBox(head, [0.06, 1.02, 0.06], [0, 1.71, -0.66], m.frameDark, 'Head mast', 0.004, 1);
  const block = group(head, 'NozzleBlock', [0, 1.9, 0]);
  roundedBox(block, [0.1, 0.12, 0.1], [0, 0, -0.58], m.machineGrey, 'Nozzle block body', 0.005, 1);
  cylinderBetween(block, [0, 0, -0.53], [0, 0, -0.33], 0.015, m.chrome, 'Spray arm', 8);
  const nozzle = group(block, 'SprayNozzle', [0, 0, 0]);
  const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.025, 0.07, 12), m.brushed);
  tip.name = 'Nozzle cone';
  tip.rotation.x = -Math.PI / 2; // wide end at the arm (-z), narrow end towards the frame (+z)
  tip.position.set(0, 0, -0.295);
  nozzle.add(tip);
  const cone = new THREE.Mesh(new THREE.CylinderGeometry(def.head.coneRadius, 0.008, def.head.coneLength, 20, 1, true), m.spray);
  cone.name = 'Spray cone';
  cone.rotation.x = Math.PI / 2; // wide end (top) towards +z
  cone.position.set(0, 0, -0.26 + def.head.coneLength / 2);
  cone.castShadow = false;
  cone.visible = false;
  nozzle.add(cone);
  const feed = cylinder(head, 0.008, 1, [0, 2.0, headRailZ + 0.1], m.hose, 'Mast paint hose', { segments: 6 });

  function setHead(x, y) {
    head.position.x = x;
    block.position.y = y;
    const top = headRailY - 0.08;
    const bottom = y + 0.06;
    feed.scale.y = top - bottom;
    feed.position.y = (top + bottom) / 2;
  }
  setHead(def.head.park.x, def.head.park.y);
  return { root, setHead, setSpray: (on) => { cone.visible = on; } };
}

/** Paint tank with its hose to the booth's right rear post. */
function buildTank(m, def) {
  const [px, , pz] = def.tank.position;
  const root = group(null, 'PaintTank');
  roundedBox(root, [0.6, 0.05, 0.6], [px, 0.025, pz], m.frameDark, 'Tank base plate', 0.005, 1);
  cylinder(root, 0.22, 0.9, [px, 0.5, pz], m.stainless, 'Tank body', { segments: 28 });
  cylinder(root, 0.23, 0.02, [px, 0.96, pz], m.brushed, 'Tank lid', { segments: 28 });
  box(root, [0.04, 0.5, 0.01], [px, 0.5, pz + 0.22 + 0.004], m.paintRed, 'Paint level strip');
  cylinder(root, 0.02, 0.03, [px, 0.985, pz], m.brushed, 'Tank fitting', { segments: 10 });
  // Pressure gauge on the front of the tank; its needle swings while the pressure builds.
  const gauge = group(root, 'Pressure gauge', [px + 0.1, 0.8, pz + 0.22]);
  cylinder(gauge, 0.04, 0.02, [0, 0, 0.005], m.plasticBlack, 'Gauge case', { axis: 'z', segments: 16 });
  const needle = group(gauge, 'Gauge needle', [0, 0, 0.018]);
  box(needle, [0.004, 0.032, 0.003], [0, 0.016, 0], m.paintRed, 'Needle bar');
  needle.rotation.z = 2.0;
  hose(root, [[px, 0.99, pz], [px, 1.4, pz], [1.3, 2.0, -0.78], [1.1, 2.2, -0.75]], 0.012, m.hose, 'Paint hose', { segments: 24, radialSegments: 6 });
  return { root, needle };
}

/**
 * PaintingStation
 * ├── StationBase · StationSign · ControlPanel · StackLight
 * ├── HookConveyor (rail, columns; per unit a HookUnit: Trolley, HookSwivel › rod, ring)
 * ├── SprayBooth (frame, glass, SprayHead › NozzleBlock › SprayNozzle)
 * └── PaintTank (tank, gauge, hose to the booth)
 */
export function buildPainting(def = PAINTING) {
  const materials = createMaterials();
  const root = group(null, `${def.code} ${def.title}`);
  const base = createStationBase({ materials, bounds: def.bounds, walkwayZ: def.walkwayZ });
  base.root.name = 'StationBase';
  root.add(base.root);

  const hookConveyor = buildHookConveyor(materials, def);
  root.add(hookConveyor);
  const booth = buildBooth(materials, def);
  root.add(booth.root);
  const tank = buildTank(materials, def);
  root.add(tank.root);

  const sign = createStationSign(materials, { code: def.code, title: def.title, color: def.color });
  sign.root.name = 'StationSign';
  sign.root.position.set(0, 0, def.bounds.minZ + 0.45);
  root.add(sign.root);
  const controlPanel = createControlPanel({ materials, title: `${def.code} · ${def.title.toUpperCase()}`, describe, stateColors: def.stateColors });
  controlPanel.root.name = 'ControlPanel';
  controlPanel.root.position.set(...def.panel.position);
  controlPanel.root.rotation.y = def.panel.yaw;
  root.add(controlPanel.root);
  const stackLight = createStackLight(materials);
  stackLight.root.name = 'StackLight';
  stackLight.root.position.set(...def.stackLight.position);
  root.add(stackLight.root);

  return {
    root, materials, hookConveyor, booth, tank, controlPanel, stackLight,
    makeHookUnit: () => createHookUnit(materials, def),
    setLamp: (on) => setLamp(materials.lampAmber, on),
  };
}
