// src/station/generated/miu-01-line-opus-edited-3/st7/PalletTransportEquipment.js
import * as THREE from 'three';
import { addMesh, box, cylinder, cylinderBetween, cylinderGeometry, group, roundedBox } from '../../../kit/Geometry.js';
import { createKitMaterials, textLabel } from '../../../kit/Materials.js';
import { createStationBase } from '../../../kit/StationBase.js';
import { createStationSign, createStatusMonitor } from '../../../kit/Equipment.js';
import { PALLET_TRANSPORT, STATE_COLORS } from './PalletTransportDefinition.js';

const hasCanvas = typeof document !== 'undefined';

/** Kit materials plus this station's own finishes (all shared, made once per station). */
function createTransportMaterials() {
  const standard = (parameters) => new THREE.MeshStandardMaterial(parameters);
  const labelled = (options, fallback) => standard({ color: hasCanvas ? 0xffffff : fallback, map: hasCanvas ? textLabel(options) : null, roughness: 0.8 });
  return {
    ...createKitMaterials(),
    markWhite: standard({ color: 0xf2f2ee, roughness: 0.85 }),
    markYellow: standard({ color: 0xf2c218, roughness: 0.8 }),
    dropFill: standard({ color: 0xbfc3c7, roughness: 0.9 }),
    jackBlue: standard({ color: 0x1f5fa8, metalness: 0.25, roughness: 0.45 }),
    jackSteel: standard({ color: 0x5a6068, metalness: 0.6, roughness: 0.4 }),
    tube: standard({ color: 0x8a9098, metalness: 0.5, roughness: 0.35 }),
    padTop: labelled({ width: 256, height: 256, background: '#f2c218', color: '#111', border: '#111', lines: [{ text: 'OPERATOR', size: 46, y: 0.5 }] }, 0xf2c218),
    dropTop: labelled({ width: 512, height: 366, background: '#bfc3c7', color: '#222', border: null, lines: [{ text: 'ST8 DROP', size: 44, y: 0.12 }] }, 0xbfc3c7),
    st6Plate: labelled({ width: 256, height: 96, background: '#f2c218', color: '#111', lines: [{ text: 'ST6 OUT', size: 56, y: 0.52 }] }, 0xf2c218),
  };
}

/** A box whose top face alone wears `top` (a texture), the other faces `side`. */
function topLabelledBox(parent, size, position, top, side, name) {
  const mesh = addMesh(parent, new THREE.BoxGeometry(...size), [side, side, top, side, side, side], name, position);
  return mesh;
}

/** Black diagonal hazard stripes, drawn as thin strips on the pad (4 mm above it). */
function hazardStripes(parent, materials, size, y) {
  const [w, , d] = size;
  [-1, 1].forEach((side) => box(parent, [w, 0.002, 0.03], [0, y, side * (d / 2 - 0.03)], materials.plasticBlack, side < 0 ? 'Pad stripe rear' : 'Pad stripe front'));
}

// ---------------------------------------------------------------- floor markings
/** An arrow 0.3 m long on the floor, pointing +X (turn it for −X). */
function floorArrow(parent, material, name, x, z, direction) {
  const shape = new THREE.Shape();
  shape.moveTo(-0.15, -0.025);
  shape.lineTo(0.04, -0.025);
  shape.lineTo(0.04, -0.07);
  shape.lineTo(0.15, 0);
  shape.lineTo(0.04, 0.07);
  shape.lineTo(0.04, 0.025);
  shape.lineTo(-0.15, 0.025);
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: PALLET_TRANSPORT.aisle.mark, bevelEnabled: false });
  geometry.rotateX(-Math.PI / 2);
  const mesh = addMesh(parent, geometry, material, name, [x, 0, z], { castShadow: false });
  mesh.rotation.y = direction > 0 ? 0 : Math.PI;
  return mesh;
}

function addFloorMarkings(root, materials, definition) {
  const { aisle } = definition;
  const markings = group(root, 'AisleMarkings');
  const length = aisle.x[1] - aisle.x[0];
  const midX = (aisle.x[0] + aisle.x[1]) / 2;
  aisle.lineZ.forEach((z, i) => box(markings, [length, aisle.mark, aisle.lineWidth], [midX, aisle.mark / 2, z], materials.markYellow, i === 0 ? 'Aisle edge line rear' : 'Aisle edge line front'));
  aisle.arrowsLoaded.forEach((x, i) => floorArrow(markings, materials.markWhite, `Loaded lane arrow ${i + 1}`, x, 0, 1));
  aisle.arrowsReturn.forEach((x, i) => floorArrow(markings, materials.markWhite, `Return lane arrow ${i + 1}`, x, aisle.returnZ, -1));
}

