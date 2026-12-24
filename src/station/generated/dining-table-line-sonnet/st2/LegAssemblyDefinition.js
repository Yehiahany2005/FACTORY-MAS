// ST2 · Leg assembly. A drilled, upside-down table rolls in and stops (flap raised); a six-axis arm
// fits four oak legs from a rack into the holes; a flip cradle clamps the table end, lifts it,
// turns it 180° about X, lowers it and lets go; the upright table rolls out.
// Station frame: metres, seconds, radians. +X flow, z = 0 belt line, +Z front, y up.
export const LEG_ASSEMBLY = Object.freeze({
  code: 'ST2',
  title: 'Leg Assembly',
  bounds: Object.freeze({ minX: -2.5, maxX: 2.5, minZ: -1.8, maxZ: 1.8 }),
  walkwayZ: 1.55,
  belt: Object.freeze({ height: 0.85, speed: 0.425, ramp: 0.3, rollerRadius: 0.035, rollerLength: 0.9, pitch: 0.1, firstX: -2.25, count: 46, railZ: 0.48 }),
  ports: Object.freeze({
    input: Object.freeze({ at: Object.freeze([-1.7, 0.85, 0]), edge: Object.freeze([-2.3, 0.85, 0]) }),
    output: Object.freeze({ at: Object.freeze([1.7, 0.85, 0]), edge: Object.freeze([2.3, 0.85, 0]) }),
  }),
  takes: 'drilled',
  gives: 'upright',
  workX: 0,
  flap: Object.freeze({ x: 0.81, raisedTop: 0.91, loweredTop: 0.8, length: 0.3, height: 0.14, thickness: 0.01 }),
  arm: Object.freeze({
    position: Object.freeze([0, 0, 0.85]),
    heading: 1.5708,
    maxGap: 0.2,
    fingerLength: 0.12,
    home: Object.freeze({ x: -0.6, y: 1.1, z: 0.6, yaw: 0 }),
  }),
  grip: Object.freeze({ gap: 0.07, open: 0.1 }),
  grasp: Object.freeze([0, -0.28, 0]),
  clearY: 1.0,
  insert: Object.freeze([0, 0.03, 0]),
  pickTiming: Object.freeze({ approach: 1.4, descend: 0.5, grip: 0.4, lift: 0.5, transfer: 2.4, place: 0.8, release: 0.4 }),
  riseTime: 0.4,
  markTime: 0.1,
  homeTime: 1.6,
  legs: Object.freeze([
    Object.freeze({ id: 'Leg_1', name: 'Leg 1', rack: [-0.85, 0.735, 0.98], end: [0.6, 0.395, -0.25] }),
    Object.freeze({ id: 'Leg_2', name: 'Leg 2', rack: [-1.0, 0.735, 0.98], end: [-0.6, 0.395, -0.25] }),
    Object.freeze({ id: 'Leg_3', name: 'Leg 3', rack: [-1.15, 0.735, 0.98], end: [0.6, 0.395, 0.25] }),
    Object.freeze({ id: 'Leg_4', name: 'Leg 4', rack: [-1.3, 0.735, 0.98], end: [-0.6, 0.395, 0.25] }),
  ]),
  rackYaw: Math.PI / 2,
  rackSwing: Math.PI / 2,
  cradle: Object.freeze({
    hubX: -1.2, hubY: 1.225, lift: 0.35, padOpenX: -0.85, padClampX: -0.81, padArm: 0.33,
    swingDown: 1.5, clamp: 1.5, liftTime: 1.2, flip: 5.8, unclamp: 1.5,
  }),
  timing: Object.freeze({ stopRaise: 0.5, flapLower: 0.4, wait: 0.5 }),
  legCount: 4,
});

export const LEG_STATES = Object.freeze({
  IDLE: 'IDLE', INFEED: 'INFEED', LEG_FITTING: 'LEG_FITTING', CLAMPING: 'CLAMPING', FLIPPING: 'FLIPPING',
  OUTPUT: 'OUTPUT', RACK_EMPTY: 'RACK_EMPTY', WAITING: 'WAITING', HOLDING: 'HOLDING',
});
