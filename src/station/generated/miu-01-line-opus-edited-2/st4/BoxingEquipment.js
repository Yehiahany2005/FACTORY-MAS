// src/station/generated/miu-01-line-opus-edited-2/st4/BoxingEquipment.js
import * as THREE from 'three';
import { box, cylinder, group, hose, roundedBox } from '../../../kit/Geometry.js';
import { createKitMaterials, createLampMaterial, textLabel } from '../../../kit/Materials.js';
import { createStationBase } from '../../../kit/StationBase.js';
import { createStackLight, createStationSign } from '../../../kit/Equipment.js';
import { createControlPanel } from '../../../kit/ControlPanel.js';
import { createScaraRobot } from '../../../kit/Robots.js';
import { createLineConveyor } from '../../../kit/LineConveyor.js';
import { LinePath } from '../../../kit/LineLayout.js';
import { createBlackBase, createClearCover } from '../product/index.js';
import { BOXING, STATE_COLORS } from './BoxingDefinition.js';

/** Kit materials plus this station's own finishes. */
function createBoxingMaterials() {
  const standard = (parameters) => new THREE.MeshStandardMaterial(parameters);
  return {
    ...createKitMaterials(),
    cabinet: standard({ color: 0xd9dcdf, metalness: 0.2, roughness: 0.5 }),
    checkLamp: createLampMaterial(0x46e07a),
    // Nested clear covers in a stack look denser than one cover: a light frost for the copies.
    coverStack: standard({ color: 0xdfeef8, metalness: 0, roughness: 0.15, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false }),
    cabinetLabel: new THREE.MeshStandardMaterial({
      map: textLabel({ width: 512, height: 192, background: '#1d2329', color: '#ffffff', lines: [{ text: 'ROBOT CONTROLLER', size: 46, y: 0.36 }, { text: 'BoxingRobot · 400 V', size: 34, y: 0.7, bold: false }] }),
      roughness: 0.6,
    }),
  };
}

/**
 * A magazine for the base or cover stack: foot plate, column, platform, four yellow corner
 * posts and the stack of named copies (`Magazine base 1` … from the bottom). The stack group
 * (`<Magazine> stack`) is what the feed step lifts. Origin on the floor at the foot plate's centre.
 */
function createMagazine(materials, def, shared, makeCopy, liftPlate) {
  const root = group(null, def.name, def.position);
  const [fw, fh, fd] = shared.foot;
  roundedBox(root, shared.foot, [0, fh / 2, 0], materials.frameDark, `${def.name} foot plate`, 0.004, 2);
  [-1, 1].forEach((sx) => [-1, 1].forEach((sz) => {
    cylinder(root, 0.008, 0.006, [sx * (fw / 2 - 0.02), fh + 0.003, sz * (fd / 2 - 0.02)], materials.chrome, `${def.name} anchor bolt`, { segments: 6 });
  }));
  const [, ch, cd] = shared.column;
  roundedBox(root, shared.column, [0, fh + ch / 2, 0], materials.machineGrey, `${def.name} column`, 0.008, 2);
  // Lift drive on the column's front face, with its air line down to the foot plate.
  roundedBox(root, [0.07, 0.12, 0.03], [0, 0.42, cd / 2 + 0.015], materials.machineBlue, `${def.name} lift drive`, 0.006, 1);
  cylinder(root, 0.006, 0.012, [0.02, 0.37, cd / 2 + 0.03], materials.chrome, `${def.name} air fitting`, { segments: 8, axis: 'z' });
  hose(root, [[0.02, 0.37, cd / 2 + 0.036], [0.03, 0.25, cd / 2 + 0.05], [0.045, 0.06, cd / 2 + 0.03], [0.05, fh + 0.004, cd / 2 + 0.02]], 0.004, materials.airLine, `${def.name} air line`, { segments: 12 });
  const ph = shared.platform[1];
  roundedBox(root, shared.platform, [0, shared.platformTop - ph / 2, 0], materials.brushed, `${def.name} platform`, 0.004, 2);
  const { size: post, x: px, z: pz } = shared.post;
  const postLength = def.postTop - shared.platformTop;
  [-1, 1].forEach((sx) => [-1, 1].forEach((sz) => {
    box(root, [post, postLength, post], [sx * px, shared.platformTop + postLength / 2, sz * pz], materials.safetyYellow, `${def.name} corner post`);
  }));
  if (liftPlate) {
    const bottom = def.topY - (def.count - 0.5) * def.pitch;
    cylinder(root, 0.012, bottom - 0.01 - shared.platformTop, [0, (bottom - 0.01 + shared.platformTop) / 2, 0], materials.chrome, `${def.name} lift rod`, { segments: 12 });
    roundedBox(root, [0.16, 0.01, 0.09], [0, bottom - 0.005, 0], materials.brushed, `${def.name} lift plate`, 0.002, 1);
  }
  const stack = group(root, `${def.name} stack`);
  const copies = [];
  for (let i = 0; i < def.count; i += 1) {
    const copy = makeCopy();
    copy.name = `${def.copy} ${i + 1}`;
    copy.position.set(0, def.topY - (def.count - 1 - i) * def.pitch, 0);
    stack.add(copy);
    copies.push(copy);
  }
  return { root, stack, copies, top: copies[copies.length - 1] };
}