// ---------------------------------------------------------------- out-stand
/** ST6's out-stand: two low roller lanes with stop pins at the front (+X) end. */
function createOutStand(materials, definition) {
  const s = definition.outStand;
  const centerX = (s.x[0] + s.x[1]) / 2;
  const length = s.x[1] - s.x[0];
  const root = group(null, 'OutStand', [centerX, 0, 0]);
  const rollerGeometry = cylinderGeometry(s.rollerRadius, s.rollerLength, { segments: 12, axis: 'z' });
  const count = Math.floor((length - 0.05) / s.rollerPitch) + 1;
  s.laneZ.forEach((z, lane) => {
    const name = lane === 0 ? 'Roller lane rear' : 'Roller lane front';
    const laneGroup = group(root, name, [0, 0, z]);
    box(laneGroup, [length, 0.02, s.laneWidth], [0, 0.01, 0], materials.aluminium, `${name} base plate`);
    [-1, 1].forEach((side) => roundedBox(laneGroup, [length, 0.045, 0.012], [0, 0.0325, side * (s.laneWidth / 2 - 0.006)], materials.aluminium, `${name} side plate ${side < 0 ? 1 : 2}`, 0.003, 1));
    const rollers = new THREE.InstancedMesh(lane === 0 ? rollerGeometry : rollerGeometry.clone(), materials.chrome, count);
    rollers.name = `${name} rollers`;
    rollers.castShadow = true;
    rollers.receiveShadow = true;
    const matrix = new THREE.Matrix4();
    for (let i = 0; i < count; i += 1) {
      matrix.makeTranslation(-length / 2 + 0.05 + i * s.rollerPitch, 0, 0);
      rollers.setMatrixAt(i, matrix);
    }
    rollers.position.y = s.rollerY;
    laneGroup.add(rollers);
    const pinX = s.pinX - centerX;
    roundedBox(laneGroup, s.pinSize, [pinX, s.topY + s.pinSize[1] / 2, 0], materials.safetyYellow, `Stop pin ${lane + 1}`, 0.004, 1);
    box(laneGroup, [0.05, s.topY, 0.06], [pinX, s.topY / 2, 0], materials.frameDark, `Stop pin post ${lane + 1}`);
  });
  topLabelledBox(root, [0.3, 0.004, 0.1], [s.x[1] - centerX + 0.1, 0.002, 0.55], materials.st6Plate, materials.markYellow, 'ST6 OUT plate');
  return root;
}

// ---------------------------------------------------------------- drop place
function createDropZone(materials, definition) {
  const d = definition.dropZone;
  const [cx, cz] = d.center;
  const root = group(null, 'DropZone', [cx, 0, cz]);
  const [w, l] = d.size;
  topLabelledBox(root, [w, d.thickness, l], [0, d.thickness / 2, 0], materials.dropTop, materials.dropFill, 'Drop place fill');
  const y = d.thickness + 0.001;
  box(root, [w, 0.002, d.border], [0, y, -(l / 2 - d.border / 2)], materials.markYellow, 'Drop border rear');
  box(root, [w, 0.002, d.border], [0, y, l / 2 - d.border / 2], materials.markYellow, 'Drop border front');
  box(root, [d.border, 0.002, l - 2 * d.border], [-(w / 2 - d.border / 2), y, 0], materials.markYellow, 'Drop border left');
  box(root, [d.border, 0.002, l - 2 * d.border], [w / 2 - d.border / 2, y, 0], materials.markYellow, 'Drop border right');
  return root;
}

// ---------------------------------------------------------------- pallet jack
/**
 * PalletJack (origin at the floor, middle of the body; forks point −X, handle +X)
 * ├── JackForks (raised by `forks.position.y`) › Fork near, Fork far, Fork yoke, load rollers
 * ├── Jack body · Pump cylinder · Rear wheels
 * ├── Drawbar › Cross handle › grips
 * └── Operator pad (stands for the worker)
 */
