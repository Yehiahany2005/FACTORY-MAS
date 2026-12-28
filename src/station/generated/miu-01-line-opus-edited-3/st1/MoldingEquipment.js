// src/station/generated/miu-01-line-opus-edited-3/st1/MoldingEquipment.js
import * as THREE from 'three';
import { box, cylinder, cylinderBetween, group, hose, lathe, roundedBox } from '../../../kit/Geometry.js';
import { createKitMaterials, createLampMaterial, setLamp, textLabel } from '../../../kit/Materials.js';
import { createStationBase } from '../../../kit/StationBase.js';
import { createStackLight, createStationSign } from '../../../kit/Equipment.js';
import { createControlPanel } from '../../../kit/ControlPanel.js';
import { createScaraRobot } from '../../../kit/Robots.js';
import { createLineConveyor } from '../../../kit/LineConveyor.js';
import { LinePath } from '../../../kit/LineLayout.js';
import { MOLDING, STATE_COLORS } from './MoldingDefinition.js';

/** Kit materials plus this station's own finishes. */
function createMoldingMaterials() {
  const standard = (parameters) => new THREE.MeshStandardMaterial(parameters);
  return {
    ...createKitMaterials(),
    mouldSteel: standard({ color: 0x3c4146, metalness: 0.75, roughness: 0.35 }),
    heater: standard({ color: 0xa8461c, metalness: 0.4, roughness: 0.5 }),
    granulate: standard({ color: 0xc4c6c8, metalness: 0, roughness: 0.95 }),
    nozzleGlow: createLampMaterial(0xff7a1a),
    cabinetLamp: createLampMaterial(0xe0302a),
  };
}

const span = ([a, b]) => b - a;
const mid = ([a, b]) => (a + b) / 2;

/**
 * The injection-molding machine, written for this station from the spec's piece list. Returns
 * the group (named 'MoldingMachine') and the moving unit (platen, mould half, clamp cylinder,
 * rod), which slides +0.3 m along X from closed to open.
 */
