/**
 * ST1 · Tube cutting. Numbers only (from spec.json).
 *
 * Process: an empty tray is pushed out of the magazine onto the belt and stops at x = 0.7. A mitre saw cuts two
 * long tubes into ten short tubes with 30° ends, which collect in a row on the collecting table. A SCARA lays
 * them flat in the tray (two columns of five), goes home, and the tray leaves on the belt to ST2.
 * Station frame: product flows +X, belt on z = 0 at 0.9 m, +Z is the operator side.
 */
export const ST1 = Object.freeze({
  code: 'ST1',
  bounds: Object.freeze({ minX: -2.35, maxX: 2.35, minZ: -1.75, maxZ: 1.75 }),
  walkwayZ: 1.4,
  belt: Object.freeze({ height: 0.9, width: 0.5, start: -0.3, end: 2.35, speed: 0.3, ramp: 0.3 }),
  ports: Object.freeze({ inputAt: [-0.8, 0.9, 0], outputAt: [1.9, 0.9, 0], workX: 0.7 }),
  trayPushDistance: 0.5,
  magazine: Object.freeze({ trays: 4, stackStep: 0.04, plateRestX: -1.21, rodBaseX: -1.25 }),
  saw: Object.freeze({
    x: 0, z: -0.9, axisY: 1.0, restY: 1.15, cutY: 1.04, angle: Math.PI / 6, clampDrop: 0.06,
  }),
  rack: Object.freeze({
    stockLength: 1.7, rearStart: -2.25, frontStart: -0.55, axisZ: -0.9, axisY: 1.0,
    spareSlots: Object.freeze([{ z: -1.065, y: 0.884 }, { z: -1.035, y: 0.884 }]),
  }),
  table: Object.freeze({ top: 0.9, rowPitch: 0.06, firstZ: -0.9, stopX: 0.93, barRestZ: -0.945, barPush: 0.081 }),
  arm: Object.freeze({
    links: [0.55, 0.5], armHeight: 1.45, maxGap: 0.26, position: [1.2, 0, -0.45],
    home: Object.freeze({ x: 1.2, y: 1.2, z: -0.05, yaw: 0 }), clearY: 1.06, grip: 0.028, open: 0.05,
  }),
  timing: Object.freeze({ approach: 0.6, descend: 0.35, grip: 0.2, lift: 0.35, transfer: 0.8, place: 0.5, release: 0.2 }),
  steps: Object.freeze({ push: 1, trayIn: 5.3, stop: 0.4, load: 3, cut: 3.9, check: 0.4, homeRise: 0.4, homeMove: 0.8, release: 0.4, trayOut: 4.3 }),
  setTotal: 10,
  // Cut order, the long tube each comes from (0: tube 1, 1: tube 2), the start pose on the table (station frame) and the tray pose (tray frame).
  parts: Object.freeze([
    { id: 'TopTube', name: 'Top tube', tube: 0, start: [0.76, 0.914, -0.36], end: [-0.2, 0.026, -0.12] },
    { id: 'DownTube', name: 'Down tube', tube: 0, start: [0.76, 0.914, -0.42], end: [-0.2, 0.026, -0.06] },
    { id: 'SeatTube', name: 'Seat tube', tube: 0, start: [0.79, 0.914, -0.48], end: [-0.2, 0.026, 0] },
    { id: 'HeadTube', name: 'Head tube', tube: 0, start: [0.86, 0.914, -0.54], end: [-0.2, 0.026, 0.06] },
    { id: 'ChainStayL', name: 'Left chain stay', tube: 0, start: [0.77, 0.914, -0.6], end: [-0.2, 0.026, 0.12] },
    { id: 'ChainStayR', name: 'Right chain stay', tube: 1, start: [0.77, 0.914, -0.66], end: [0.2, 0.026, -0.12] },
    { id: 'SeatStayL', name: 'Left seat stay', tube: 1, start: [0.78, 0.914, -0.72], end: [0.2, 0.026, -0.06] },
    { id: 'SeatStayR', name: 'Right seat stay', tube: 1, start: [0.78, 0.914, -0.78], end: [0.2, 0.026, 0] },
    { id: 'ForkLegL', name: 'Left fork leg', tube: 1, start: [0.76, 0.914, -0.84], end: [0.2, 0.026, 0.06] },
    { id: 'ForkLegR', name: 'Right fork leg', tube: 1, start: [0.76, 0.914, -0.9], end: [0.2, 0.026, 0.12] },
  ]),
});

export const ST1_STATES = Object.freeze({
  IDLE: 'IDLE', INFEED: 'INFEED', CUTTING: 'CUTTING', PLACING: 'PLACING', OUTPUT: 'OUTPUT', HOLDING: 'HOLDING', WAITING: 'WAITING',
});

export const STATE_COLORS = Object.freeze({
  IDLE: '#f2a516', INFEED: '#4fb3e8', CUTTING: '#e3a52b', PLACING: '#5d8de0', OUTPUT: '#39c46a', HOLDING: '#f2a516', WAITING: '#f2a516',
});