function createPalletJack(materials, definition) {
  const j = definition.jack;
  const root = group(null, 'PalletJack');
  const forks = group(root, 'JackForks');
  const [fl, fh, fw] = j.fork.size;
  const forkY = j.fork.lowTop - fh / 2;
  [-1, 1].forEach((side) => {
    const name = side > 0 ? 'Fork near' : 'Fork far';
    roundedBox(forks, j.fork.size, [j.fork.centerX, forkY, side * j.fork.z], materials.jackSteel, name, 0.006, 2);
    box(forks, [0.04, 0.012, fw - 0.03], [j.fork.centerX - fl / 2 + 0.02, forkY + fh / 2 + 0.002, side * j.fork.z], materials.jackSteel, `${name} tip plate`);
    cylinder(forks, 0.017, fw - 0.04, [j.fork.centerX - fl / 2 + 0.06, 0.018, side * j.fork.z], materials.plasticBlack, `${name} load roller`, { axis: 'z', segments: 12 });
  });
  roundedBox(forks, [0.02, fh + 0.02, 2 * j.fork.z + fw], [-0.11, forkY + 0.01, 0], materials.jackSteel, 'Fork yoke', 0.004, 1);

  const [bx, bh, bz] = j.body.size;
  roundedBox(root, [bx, bh, bz], [0, j.body.y[0] + bh / 2, 0], materials.jackBlue, 'Jack body', 0.02, 2);
  cylinder(root, 0.035, 0.12, [0.02, j.body.y[1] + 0.03, 0], materials.chrome, 'Pump cylinder', { segments: 16 });
  cylinder(root, 0.05, 0.015, [0.02, j.body.y[1] + 0.0975, 0], materials.jackBlue, 'Pump cap', { segments: 16 });
  [-1, 1].forEach((side) => {
    cylinder(root, j.wheel.radius, j.wheel.width, [0, j.wheel.radius, side * j.wheel.z], materials.rubber, `Rear wheel ${side > 0 ? 'near' : 'far'}`, { axis: 'z', segments: 20 });
    cylinder(root, 0.02, j.wheel.width + 0.006, [0, j.wheel.radius, side * j.wheel.z], materials.chrome, `Wheel hub ${side > 0 ? 'near' : 'far'}`, { axis: 'z', segments: 12 });
  });

  const { from, to, radius, handleLength } = j.drawbar;
  const drawbar = group(root, 'Drawbar');
  cylinderBetween(drawbar, from, to, radius, materials.tube, 'Drawbar tube', 16);
  cylinder(drawbar, radius, handleLength, to, materials.tube, 'Cross handle', { axis: 'z', segments: 14 });
  [-1, 1].forEach((side) => cylinder(drawbar, radius + 0.006, 0.1, [to[0], to[1], side * (handleLength / 2 + 0.04)], materials.rubber, `Handle grip ${side > 0 ? 'near' : 'far'}`, { axis: 'z', segments: 14 }));
  cylinder(drawbar, 0.03, 0.06, [0.06, 0.29, 0], materials.frameDark, 'Drawbar pivot', { axis: 'z', segments: 14 });

  const pad = group(root, 'OperatorPad', [j.pad.x, 0, 0]);
  topLabelledBox(pad, j.pad.size, [0, j.pad.size[1] / 2, 0], materials.padTop, materials.markYellow, 'Operator pad');
  hazardStripes(pad, materials, j.pad.size, j.pad.size[1] + 0.001);
  return { root, forks };
}

// ---------------------------------------------------------------- status monitor
function drawMonitor(context, width, height, data) {
  context.fillStyle = '#0d1620';
  context.fillRect(0, 0, width, height);
  context.fillStyle = '#9fb3c8';
  context.font = `bold ${Math.round(height * 0.085)}px sans-serif`;
  context.fillText('ST7 · PALLET TRANSPORT', width * 0.05, height * 0.13);
  context.fillStyle = STATE_COLORS[data.state] ?? '#f2a516';
  context.font = `bold ${Math.round(height * 0.16)}px sans-serif`;
  context.fillText(String(data.state).replace(/_/g, ' '), width * 0.05, height * 0.34);
  context.fillStyle = '#e8eef4';
  context.font = `${Math.round(height * 0.075)}px sans-serif`;
  const rows = [['Unit', data.unit], ['Jack', data.jack], ['Load', data.load], ['Pallets waiting', data.waiting], ['Trips done', data.completed]];
  rows.forEach(([label, value], i) => {
    const y = height * (0.48 + i * 0.1);
    context.fillText(label, width * 0.05, y);
    context.fillText(String(value), width * 0.55, y);
  });
  context.fillStyle = '#23303d';
  context.fillRect(width * 0.05, height * 0.92, width * 0.9, height * 0.04);
  context.fillStyle = '#39c46a';
  context.fillRect(width * 0.05, height * 0.92, width * 0.9 * (data.delivered ? 1 : 0), height * 0.04);
}

/**
 * PalletTransportStation
 * ├── StationBase (slab, markings, rear fence) · AisleMarkings · StationSign · StatusMonitor
 * ├── OutStand (two roller lanes, stop pins, 'ST6 OUT' plate)
 * ├── DropZone (marked floor place)
 * └── PalletJack › JackForks · body · Drawbar · OperatorPad
 */
export function buildPalletTransport(definition = PALLET_TRANSPORT) {
  const materials = createTransportMaterials();
  const root = group(null, `${definition.code} ${definition.title}`);
  const base = createStationBase({ materials, bounds: definition.bounds, walkwayZ: definition.walkwayZ });
  base.root.name = 'StationBase';
  root.add(base.root);
  addFloorMarkings(root, materials, definition);

  const sign = createStationSign(materials, { code: definition.code, title: definition.title, color: definition.color });
  sign.root.name = 'StationSign';
  sign.root.position.set(0, 0, definition.sign.z);
  root.add(sign.root);

  const m = definition.monitor;
  const monitor = createStatusMonitor(materials, { name: 'StatusMonitor', size: m.size, height: m.height, draw: drawMonitor });
  monitor.root.position.set(...m.position);
  monitor.root.rotation.y = m.yaw;
  root.add(monitor.root);

  const outStand = createOutStand(materials, definition);
  root.add(outStand);
  const dropZone = createDropZone(materials, definition);
  root.add(dropZone);
  const jack = createPalletJack(materials, definition);
  root.add(jack.root);

  // No control panel at this station (spec A-controls): the monitor is the station's read-out.
  const controlPanel = {
    root: monitor.root,
    update: (status) => monitor.update({ state: status.state, unit: status.unit, jack: status.jack, load: status.load, waiting: status.waiting, completed: status.completed, delivered: status.delivered }),
  };
  return { root, materials, outStand, dropZone, jack, monitor, controlPanel };
}
