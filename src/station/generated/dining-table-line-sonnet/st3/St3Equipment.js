import * as THREE from 'three';
import { addMesh, box, canvasTexture, cylinder, group, hose, lathe, roundedBox } from '../../../kit/Geometry.js';
import { createKitMaterials, createLampMaterial, setLamp, textLabel } from '../../../kit/Materials.js';
import { createStationBase } from '../../../kit/StationBase.js';
import { createStackLight, createStationSign, createStatusMonitor } from '../../../kit/Equipment.js';
import { createControlPanel } from '../../../kit/ControlPanel.js';
import { createSixAxisArm } from '../../../kit/Robots.js';
import { ST3 } from './St3Definition.js';

const standard = (parameters) => new THREE.MeshStandardMaterial(parameters);

function createMaterials() {
  const base = createKitMaterials();
  const stripes = canvasTexture(128, 128, (c, w, h) => {
    c.fillStyle = '#f2f2f2';
    c.fillRect(0, 0, w, h);
    c.fillStyle = '#d62828';
    for (let x = -h; x < w + h; x += 32) {
      c.beginPath();
      c.moveTo(x, h);
      c.lineTo(x + 16, h);
      c.lineTo(x + 16 + h, 0);
      c.lineTo(x + h, 0);
      c.fill();
    }
  });
  return {
    ...base,
    panel: standard({ color: 0xc4c9ce, metalness: 0.2, roughness: 0.55 }),
    roof: standard({ color: 0xf2f4f5, metalness: 0.1, roughness: 0.5 }),
    grating: standard({ color: 0x9aa3a8, metalness: 0.7, roughness: 0.45 }),
    curtain: standard({ color: 0x6d7378, metalness: 0, roughness: 0.85, transparent: true, opacity: 0.85 }),
    tunnelWall: standard({ color: 0xd3d7da, metalness: 0.15, roughness: 0.55 }),
    hotAir: standard({ color: 0xc9732a, metalness: 0.3, roughness: 0.5 }),
    walnutGun: standard({ color: 0x6a3f1f, metalness: 0.2, roughness: 0.5 }),
    cone: new THREE.MeshBasicMaterial({ color: 0x7a4a24, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide }),
    cart: standard({ color: 0x6f757a, metalness: 0.4, roughness: 0.6 }),
    stripe: standard({ map: stripes }),
    redMark: standard({ map: textLabel({ width: 512, height: 288, background: '#b3201f', color: '#ffffff', lines: [{ text: 'REJECT', size: 120, y: 0.5 }], border: '#ffffff' }), roughness: 0.8 }),
    greenMark: standard({ map: textLabel({ width: 1024, height: 300, background: '#1f8a45', color: '#ffffff', lines: [{ text: 'FINISHED', size: 130, y: 0.5 }], border: '#ffffff' }), roughness: 0.8 }),
    potLabel: standard({ color: 0x7a4a24, roughness: 0.7 }),
  };
}

/** One mesh of many equal pieces: `geometry` copied to each position. */
function repeatGeometry(geometry, positions) {
  const source = geometry.index ? geometry.toNonIndexed() : geometry;
  const pos = source.getAttribute('position');
  const nor = source.getAttribute('normal');
  const out = new Float32Array(pos.count * positions.length * 3);
  const outN = new Float32Array(out.length);
  positions.forEach(([x, y, z], k) => {
    for (let i = 0; i < pos.count; i += 1) {
      const o = (k * pos.count + i) * 3;
      out[o] = pos.getX(i) + x;
      out[o + 1] = pos.getY(i) + y;
      out[o + 2] = pos.getZ(i) + z;
      outN[o] = nor.getX(i);
      outN[o + 1] = nor.getY(i);
      outN[o + 2] = nor.getZ(i);
    }
  });
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(out, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(outN, 3));
  return merged;
}

