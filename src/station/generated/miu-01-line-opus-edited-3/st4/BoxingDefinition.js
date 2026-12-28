// src/station/generated/miu-01-line-opus-edited-3/st4/BoxingDefinition.js
/**
 * ST4 · Boxing, station 4 of the MIU 01 toy car line (built from spec.json).
 *
 * Station frame, metres / seconds: product flows along +X, Z = 0 is the belt centre line,
 * +Z is the operator (front) side, Y is up and the floor is y = 0.
 *
 * A finished car rides in on the boxing belt and stops at the pick-up spot (x = -0.6). A SCARA
 * behind the belt sets a black base on the belt at the work position (x = 0), moves the car onto
 * it, lowers a clear cover over the car and presses it shut. After a box check the belt carries
 * the boxed car out to the output port.
 */
export const BOXING = Object.freeze({
  code: 'ST4',
  title: 'Boxing',
  color: '#c0392b',
  bounds: { minX: -2.35, maxX: 2.35, minZ: -1.75, maxZ: 1.75 },
  walkwayZ: 1.25,
  ports: {
    input: { at: [-1.7, 0.9, 0], edge: [-2.35, 0.9, 0] },
    output: { at: [1.7, 0.9, 0], edge: [2.35, 0.9, 0] },
  },
  belt: { start: -2.35, end: 2.35, height: 0.9, width: 0.22, speed: 0.2, ramp: 0.3 },
  pickX: -0.6,
  work: [0, 0.9, 0],
  robot: {
    position: [0, 0, -0.85],
    links: [0.65, 0.6],
    armHeight: 1.45,
    maxGap: 0.26,
    home: { x: 0, y: 1.15, z: -0.25, yaw: 0 },
    openGap: 0.1,
  },
  // The parts, from the spec (poses of each part's origin; `end` in the product frame).
  parts: {
    base: { name: 'black base', start: [-0.6, 0.905, -0.45], end: [0, 0.005, 0], grasp: [0, 0, 0], gripWidth: 0.08, travelHeight: 0.15 },
    car: { name: 'red car', start: [-0.6, 0.9175, 0], end: [0, 0.0275, 0], grasp: [0, 0, 0], gripWidth: 0.05, travelHeight: 0.15 },
    cover: { name: 'clear cover', start: [0.6, 0.95, -0.45], end: [0, 0.04, 0], grasp: [0, 0.01, 0], gripWidth: 0.08, travelHeight: 0.25, insert: [0, 0.012, 0] },
  },
  magazines: {
    base: { name: 'BaseMagazine', position: [-0.6, 0, -0.45], count: 6, pitch: 0.01, topY: 0.905, postTop: 0.95, copy: 'Magazine base' },
    cover: { name: 'CoverMagazine', position: [0.6, 0, -0.45], count: 5, pitch: 0.06, topY: 0.95, postTop: 1.02, copy: 'Magazine cover' },
    foot: [0.2, 0.02, 0.2],
    column: [0.12, 0.63, 0.12],
    platform: [0.19, 0.03, 0.19],
    platformTop: 0.68,
    post: { size: 0.012, x: 0.087, z: 0.048 },
  },
  sign: { z: -1.3 },
  controlPanel: { position: [-1.6, 0, 0.95], yaw: 0.3 },
  stackLight: [2, 0, -0.7],
  checkCamera: { position: [0.3, 0, 0.34] },
  cabinet: { position: [1.4, 0, -1.2], size: [0.55, 0.85, 0.32] },
  timing: {
    pickPlace: { approach: 0.6, descend: 0.35, grip: 0.2, lift: 0.35, transfer: 0.8, place: 0.5, release: 0.2 },
    stop: 0.5,
    feed: 2,
    snap: { close: 0.4, press: 0.5, hold: 0.4, up: 0.5, open: 0.5 },
    check: 3,
    home: 1.2,
    release: 0.3,
    wait: 0.5,
  },
});

export const BOXING_STATES = Object.freeze({
  IDLE: 'IDLE',
  INFEED: 'INFEED',
  BOXING: 'BOXING',
  CLOSING: 'CLOSING',
  OUTPUT: 'OUTPUT',
  WAITING: 'WAITING',
  HOLDING: 'HOLDING',
});

export const STATE_COLORS = Object.freeze({
  IDLE: '#f2a516',
  INFEED: '#4fb3e8',
  BOXING: '#e3a52b',
  CLOSING: '#5d8de0',
  OUTPUT: '#39c46a',
  WAITING: '#f2a516',
  HOLDING: '#f2a516',
});