function createMoldingMachine(materials, m) {
  const root = group(null, 'MoldingMachine');
  const z = m.axisZ;

  // Bed with its dark base strip, cabinet front and guard rail.
  const bed = group(root, 'MachineBed');
  const bedZ = mid(m.bed.z);
  roundedBox(bed, [span(m.bed.x), m.bed.height - m.bed.strip, span(m.bed.z)], [mid(m.bed.x), m.bed.strip + (m.bed.height - m.bed.strip) / 2, bedZ], materials.machineBlue, 'Bed body', 0.03, 2);
  roundedBox(bed, [span(m.bed.x) - 0.02, m.bed.strip, span(m.bed.z) - 0.02], [mid(m.bed.x), m.bed.strip / 2, bedZ], materials.frameDark, 'Bed base strip', 0.01, 1);
  const front = m.bed.z[1];
  const cabinet = group(bed, 'Cabinet front');
  roundedBox(cabinet, [span(m.cabinet.x), span(m.cabinet.height), m.cabinet.depth], [mid(m.cabinet.x), mid(m.cabinet.height), front + m.cabinet.depth / 2], materials.darkPanel, 'Cabinet door', 0.008, 2);
  cylinder(cabinet, 0.018, 0.02, [m.cabinet.x[0] + 0.1, m.cabinet.height[1] - 0.1, front + m.cabinet.depth + 0.01], materials.buttonGreen, 'Cabinet start button', { axis: 'z', segments: 14 });
  cylinder(cabinet, 0.018, 0.02, [m.cabinet.x[0] + 0.18, m.cabinet.height[1] - 0.1, front + m.cabinet.depth + 0.01], materials.cabinetLamp, 'Cabinet fault lamp', { axis: 'z', segments: 14 });
  box(cabinet, [0.03, 0.12, 0.02], [m.cabinet.x[1] - 0.06, mid(m.cabinet.height), front + m.cabinet.depth + 0.01], materials.brushed, 'Cabinet handle');
  const plate = new THREE.MeshStandardMaterial({ map: textLabel({ width: 512, height: 160, background: '#e8eaec', lines: [{ text: 'MIU IM-80', size: 64, y: 0.42 }, { text: '80 t · injection molding', size: 34, y: 0.78, bold: false }] }) });
  materials.namePlate = plate;
  box(bed, [0.36, 0.11, 0.006], [-0.2, 0.5, front + 0.003], plate, 'Machine name plate');
  box(bed, [span(m.guardRail.x), m.guardRail.height, 0.03], [mid(m.guardRail.x), m.bed.height + m.guardRail.height / 2, front - 0.02], materials.safetyYellow, 'Bed guard rail');
  [-1, 1].forEach((side) => {
    box(bed, [0.06, 0.02, 0.06], [mid(m.bed.x) + side * (span(m.bed.x) / 2 - 0.1), 0.01, front - 0.06], materials.rubber, side < 0 ? 'Machine foot left' : 'Machine foot right');
  });

  // Injection unit: drive housing, barrel with heater bands, nozzle, hopper.
  const injection = group(root, 'InjectionUnit');
  roundedBox(injection, m.drive.size, m.drive.center, materials.machineBlue, 'Drive housing', 0.025, 2);
  cylinder(injection, 0.08, 0.12, [m.drive.center[0] - 0.06, m.drive.center[1] + 0.31, z], materials.motor, 'Screw drive motor', { segments: 20 });
  const [x0, x1] = m.barrel.x;
  cylinder(injection, m.barrel.radius, x1 - x0, [(x0 + x1) / 2, m.barrel.y, z], materials.stainless, 'Barrel', { axis: 'x', segments: 24 });
  m.barrel.bands.forEach((x, index) => {
    cylinder(injection, m.barrel.bandRadius, m.barrel.bandLength, [x, m.barrel.y, z], materials.heater, `Heater band ${index + 1}`, { axis: 'x', segments: 24 });
  });
  // Heater cables: from each band down into the bed.
  m.barrel.bands.forEach((x, index) => {
    hose(injection, [[x, m.barrel.y - 0.1, z + 0.03], [x + 0.03, m.barrel.y - 0.22, z + 0.12], [x + 0.05, m.bed.height, z + 0.18]], 0.008, materials.hose, `Heater cable ${index + 1}`, { segments: 10, radialSegments: 5 });
  });
  const [n0, n1] = m.nozzle.x;
  const nozzle = cylinder(injection, m.nozzle.tip, n1 - n0, [(n0 + n1) / 2, m.barrel.y, z], materials.nozzleGlow, 'Nozzle', { axis: 'x', radiusBottom: m.nozzle.radius, segments: 20 });
  // Barrel support under the barrel, on the bed.
  roundedBox(injection, [0.12, m.barrel.y - m.barrel.radius - m.bed.height, 0.16], [-1.75, (m.bed.height + m.barrel.y - m.barrel.radius) / 2, z], materials.frameDark, 'Barrel support', 0.01, 1);
  roundedBox(injection, [0.12, m.barrel.y - m.barrel.radius - m.bed.height, 0.16], [-1.25, (m.bed.height + m.barrel.y - m.barrel.radius) / 2, z], materials.frameDark, 'Barrel support front', 0.01, 1);

  const hopper = group(injection, 'Hopper', [m.hopper.x, 0, z]);
  const throat = m.hopper.throat;
  cylinder(hopper, throat.radius, span(throat.y), [0, mid(throat.y), 0], materials.stainless, 'Hopper throat', { segments: 20 });
  const f = m.hopper.funnel;
  const wall = 0.01;
  lathe(hopper, [[f.bottom, f.y[0]], [f.top, f.y[1]], [f.top - wall, f.y[1]], [f.bottom - wall, f.y[0] + 0.004], [f.bottom, f.y[0]]], [0, 0, 0], materials.machineBlue, 'Hopper funnel', { segments: 28 });
  lathe(hopper, [[f.top - 0.012, f.y[1] - 0.012], [f.top + 0.012, f.y[1] - 0.012], [f.top + 0.012, f.y[1] + 0.004], [f.top - 0.012, f.y[1] + 0.004], [f.top - 0.012, f.y[1] - 0.012]], [0, 0, 0], materials.brushed, 'Hopper rim', { segments: 28 });
  const g = m.hopper.granulate;
  // Kept inside the funnel's inner wall (0.21 m there); the spec's 0.23 would poke through it.
  const heap = Math.min(g.radius, 0.205);
  lathe(hopper, [[0, g.y + 0.03], [heap * 0.5, g.y + 0.02], [heap, g.y - 0.004], [0, g.y - 0.004]], [0, 0, 0], materials.granulate, 'Hopper granulate', { segments: 28 });

  // Clamp unit: fixed platen, tie bars, mould halves, moving platen with the clamp cylinder.
  const clamp = group(root, 'ClampUnit');
  roundedBox(clamp, m.fixedPlaten.size, m.fixedPlaten.center, materials.frameDark, 'Fixed platen', 0.01, 2);
  roundedBox(clamp, m.mould.size, [m.mould.fixedX, m.mould.y, z], materials.mouldSteel, 'Fixed mould half', 0.006, 2);
  m.tieBars.y.forEach((y) => m.tieBars.z.forEach((tz) => {
    cylinder(clamp, m.tieBars.radius, span(m.tieBars.x), [mid(m.tieBars.x), y, tz], materials.chrome, `Tie bar ${y > 1 ? 'upper' : 'lower'} ${tz < z ? 'rear' : 'front'}`, { axis: 'x', segments: 16 });
    cylinder(clamp, m.tieBars.radius + 0.012, 0.04, [m.tieBars.x[1] - 0.02, y, tz], materials.frameDark, `Tie bar nut ${y > 1 ? 'upper' : 'lower'} ${tz < z ? 'rear' : 'front'}`, { axis: 'x', segments: 8 });
  }));

  const moving = group(clamp, 'MouldMovingUnit');
  roundedBox(moving, m.movingPlaten.size, [m.movingPlaten.closedX, m.mould.y, z], materials.frameDark, 'Moving platen', 0.01, 2);
  roundedBox(moving, m.mould.size, [m.mould.movingClosedX, m.mould.y, z], materials.mouldSteel, 'Moving mould half', 0.006, 2);
  const [c0, c1] = m.clamp.closedX;
  cylinder(moving, m.clamp.radius, c1 - c0, [(c0 + c1) / 2, m.mould.y, z], materials.machineBlue, 'Clamp cylinder', { axis: 'x', segments: 24 });
  cylinder(moving, m.clamp.radius + 0.012, 0.03, [c1 - 0.015, m.mould.y, z], materials.frameDark, 'Clamp cylinder end cap', { axis: 'x', segments: 24 });
  cylinder(moving, m.clamp.rodRadius, 0.08, [c1 + 0.04, m.mould.y, z], materials.chrome, 'Clamp rod', { axis: 'x', segments: 16 });
  // Platen slide pads on the lower tie bars.
  m.tieBars.z.forEach((tz) => box(moving, [0.12, 0.05, 0.07], [m.movingPlaten.closedX, m.tieBars.y[0] - 0.045, tz], materials.brushed, `Platen slide pad ${tz < z ? 'rear' : 'front'}`));

  // Ejector chute and the take-out tray at the front.
  const ejector = group(root, 'Ejector');
  const from = new THREE.Vector3(...m.chute.from);
  const to = new THREE.Vector3(...m.chute.to);
  const length = from.distanceTo(to);
  const chute = box(ejector, [m.chute.width, m.chute.thickness, length], [from.x, (from.y + to.y) / 2 - m.chute.thickness / 2, (from.z + to.z) / 2], materials.stainless, 'Ejector chute');
  chute.rotation.x = Math.atan2(from.y - to.y, to.z - from.z);
  const t = m.tray;
  roundedBox(ejector, t.size, t.center, materials.stainless, 'Ejector tray', 0.004, 1);
  t.railX.forEach((x, index) => box(ejector, [t.rail[0], t.rail[1], t.size[2]], [x + (index === 0 ? t.rail[0] / 2 : -t.rail[0] / 2), t.center[1] + t.size[1] / 2 + t.rail[1] / 2, t.center[2]], materials.stainless, `Tray side rail ${index + 1}`));
  roundedBox(ejector, t.post.size, t.post.at, materials.frame, 'Tray post', 0.006, 1);
  box(ejector, t.foot, [t.post.at[0], t.foot[1] / 2, t.post.at[2]], materials.frameDark, 'Tray foot plate');

  return { root, moving, nozzle };
}

