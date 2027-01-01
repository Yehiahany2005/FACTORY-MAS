// ST4 · Parts assembly: the numbers only.
// Process: a painted frame comes in on its overhead hook, leaves the main rail over a free bench and is lowered onto
// the bench's stand, whose jaws take hold of it. A fitting arm fetches the nine parts from the kit rack one by one
// and fits each; while it fetches the next, a second arm with a nutrunner tightens the one just fitted. Then the hook
// comes down again, lifts the bike off the stand and carries it back to the main rail and to the output.
// Station frame: +X flows, the main rail on z = 0, the benches behind it, +Z the operator.

export const BENCH_X = Object.freeze([-3.6, -1.2, 1.2, 3.6]);

export const ST4 = Object.freeze({
  code: 'ST4',
  title: 'Parts Assembly',
  bounds: Object.freeze({ minX: -5, maxX: 5.35, minZ: -2.6, maxZ: 2.25 }),
  walkwayZ: 2.05,
  ports: Object.freeze({
    input: Object.freeze({ at: [-4.53, 0.9, 0], edge: [-5, 0.9, 0] }),
    output: Object.freeze({ at: [4.6, 0.9, 0], edge: [5.35, 0.9, 0] }),
  }),
  // Each bench has its own siding, so a bike on a bench never stands in another one's way.
  rail: Object.freeze({ siding: [[-0.93, 0], [-0.28, -1.05], [0.36, -1.05], [1.0, 0]], radius: 0.3, speed: 0.5, ramp: 0.6 }),
  hook: Object.freeze({ sway: 0.056, under: 0.045 }),
  // The bike's root stands at bench x, `workY`, z; its wheels hang just clear of the floor.
  stand: Object.freeze({ z: -1.05, workY: 0.2, jawBack: 0.11 }),
  fitter: Object.freeze({ dx: -0.31, z: -1.95, ready: { x: -0.72, y: 1.42, z: -1.5, yaw: 0 }, maxGap: 0.16 }),
  // Its nutrunner hangs on a long shaft, so the arm stays above the bike when it works on the far side.
  tightener: Object.freeze({ dx: 0.43, z: -1.92, home: { x: 0.86, y: 1.02, z: -1.31, yaw: 0 }, reach: 0.1, shaft: 0.3 }),
  rack: Object.freeze({ dx: -1.02, z: -1.86, size: [0.74, 0.74], shelf: 0.55, sink: 0.52 }),
  // Seconds of one bike's 600: the frame down on the stand, then one part every `part` seconds, then away.
  times: Object.freeze({
    intake: 10, lower: 19.5, landed: 26, jaws: 27.5, hookFree: 30, hookUp: 36,
    fetch: 9, first: 35, part: 55, fitted: 20, spin: 531, spinEnd: 543, hookDown: 541, hookUnder: 549, hookHolds: 551, jawsOpen: 552.5, lift: 554, hung: 563, output: 580, end: 600,
  }),
  states: Object.freeze({
    IDLE: 'IDLE', INFEED: 'INFEED', ASSEMBLY: 'ASSEMBLY', FASTENING: 'FASTENING', ADJUSTING: 'ADJUSTING', OUTPUT: 'OUTPUT', WAITING: 'WAITING', HOLDING: 'HOLDING',
  }),
  intakeInterval: 150,
  partsPerBike: 10,
});

/**
 * The nine parts in build order.
 *   rack   [x, y, z, yaw°] where the part's origin waits: x from the bench, y above the shelf, z of the station
 *   grasp  where the gripper holds it, in the part's own frame; `turn` the gripper's own turn on it (°); `width` between the pads
 *   via    points the tool passes on its way to the bike: x from the bench, y, z of the station
 *   entry  the last points, as steps away from its place: it goes in from outside, the way its fit allows
 *   leave  how the open gripper backs off
 *   bolts  where the nutrunner works: [x, y, z] in the bike's frame, the heading its socket points along (°), and
 *          how far along x from the bolt it crosses the bike (0 when left out), and at what height
 */
