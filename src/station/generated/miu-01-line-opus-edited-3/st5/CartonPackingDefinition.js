// src/station/generated/miu-01-line-opus-edited-3/st5/CartonPackingDefinition.js
/**
 * ST5 · Carton packing (MIU 01 toy car line), built from spec.json.
 *
 * Station frame, metres / seconds: product flows along +X, Z = 0 is the belt centre line, +Z is
 * the operator side, Y is up and the floor is y = 0.
 *
 * Per carton: the erector behind the belt takes a flat blank from its magazine, opens it in the
 * forming frame and pushes the open carton along the transfer plate onto the carton belt at
 * x = 0. Four boxed cars gather on the infeed belt and are indexed to their pick places against
 * the stop bar. The overhead gantry packs them 2 wide by 2 high; the carton then rides through
 * the flap folder (x = 1.0) and the tape sealer (x = 1.6) and leaves at x = 2.0.
 */
export const CARTON_PACKING = {
  code: 'ST5',
  title: 'Carton packing',
  color: '#8a6a45',
  bounds: { minX: -2.35, maxX: 2.35, minZ: -1.6, maxZ: 1.9 },
  walkwayZ: 1.3,
  beltHeight: 0.9,
  beltWidth: 0.22,
  ports: {
    input: { at: [-2.28, 0.9, 0], edge: [-2.35, 0.9, 0] },
    output: { at: [2, 0.9, 0], edge: [2.35, 0.9, 0] },
  },
  infeed: {
    from: -2.35,
    to: -0.95,
    stopBarX: -0.96,
    // Pick places of boxed cars 1…4 (front first), and where they gather before indexing.
    pickX: [-1.05, -1.25, -1.45, -1.65],
    gather: 0.55, // the gathered boxes stand this far upstream of their pick places
    entryX: -2.28, // where a box joins the station (its rear end on the input edge)
  },
  cartonBelt: { from: -0.75, to: 2.35, railCut: [-0.15, 0.15] },
  // Carton unit origin (its underside centre) at each stop along the carton belt.
  carton: { formZ: -0.77, workX: 0, folderX: 1, sealerX: 1.6, outX: 2 },
  belt: { speed: 0.2, ramp: 0.3 },
  erector: {
    magazine: { center: [0, 0.9, -1.04], size: [0.36, 0.3, 0.17], blanks: 10 },
    frame: { center: [0, 0.98, -0.77], opening: [0.19, 0.2], bar: 0.02 },
    arm: { pivot: [0.16, 1.12, -0.95], length: 0.3, swing: 0.6, dip: 0.02 },
    pusher: { size: [0.15, 0.15, 0.005], y: 0.98 },
  },
  gantry: {
    x: [-1.7, 0.4],
    z: [-0.4, 0.4],
    beamY: 2.3,
    maxGap: 0.2,
    home: { x: -0.65, y: 1.75, z: 0, yaw: 0 },
  },
  // Boxed car: a box 0.08 (x) × 0.07 × 0.15 (z) in its own frame; on the belt it lies yaw 90°.
  box: { height: 0.07, centerY: 0.935, pickYaw: Math.PI / 2 },
  // The spec's openGap is 0.16 (0.184 m across the fingers), wider than the carton's 0.176 m
  // inside: opened to 0.152 the fingers (0.176 m) just fit (see NOTES.md).
  grip: { gap: 0.15, open: 0.152 },
  travelHeight: 0.28,
  folder: {
    x: 1,
    paddle: { out: 0.14, in: 0.07, y: 1.08 },
    arm: { pivotY: 1.18, pivotZ: 0.23, length: 0.161, swing: 1.052 },
  },
  sealer: {
    x: 1.6,
    rollY: 1.15,
    drop: 0.026,
    applicatorX: -0.075, // applicator roller, relative to the roll (it trails the roll)
    runFrom: 1.59,
    runTo: 1.76,
  },
  timing: {
    // Erecting (20 s): take a blank 3, carry it 2, open 3, fold and lock the bottom 6, push 6.
    erect: { take: 3, carry: 2, open: 3, fold: 6, push: 5, retract: 1 },
    boxWait: 113.5,
    wait: 0.5,
    index: 4.3,
    hold: 2,
    pick: { approach: 0.6, descend: 0.35, grip: 0.2, lift: 0.35, transfer: 0.8, place: 0.5, release: 0.2 },
    rise: 0.5,
    home: 1.0,
    toFolder: 5.3,
    fold: { paddles: 2, arms: 2.5, open: 1.5 },
    toSealer: 3.3,
    tape: { down: 1.5, run: 4, cut: 1, back: 2.5 },
    release: 2.3,
  },
  boxesPerCarton: 4,
};

export const CARTON_STATES = Object.freeze({
  IDLE: 'IDLE',
  ERECTING: 'ERECTING',
  WAITING_BOXES: 'WAITING_BOXES',
  INFEED: 'INFEED',
  PACKING: 'PACKING',
  FOLDING: 'FOLDING',
  SEALING: 'SEALING',
  OUTPUT: 'OUTPUT',
  HOLDING: 'HOLDING',
});

export const CARTON_STATE_COLORS = Object.freeze({
  IDLE: '#f2a516',
  ERECTING: '#8a6a45',
  WAITING_BOXES: '#f2a516',
  INFEED: '#4fb3e8',
  PACKING: '#e3a52b',
  FOLDING: '#5d8de0',
  SEALING: '#d6e4ec',
  OUTPUT: '#39c46a',
  HOLDING: '#f2a516',
});
