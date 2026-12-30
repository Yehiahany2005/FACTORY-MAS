// Numbers of ST1 · Machining. A six-axis arm lifts a cast rim off the infeed belt by its centre bore,
// sets it on the CNC's rotary table, the CNC cuts the face smooth and drills 5 bolt holes, and the
// arm sets the machined rim on the outfeed belt. Every number comes from spec.json.
export const MACHINING_STATES = Object.freeze({
  IDLE: 'IDLE',
  INFEED: 'INFEED',
  LOADING: 'LOADING',
  MACHINING: 'MACHINING',
  UNLOADING: 'UNLOADING',
  OUTFEED: 'OUTFEED',
  WAITING: 'WAITING',
  HOLDING: 'HOLDING',
});

export const MACHINING = Object.freeze({
  code: 'ST1',
  title: 'Machining',
  color: '#2c7fb8',
  takes: 'cast',
  gives: 'machined',
  bounds: Object.freeze({ minX: -3, maxX: 3, minZ: -2.5, maxZ: 2.5 }),
  walkwayZ: 0.9,
  ports: Object.freeze({
    input: Object.freeze({ at: Object.freeze([-2.2, 0.9, 0]), edge: Object.freeze([-3, 0.9, 0]) }),
    output: Object.freeze({ at: Object.freeze([2.5, 0.9, 0]), edge: Object.freeze([3, 0.9, 0]) }),
  }),
  belt: Object.freeze({ height: 0.9, width: 0.55, speed: 0.2, ramp: 0.3, infeed: [-3, -0.4], outfeed: [0.8, 3] }),
  pin: Object.freeze({ x: -0.455, radius: 0.015, height: 0.12, rimStopX: -0.7 }),
  rim: Object.freeze({ halfHeight: 0.1, boreGap: 0.14, closedGap: 0.1 }),
  arm: Object.freeze({
    position: [0.2, 0, -0.75],
    heading: 1.5708,
    maxGap: 0.2,
    home: Object.freeze({ x: 0.2, y: 1.3, z: 0 }),
    pick: [-0.7, 1.0, 0],
    chuck: [0.2, 1.0, -1.7],
    place: [1.1, 1.0, 0],
    travelY: 1.2,
    // Waypoints: the spec's left/right ones, plus one just outside the door on each side so that
    // the rim (0.45 m across) passes the door opening (x -0.35 to 0.75) without touching a leaf.
    left: [-0.6, 1.2, -0.85],
    right: [1.0, 1.2, -0.85],
    doorLeft: [-0.15, 1.2, -0.9],
    doorRight: [0.55, 1.2, -0.9],
  }),
  cnc: Object.freeze({
    center: [0.2, -1.7],
    parkX: -0.5,
    cutStartX: 0.37,
    cutEndX: 0.525,
    drillX: 0.2,
    cutterDrop: 0.12,
    drillDrop: 0.19,
    doorTravel: 0.55,
    cutTurns: 8,
  }),
  timing: Object.freeze({
    pinRaise: 0.4, door: 3, cut: 27, drill: 16, holeEach: 3.2, wait: 0.5,
    pick: [1.6, 1.0, 1.0, 1.4],
    carryIn: 4,
    set: [1.0, 1.0, 0.8, 1.2],
    take: [2.0, 1.0, 1.0, 1.0],
    carryOut: 4,
    placeOut: [0.9, 0.7, 0.7, 1.2],
  }),
});
