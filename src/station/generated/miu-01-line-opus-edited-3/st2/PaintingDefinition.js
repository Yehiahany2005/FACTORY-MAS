// src/station/generated/miu-01-line-opus-edited-3/st2/PaintingDefinition.js
/**
 * ST2 · Painting (MIU 01 toy car line). A gray car body arrives on the infeed belt; a diverter
 * sends it sideways to one of two paint booths (rear booth 1 at z = -1, front booth 2 at z = +1),
 * which work at the same time, each on a body of its own. The booth closes its tunnel doors, sprays the red base coat, lets it dry, sprays
 * the two white stripes and prints MIU 01 on the roof, checks the finish and opens. A merge
 * section brings the painted body back to the outfeed belt and the output port.
 *
 * Station frame, metres / seconds: flow along +X, belt centre line z = 0, +Z the operator side.
 */
export const PAINTING = Object.freeze({
  code: 'ST2',
  title: 'Painting',
  color: '#c8321e',
  bounds: { minX: -2.35, maxX: 2.35, minZ: -2.3, maxZ: 2.3 },
  walkwayZ: 1.85,
  beltHeight: 0.9,
  beltWidth: 0.22,
  ports: {
    input: { at: [-1.9, 0.9, 0], edge: [-2.35, 0.9, 0] },
    output: { at: [1.9, 0.9, 0], edge: [2.35, 0.9, 0] },
  },
  infeed: { from: -2.35, to: -1.36 },
  outfeed: { from: 1.36, to: 2.35 },
  diverterX: -1.2,
  mergerX: 1.2,
  boothZ: [-1, 1],
  boothBelt: { from: -1.04, to: 1.04 },
  paintX: 0,
  travel: { speed: 0.2, ramp: 0.3, distance: 2.9 },
  booth: {
    postX: 0.65, postZ: 0.475, height: 1.7, roofY: 1.68,
    wallBottom: 0.95, endWallBottom: 1.05, wallTop: 1.65,
    door: { size: [0.01, 0.15, 0.26], x: 0.665, open: 1.25, closed: 0.975 },
    railZ: 0.4, railX: 0.55, railY: 1.55,
    headGap: 0.12, headLowY: 1.05, raise: 0.05,
    reach: { x: 0.08, z: 0.04 },
    fittingX: [-0.2, 0.2], fittingY: 1.5,
  },
  tanks: { z: [-1.65, 1.65], x: [-0.2, 0.2], size: [0.24, 0.5, 0.18] },
  pusher: { push: 0.12, back: 0.2 },
  timing: {
    divert: 0.4,
    doors: 2,
    redCoat: 40,
    redDry: 10,
    stripes: 22,
    roofText: 12,
    finishCheck: 3.6,
    release: 0.4,
    rejectTakeoff: 3,
    wait: 0.5,
    supply: 60, // alone: seconds between two new bodies
  },
  layerTotal: 3,
  // The car (product frame): body length, roof text and stripe extents along X.
  car: { halfLength: 0.06, textHalf: 0.025 },
});

export const PAINT_STATES = Object.freeze({
  IDLE: 'IDLE',
  INFEED: 'INFEED',
  PAINTING: 'PAINTING',
  DRYING: 'DRYING',
  STRIPING: 'STRIPING',
  PRINTING: 'PRINTING',
  OUTPUT: 'OUTPUT',
  WAITING: 'WAITING',
  HOLDING: 'HOLDING',
});

export const STATE_COLORS = Object.freeze({
  IDLE: '#f2a516', INFEED: '#4fb3e8', PAINTING: '#d93b2b', DRYING: '#d6e4ec', STRIPING: '#f2f2f2',
  PRINTING: '#e3a52b', OUTPUT: '#39c46a', WAITING: '#f2a516', HOLDING: '#f2a516',
});
