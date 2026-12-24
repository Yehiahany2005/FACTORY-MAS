// ST3 · Painting and inspection: the numbers of the station (metres, seconds).
// Process: every 60 s machine cycle all tables advance one position (7 s), two arms spray the table
// in the booth (40 s), a camera checks the table at the end of the tunnel (6.7 s), a diverter
// is set (2 s) and the table leaves to the accumulation conveyor or the reject lane (4.3 s).
export const ST3 = Object.freeze({
  code: 'ST3',
  title: 'Painting & Inspection',
  bounds: Object.freeze({ minX: -2.5, maxX: 15.7, minZ: -2.25, maxZ: 2.25 }),
  beltHeight: 0.85,
  ports: Object.freeze({
    input: Object.freeze({ at: Object.freeze([-1.7, 0.85, 0]), edge: Object.freeze([-2, 0.85, 0]) }),
    output: Object.freeze({ at: Object.freeze([14.75, 0.85, 0]), edge: Object.freeze([15.7, 0.85, 0]) }),
  }),
  slots: Object.freeze({ input: -1.7, booth: 0, tunnel: Object.freeze([2.85, 4.55, 6.25, 7.95, 9.65]), camera: 11.35, accum: Object.freeze([13.05, 14.75]) }),
  lane: Object.freeze({ x: 11.35, z: 0.95 }),
  conveyor: Object.freeze({ speed: 0.425, ramp: 0.3, advanceDistance: 2.85, leaveDistance: 1.7 }),
  timing: Object.freeze({ advance: 7, spray: 40, inspect: 6.7, gate: 2, leave: 4.3, wait: 0.5 }),
  spray: Object.freeze({
    y: 1.9,
    homeZ: 0.3,
    xEnd: 0.85,
    rows: Object.freeze([0.35, 0.25, 0.15, 0.05]),
    corner: Object.freeze({ x: 0.95, z: 0.55 }),
    coneLength: 1.1,
    coneWidth: 0.5,
    tilt: (40 * Math.PI) / 180,
  }),
  gate: Object.freeze({ restFront: -0.55, travel: 1.1 }),
  rejectEvery: 33,
  stateColors: Object.freeze({ INFEED: '#4fb3e8', SPRAYING: '#a56a3a', INSPECTING: '#d6e4ec', OUTPUT: '#39c46a', WAITING: '#f2a516', IDLE: '#f2a516' }),
});

export const ST3_STATES = Object.freeze({ IDLE: 'IDLE', INFEED: 'INFEED', SPRAYING: 'SPRAYING', INSPECTING: 'INSPECTING', OUTPUT: 'OUTPUT', WAITING: 'WAITING' });
