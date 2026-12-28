// src/station/generated/miu-01-line-opus-edited-2/st7/PalletTransportDefinition.js
/**
 * ST7 · Pallet transport (MIU 01 toy car line), built from spec.json.
 *
 * Station frame, metres / seconds: product flows along +X, Z = 0 is the line's centre line, +Z is
 * the operator (front) side, Y is up and the floor is y = 0.
 *
 * One worker (drawn as an operator pad behind the handle) takes the front wrapped pallet from the
 * ST6 out-stand (two low roller lanes, two pallet places) with a manual pallet jack, lifts it,
 * drives it 11.7 m along the marked aisle to the ST8 drop place, lowers it, backs out and walks
 * the empty jack back to its parking spot in a side lane. One trip is 300 s.
 *
 * The line's pallet is the product's euro pallet (1.2 × 0.144 × 0.8, PRODUCT.md), not the spec's
 * 0.72 × 0.1 × 0.68: the places, the fork lift and the drop place are sized for it (NOTES.md).
 */
export const PALLET_TRANSPORT = {
  code: 'ST7',
  title: 'Pallet transport',
  color: '#6b7a8f',
  bounds: { minX: -8, maxX: 8, minZ: -1.6, maxZ: 1.6 },
  walkwayZ: 1.15,
  ports: {
    input: { at: [-6.2, 0.9, 0], edge: [-8, 0.9, 0] },
    output: { at: [5.5, 0.9, 0], edge: [8, 0.9, 0] },
  },
  /** The product's euro pallet: length along X, height, width along Z; the stringer boards' underside. */
  pallet: { length: 1.2, width: 0.8, deckTop: 0.144, entryTop: 0.1 },
  outStand: {
    x: [-7.98, -5.56],
    laneZ: [-0.3, 0.3],
    laneWidth: 0.1,
    rollerRadius: 0.02,
    rollerLength: 0.076,
    rollerY: 0.04,
    rollerPitch: 0.1,
    topY: 0.06,
    places: [-6.2, -7.39], // front (pickup) place, rear place
    pinX: -5.58,
    pinSize: [0.04, 0.03, 0.04],
  },
  dropZone: { center: [5.5, 0], size: [1.4, 1.0], thickness: 0.003, border: 0.05 },
  aisle: { x: [-5.7, 4.9], lineZ: [-0.55, 0.95], lineWidth: 0.05, mark: 0.004, arrowsLoaded: [-3.2, -0.2, 2.8], arrowsReturn: [3.4, 0.4, -2.6], returnZ: 0.7 },
  jack: {
    parkX: -4.0,
    palletOffset: -0.725, // pallet origin = jack origin + this along X (pallet end 2.5 cm off the body)
    fork: { size: [0.65, 0.045, 0.14], centerX: -0.425, z: 0.17, lowTop: 0.055, raise: 0.145 },
    body: { size: [0.2, 0.2, 0.45], y: [0.02, 0.22] },
    wheel: { radius: 0.05, width: 0.04, z: 0.25 },
    drawbar: { from: [0, 0.22, 0], to: [0.7, 0.95, 0], radius: 0.02, handleLength: 0.4 },
    pad: { size: [0.36, 0.004, 0.36], x: 0.88 },
  },
  /** Pallet underside heights: on the out-stand, carried, set down. */
  palletY: { stand: 0.06, carried: 0.10, drop: 0.003 },
  monitor: { position: [-1.5, 0, 1.3], size: [0.7, 0.42], height: 1.45, yaw: 0.25 },
  sign: { z: -1.15 },
  timing: { toPallet: 14, raise: 6, drive: 150, lower: 6, backOut: 4, walkBack: 120, wait: 0.5 },
  backOutX: 6.9,
};

export const TRANSPORT_STATES = Object.freeze({
  IDLE: 'IDLE',
  PICKUP: 'PICKUP',
  LOADED: 'LOADED',
  SET_DOWN: 'SET_DOWN',
  EMPTY: 'EMPTY',
  WAITING: 'WAITING',
  HOLDING: 'HOLDING',
});

export const STATE_COLORS = Object.freeze({
  IDLE: '#f2a516', PICKUP: '#4fb3e8', LOADED: '#e3a52b', SET_DOWN: '#5d8de0', EMPTY: '#39c46a', WAITING: '#f2a516', HOLDING: '#f2a516',
});
