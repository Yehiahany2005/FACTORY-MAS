// src/station/generated/miu-01-line-opus-edited-2/st1/MoldingDefinition.js
/**
 * ST1 · Molding (MIU 01 toy car line), built from spec.json.
 *
 * Station frame, metres / seconds: product flows along +X, z = 0 is the outfeed belt's centre
 * line, +Z is the operator side, Y is up and the floor is y = 0.
 *
 * Each 40 s cycle the injection-molding machine closes its mould (3 s), injects (4 s), cools
 * (16.7 s) and opens (3 s), pushing one plain matte gray car body onto the ejector tray. The
 * take-out SCARA lifts the body onto the outfeed belt (3.2 s), returns home (1 s), and the belt
 * carries the body from x = 0.5 to the output port at x = 2.2 (0.3 s release + 8.8 s ride).
 * Nothing enters on a belt: the line's raw product (granulate) is taken at the hopper.
 */
export const MOLDING = Object.freeze({
  code: 'ST1',
  title: 'Molding',
  color: '#6b7a8f',
  bounds: { minX: -2.35, maxX: 2.35, minZ: -1.75, maxZ: 1.75 },
  walkwayZ: 1.2,
  ports: {
    input: { at: [-2, 0.9, 0], edge: [-2.35, 0.9, 0] },
    output: { at: [2.2, 0.9, 0], edge: [2.35, 0.9, 0] },
  },
  belt: { from: 0.2, to: 2.35, height: 0.9, width: 0.22, speed: 0.2, ramp: 0.3, putX: 0.5 },
  machine: {
    axisZ: -0.9,
    bed: { x: [-2.25, 0.15], z: [-1.3, -0.5], height: 0.75, strip: 0.1 },
    drive: { center: [-2.05, 1.0, -0.9], size: [0.4, 0.5, 0.5] },
    barrel: { radius: 0.09, x: [-1.85, -1.15], y: 1.05, bands: [-1.7, -1.5, -1.3], bandRadius: 0.1, bandLength: 0.04 },
    nozzle: { x: [-1.15, -1.05], radius: 0.09, tip: 0.02 },
    hopper: { x: -1.6, throat: { radius: 0.07, y: [1.14, 1.3] }, funnel: { bottom: 0.07, top: 0.25, y: [1.3, 1.8] }, granulate: { radius: 0.23, y: 1.72 } },
    fixedPlaten: { center: [-1.0, 1.05, -0.9], size: [0.1, 0.6, 0.6] },
    mould: { size: [0.15, 0.3, 0.3], y: 1.05, fixedX: -0.875, movingClosedX: -0.725 },
    movingPlaten: { closedX: -0.6, openX: -0.3, size: [0.1, 0.6, 0.6] },
    tieBars: { radius: 0.025, x: [-1.0, -0.1], y: [0.83, 1.27], z: [-1.12, -0.68] },
    clamp: { radius: 0.09, length: 0.35, closedX: [-0.55, -0.2], rodRadius: 0.04 },
    chute: { width: 0.16, thickness: 0.01, from: [-0.65, 0.935, -0.75], to: [-0.65, 0.905, -0.55] },
    tray: { center: [-0.6, 0.89, -0.4], size: [0.3, 0.02, 0.3], railX: [-0.75, -0.45], rail: [0.02, 0.02], post: { at: [-0.6, 0.435, -0.3], size: [0.06, 0.87, 0.06] }, foot: [0.2, 0.02, 0.2] },
    cabinet: { x: [-1.6, -1.0], height: [0.15, 0.65], depth: 0.04 },
    guardRail: { x: [-2.2, -1.8], height: 0.04 },
  },
  scara: {
    position: [-0.25, 0, 0.5],
    links: [0.55, 0.5],
    armHeight: 1.45,
    maxGap: 0.26,
    home: { x: -0.05, y: 1.1, z: 0.1, yaw: 0 },
  },
  body: {
    // Tool points (grasp = the body's centre): on the ejector tray and on the belt.
    pick: [-0.6, 0.9175, -0.4],
    place: [0.5, 0.9175, 0],
    // The body's centre in the car frame (CarBody's place).
    bodyAt: [0, 0.0175, 0],
    travelHeight: 0.2,
  },
  grip: { gap: 0.05, open: 0.1 },
  panel: [-1.8, 0, 0.95, 17.2 * (Math.PI / 180)],
  sign: [1.3, 0, -1.3],
  stackLight: [1.9, 0, -0.7],
  timing: {
    close: 3,
    inject: 4,
    cool: 16.7,
    open: 3,
    pickPlace: { approach: 0.6, descend: 0.35, grip: 0.2, lift: 0.35, transfer: 0.8, place: 0.5, release: 0.2 },
    rise: 0.35,
    home: 0.65,
    release: 0.3,
    wait: 0.5,
  },
});

export const MOLDING_STATES = Object.freeze({
  IDLE: 'IDLE',
  CLOSING: 'CLOSING',
  MOLDING: 'MOLDING',
  TAKE_OUT: 'TAKE_OUT',
  OUTPUT: 'OUTPUT',
  WAITING: 'WAITING',
  HOLDING: 'HOLDING',
});

export const STATE_COLORS = Object.freeze({
  IDLE: '#f2a516',
  CLOSING: '#4fb3e8',
  MOLDING: '#e0782a',
  TAKE_OUT: '#5d8de0',
  OUTPUT: '#39c46a',
  HOLDING: '#f2a516',
  WAITING: '#f2a516',
});
