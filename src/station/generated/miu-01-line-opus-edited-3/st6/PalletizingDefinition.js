// src/station/generated/miu-01-line-opus-edited-3/st6/PalletizingDefinition.js
/**
 * ST6 · Palletizing (MIU 01 toy car line). The numbers only.
 *
 * Station frame, metres / seconds: cartons flow along +X on the 0.9 m belt, Z = 0 is the belt's
 * centre line, +Z is the operator side. The station waits for 16 cartons (they queue at the belt's
 * end stop), pushes an empty euro pallet from the magazine onto the roller conveyor, and a six-axis
 * arm behind the pallet stacks the 16 cartons in one 4×4 layer. The pallet then rolls to the
 * turntable stretch wrapper, the load is wrapped, turned 90° and released to the out-stand.
 */
export const PALLETIZING = Object.freeze({
  code: 'ST6',
  title: 'Palletizing',
  color: '#3a7d44',
  bounds: { minX: -1.9, maxX: 3.6, minZ: -2.3, maxZ: 2.3 },
  walkwayZ: 2,
  ports: {
    input: { at: [-0.85, 0.9, 0], edge: [-1.9, 0.9, 0] },
    output: { at: [2.85, 0.9, 0], edge: [3.6, 0.9, 0] },
  },
  belt: { from: -1.9, to: -0.75, height: 0.9, width: 0.22, speed: 0.2, ramp: 0.3, railHeight: 0.04, endStop: { x: -0.755, size: [0.01, 0.06, 0.17] } },
  // The carton queue on the belt: the first stands at the end stop. 5 fit on this station's own belt;
  // in a line the queue goes on along the belt from ST5, so all 16 are seen. `yaw`: how they stand on it.
  queue: { yaw: 1.5708, pickX: -0.85, pitch: 0.2, visible: 5, entryX: -1.8, cartonY: 0.98 },
  cartonsPerPallet: 16,
  cartonSize: [0.18, 0.16, 0.17],
  // Pallet: deck top at the stacking position (the product frame origin) and on the rollers.
  pallet: { rollerTop: 0.35, deckTop: 0.494, height: 0.144, stackX: 0, magazineZ: 1.2, wrapperX: 1.5, outX: 2.85 },
  magazine: { postX: 0.63, postZ: [0.83, 1.57], postSize: [0.06, 1.1, 0.06], spares: 4, pusher: { size: [1.0, 0.12, 0.06], y: 0.42, homeZ: 1.63, stroke: 1.2 }, rollerZ: [0.85, 0.95, 1.05, 1.15, 1.25, 1.35, 1.45, 1.55] },
  rollers: { from: -0.65, to: 0.65, pitch: 0.1, radius: 0.03, length: 0.86, axisY: 0.32, railZ: 0.43, legX: 0.65 },
  arm: { position: [0, 0, -0.8], heading: -1.5708, maxGap: 0.22, fingerLength: 0.12, home: { x: 0, y: 1.0, z: -0.2, yaw: 0 } },
  grip: { gap: 0.17, open: 0.182 },
  // Travel height of the tool point: the carton hanging below it (0.08) clears the end stop and
  // the belt rails (0.96 m) by 4 cm. The spec's travelHeight 0.506 gives 1.0 m (see NOTES.md).
  clearY: 1.08,
  wrapper: {
    x: 1.5, pedestal: { radius: 0.45, height: 0.29 }, turntable: { radius: 0.75, y0: 0.29, y1: 0.35, chainZ: 0.25 },
    mastZ: -1.25, mastSize: [0.2, 1.25, 0.2], plate: [0.4, 0.04, 0.3],
    carriage: { size: [0.24, 0.3, 0.2], z: -1.05, low: 0.45, high: 0.8 },
    roll: { z: -0.87, radius: 0.08, height: 0.3 },
    turns: 12,
  },
  outStand: { x: 2.85, z: [-0.65, 1.85], railX: 0.43, rollerTop: 0.35, rollerRadius: 0.03, rollerLength: 0.8, places: [0, 1.2] },
  controlPanel: { position: [-1.45, 0, 1.2], yaw: 0.3 },
  stackLight: [3.3, 0, -1.2],
  sign: [0.85, 0, -1.85],
  timing: {
    waitCartons: 670.2,
    palletIn: 12,
    pickPlace: { approach: 0.6, descend: 0.35, grip: 0.2, lift: 0.35, transfer: 0.8, place: 0.5, release: 0.2 },
    armRise: 0.6,
    armHome: 1.0,
    conveyor: { speed: 0.15, ramp: 1 },
    wrap: [['bottom turns', 30], ['spiral up the layer', 80], ['top turns', 30]],
    turnRelease: 4,
    wait: 0.5,
  },
});

export const PALLETIZING_STATES = Object.freeze({
  IDLE: 'IDLE', INFEED: 'INFEED', PALLETIZING: 'PALLETIZING', WRAPPING: 'WRAPPING', OUTPUT: 'OUTPUT', WAITING: 'WAITING', HOLDING: 'HOLDING',
});

export const STATE_COLORS = Object.freeze({ IDLE: '#f2a516', INFEED: '#4fb3e8', PALLETIZING: '#e3a52b', WRAPPING: '#5d8de0', OUTPUT: '#39c46a', WAITING: '#f2a516', HOLDING: '#f2a516' });
