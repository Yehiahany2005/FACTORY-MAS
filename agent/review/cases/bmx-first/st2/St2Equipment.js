// src/station/generated/bmx-bike-line-sonnet/st2/St2Equipment.js
import * as THREE from 'three';
import { box, cylinder, cylinderBetween, group, hose, roundedBox } from '../../../kit/Geometry.js';
import { createKitMaterials } from '../../../kit/Materials.js';
import { createStationBase } from '../../../kit/StationBase.js';
import { createStackLight, createStationSign } from '../../../kit/Equipment.js';
import { createControlPanel } from '../../../kit/ControlPanel.js';
import { createSixAxisArm } from '../../../kit/Robots.js';
import { createLineConveyor } from '../../../kit/LineConveyor.js';
import { LinePath } from '../../../kit/LineLayout.js';
import { ST2 } from './St2Definition.js';

function createMaterials() {
  const standard = (parameters) => new THREE.MeshStandardMaterial(parameters);
  return {
    ...createKitMaterials(),
    table: standard({ color: 0x3a3e44, metalness: 0.5, roughness: 0.5 }),
    clampGrey: standard({ color: 0x8a9096, metalness: 0.6, roughness: 0.4 }),
    rail: standard({ color: 0x8c9298, metalness: 0.7, roughness: 0.4 }),
    nozzle: standard({ color: 0xb8733a, metalness: 0.8, roughness: 0.35 }),
    torch: standard({ color: 0x777c82, metalness: 0.6, roughness: 0.4 }),
    glow: standard({ color: 0x5aaeff, emissive: 0x2f8cff, emissiveIntensity: 4, transparent: true, opacity: 1 }),
    spark: standard({ color: 0xff9a20, emissive: 0xff6a00, emissiveIntensity: 3 }),
  };
}

/** Weld jig, origin on the floor under the table's middle; the frame is welded 0.15 m left of its middle. */
function createJig(materials, id) {
  const root = group(null, `WeldJig${id}`);
  roundedBox(root, [0.8, 0.12, 0.4], [0, 0.24, 0], materials.table, `Jig table ${id}`, 0.008, 1);
  [[-0.36, -0.16], [0.36, -0.16], [-0.36, 0.16], [0.36, 0.16]].forEach(([x, z], i) => box(root, [0.05, 0.18, 0.05], [x, 0.09, z], materials.frameDark, `Jig foot ${i + 1}`));
  // Clamp towers at world x 0.36, 0.49, 0.73, 0.97 of the middle cell: -0.34, -0.21, 0.03, 0.27 here.
  const heads = [];
  [[-0.34, 0.5], [-0.21, 0.65], [0.03, 0.65], [0.27, 0.7]].forEach(([x, top], i) => {
    const tower = group(root, `Clamp tower ${i + 1}`, [x, 0, 0.08]);
    box(tower, [0.04, top - 0.3, 0.04], [0, 0.3 + (top - 0.3) / 2, 0], materials.safetyYellow, 'Tower post');
    const head = group(tower, `Clamp head ${i + 1}`, [0, top, 0]);
    roundedBox(head, [0.05, 0.03, 0.05], [0, 0.015, 0], materials.clampGrey, 'Clamp body', 0.004, 1);
    cylinder(head, 0.008, 0.05, [0, -0.025, -0.03], materials.chrome, 'Clamp piston', { segments: 8, axis: 'z' });
    heads.push(head);
  });
  // Outrigger bracket on the table's right end carrying the head-tube cradle.
  box(root, [0.03, 0.4, 0.1], [0.415, 0.5, 0], materials.frameDark, 'Outrigger plate');
  box(root, [0.15, 0.03, 0.08], [0.475, 0.685, 0], materials.frameDark, 'Outrigger bracket');
  roundedBox(root, [0.05, 0.04, 0.08], [0.27, 0.69, -0.0], materials.clampGrey, 'Head tube cradle', 0.004, 1);
  return { root, heads };
}

/** Welding torch on the wrist beside the gripper, nozzle tip at tool-local (-offset, 0, 0). */
function createTorch(materials, id, offset) {
  const root = group(null, `WeldTorch${id}`);
  root.position.y = -0.05; // nozzle tip hangs below the fingertips so the gripper plate never hides the arc
  const tip = group(root, `Torch tip ${id}`, [-offset, 0, 0]);
  cylinder(tip, 0.01, 0.03, [0, 0.015, 0], materials.nozzle, 'Torch nozzle', { segments: 12 });
  cylinderBetween(root, [-offset, 0.03, 0], [-offset + 0.05, 0.27, 0], 0.008, materials.plasticBlack, 'Torch gooseneck', 10);
  cylinder(root, 0.02, 0.08, [-offset + 0.06, 0.31, 0], materials.torch, 'Torch body', { segments: 14 });
  box(root, [0.05, 0.05, 0.05], [-0.05, 0.4, 0.0], materials.torch, 'Wire feeder');
  hose(root, [[-offset + 0.06, 0.35, 0], [-0.09, 0.4, 0.02], [-0.07, 0.43, 0.0]], 0.006, materials.hose, 'Wire hose', { segments: 10, radialSegments: 5 });
  const glow = new THREE.Mesh(new THREE.SphereGeometry(0.04, 12, 8), materials.glow);
  glow.name = `Arc glow ${id}`;
  glow.position.set(-offset, 0.0, 0);
  glow.visible = false;
  root.add(glow);
  const light = new THREE.PointLight(0xa8d4ff, 6, 2.5);
  light.name = `Arc light ${id}`;
  light.position.set(-offset, 0.03, 0);
  light.visible = false;
  root.add(light);
  const sparks = new THREE.InstancedMesh(new THREE.SphereGeometry(0.005, 5, 4), materials.spark, 20);
  sparks.name = `Sparks ${id}`;
  sparks.visible = false;
  sparks.frustumCulled = false;
  root.add(sparks);
  return { root, glow, light, sparks, tip };
}

