/**
 * ST1 · Tube cutting. Numbers only (from spec.json).
 *
 * Process: an empty tray is pushed out of the magazine onto the belt and stops at x = 0.7. A mitre saw cuts three
 * long tubes into ten short tubes with 30° ends; each slides down a ramp onto the collecting table, whose chains
 * carry the row one place on. A SCARA lays them flat in the tray, goes home, and the tray leaves on the belt to ST2.
 * Station frame: product flows +X, belt on z = 0 at 0.9 m, +Z is the operator side.
 */
export const ST1 = Object.freeze({
  code: 'ST1',
  bounds: Object.freeze({ minX: -2.35, maxX: 2.35, minZ: -1.75, maxZ: 1.75 }),
  walkwayZ: 1.4,
  belt: Object.freeze({ height: 0.9, width: 0.5, start: -0.3, end: 2.35, speed: 0.3, ramp: 0.3 }),
  ports: Object.freeze({ inputAt: [-0.8, 0.9, 0], outputAt: [1.9, 0.9, 0], workX: 0.7 }),
  trayPushDistance: 0.5,
  magazine: Object.freeze({ trays: 4, stackStep: 0.1, plateRestX: -1.21, rodBaseX: -1.25 }),
  // The blade stands upright, across the tube, turned 30° from square: that gives the tubes their slanted ends.
  saw: Object.freeze({ x: 0, z: -0.9, axisY: 1.0, radius: 0.14, restY: 1.23, cutY: 1.105, angle: Math.PI / 2 + Math.PI / 6, clampDrop: 0.06 }),
  rack: Object.freeze({
    stockLength: 1.7, rearStart: -2.25, frontStart: -0.55, axisZ: -0.9, axisY: 1.0,
    // Waiting tubes lie on sloping bars behind the feed line and roll down one place when the first goes in.
    slots: 8, firstZ: -0.97, firstY: 1.03, stepZ: -0.04, stepY: 0.012, hoodZ: -1.19,
  }),
  // What a cut piece slides over: the outfeed strip, the ramp, then the chains on the table.
  slide: Object.freeze({ stripY: 0.984, stripEnd: 0.3, rampEnd: 0.45, tableY: 0.912, rollerSpeed: 0.5, slope: 2.5 }),
  // Where a spent stub goes: over two bars at the front of the saw, then down into the scrap bin.
  scrap: Object.freeze({ lift: 0.035, edgeZ: -0.58, edgeY: 0.948, floorY: 0.2 }),
  table: Object.freeze({ rowPitch: 0.06, firstZ: -0.9, stopX: 1.02 }),
  arm: Object.freeze({
    links: [0.6, 0.5], armHeight: 1.45, maxGap: 0.2, position: [1.35, 0, -0.45],
    home: Object.freeze({ x: 1.3, y: 1.2, z: 0.05, yaw: 0 }), clearY: 1.06, grip: 0.036, open: 0.044,
  }),
  timing: Object.freeze({ approach: 0.6, descend: 0.35, grip: 0.2, lift: 0.35, transfer: 0.8, place: 0.5, release: 0.2 }),
  steps: Object.freeze({ push: 1, trayIn: 5.3, stop: 0.4, load: 3, cut: 3.6, check: 0.4, homeRise: 0.4, homeMove: 0.8, release: 0.4, trayOut: 4.3 }),
  setTotal: 10,
  // Cut order, and the long tube each comes from (0, 1, 2).
  parts: Object.freeze([
    { id: 'TopTube', name: 'Top tube', tube: 0 },
    { id: 'DownTube', name: 'Down tube', tube: 0 },
    { id: 'SeatTube', name: 'Seat tube', tube: 0 },
    { id: 'HeadTube', name: 'Head tube', tube: 1 },
    { id: 'ChainStayL', name: 'Left chain stay', tube: 1 },
    { id: 'ChainStayR', name: 'Right chain stay', tube: 1 },
    { id: 'SeatStayL', name: 'Left seat stay', tube: 2 },
    { id: 'SeatStayR', name: 'Right seat stay', tube: 2 },
    { id: 'ForkLegL', name: 'Left fork leg', tube: 2 },
    { id: 'ForkLegR', name: 'Right fork leg', tube: 2 },
  ]),
});

export const ST1_STATES = Object.freeze({
  IDLE: 'IDLE', INFEED: 'INFEED', CUTTING: 'CUTTING', PLACING: 'PLACING', OUTPUT: 'OUTPUT', HOLDING: 'HOLDING', WAITING: 'WAITING',
});

export const STATE_COLORS = Object.freeze({
  IDLE: '#f2a516', INFEED: '#4fb3e8', CUTTING: '#e3a52b', PLACING: '#5d8de0', OUTPUT: '#39c46a', HOLDING: '#f2a516', WAITING: '#f2a516',
});