/** A roller bed: instanced steel tube rollers (axis along Z, pitch 0.1 along X), two frames and legs. */
function rollerBed(parent, materials, name, x0, x1) {
  const bed = group(parent, name);
  const count = Math.round((x1 - x0) / 0.1);
  const geometry = new THREE.CylinderGeometry(0.03, 0.03, 0.94, 10);
  geometry.rotateX(Math.PI / 2);
  addMesh(bed, repeatGeometry(geometry, Array.from({ length: count }, (_, i) => [x0 + 0.05 + i * 0.1, 0.82, 0])), materials.chrome, `${name} rollers`);
  [-1, 1].forEach((side) => {
    box(bed, [x1 - x0, 0.13, 0.06], [(x0 + x1) / 2, 0.765, side * 0.47], materials.aluminium, `${name} side frame`);
    const legs = Math.max(2, Math.round((x1 - x0) / 1.3) + 1);
    for (let i = 0; i < legs; i += 1) {
      const x = x0 + 0.03 + (i * (x1 - x0 - 0.06)) / (legs - 1);
      box(bed, [0.06, 0.7, 0.06], [x, 0.35, side * 0.47], materials.frame, `${name} leg`);
    }
  });
  return bed;
}

/** A strip-curtain doorway in a wall at x, opening 1.0 wide, 1.9 high. */
function curtain(parent, materials, x, name) {
  const g = group(parent, name);
  for (let i = 0; i < 10; i += 1) box(g, [0.015, 1.9, 0.098], [x, 0.95, -0.45 + i * 0.1], materials.curtain, 'Curtain strip');
  box(g, [0.04, 0.04, 1.0], [x, 1.92, 0], materials.frameDark, 'Curtain rail');
  return g;
}

function buildBooth(root, materials) {
  const booth = group(root, 'SprayBooth');
  const t = 0.08;
  box(booth, [4, 0.02, 3], [0, 0.05, 0], materials.grating, 'Booth grating floor');
  box(booth, [4.08, 0.06, 3.08], [0, 2.77, 0], materials.roof, 'Booth roof');
  box(booth, [4, 2.8, t], [0, 1.4, -1.46], materials.panel, 'Booth rear wall');
  // Front wall (+Z) with a 2.4 m window, y 0.9 to 2.3.
  const front = group(booth, 'Booth front wall');
  box(front, [4, 0.9, t], [0, 0.45, 1.46], materials.panel, 'Front wall lower');
  box(front, [4, 0.5, t], [0, 2.55, 1.46], materials.panel, 'Front wall upper');
  [-1, 1].forEach((s) => box(front, [0.8, 1.4, t], [s * 1.6, 1.6, 1.46], materials.panel, 'Front wall pier'));
  box(front, [2.4, 1.4, 0.02], [0, 1.6, 1.46], materials.guard, 'Booth window');
  // End walls with the strip-curtain doorways.
  [-1, 1].forEach((s) => {
    const x = s * 1.96;
    box(booth, [t, 2.8, 1.0], [x, 1.4, 1.0], materials.panel, 'Booth end wall');
    box(booth, [t, 2.8, 1.0], [x, 1.4, -1.0], materials.panel, 'Booth end wall');
    box(booth, [t, 0.9, 1.0], [x, 2.35, 0], materials.panel, 'Booth end wall lintel');
    curtain(booth, materials, x, s < 0 ? 'Entrance curtain' : 'Exit curtain');
  });
  // Roof duct, light bars.
  cylinder(booth, 0.2, 0.4, [1.2, 3.0, -0.8], materials.aluminium, 'Exhaust duct', { segments: 24 });
  cylinder(booth, 0.24, 0.04, [1.2, 3.22, -0.8], materials.frameDark, 'Exhaust duct cap', { segments: 24 });
  [-1, 1].forEach((s) => roundedBox(booth, [3.4, 0.04, 0.1], [0, 2.7, s * 0.9], materials.machineWhite, 'LED light bar', 0.01, 1));
  box(booth, [0.12, 0.12, 0.12], [1.5, 2.86, -1.2], materials.frameDark, 'Hose junction');
  rollerBed(booth, materials, 'Booth conveyor', -2, 2);
  return booth;
}