/** A hook that hangs from the rail: trolley, chain and J hook. Origin at the hook point (cradle), y variable. */
function createHook(materials, id) {
  const root = group(null, `Hook ${id}`);
  const trolley = roundedBox(root, [0.14, 0.06, 0.08], [0, 0.4, 0], materials.plasticBlack, `Trolley ${id}`, 0.006, 1);
  const chain = cylinder(root, 0.004, 1, [0, 0.2, 0], materials.chrome, `Hoist chain ${id}`, { segments: 6 });
  cylinder(root, 0.009, 0.17, [0, 0.085, 0.05], materials.chrome, `Hook shank ${id}`, { segments: 8 });
  cylinder(root, 0.009, 0.11, [0, -0.0175, 0], materials.chrome, `Hook cradle ${id}`, { segments: 8, axis: 'z' });
  cylinder(root, 0.009, 0.05, [0, 0.0, -0.05], materials.chrome, `Hook lip ${id}`, { segments: 8 });
  const place = (x, y, z) => {
    root.position.set(x, y, z);
    const railBottom = ST2.hook.rail - 0.05;
    trolley.position.y = ST2.hook.rail - 0.03 - y;
    const length = Math.max(0.01, railBottom - (y + 0.17));
    chain.scale.y = length;
    chain.position.y = 0.17 + length / 2;
  };
  root.visible = false;
  return { root, place };
}

function createHookConveyor(materials) {
  const root = group(null, 'HookConveyor');
  root.position.set(0, 1.6, 0);
  const { railEnd, z } = ST2.hook;
  const y = ST2.hook.rail - 1.6;
  roundedBox(root, [railEnd + 2.9, 0.08, 0.08], [(railEnd - 2.9) / 2, y + 0.04, z], materials.rail, 'Rail beam', 0.004, 1);
  roundedBox(root, [railEnd + 2.9, 0.012, 0.16], [(railEnd - 2.9) / 2, y + 0.082, z], materials.rail, 'Rail top flange', 0.003, 1);
  roundedBox(root, [railEnd + 2.9, 0.012, 0.16], [(railEnd - 2.9) / 2, y - 0.002, z], materials.rail, 'Rail bottom flange', 0.003, 1);
  const length = Math.hypot(0.3, 1.2);
  const diagonal = roundedBox(root, [length, 0.08, 0.08], [railEnd + 0.15, y + 0.04, z / 2], materials.rail, 'Rail diagonal', 0.004, 1);
  diagonal.rotation.y = Math.atan2(-1.2, 0.3);
  [-2.9, -0.6, 1.8, 4.1].forEach((x, i) => {
    box(root, [0.1, 1.95, 0.1], [x, 0.975 - 1.6, -1.3], materials.safetyYellow, `Rail column ${i + 1}`);
    box(root, [0.1, 0.05, 0.12], [x, y + 0.04, z - 0.06], materials.safetyYellow, `Column cross arm ${i + 1}`);
  });
  return root;
}

function describe(status) {
  return {
    rows: [
      ['Robot A', `${status.robotA} · ${status.framesA}`],
      ['Robot B', `${status.robotB} · ${status.framesB}`],
      ['Robot C', `${status.robotC} · ${status.framesC}`],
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
 * ├── TrayBelt (+ stop pins) · HookConveyor (+ one Hook per cell)
 * └── per cell: WeldArm › TubeGripper + WeldTorch, WeldJig (table, clamp towers)
 */
export function buildWelding() {
  const materials = createMaterials();
  const root = group(null, `${ST2.code} ${ST2.title}`);
  const base = createStationBase({ materials, bounds: ST2.bounds, walkwayZ: 1.6 });
  base.root.name = 'StationBase';
  root.add(base.root);

  const belt = createLineConveyor({ materials, path: new LinePath([{ kind: 'line', from: [ST2.belt.from, 0], to: [ST2.belt.to, 0] }]), beltHeight: ST2.belt.height, width: ST2.belt.width, name: 'TrayBelt' });
  root.add(belt.root);
  root.add(createHookConveyor(materials));

  const cells = ST2.cells.map((def) => {
    const arm = createSixAxisArm({ materials, position: [def.armX, 0, ST2.arm.z], heading: ST2.arm.heading, maxGap: ST2.arm.maxGap, name: `WeldArm${def.id}` });
    arm.root.name = `WeldArm${def.id}`;
    arm.gripper.root.name = `TubeGripper${def.id}`;
    root.add(arm.root);
    const torch = createTorch(materials, def.id, ST2.torchOffset);
    arm.tool.add(torch.root);
    const jig = createJig(materials, def.id);
    jig.root.position.set(def.armX + 0.7, 0, ST2.jig.z);
    root.add(jig.root);
    const pin = group(root, `Stop pin ${def.id}`, [def.armX + 0.44, 0.86, 0]);
    cylinder(pin, 0.015, 0.1, [0, 0.05, 0], materials.safetyYellow, 'Pin rod', { segments: 10 });
    box(pin, [0.05, 0.03, 0.05], [0, -0.03, 0], materials.frameDark, 'Pin housing');
    const hook = createHook(materials, def.id);
    root.add(hook.root);
    return { ...def, arm, torch, jig, pin, hook };
  });

  const sign = createStationSign(materials, { code: ST2.code, title: ST2.title, color: '#e07b39' });
  sign.root.name = 'StationSign';
  sign.root.position.set(0, 0, -1.8);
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

  return { root, materials, belt, cells, controlPanel, stackLight };
}