/** The box-check camera: a post at the belt's front edge with a camera looking at the box. */
function createCheckCamera(materials) {
  const [x, , z] = BOXING.checkCamera.position;
  const root = group(null, 'BoxCheckCamera', [x, 0, z]);
  roundedBox(root, [0.16, 0.015, 0.16], [0, 0.0075, 0], materials.frameDark, 'Camera post foot', 0.004, 1);
  cylinder(root, 0.022, 1.2, [0, 0.615, 0], materials.aluminium, 'Camera post', { segments: 16 });
  roundedBox(root, [0.06, 0.04, 0.06], [0, 1.235, 0], materials.machineGrey, 'Camera post clamp', 0.006, 1);
  // The head looks at the box at the work position.
  const head = group(root, 'Camera head', [0, 1.24, 0]);
  const [dx, dy, dz] = [BOXING.work[0] - x, BOXING.work[1] + 0.04 - 1.24, BOXING.work[2] - z];
  head.rotation.set(Math.atan2(-dy, Math.hypot(dx, dz)), Math.atan2(dx, dz), 0, 'YXZ');
  roundedBox(head, [0.06, 0.06, 0.11], [0, 0, 0.02], materials.darkPanel, 'Camera body', 0.008, 2);
  cylinder(head, 0.02, 0.03, [0, 0, 0.09], materials.plasticBlack, 'Camera lens barrel', { segments: 16, axis: 'z' });
  cylinder(head, 0.015, 0.004, [0, 0, 0.106], materials.lens, 'Camera lens', { segments: 16, axis: 'z' });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.028, 0.005, 6, 20), materials.checkLamp);
  ring.name = 'Camera light ring';
  ring.position.set(0, 0, 0.1);
  head.add(ring);
  // Its cable runs down the post to a junction box on the foot.
  roundedBox(root, [0.06, 0.05, 0.04], [0, 0.04, 0.04], materials.plasticBlack, 'Camera junction box', 0.004, 1);
  hose(root, [[0, 1.215, -0.03], [0.0, 1.1, -0.03], [0.0, 0.5, -0.028], [0, 0.07, 0.03]], 0.005, materials.hose, 'Camera cable', { segments: 14 });
  return { root, lamp: materials.checkLamp };
}