function buildTunnel(root, materials) {
  const tunnel = group(root, 'DryingTunnel');
  const t = 0.06;
  const x0 = 2.1;
  const x1 = 10.5;
  const len = x1 - x0 + 0.0;
  const cx = (x0 + x1) / 2;
  box(tunnel, [len, 2.0, t], [cx, 1.0, -0.62], materials.tunnelWall, 'Tunnel rear wall');
  box(tunnel, [len, 0.95, t], [cx, 0.475, 0.62], materials.tunnelWall, 'Tunnel front lower');
  box(tunnel, [len, 0.45, t], [cx, 1.775, 0.62], materials.tunnelWall, 'Tunnel front upper');
  const edges = [x0];
  ST3.slots.tunnel.forEach((s) => edges.push(s - 0.5, s + 0.5));
  edges.push(x1);
  for (let i = 0; i < edges.length; i += 2) {
    if (edges[i + 1] - edges[i] > 0.01) box(tunnel, [edges[i + 1] - edges[i], 0.6, t], [(edges[i] + edges[i + 1]) / 2, 1.25, 0.62], materials.tunnelWall, 'Tunnel front pier');
  }
  ST3.slots.tunnel.forEach((s, i) => box(tunnel, [1.0, 0.6, 0.02], [s, 1.25, 0.62], materials.sightGlass, `Sight window ${i + 1}`));
  box(tunnel, [len, 0.1, 1.38], [cx, 1.95, 0], materials.tunnelWall, 'Tunnel roof');
  [x0 - 0.03, x1 - 0.03].forEach((x, k) => {
    [-1, 1].forEach((s) => box(tunnel, [t, 2.0, 0.15], [x, 1.0, s * 0.575], materials.tunnelWall, 'Tunnel end wall'));
    box(tunnel, [t, 0.1, 1.0], [x, 1.95, 0], materials.tunnelWall, 'Tunnel end lintel');
    curtain(tunnel, materials, x, k === 0 ? 'Tunnel entry curtain' : 'Tunnel exit curtain');
  });
  ST3.slots.tunnel.forEach((s, i) => {
    const unit = group(tunnel, `Hot-air unit ${i + 1}`, [s, 0, 0]);
    roundedBox(unit, [1.2, 0.5, 0.9], [0, 2.3, 0], materials.hotAir, 'Hot-air housing', 0.03, 1);
    roundedBox(unit, [0.5, 0.2, 0.6], [0, 2.1, 0], materials.machineGrey, 'Hot-air plenum', 0.02, 1);
    cylinder(unit, 0.18, 0.12, [0, 2.57, 0], materials.frameDark, 'Hot-air fan cowl', { segments: 20 });
    cylinder(unit, 0.15, 0.3, [0, 1.95, 0], materials.aluminium, 'Hot-air duct', { segments: 16 });
    box(unit, [0.4, 0.12, 0.05], [0.3, 2.3, 0.455], materials.frameDark, 'Hot-air label plate');
  });
  rollerBed(tunnel, materials, 'Tunnel conveyor', 2.1, 10.5);
  return tunnel;
}

