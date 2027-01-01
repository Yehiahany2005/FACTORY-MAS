// ST5 · Brake testing. The numbers of the station, from spec.json (metres, seconds, radians).
// Process: a bike hanging on the overhead hook is carried to the test stand, lowered onto four
// rollers and clamped by the frame; the rollers spin both wheels to 10 km/h, the front and then
// the rear brake are squeezed until the wheel stops, a green light shows, the hook goes up and
// runs on empty and a worker rolls the bike out to storage.
export const TEST = {
  code: 'ST5',
  title: 'Brake Testing',
  color: '#2f9e5a',
  bounds: { minX: -2.35, maxX: 2.35, minZ: -1.7, maxZ: 1.8 },
  ports: {
    input: { at: [-1.6, 0.9, 0], edge: [-2.35, 0.9, 0] },
    output: { at: [1.55, 0.9, 0], edge: [2.35, 0.9, 0] },
  },
  takes: 'assembled',
  gives: 'tested',
  rail: { portals: [-2.1, 0.65, 1.62], beamY: 2.43 },
  // The line's own hook brings the bike, lowers it, and runs on empty into the hook return.
  hoist: { startX: -1.56, endX: 0.04, returnX: 2.06, bikeBehind: 0.04, hookToBike: 0.58, under: 0.045, sway: 0.056 },
  hookReturn: { x0: 1.76, x1: 2.32, y0: 1.7, y1: 2.42, z: 0.2 },
  bike: { hangY: 1.22, standY: 0.08, wheelRadius: 0.254 },
  stand: { deck: [1.6, 0.06, 1.1], rollerX: [-0.59, -0.41, 0.41, 0.59], rollerRadius: 0.047, wheelX: [-0.5, 0.5] },
  clamp: { x: -0.108, z: 0.27, y: 0.55, open: 0.12, closed: 0.018 },
  squeezer: { at: { rear: [-0.317, 0.517], front: [0.46, 0.565] }, z: 0.5, retracted: 0.21, touch: 0.019 },
  wheelOmega: 11, // rad/s: about 106 rpm, 10 km/h
  rollerRatio: 1.5, // drawn roller speed per wheel speed (the real ratio would alias on screen)
  exit: { deckEdge: 0.8, floorX: 1.0, rollX: 1.55, rollersY: 0.09, deckY: 0.06 },
  timing: { wait: 0.5 },
  stepOrder: [
    ['hook-in', 'INFEED', 'Hook conveyor bringing bike to stand', 5.63, { hoist: 'TRAVEL', clamps: 'OPEN', rollers: 'STOPPED', brake: 'OFF', lamp: 'OFF', wheelRpm: 0, brakes: 0 }],
    ['locate', 'INFEED', 'Bike stopped over the stand', 0.37, { hoist: 'HOLDING' }],
    ['lower', 'LOWERING', 'Hoist lowering bike onto stand', 6, { hoist: 'LOWERING' }],
    ['clamp', 'LOWERING', 'Clamping bike frame · hook freed', 4, { hoist: 'HOLDING', clamps: 'CLOSED' }],
    ['spin-up', 'SPINNING', 'Rollers spinning wheels up', 14, { rollers: 'RUNNING' }],
    ['spin-test', 'SPINNING', 'Wheels at test speed · speed check', 36, {}],
    ['brake-front', 'BRAKING', 'Applying front brake', 11, { brake: 'FRONT' }],
    ['brake-rear', 'BRAKING', 'Applying rear brake', 11, { brake: 'REAR' }],
    ['green', 'APPROVED', 'Green light on · bike passed', 6, { brake: 'OFF', rollers: 'STOPPED', lamp: 'GREEN', wheelRpm: 0 }],
    ['release', 'OUTPUT', 'Releasing bike · clamps open', 4, { clamps: 'OPEN' }],
    ['hoist-up', 'OUTPUT', 'Hoist lifting empty hook', 5, { hoist: 'RAISING' }],
    ['hoist-back', 'OUTPUT', 'Empty hook running on to the hook return', 3, { hoist: 'RETURN' }],
    ['worker', 'OUTPUT', 'Worker taking over the bike', 6, { hoist: 'IDLE' }],
    ['roll-out', 'OUTPUT', 'Worker rolling bike out to storage', 8, { lamp: 'OFF' }],
  ],
};

export const TEST_STATES = Object.freeze({
  IDLE: 'IDLE', INFEED: 'INFEED', LOWERING: 'LOWERING', SPINNING: 'SPINNING', BRAKING: 'BRAKING',
  APPROVED: 'APPROVED', OUTPUT: 'OUTPUT', WAITING: 'WAITING', HOLDING: 'HOLDING',
});
