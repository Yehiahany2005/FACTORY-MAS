import * as THREE from 'three';
import { addMesh, box, cylinder, group, hose, roundedBox } from '../../../kit/Geometry.js';
import { createKitMaterials, textLabel } from '../../../kit/Materials.js';
import { createStationBase } from '../../../kit/StationBase.js';
import { createStackLight, createStationSign } from '../../../kit/Equipment.js';
import { createControlPanel } from '../../../kit/ControlPanel.js';
import { createLineConveyor } from '../../../kit/LineConveyor.js';
import { LinePath } from '../../../kit/LineLayout.js';
import { createProduct } from '../product/index.js';
import { ST3 } from './St3Definition.js';

/** Kit materials plus this station's own finishes. */
function createSt3Materials() {
  const standard = (parameters) => new THREE.MeshStandardMaterial(parameters);
  return {
    ...createKitMaterials(),
    hutWall: standard({ color: ST3.hut.wallColor, metalness: 0.2, roughness: 0.75 }),
    hutRib: standard({ color: '#b4ad9b', metalness: 0.2, roughness: 0.75 }),
    hutRoof: standard({ color: ST3.hut.roofColor, metalness: 0.3, roughness: 0.6 }),
    magFrame: standard({ color: ST3.magazine.frameColor, metalness: 0.4, roughness: 0.55 }),
    magPost: standard({ color: ST3.magazine.postColor, metalness: 0.2, roughness: 0.5 }),
    magCylinder: standard({ color: ST3.magazine.cylinderColor, metalness: 0.5, roughness: 0.4 }),
    wood: standard({ color: '#c8a56e', metalness: 0, roughness: 0.9 }),
  };
}

function describe(status) {
  return {
    rows: [
      ['Unit', status.unit],
      ['Pusher', status.pusher],
      ['Belt', status.conveyor],
      ['Rims released', status.completed],
    ],
    bar: { fraction: status.pushed, label: `Rim ${status.pushed}/1 pushed out   ·   Speed ${status.speed}×` },
  };
}

/** A cast rim of the line's product, used as scenery (a stack or stock rim). */
function sceneryRim(parent, name, position) {
  const rim = createProduct({ stage: ST3.takes, serial: 0 });
  rim.root.name = name;
  rim.root.position.set(...position);
  parent.add(rim.root);
  return rim.root;
}