function buildInspection(root, materials) {
  const station = group(root, 'InspectionStation');
  rollerBed(station, materials, 'Inspection conveyor', 10.5, 12.15);
  [10.6, 12.1].forEach((x) => roundedBox(station, [0.1, 2.3, 0.1], [x, 1.15, -0.75], materials.frame, 'Camera frame post', 0.008, 1));
  roundedBox(station, [1.6, 0.1, 0.1], [11.35, 2.3, -0.75], materials.frame, 'Camera cross beam', 0.008, 1);
  roundedBox(station, [0.1, 0.1, 0.95], [11.35, 2.3, -0.325], materials.frame, 'Camera arm', 0.008, 1);
  const camera = group(station, 'Camera', [11.35, 2.15, 0]);
  box(camera, [0.04, 0.08, 0.04], [0, 0.07, 0], materials.frameDark, 'Camera bracket');
  roundedBox(camera, [0.14, 0.1, 0.1], [0, 0, 0], materials.plasticBlack, 'Camera housing', 0.01, 1);
  cylinder(camera, 0.03, 0.04, [0, -0.07, 0], materials.lens, 'Camera lens', { segments: 20 });
  const ringMaterial = createLampMaterial(0xffffff);
  const ring = addMesh(camera, new THREE.TorusGeometry(0.1, 0.012, 8, 28), ringMaterial, 'Ring light', [0, -0.06, 0]);
  ring.rotation.x = Math.PI / 2;
  const green = createLampMaterial(0x35d06a);
  const red = createLampMaterial(0xe23b3b);
  addMesh(camera, new THREE.SphereGeometry(0.012, 10, 8), green, 'Status lamp green', [-0.03, 0.02, 0.052]);
  addMesh(camera, new THREE.SphereGeometry(0.012, 10, 8), red, 'Status lamp red', [0.03, 0.02, 0.052]);
  return { root: station, ringMaterial, green, red };
}

function buildDiverter(root, materials) {
  const gate = group(root, 'DiverterGate');
  [11.0, 11.7].forEach((x) => roundedBox(gate, [0.08, 1.52, 0.08], [x, 0.76, -1.3], materials.frame, 'Diverter post', 0.006, 1));
  roundedBox(gate, [0.8, 0.08, 0.08], [11.35, 1.48, -1.3], materials.frame, 'Diverter cross rail', 0.006, 1);
  cylinder(gate, 0.04, 1.15, [11.35, 1.6, -1.275], materials.machineBlue, 'Pneumatic cylinder', { axis: 'z', segments: 20 });
  [-1.85, -0.7].forEach((z, i) => cylinder(gate, 0.045, 0.04, [11.35, 1.6, z + (i ? -0.02 : 0.02)], materials.frameDark, 'Cylinder end cap', { axis: 'z', segments: 20 }));
  const pusher = group(gate, 'Pusher', [0, 0, 0]);
  box(pusher, [1.2, 0.16, 0.04], [11.35, 1.6, -0.57], materials.safetyYellow, 'Pusher plate');
  const rod = addMesh(gate, new THREE.CylinderGeometry(0.015, 0.015, 1, 12).rotateX(Math.PI / 2), materials.chrome, 'Pusher rod', [11.35, 1.6, -0.645]);
  box(gate, [0.12, 0.2, 0.1], [11.0, 1.2, -1.36], materials.frameDark, 'Valve block');
  const lamp = createLampMaterial(0x35d06a);
  addMesh(gate, new THREE.SphereGeometry(0.012, 8, 8), lamp, 'Valve lamp', [10.94, 1.24, -1.31]);
  hose(gate, [[11.0, 1.26, -1.36], [11.2, 1.3, -1.7], [11.35, 1.62, -1.84]], 0.005, materials.airLine, 'Air line rear');
  hose(gate, [[11.0, 1.14, -1.36], [11.15, 1.15, -1.2], [11.3, 1.5, -0.74], [11.35, 1.62, -0.71]], 0.005, materials.airLine, 'Air line front');
  hose(gate, [[10.95, 1.1, -1.36], [10.9, 0.6, -1.5], [10.7, 0.12, -1.7]], 0.006, materials.hose, 'Valve cable');
  box(gate, [0.12, 0.08, 0.12], [10.7, 0.04, -1.7], materials.frameDark, 'Cable junction');
  const setPusher = (p) => {
    pusher.position.z = p;
    rod.position.z = (-0.7 + (-0.59 + p)) / 2;
    rod.scale.y = 0.11 + p;
  };
  setPusher(0);
  return { root: gate, setPusher, lamp };
}

