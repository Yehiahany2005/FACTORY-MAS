// ST4 · Parts assembly: the numbers only.
// Process: a painted frame comes in on the overhead hook, stops over a free bench, and that bench's
// six-axis arm lowers it onto its stand, fits ten parts from its rack (with timed tightening after
// each) and hangs the finished bike back on the hook, which carries it to the output.

export const BENCH_X = Object.freeze([-3.6, -1.1, 1.4, 3.9]);

export const ST4 = Object.freeze({
  code: 'ST4',
  title: 'Parts Assembly',
  bounds: Object.freeze({ minX: -5, maxX: 5, minZ: -2.25, maxZ: 2.25 }),
  walkwayZ: 2.05,
  ports: Object.freeze({
    input: Object.freeze({ at: [-4.6, 0.9, 0], edge: [-5, 0.9, 0] }),
    output: Object.freeze({ at: [4.6, 0.9, 0], edge: [5, 0.9, 0] }),
  }),
  rail: Object.freeze({ underside: 1.86, length: 10, postX: [-4.9, -2.35, 0.15, 2.65, 4.9], postZ: -0.1 }),
  // The bike hangs with its bottom bracket 1.25 m above the floor; its root (under the bracket, at
  // ground level) is then 0.98 m up. The hook frame's origin (the top tube) is 0.31 above the bracket.
  hang: Object.freeze({ bracketY: 1.25, rootY: 0.98, hookRootY: 1.56, hookDx: 0.04, trolleyDx: -0.15 }),
  arm: Object.freeze({ z: 0.65, heading: -0.942, homeDx: -0.55, homeY: 1.2 }),
  stand: Object.freeze({ z: 1.45, workY: 0.35, topY: 0.62 }),
  rack: Object.freeze({ dx: -0.9, z: 0.75 }),
  grip: Object.freeze({ open: 0.12 }),
  // Seconds, from the spec's recipe (3.2 s in all).
  timing: Object.freeze({ approach: 0.6, descend: 0.35, grip: 0.2, lift: 0.35, transfer: 0.8, place: 0.5, release: 0.2 }),
  states: Object.freeze({
    IDLE: 'IDLE', INFEED: 'INFEED', ASSEMBLY: 'ASSEMBLY', FASTENING: 'FASTENING', ADJUSTING: 'ADJUSTING', OUTPUT: 'OUTPUT', WAITING: 'WAITING', HOLDING: 'HOLDING',
  }),
  intakeInterval: 150,
  partsPerBike: 10,
});

/**
 * The ten parts in build order: tool clearance height (station space), via waypoint offsets from
 * the bench (to swing round the arm's base axis), the step that tightens it afterwards and its time.
 * `at`/`yaw`/`grasp`/`gripWidth` are the spec's poses (rack poses are for bench 1 and shift with the bench).
 */
export const PARTS = Object.freeze([
  { id: 'PaintedFrame', name: 'Painted frame', clearY: 1.45, adjust: ['Frame clamped on stand', 30], gap: 0.04, grasp: [0.05, 0.2, 0] },
  { id: 'RearWheel', name: 'Rear wheel', clearY: 1.32, adjust: ['Rear axle nuts tightened', 50], gap: 0.055, grasp: [0, 0.254, 0], start: [-4.45, 0.754, 0.46], startYaw: 90 },
  { id: 'FrontWheel', name: 'Front wheel', clearY: 1.32, adjust: ['Front axle nuts tightened · fork aligned', 50], gap: 0.055, grasp: [0, 0.254, 0], start: [-4.65, 0.754, 0.46], startYaw: 90, viaRel: [-0.6, 1.32, 0.6] },
  { id: 'LeftPedal', name: 'Left pedal', clearY: 1.05, adjust: ['Left pedal threaded in', 45], gap: 0.1, grasp: [0, 0.015, 0], start: [-4.45, 0.515, 0.9] },
  { id: 'RightPedal', name: 'Right pedal', clearY: 1.05, adjust: ['Right pedal threaded in', 45], gap: 0.1, grasp: [0, 0.015, 0], start: [-4.33, 0.515, 0.9] },
  { id: 'Chain', name: 'Chain', clearY: 1.05, adjust: ['Chain looped on sprockets and tensioned', 70], gap: 0.015, grasp: [0, 0.04, 0], start: [-4.65, 0.54, 0.75] },
  { id: 'RearBrake', name: 'Rear brake', clearY: 1.05, adjust: ['Rear brake cable fitted and adjusted', 50], gap: 0.04, grasp: [0, 0.02, 0], start: [-4.75, 0.53, 1.08] },
  { id: 'FrontBrake', name: 'Front brake', clearY: 1.05, adjust: ['Front brake cable fitted and adjusted', 50], gap: 0.04, grasp: [0, 0.02, 0], start: [-4.6, 0.53, 1.08] },
  { id: 'Seat', name: 'Seat', clearY: 1.15, adjust: null, gap: 0.03, grasp: [0, 0.06, 0], start: [-4.7, 0.5, 0.9] },
  { id: 'Handlebar', name: 'Handlebar', clearY: 1.25, adjust: null, gap: 0.05, grasp: [0, 0.04, 0], start: [-4.5, 0.5, 1.25] },
]);
