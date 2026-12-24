// ST1 · Tabletop preparation: numbers only (from spec.json).
// A table rolls in on the roller conveyor, stops against the stop pin, the side clamps locate it,
// the gantry's drill head drills four holes in order, the clamps open and the table rolls out.
export const ST1 = Object.freeze({
  code: 'ST1',
  title: 'Tabletop preparation',
  bounds: { minX: -2.2, maxX: 2.2, minZ: -1.5, maxZ: 1.6 },
  beltHeight: 0.85,
  ports: { input: { at: [-0.9, 0.85, 0], edge: [-2.2, 0.85, 0] }, output: { at: [0.9, 0.85, 0], edge: [2.2, 0.85, 0] } },
  conveyor: { speed: 0.15, ramp: 0.4, distance: 0.9, rollerRadius: 0.06 / 2, rollerLength: 0.95, rollerCount: 44, rollerX0: -2.14, rollerPitch: 0.1 },
  stop: { x: 0.812, topUp: 0.93, topDown: 0.8 },
  clamp: { openFace: 0.47, closedFace: 0.4, y: 0.87, padLength: 0.2, cylinderZ: [0.53, 0.65] },
  gantry: { x: [-0.8, 0.8], z: [-0.4, 0.4], beamY: 2.3, minToolY: 0.8, toolLength: 0.3, home: { x: 0, y: 1.75, z: 0, yaw: 0 } },
  drill: { travelY: 1.05, surfaceY: 0.89, bottomY: 0.855, spinRate: 60, phases: [2.2, 0.9, 2.9, 1.0, 0.5] },
  holeCount: 4,
  extractor: { position: [1.55, 0, -0.95] },
  panel: { position: [-1.55, 0, 0.95], yaw: 17.2 },
  stackLight: { position: [1.95, 0, -0.55] },
  timing: { stop: 0.3, locate: 0.5, home: 1, release: 0.4, wait: 0.5 },
});

export const ST1_STATES = Object.freeze({ IDLE: 'IDLE', INFEED: 'INFEED', DRILLING: 'DRILLING', OUTFEED: 'OUTFEED', WAITING: 'WAITING', HOLDING: 'HOLDING' });