function buildRejectLane(root, materials) {
  const lane = group(root, 'RejectLane');
  const geometry = new THREE.CylinderGeometry(0.03, 0.03, 1.5, 10);
  geometry.rotateZ(Math.PI / 2);
  addMesh(lane, repeatGeometry(geometry, Array.from({ length: 9 }, (_, i) => [11.35, 0.82, 0.62 + i * 0.1])), materials.chrome, 'Reject lane rollers');
  [10.5, 12.2].forEach((x) => {
    box(lane, [0.06, 0.13, 0.95], [x, 0.765, 1.025], materials.aluminium, 'Reject lane frame');
    [0.6, 1.45].forEach((z) => box(lane, [0.06, 0.7, 0.06], [x, 0.35, z], materials.frame, 'Reject lane leg'));
  });
  box(lane, [1.7, 0.35, 0.04], [11.35, 1.025, 1.5], materials.stripe, 'Reject end rail');
  [10.5, 12.2].forEach((x) => box(lane, [0.05, 0.35, 0.05], [x, 1.025, 1.5], materials.frame, 'End rail post'));
  const mark = addMesh(lane, new THREE.PlaneGeometry(1.6, 0.9), materials.redMark, 'Reject floor marking', [11.35, 0.003, 1.025], { castShadow: false });
  mark.rotation.x = -Math.PI / 2;
  return lane;
}

function buildAccumulation(root, materials) {
  const acc = group(root, 'AccumulationConveyor');
  rollerBed(acc, materials, 'Accumulation bed', 12.15, 15.7);
  box(acc, [0.1, 0.2, 0.9], [15.6, 0.95, 0], materials.safetyYellow, 'End stop');
  [-0.25, 0.25].forEach((z) => roundedBox(acc, [0.06, 0.1, 0.16], [15.52, 0.95, z], materials.rubber, 'End stop buffer', 0.01, 1));
  const mark = addMesh(acc, new THREE.PlaneGeometry(3.4, 1.0), materials.greenMark, 'Finished floor marking', [13.925, 0.003, 0], { castShadow: false });
  mark.rotation.x = -Math.PI / 2;
  return acc;
}

function buildPot(root, materials) {
  const pot = group(root, 'PaintPot', [2.8, 0, -1.5]);
  roundedBox(pot, [0.7, 0.03, 0.7], [0, 0.265, 0], materials.cart, 'Pot base plate', 0.006, 1);
  [-1, 1].forEach((sx) => [-1, 1].forEach((sz) => {
    cylinder(pot, 0.04, 0.04, [sx * 0.3, 0.04, sz * 0.3], materials.rubber, 'Cart wheel', { axis: 'x', segments: 12 });
    box(pot, [0.05, 0.2, 0.05], [sx * 0.3, 0.16, sz * 0.3], materials.frameDark, 'Cart caster');
  }));
  [-1, 1].forEach((s) => box(pot, [0.04, 0.2, 0.6], [s * 0.3, 0.16, 0], materials.cart, 'Cart rail'));
  cylinder(pot, 0.2, 0.7, [0, 0.63, 0], materials.stainless, 'Pot cylinder', { segments: 28 });
  lathe(pot, [[0, 0], [0.2, 0], [0.19, 0.05], [0.12, 0.1], [0, 0.12]], [0, 0.98, 0], materials.stainless, 'Pot dome lid', { segments: 24 });
  cylinder(pot, 0.045, 0.06, [0.2, 0.77, 0], materials.chrome, 'Pressure gauge', { axis: 'x', segments: 16 });
  roundedBox(pot, [0.01, 0.2, 0.28], [0.2, 0.55, 0], materials.potLabel, 'Pot label', 0.002, 1);
  [-0.06, 0.06].forEach((x, i) => cylinder(pot, 0.02, 0.06, [x, 1.08, 0], materials.brushed, `Lid fitting ${i + 1}`, { segments: 12 }));
  return pot;
}

