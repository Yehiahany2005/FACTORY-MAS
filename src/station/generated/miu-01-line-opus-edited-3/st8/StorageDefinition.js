// src/station/generated/miu-01-line-opus-edited-3/st8/StorageDefinition.js
/**
 * ST8 · Storage area (MIU 01 toy car line).
 *
 * Station frame, metres / seconds: +X is the flow direction, z = 0 the line's notional belt line,
 * +Z the operator (front) side, Y up, floor y = 0.
 *
 * A self-driving pallet jack parked in the front aisle fetches a wrapped pallet (product stage 'moved')
 * from where ST7 set it down; alone, the pallet appears at the parked jack. It drives along the aisle to the x of the next free marked
 * place, forward (-Z) until the pallet is centred on it, lowers the forks (the pallet is now
 * 'stored'), backs out and returns. Places fill back row first (1-4), then the front row (5-8).
 * Nothing leaves during the shift; when all 8 places are taken the station shows FULL.
 */
export const STORAGE = Object.freeze({
  code: 'ST8',
  title: 'Storage',
  color: '#8a7a5a',
  bounds: Object.freeze({ minX: -3.9, maxX: 3.9, minZ: -2.2, maxZ: 2.4 }),
  walkwayZ: 2,
  ports: Object.freeze({
    input: Object.freeze({ at: [-3.4, 0.9, 0], edge: [-3.9, 0.9, 0] }),
    output: Object.freeze({ at: [3.4, 0.9, 0], edge: [3.9, 0.9, 0] }),
  }),
  places: Object.freeze({
    xs: Object.freeze([-2.25, -0.75, 0.75, 2.25]),
    zs: Object.freeze([-0.55, 0.55]), // back row (places 1-4), front row (5-8)
    outline: Object.freeze([1.3, 0.9]),
    strip: Object.freeze({ width: 0.05, height: 0.004 }),
    plate: Object.freeze({ size: 0.15, height: 0.004 }),
    // The pallet stands on the 4 mm floor markings (drawn 4 mm thick so that they show).
    standY: 0.004,
  }),
  jack: Object.freeze({
    park: Object.freeze([-3.1, 1.54]),
    aisleZ: 1.54,
    fork: Object.freeze({ width: 0.16, height: 0.085, length: 0.78, x: 0.18 }),
    // Forks rise this much to carry; the pallet rides `carryY` above its set-down height.
    forkLift: 0.115,
    carryY: 0.1,
  }),
  timing: Object.freeze({ jackIn: 30, liftShare: 0.1, setDown: 6, jackOut: 12, wait: 0.5 }),
  carsPerPallet: 64,
  monitor: Object.freeze({ position: [3.2, 0, 1.9], yawDeg: 17.2, size: [0.8, 0.48], height: 1.45 }),
  sign: Object.freeze({ position: [0, 0, -1.75] }),
});

export const STORAGE_STATES = Object.freeze({
  IDLE: 'IDLE',
  INFEED: 'INFEED',
  STORING: 'STORING',
  OUTPUT: 'OUTPUT',
  FULL: 'FULL',
  WAITING: 'WAITING',
});

export const STATE_COLORS = Object.freeze({
  IDLE: '#f2a516',
  INFEED: '#4fb3e8',
  STORING: '#e3a52b',
  OUTPUT: '#39c46a',
  FULL: '#d6e4ec',
  WAITING: '#f2a516',
});

/** Centre [x, z] of place n (1…8). */
export function placeCenter(n) {
  const i = n - 1;
  return [STORAGE.places.xs[i % 4], STORAGE.places.zs[Math.floor(i / 4)]];
}