function describe(status) {
  return {
    rows: [
      ['Unit', status.unit],
      ['Mould', status.mould],
      ['SCARA', status.robot],
      ['Gripper', status.gripper],
      ['Bodies made', status.completed],
    ],
    bar: { fraction: status.bodyOnBelt, label: `Body on belt ${status.bodyOnBelt}/1   ·   Speed ${status.speed}×` },
  };
}

/**
 * ST1 Molding
 * ├── StationBase (slab, markings, rear fence) · StationSign · ControlPanel · StackLight
 * ├── MoldingMachine
 * │   ├── MachineBed (bed, base strip, cabinet front, guard rail)
 * │   ├── InjectionUnit (drive housing, barrel, heater bands, nozzle, Hopper)
 * │   ├── ClampUnit (fixed platen, fixed half, tie bars, MouldMovingUnit › platen, half, cylinder, rod)
 * │   └── Ejector (chute, tray with rails, post)
 * ├── TakeOutRobot (SCARA › … › BodyGripper)
 * └── OutfeedBelt (flat belt along z = 0 from x 0.2 to 2.35)
 */
export function buildMolding(definition = MOLDING) {
  const materials = createMoldingMaterials();
  const root = group(null, `${definition.code} ${definition.title}`);
  const base = createStationBase({ materials, bounds: definition.bounds, walkwayZ: definition.walkwayZ });
  base.root.name = 'StationBase';
  root.add(base.root);

  const machine = createMoldingMachine(materials, definition.machine);
  root.add(machine.root);
  setLamp(materials.nozzleGlow, false);
  setLamp(materials.cabinetLamp, false);

  const scara = createScaraRobot({ materials, name: 'TakeOutRobot', ...definition.scara });
  scara.gripper.root.name = 'BodyGripper';
  root.add(scara.root);

  const b = definition.belt;
  const conveyor = createLineConveyor({ materials, path: new LinePath([{ kind: 'line', from: [b.from, 0], to: [b.to, 0] }]), beltHeight: b.height, width: b.width, name: 'OutfeedBelt' });
  root.add(conveyor.root);
  // The belt's drive motor, on the near side under the belt's end.
  const drive = group(conveyor.root, 'Belt drive', [2.1, 0, 0]);
  cylinder(drive, 0.04, 0.12, [0, b.height - 0.07, b.width / 2 + 0.11], materials.motor, 'Belt drive motor', { axis: 'z', segments: 16 });
  roundedBox(drive, [0.09, 0.09, 0.05], [0, b.height - 0.07, b.width / 2 + 0.035], materials.motor, 'Belt gearbox', 0.006, 1);
  hose(drive, [[0, b.height - 0.07, b.width / 2 + 0.17], [0, b.height - 0.3, b.width / 2 + 0.2], [0.05, 0.3, b.width / 2 + 0.06], [0.08, 0.02, b.width / 2 + 0.04]], 0.007, materials.hose, 'Belt motor cable', { segments: 12, radialSegments: 5 });
  cylinderBetween(drive, [0.08, 0.005, b.width / 2 + 0.04], [0.08, 0.02, b.width / 2 + 0.04], 0.012, materials.plasticBlack, 'Cable floor gland', 8);

  const sign = createStationSign(materials, { code: definition.code, title: definition.title, color: definition.color });
  sign.root.name = 'StationSign';
  sign.root.position.set(...definition.sign);
  root.add(sign.root);

  const controlPanel = createControlPanel({ materials, title: `${definition.code} · ${definition.title.toUpperCase()}`, describe, stateColors: STATE_COLORS });
  controlPanel.root.name = 'ControlPanel';
  const [px, py, pz, yaw] = definition.panel;
  controlPanel.root.position.set(px, py, pz);
  controlPanel.root.rotation.y = yaw;
  root.add(controlPanel.root);

  const stackLight = createStackLight(materials);
  stackLight.root.name = 'StackLight';
  stackLight.root.position.set(...definition.stackLight);
  root.add(stackLight.root);

  return { root, materials, machine, moving: machine.moving, scara, conveyor, controlPanel, stackLight };
}
