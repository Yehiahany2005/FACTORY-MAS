// ST2 · Frame welding: the numbers. Three six-axis arms (A, B, C) each take a tube tray from the
// belt, load six tubes into their own jig, weld six joints, hang the frame on the overhead hook
// and send it to the output. Station frame: flow +X, belt on z = 0, front (+Z) is the operator.
export const ST2 = Object.freeze({
  code: 'ST2',
  title: 'Frame welding',
  bounds: Object.freeze({ minX: -4.5, maxX: 4.5, minZ: -2.25, maxZ: 2.25 }),
  ports: Object.freeze({ input: { at: [-3.9, 0.9, 0], edge: [-4.5, 0.9, 0] }, output: { at: [4.4, 0.9, 0], edge: [4.5, 0.9, 0] } }),
  belt: Object.freeze({ height: 0.9, width: 0.5, speed: 0.3, ramp: 0.35, from: -4.4, to: 3.6 }),
  // Jig frame (the product's frame while welding): origin at armX + 0.55, table top 0.3, z = -1.2.
  cells: Object.freeze([
    { id: 'A', n: 1, armX: -3 },
    { id: 'B', n: 2, armX: 0 },
    { id: 'C', n: 3, armX: 3 },
  ]),
  arm: Object.freeze({ z: -0.8, heading: -Math.PI / 2, maxGap: 0.2, homeDx: -0.55, homeY: 1.25, homeZ: -1.0 }),
  jig: Object.freeze({ dx: 0.55, tableTop: 0.3, z: -1.2 }),
  tray: Object.freeze({ trayZ: 1.2, foamY: 0.63, tubeY: 0.658 }),
  grip: Object.freeze({ gap: 0.035, open: 0.065 }),
  clearY: 1.3,
  // Arm-relative waypoint the loaded tube swings round (keeps moves away from the base axis).
  waypoint: Object.freeze({ dx: 0.75, z: -0.25 }),
  // Weld points in the jig frame (x, y), one per joint.
  joints: Object.freeze([
    { name: 'bottom bracket', at: [0, 0.2] },
    { name: 'rear stay', at: [-0.12, 0.2] },
    { name: 'seat cluster', at: [-0.12, 0.62] },
    { name: 'top tube to head tube', at: [0.42, 0.62] },
    { name: 'down tube to head tube', at: [0.36, 0.46] },
    { name: 'fork to head tube', at: [0.44, 0.46] },
  ]),
  torchOffset: 0.12,
  gripPoint: Object.freeze([-0.02, 0.62, 0]),
  hook: Object.freeze({ rail: 1.8, hung: 1.42, travel: 1.62, railEnd: 4.1, outAt: [4.4, 0.9, 0], z: -1.2 }),
  timing: Object.freeze({ clear: 0.2, approach: 0.6, descend: 0.35, grip: 0.2, lift: 0.35, transfer: 0.8, place: 0.5, release: 0.2 }),
  intake: 14,
  between: 150,
  weld: 61.4,
  tubes: Object.freeze(['SeatTube', 'RearStay', 'DownTube', 'TopTube', 'HeadTube', 'ForkTube']),
  tubeNames: Object.freeze({ SeatTube: 'Seat tube', RearStay: 'Rear stay', DownTube: 'Down tube', TopTube: 'Top tube', HeadTube: 'Head tube', ForkTube: 'Fork tube' }),
  colors: Object.freeze({ IDLE: '#f2a516', INFEED: '#4fb3e8', LOADING: '#e3a52b', WELDING: '#7fc8ff', HANGING: '#5d8de0', OUTPUT: '#39c46a', WAITING: '#f2a516', HOLDING: '#f2a516' }),
});

export const ST2_STATES = Object.freeze({ IDLE: 'IDLE', INFEED: 'INFEED', LOADING: 'LOADING', WELDING: 'WELDING', HANGING: 'HANGING', OUTPUT: 'OUTPUT', WAITING: 'WAITING', HOLDING: 'HOLDING' });