function buildHut(materials) {
  const { x0, x1, z0, z1, wall, eaves, ridge } = ST3.hut;
  const root = group(null, 'StorageHut');
  const cx = (x0 + x1) / 2;
  const w = x1 - x0;
  const h = 2.4;
  const mat = materials.hutWall;
  roundedBox(root, [wall, h, 2.4], [-3.05, h / 2, 0], mat, 'Left wall', 0.004, 1);
  roundedBox(root, [w, h, wall], [cx, h / 2, -1.25], mat, 'Back wall', 0.004, 1);
  // Front wall: four pieces round the sight-glass window (1.4 x 0.5, centre y 1.5).
  const front = group(root, 'HutFrontWall');
  roundedBox(front, [w, 1.25, wall], [cx, 0.625, 1.25], mat, 'Front wall below window', 0.004, 1);
  roundedBox(front, [w, 0.65, wall], [cx, 2.075, 1.25], mat, 'Front wall above window', 0.004, 1);
  roundedBox(front, [0.4, 0.5, wall], [-2.9, 1.5, 1.25], mat, 'Front wall left of window', 0.004, 1);
  roundedBox(front, [0.4, 0.5, wall], [-1.1, 1.5, 1.25], mat, 'Front wall right of window', 0.004, 1);
  const glass = box(front, [1.4, 0.5, 0.02], [cx, 1.5, 1.25], materials.sightGlass, 'Sight glass');
  glass.castShadow = false;
  box(front, [1.46, 0.03, 0.14], [cx, 1.235, 1.26], materials.frameDark, 'Window sill');
  roundedBox(root, [wall, h, 0.8], [-0.95, h / 2, -0.8], mat, 'Right wall, rear of opening', 0.004, 1);
  roundedBox(root, [wall, h, 0.8], [-0.95, h / 2, 0.8], mat, 'Right wall, front of opening', 0.004, 1);
  roundedBox(root, [wall, 1, 0.8], [-0.95, 1.9, 0], mat, 'Lintel over the opening', 0.004, 1);
  // Corrugation ribs on the back wall, the left wall and the front wall's lower part.
  for (let i = 0; i < 10; i += 1) {
    box(root, [0.03, 2.2, 0.02], [x0 + 0.15 + i * 0.22, 1.2, -1.31], materials.hutRib, `Back rib ${i + 1}`);
  }
  for (let i = 0; i < 10; i += 1) {
    box(root, [0.02, 2.2, 0.03], [-3.11, 1.2, z0 + 0.15 + i * 0.24], materials.hutRib, `Left rib ${i + 1}`);
  }
  // Gabled roof: two slopes along x with the ridge at 2.7 m, eaves at 2.4 m, flush with the walls.
  const run = (z1 - z0) / 2;
  const slope = Math.atan2(ridge - eaves, run);
  const panel = Math.hypot(run, ridge - eaves);
  [[-1, 'Roof, rear slope'], [1, 'Roof, front slope']].forEach(([side, name]) => {
    const p = roundedBox(root, [w, 0.05, panel], [cx, (eaves + ridge) / 2 + 0.02, side * run / 2], materials.hutRoof, name, 0.004, 1);
    p.rotation.x = side * slope;
  });
  box(root, [w, 0.05, 0.12], [cx, ridge + 0.03, 0], materials.hutRoof, 'Roof ridge cap');
  // Gable ends (triangles closing the space under the roof).
  const shape = new THREE.Shape();
  shape.moveTo(-1.3, eaves);
  shape.lineTo(1.3, eaves);
  shape.lineTo(0, ridge);
  shape.closePath();
  [[x0, 'Gable, left'], [x1 - wall, 'Gable, right']].forEach(([x, name]) => {
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: wall, bevelEnabled: false });
    geometry.rotateY(Math.PI / 2);
    addMesh(root, geometry, mat, name, [x, 0, 0]);
  });
  // Yellow warning sign at the opening (outer face of the right wall).
  const signMaterial = new THREE.MeshStandardMaterial({
    map: textLabel({ width: 256, height: 256, background: '#f2c500', color: '#111', border: '#111', lines: [{ text: 'CAUTION', size: 52, y: 0.3 }, { text: 'BELT', size: 52, y: 0.55 }, { text: 'OPENING', size: 44, y: 0.78 }] }),
    roughness: 0.6,
  });
  box(root, [0.02, 0.3, 0.3], [-0.89, 1.2, 0.6], signMaterial, 'Warning sign');
  return root;
}

function buildMagazine(materials) {
  const m = ST3.magazine;
  const root = group(null, 'RimMagazine');
  // Shelf: two halves with a 30 mm slot along x for the pusher's stem.
  const shelf = group(root, 'ShelfTop');
  roundedBox(shelf, [0.7, 0.06, 0.235], [-2.65, 0.87, -0.1325], materials.magFrame, 'Shelf half rear', 0.004, 1);
  roundedBox(shelf, [0.7, 0.06, 0.235], [-2.65, 0.87, 0.1325], materials.magFrame, 'Shelf half front', 0.004, 1);
  // Frame under the shelf, legs to the floor.
  [[-2.97, -0.22], [-2.97, 0.22], [-2.33, -0.22], [-2.33, 0.22]].forEach(([x, z], i) => {
    box(root, [0.045, 0.84, 0.045], [x, 0.42, z], materials.magFrame, `Magazine leg ${i + 1}`);
  });
  box(root, [0.66, 0.04, 0.04], [-2.65, 0.4, -0.22], materials.magFrame, 'Magazine brace rear');
  box(root, [0.66, 0.04, 0.04], [-2.65, 0.4, 0.22], materials.magFrame, 'Magazine brace front');
  // Posts and gate.
  [['PostBackL', -2.8, -0.26], ['PostFrontL', -2.8, 0.26], ['PostBackR', -2.33, -0.26], ['PostFrontR', -2.33, 0.26]].forEach(([name, x, z]) => {
    box(root, [0.04, 1.2, 0.04], [x, 1.5, z], materials.magPost, name);
  });
  box(root, [0.04, 1, 0.44], [-2.33, 1.62, 0], materials.frameDark, 'StackGate');
  // Rodless air cylinder under the shelf, with its valve block and air lines.
  const cyl = group(root, 'Rodless cylinder');
  cylinder(cyl, 0.03, 0.7, [-2.65, 0.79, 0], materials.magCylinder, 'Cylinder barrel', { axis: 'x', segments: 20 });
  box(cyl, [0.04, 0.06, 0.06], [-3.0, 0.79, 0], materials.frameDark, 'Cylinder end cap rear');
  box(cyl, [0.04, 0.06, 0.06], [-2.3, 0.79, 0], materials.frameDark, 'Cylinder end cap front');
  box(root, [0.06, 0.1, 0.08], [-2.96, 0.72, 0.36], materials.frameDark, 'Valve block');
  hose(root, [[-2.3, 0.79, 0.03], [-2.3, 0.74, 0.2], [-2.6, 0.7, 0.32], [-2.93, 0.72, 0.36]], 0.006, materials.airLine, 'Air line front');
  hose(root, [[-3.0, 0.79, 0.03], [-2.98, 0.74, 0.2], [-2.96, 0.7, 0.32]], 0.006, materials.airLine, 'Air line rear');
  // Pusher: plate plus a stem down through the slot to the cylinder carriage.
  const pusher = group(root, 'Pusher', [m.pusherBack, m.pusherY, 0]);
  box(pusher, [0.04, 0.16, 0.3], [0, 0, 0], materials.stainless, 'Pusher plate');
  box(pusher, [0.03, 0.19, 0.02], [0, -0.095, 0], materials.stainless, 'Pusher stem');
  box(pusher, [0.07, 0.05, 0.08], [0, -0.2, 0], materials.frameDark, 'Pusher carriage');
  return { root, pusher };
}