/** Robot controller cabinet at the rear right, cabled along the floor to the robot base. */
function createCabinet(materials, root) {
  const [x, , z] = BOXING.cabinet.position;
  const [w, h, d] = BOXING.cabinet.size;
  const cabinet = group(root, 'RobotController', [x, 0, z]);
  roundedBox(cabinet, [w, 0.08, d - 0.02], [0, 0.04, 0], materials.frameDark, 'Controller plinth', 0.006, 1);
  roundedBox(cabinet, [w, h, d], [0, 0.08 + h / 2, 0], materials.cabinet, 'Controller cabinet', 0.012, 2);
  roundedBox(cabinet, [w - 0.06, 0.12, 0.01], [0, 0.08 + h - 0.12, d / 2 + 0.004], materials.cabinetLabel, 'Controller label', 0.002, 1);
  box(cabinet, [0.015, 0.12, 0.02], [w / 2 - 0.05, 0.08 + h / 2, d / 2 + 0.01], materials.plasticBlack, 'Controller door handle');
  for (let i = 0; i < 4; i += 1) box(cabinet, [w - 0.16, 0.008, 0.006], [0, 0.2 + i * 0.03, d / 2 + 0.003], materials.plasticBlack, `Controller vent ${i + 1}`);
  cylinder(cabinet, 0.012, 0.01, [-w / 2 + 0.06, 0.08 + h - 0.24, d / 2 + 0.005], materials.buttonGreen, 'Controller power lamp', { segments: 10, axis: 'z' });
  // Cable from the cabinet's side down to the floor and over to the robot's base.
  const [rx, , rz] = BOXING.robot.position;
  hose(root, [[x - w / 2, 0.2, z], [x - w / 2 - 0.08, 0.05, z + 0.02], [x - w / 2 - 0.3, 0.02, z + 0.1], [rx + 0.5, 0.02, rz - 0.15], [rx + 0.17, 0.03, rz]], 0.012, materials.hose, 'Robot power cable', { segments: 20 });
  return cabinet;
}

function describe(status) {
  return {
    rows: [
      ['Unit', status.unit],
      ['Robot', status.robot],
      ['Gripper', status.gripper],
      ['Cover', status.snap],
      ['Cars boxed', status.completed],
    ],
    bar: { fraction: status.fitted / status.fitTotal, label: `Box ${status.fitted}/${status.fitTotal} parts   ·   Speed ${status.speed}×` },
  };
}

/**
 * ST4 Boxing (station root)
 * ├── StationBase (slab, walkway line, rear fence) · StationSign · ControlPanel · StackLight
 * ├── BoxingBelt (straight flat belt, z = 0, top at 0.9 m)
 * ├── BaseMagazine (foot, column, lift rod and plate, 4 corner posts, stack of 6 bases)
 * ├── CoverMagazine (foot, column, 4 corner posts, stack of 5 clear covers)
 * ├── BoxingRobot (SCARA: J1 › J2 › J3 › J4 › Tool › BoxGripper)
 * ├── BoxCheckCamera (post, camera head with light ring)
 * └── RobotController (cabinet, cable to the robot)
 * Products (MiuCar) join the root through the ports; loose parts are children of the root
 * while carried and are attached to the MiuCar group when placed.
 */
export function buildBoxing(definition = BOXING) {
  const materials = createBoxingMaterials();
  const root = group(null, `${definition.code} ${definition.title}`);
  const base = createStationBase({ materials, bounds: definition.bounds, walkwayZ: definition.walkwayZ });
  base.root.name = 'StationBase';
  root.add(base.root);

  const { start, end, height, width } = definition.belt;
  const conveyor = createLineConveyor({ materials, path: new LinePath([{ kind: 'line', from: [start, 0], to: [end, 0] }]), beltHeight: height, width, name: 'BoxingBelt' });
  root.add(conveyor.root);

  const baseMagazine = createMagazine(materials, definition.magazines.base, definition.magazines, createBlackBase, true);
  root.add(baseMagazine.root);
  const frosted = () => {
    const cover = createClearCover();
    // Keep the open (hidden) bottom face; the other faces get the stack's frost.
    cover.material = cover.material.map((material, face) => (face === 3 ? material : materials.coverStack));
    return cover;
  };
  const coverMagazine = createMagazine(materials, definition.magazines.cover, definition.magazines, frosted, false);
  root.add(coverMagazine.root);

  const robot = createScaraRobot({ materials, position: definition.robot.position, links: definition.robot.links, armHeight: definition.robot.armHeight, maxGap: definition.robot.maxGap, name: 'BoxingRobot' });
  robot.gripper.root.name = 'BoxGripper';
  root.add(robot.root);

  const checkCamera = createCheckCamera(materials);
  root.add(checkCamera.root);
  createCabinet(materials, root);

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
  stackLight.root.position.set(...definition.stackLight);
  root.add(stackLight.root);

  return { root, materials, conveyor, robot, baseMagazine, coverMagazine, checkCamera, controlPanel, stackLight };
}
