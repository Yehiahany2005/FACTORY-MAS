// src/station/generated/miu-01-line-opus-edited-2/st8/StorageEquipment.js
import * as THREE from 'three';
import { box, cylinder, cylinderBetween, group, roundedBox } from '../../../kit/Geometry.js';
import { createKitMaterials, textLabel } from '../../../kit/Materials.js';
import { createStationBase } from '../../../kit/StationBase.js';
import { createStationSign, createStatusMonitor } from '../../../kit/Equipment.js';
import { STATE_COLORS, STORAGE, placeCenter } from './StorageDefinition.js';

/** Kit materials plus this station's own finishes. */
function createStorageMaterials() {
  const standard = (parameters) => new THREE.MeshStandardMaterial(parameters);
  const kit = createKitMaterials();
  return {
    ...kit,
    forkSteel: standard({ color: 0x6c7278, metalness: 0.55, roughness: 0.45 }),
    jackBlue: standard({ color: 0x1f5fa8, metalness: 0.25, roughness: 0.45 }),
    // Floor markings: the kit slab draws with a polygon offset, which swallows 4 mm strips at a
    // distance, so the markings get a stronger one.
    placeLine: standard({ color: 0xf2c218, metalness: 0, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
    plates: Array.from({ length: 8 }, (_, i) => standard({
      map: textLabel({ width: 128, height: 128, background: '#111111', color: '#ffffff', lines: [{ text: String(i + 1), size: 96, y: 0.55 }] }),
      roughness: 0.8,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    })),
  };
}

/** The eight marked storage places: yellow outlines and black number plates on the floor. */
function createStoragePlaces(materials) {
  const root = group(null, 'StoragePlaces');
  const { outline: [ox, oz], strip, plate } = STORAGE.places;
  const y = strip.height / 2;
  for (let n = 1; n <= 8; n += 1) {
    const [cx, cz] = placeCenter(n);
    const place = group(root, `Place ${n}`, [cx, 0, cz]);
    [-1, 1].forEach((side) => {
      box(place, [ox, strip.height, strip.width], [0, y, side * (oz / 2 - strip.width / 2)], materials.placeLine, `Place ${n} outline ${side < 0 ? 'rear' : 'front'}`);
      box(place, [strip.width, strip.height, oz - 2 * strip.width], [side * (ox / 2 - strip.width / 2), y, 0], materials.placeLine, `Place ${n} outline ${side < 0 ? 'left' : 'right'}`);
    });
    // Front left corner, inside the outline.
    const px = -ox / 2 + strip.width + plate.size / 2 + 0.01;
    const pz = oz / 2 - strip.width - plate.size / 2 - 0.01;
    box(place, [plate.size, plate.height, plate.size], [px, plate.height / 2, pz], materials.plates[n - 1], `Place ${n} number plate`);
  }
  return root;
}

/**
 * Manual low pallet truck, origin on the floor at the middle of the fork length, between the forks,
 * forks pointing -Z. `lift` (the forks, chassis and handle) rises to carry.
 */
function createPalletJack(materials) {
  const root = group(null, 'PalletJack');
  const { fork } = STORAGE.jack;
  const lift = group(root, 'Jack lift');
  [-1, 1].forEach((side) => {
    roundedBox(lift, [fork.width, fork.height, fork.length], [side * fork.x, fork.height / 2, 0], materials.forkSteel, `Fork ${side < 0 ? 'left' : 'right'}`, 0.03, 2);
    // Load wheel under the fork tip (stays on the floor).
    cylinder(root, 0.04, 0.05, [side * fork.x, 0.04, -0.34], materials.rubber, `Load wheel ${side < 0 ? 'left' : 'right'}`, { axis: 'x', segments: 14 });
    // Steering wheels.
    cylinder(root, 0.08, 0.04, [side * 0.19, 0.08, 0.5], materials.rubber, `Steering wheel ${side < 0 ? 'left' : 'right'}`, { axis: 'x', segments: 20 });
    cylinder(root, 0.03, 0.045, [side * 0.19, 0.08, 0.5], materials.chrome, `Steering wheel hub ${side < 0 ? 'left' : 'right'}`, { axis: 'x', segments: 12 });
  });
  roundedBox(lift, [0.32, 0.18, 0.2], [0, 0.175, 0.49], materials.jackBlue, 'Jack chassis', 0.02, 2);
  cylinder(lift, 0.035, 0.05, [0, 0.29, 0.55], materials.frameDark, 'Handle pivot', { segments: 14 });
  cylinderBetween(lift, [0, 0.265, 0.55], [0, 1.15, 0.62], 0.012, materials.stainless, 'Handle rod', 12);
  cylinder(lift, 0.016, 0.3, [0, 1.15, 0.62], materials.plasticBlack, 'Handle grip bar', { axis: 'x', segments: 12 });
  cylinder(lift, 0.022, 0.04, [0, 1.15, 0.62], materials.frameDark, 'Handle grip boss', { axis: 'x', segments: 12 });
  const position = STORAGE.jack.park;
  root.position.set(position[0], 0, position[1]);
  return { root, lift };
}

function drawMonitor(context, width, height, status) {
  context.fillStyle = '#0d1620';
  context.fillRect(0, 0, width, height);
  context.fillStyle = '#8a7a5a';
  context.fillRect(0, 0, width, 64);
  context.fillStyle = '#ffffff';
  context.font = 'bold 38px sans-serif';
  context.textBaseline = 'middle';
  context.fillText('ST8 · STORAGE', 24, 34);
  context.fillStyle = STATE_COLORS[status.state] ?? '#cccccc';
  context.font = 'bold 40px sans-serif';
  context.fillText(String(status.state ?? '—').replace(/_/g, ' '), 24, 100);
  context.fillStyle = '#b8c6d2';
  context.font = '26px sans-serif';
  context.fillText(String(status.step ?? ''), 24, 140);
  const rows = [
    ['Unit', status.unit],
    ['Jack', status.jack],
    ['Pallets stored', `${status.completed} / ${status.places}`],
    ['Cars stored', status.cars],
  ];
  rows.forEach(([label, value], i) => {
    const y = 190 + i * 46;
    context.fillStyle = '#9fb0bf';
    context.font = '34px sans-serif';
    context.fillText(label, 24, y);
    context.fillStyle = '#ffffff';
    context.font = 'bold 36px sans-serif';
    context.fillText(String(value), 300, y);
  });
  const fraction = status.places ? status.completed / status.places : 0;
  const barY = height - 64;
  context.fillStyle = '#26333f';
  context.fillRect(24, barY, width - 48, 26);
  context.fillStyle = '#39c46a';
  context.fillRect(24, barY, (width - 48) * fraction, 26);
  context.fillStyle = '#d6e4ec';
  context.font = '22px sans-serif';
  context.fillText(`Places ${status.completed}/${status.places}   ·   Speed ${status.speed}×`, 24, barY + 46);
}

/**
 * ST8 Storage
 * ├── StationBase (slab, markings, rear fence) · StationSign · StatusMonitor
 * ├── StoragePlaces › Place 1…8 (outlines, number plates)
 * ├── PalletJack › Jack lift (forks, chassis, handle) + wheels
 * └── (stored pallets: MiuCar product roots, added by the cycle)
 */
export function buildStorage(definition = STORAGE) {
  const materials = createStorageMaterials();
  const root = group(null, `${definition.code} ${definition.title}`);
  const base = createStationBase({ materials, bounds: definition.bounds, walkwayZ: definition.walkwayZ });
  base.root.name = 'StationBase';
  root.add(base.root);

  const places = createStoragePlaces(materials);
  root.add(places);

  const jack = createPalletJack(materials);
  root.add(jack.root);

  const sign = createStationSign(materials, { code: definition.code, title: definition.title, color: definition.color });
  sign.root.name = 'StationSign';
  sign.root.position.set(...definition.sign.position);
  root.add(sign.root);

  const { position, yawDeg, size, height } = definition.monitor;
  const monitor = createStatusMonitor(materials, { name: 'StatusMonitor', size, height, draw: drawMonitor });
  monitor.root.position.set(...position);
  monitor.root.rotation.y = THREE.MathUtils.degToRad(yawDeg);
  root.add(monitor.root);

  // The monitor is this station's only HMI: the controller refreshes it as the control panel.
  return { root, materials, places, jack, monitor, controlPanel: monitor };
}