function buildStock(materials) {
  const root = group(null, 'RimStock');
  const { x, z, rimsEach } = ST3.pallets;
  let n = 0;
  x.forEach((px, p) => {
    const pallet = group(root, `Pallet ${p + 1}`, [px, 0, z]);
    [-0.21, 0, 0.21].forEach((bx, i) => box(pallet, [0.08, 0.09, 0.5], [bx, 0.045, 0], materials.wood, `Pallet bearer ${i + 1}`));
    for (let i = 0; i < 5; i += 1) box(pallet, [0.5, 0.03, 0.08], [0, 0.105, -0.21 + i * 0.105], materials.wood, `Pallet board ${i + 1}`);
    for (let k = 0; k < rimsEach; k += 1) {
      n += 1;
      sceneryRim(root, `Stock rim ${n}`, [px, 0.12 + 0.2 * k, z]);
    }
  });
  return root;
}

/**
 * ST3 Storage hut
 * ├── StationBase · StationSign · ControlPanel · StackLight
 * ├── StorageHut (walls, window, opening, roof, sign)
 * ├── RimMagazine (shelf, frame, posts, gate, cylinder, Pusher) + Stack rim 1..5
 * ├── RimStock (two pallets, Stock rim 1..8)
 * └── FeedConveyor (line belt along z = 0)
 */
export function buildSt3() {
  const materials = createSt3Materials();
  const root = group(null, `${ST3.code} ${ST3.title}`);
  const base = createStationBase({ materials, bounds: ST3.bounds, walkwayZ: ST3.walkwayZ });
  base.root.name = 'StationBase';
  root.add(base.root);

  root.add(buildHut(materials));
  const magazine = buildMagazine(materials);
  root.add(magazine.root);
  const stackRims = [];
  for (let i = 0; i < ST3.magazine.stackCount; i += 1) {
    stackRims.push(sceneryRim(magazine.root, `Stack rim ${i + 1}`, [-2.55, ST3.beltHeight + ST3.magazine.slot * (i + 1), 0]));
  }
  root.add(buildStock(materials));

  const { from, to, width } = ST3.belt;
  const conveyor = createLineConveyor({ materials, path: new LinePath([{ kind: 'line', from: [from, 0], to: [to, 0] }]), beltHeight: ST3.beltHeight, width, name: 'FeedConveyor' });
  root.add(conveyor.root);

  const sign = createStationSign(materials, { code: ST3.code, title: ST3.title, color: ST3.color });
  sign.root.name = 'StationSign';
  sign.root.position.set(1, 0, -1.35);
  root.add(sign.root);
  const controlPanel = createControlPanel({
    materials,
    title: `${ST3.code} · ${ST3.title.toUpperCase()}`,
    describe,
    stateColors: { LOADING: '#4fb3e8', RELEASING: '#e3a52b', CONVEYING: '#39c46a', HOLDING: '#f2a516', WAITING: '#f2a516' },
  });
  controlPanel.root.name = 'ControlPanel';
  controlPanel.root.position.set(1.6, 0, 1);
  controlPanel.root.rotation.y = (17.2 * Math.PI) / 180;
  root.add(controlPanel.root);
  const stackLight = createStackLight(materials, 2.11);
  stackLight.root.name = 'StackLight';
  stackLight.root.position.set(3, 0, -1);
  root.add(stackLight.root);

  return { root, materials, conveyor, pusher: magazine.pusher, stackRims, controlPanel, stackLight };
}