function buildGun(materials, name, side) {
  const g = group(null, name);
  const tilt = group(g, `${name} tilt`);
  tilt.rotation.x = side * ST3.spray.tilt;
  roundedBox(tilt, [0.05, 0.2, 0.06], [0, 0.1, 0], materials.walnutGun, `${name} body`, 0.008, 1);
  cylinder(tilt, 0.012, 0.05, [0, -0.02, 0], materials.chrome, `${name} nozzle`, { segments: 10 });
  cylinder(tilt, 0.012, 0.04, [0, 0.22, 0], materials.brushed, `${name} hose fitting`, { segments: 10 });
  box(tilt, [0.03, 0.08, 0.03], [0, 0.1, -side * 0.045], materials.frameDark, `${name} handle`);
  const geometry = new THREE.ConeGeometry(ST3.spray.coneWidth / 2, ST3.spray.coneLength, 20, 1, true);
  geometry.translate(0, -ST3.spray.coneLength / 2, 0);
  const cone = addMesh(tilt, geometry, materials.cone, `${name} spray cone`, [0, -0.04, 0], { castShadow: false });
  cone.visible = false;
  // A short tube from the wrist adapter to the gun.
  cylinder(g, 0.03, 0.16, [0, 0.2, 0], materials.frameDark, `${name} adapter`, { segments: 12 });
  return { root: g, cone };
}

function buildArm(root, materials, id, z, heading, gunId, side) {
  const plinth = group(root, `${id} plinth`, [0, 0, z]);
  roundedBox(plinth, [0.5, 0.9, 0.5], [0, 0.45, 0], materials.frameDark, 'Plinth body', 0.01, 1);
  [-1, 1].forEach((sx) => [-1, 1].forEach((sz) => box(plinth, [0.1, 0.03, 0.1], [sx * 0.2, 0.015, sz * 0.2], materials.rubber, 'Plinth foot')));
  roundedBox(plinth, [0.6, 0.03, 0.6], [0, 0.9, 0], materials.frame, 'Plinth top plate', 0.006, 1);
  const arm = createSixAxisArm({ materials, position: [0, 0.915, z], heading, maxGap: 0.2, name: id });
  root.add(arm.root);
  arm.gripper.root.visible = false;
  const gun = buildGun(materials, gunId, side);
  root.add(gun.root);
  return { arm, gun };
}

function describe(status) {
  return {
    rows: [
      ['Unit', status.unit],
      ['Spray guns', status.sprayGuns],
      ['Camera', status.camera],
      ['Tunnel', `${status.inTunnel} / ${status.tunnelCapacity}`],
      ['Passed / rejected', `${status.passed} / ${status.rejected}`],
      ['Tables painted', status.painted],
    ],
    bar: { fraction: status.gunsDone / status.gunTotal, label: `Spray ${status.gunsDone}/${status.gunTotal} guns   ·   Speed ${status.speed}×` },
  };
}

function drawMonitor(c, w, h, s) {
  c.fillStyle = '#10161c';
  c.fillRect(0, 0, w, h);
  c.fillStyle = '#7a4a24';
  c.fillRect(0, 0, w, 70);
  c.fillStyle = '#fff';
  c.font = 'bold 40px sans-serif';
  c.fillText('ST3 · PAINTING & INSPECTION', 24, 50);
  c.font = '34px sans-serif';
  const rows = [['State', s.state], ['Step', String(s.step).slice(0, 34)], ['Painted', s.painted], ['Passed', s.passed], ['Rejected', s.rejected]];
  rows.forEach(([k, v], i) => {
    c.fillStyle = '#9fb1bd';
    c.fillText(k, 24, 130 + i * 62);
    c.fillStyle = '#ffffff';
    c.fillText(String(v), 220, 130 + i * 62);
  });
}