export const PARTS = Object.freeze([
  {
    id: 'RearWheel', name: 'Rear wheel', task: 'Tightening rear axle nuts', rack: [-0.76, 0.252, -1.85, 90], grasp: [0, 0.222, 0], width: 0.05,
    via: [[-0.8, 1.1, -1.34]], entry: [[-0.32, 0, -0.29], [-0.32, 0, 0]], leave: [0, 0.35, 0], bolts: [[-0.5, 0.254, -0.086, -90], [-0.5, 0.254, 0.086, 90, 0.12, 0.76]],
  },
  {
    id: 'FrontWheel', name: 'Front wheel', task: 'Tightening front axle nuts', rack: [-0.95, 0.252, -1.85, 90], grasp: [0, 0.222, 0], width: 0.05,
    via: [[-0.2, 1.15, -1.48], [0.6, 1.0, -1.46]], entry: [[0.3, 0, -0.4], [0.3, 0, 0]], leave: [0, 0.35, 0], bolts: [[0.5, 0.254, -0.086, -90], [0.5, 0.254, 0.086, 90]],
  },
  {
    id: 'Chain', name: 'Chain', task: 'Tensioning the chain', rack: [-1.16, 0.082, -1.85, 90], grasp: [0.23, 0.068, 0], width: 0.011,
    via: [[-0.35, 1.05, -1.5]], entry: [[0, 0.1, -0.2], [0, 0, -0.16]], leave: [0, 0.3, -0.06], bolts: [[0, 0.27, -0.09, -90], [-0.5, 0.254, -0.088, -90]],
  },
  {
    id: 'LeftPedal', name: 'Left pedal', task: 'Tightening left crank bolt', rack: [-1.31, 0.03, -1.6, 0], grasp: [0, 0.002, 0], turn: 90, width: 0.1,
    via: [[-0.3, 1.25, -1.45]], entry: [[0, 0.62, 0.16], [0, 0, 0.16]], leave: [0, 0.62, 0.02], bolts: [[0, 0.27, 0.113, 90], [0, 0.27, 0.113, 90]],
  },
  {
    id: 'RightPedal', name: 'Right pedal', task: 'Tightening right crank bolt', rack: [-1.31, 0.03, -1.86, 0], grasp: [0, 0.002, 0], turn: 90, width: 0.1,
    via: [[-0.4, 1.1, -1.5]], entry: [[0, 0.2, -0.17], [0, 0, -0.17]], leave: [0, 0.35, -0.02], bolts: [[0, 0.27, -0.113, -90], [0, 0.27, -0.113, -90]],
  },
  {
    id: 'RearBrake', name: 'Rear brake', task: 'Tightening rear brake', rack: [-1.2, 0.05, -1.6, 0], grasp: [0, 0.01, 0], width: 0.036,
    via: [[-0.5, 1.15, -1.45]], entry: [[0, 0.32, 0]], leave: [0, 0.35, 0], bolts: [[-0.317, 0.497, -0.02, -90], [-0.317, 0.497, -0.02, -90]],
  },
  {
    id: 'FrontBrake', name: 'Front brake', task: 'Tightening front brake', rack: [-1.2, 0.05, -1.72, 0], grasp: [0.016, 0.01, 0], width: 0.036,
    via: [[0, 1.2, -1.45]], entry: [[0.02, 0.32, 0]], leave: [0.02, 0.35, 0], bolts: [[0.46, 0.545, -0.02, -90], [0.46, 0.545, 0.02, 90]],
  },
  {
    id: 'Seat', name: 'Seat', task: 'Tightening seat clamp', rack: [-1.31, 0.004, -2.07, 90], grasp: [0, 0.138, 0], width: 0.14,
    via: [[-0.5, 1.25, -1.45]], entry: [[0, 0.24, 0]], leave: [0, 0.3, 0], bolts: [[-0.196, 0.628, -0.018, -90], [-0.196, 0.628, -0.018, -90]],
  },
  {
    id: 'Handlebar', name: 'Handlebar', task: 'Tightening handlebar stem', rack: [-1.07, 0.004, -1.86, 90], grasp: [0, 0.236, 0], width: 0.022,
    via: [[-0.1, 1.36, -1.45]], entry: [[0, 0.2, 0]], leave: [0, 0.2, 0], bolts: [[0.424, 0.7, 0, 180], [0.424, 0.7, 0, 180]],
  },
]);