/**
 * ST3
 * ├── StationBase · StationSign · ControlPanel · StackLight · StationMonitor
 * ├── SprayBooth (walls, curtains, duct, Booth conveyor)
 * ├── SprayArmFront / SprayArmRear (+ plinths, guns with cones) · PaintPot (+ hoses)
 * ├── DryingTunnel (walls, windows, five hot-air units, Tunnel conveyor)
 * ├── InspectionStation (conveyor, camera frame, Camera) · DiverterGate · RejectLane
 * └── AccumulationConveyor
 */
export function buildSt3() {
  const materials = createMaterials();
  const root = group(null, `${ST3.code} ${ST3.title}`);
  const base = createStationBase({ materials, bounds: ST3.bounds, walkwayZ: 1.75 });
  base.root.name = 'StationBase';
  root.add(base.root);
  buildBooth(root, materials);
  const front = buildArm(root, materials, 'SprayArmFront', 1, 1.5708, 'FrontSprayGun', 1);
  const rear = buildArm(root, materials, 'SprayArmRear', -1, -1.5708, 'RearSprayGun', -1);
  const pot = buildPot(root, materials);
  // Paint hoses: pot lid → up the rear wall → junction on the roof → under the roof → each arm.
  const lid = (i) => [2.8 + (i ? 0.06 : -0.06), 1.11, -1.5];
  hose(root, [lid(0), [2.74, 1.5, -1.62], [2.3, 2.3, -1.64], [1.6, 3.0, -1.5], [1.5, 2.92, -1.2]], 0.01, materials.hose, 'Paint hose A');
  hose(root, [lid(1), [2.86, 1.5, -1.62], [2.4, 2.4, -1.66], [1.7, 3.1, -1.5], [1.56, 2.92, -1.2]], 0.01, materials.hose, 'Paint hose B');
  const clamp = (name, z) => box(root, [0.1, 0.1, 0.1], [0.3, 1.45, z], materials.frameDark, name);
  clamp('Front hose clamp', 1.2);
  clamp('Rear hose clamp', -1.2);
  box(root, [0.04, 1.4, 0.04], [0.3, 0.75, 1.2], materials.frameDark, 'Front hose post');
  box(root, [0.04, 1.4, 0.04], [0.3, 0.75, -1.2], materials.frameDark, 'Rear hose post');
  hose(root, [[1.5, 2.8, -1.2], [1.2, 2.55, -1.0], [0.6, 2.2, 0.8], [0.3, 1.5, 1.2]], 0.008, materials.hose, 'Gun hose front');
  hose(root, [[1.5, 2.8, -1.2], [1.0, 2.5, -1.25], [0.5, 2.0, -1.2], [0.3, 1.5, -1.2]], 0.008, materials.hose, 'Gun hose rear');
  buildTunnel(root, materials);
  const inspection = buildInspection(root, materials);
  const diverter = buildDiverter(root, materials);
  buildRejectLane(root, materials);
  buildAccumulation(root, materials);

  const controlPanel = createControlPanel({ materials, title: 'ST3 · PAINTING & INSPECTION', describe, stateColors: ST3.stateColors });
  controlPanel.root.position.set(-1.4, 0, 1.9);
  controlPanel.root.rotation.y = 0.3;
  root.add(controlPanel.root);
  controlPanel.root.name = 'ControlPanel';
  const stackLight = createStackLight(materials);
  stackLight.root.position.set(2.35, 0, 1.4);
  stackLight.root.name = 'StackLight';
  root.add(stackLight.root);
  const monitor = createStatusMonitor(materials, { name: 'StationMonitor', size: [0.7, 0.42], height: 1.5, draw: drawMonitor });
  monitor.root.position.set(4.5, 0, 1.9);
  monitor.root.rotation.y = 0.3;
  root.add(monitor.root);
  const sign = createStationSign(materials, { code: 'ST3', title: 'Painting & Inspection', color: '#7a4a24', height: 3.3 });
  sign.root.position.set(6, 0, -1.8);
  sign.root.name = 'StationSign';
  root.add(sign.root);

  return { root, materials, front, rear, pot, inspection, diverter, controlPanel, stackLight, monitor, setLamp };
}
