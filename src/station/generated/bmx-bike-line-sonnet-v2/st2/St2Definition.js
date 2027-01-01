// ST2 · Frame welding: the numbers. Three identical cells. In each, a SCARA arm loads the ten cut tubes (and two
// small turned parts from a bin) into a fixture that lies flat, where swing clamps hold every tube as it is laid
// in; a six-axis robot with only a welding torch then welds the six joints from above; the fixture tips the frame
// upright, a hook comes down, takes it by the top tube, and carries it along the overhead rail to the output.
// Station frame: flow +X, tray belt on z = 0, front (+Z) is the operator, the rail above z = -0.9.
import { CUT_TUBES, SMALL_PARTS } from '../product/index.js';

const DEG = Math.PI / 180;

export const ST2 = Object.freeze({
  code: 'ST2',
  title: 'Frame welding',
  bounds: Object.freeze({ minX: -4.5, maxX: 4.95, minZ: -2.6, maxZ: 2.25 }),
  ports: Object.freeze({ input: { at: [-3.9, 0.9, 0], edge: [-4.5, 0.9, 0] }, output: { at: [4.4, 0.9, 0], edge: [4.95, 0.9, 0] } }),
  belt: Object.freeze({ height: 0.9, width: 0.5, speed: 0.3, ramp: 0.35, from: -4.4, to: 3.6, trayExit: 4.06, exitSpeed: 0.6 }),
  // x = the middle of the frame (its bottom bracket) on the cell's fixture.
  cells: Object.freeze([{ id: 'A', n: 1, x: -2.8 }, { id: 'B', n: 2, x: 0.2 }, { id: 'C', n: 3, x: 3.2 }]),
  loader: Object.freeze({ dx: -0.35, z: -0.5, links: [0.6, 0.55], armHeight: 1.35, maxGap: 0.16, open: 0.044, grip: 0.036, home: { x: -0.2, y: 1.15, z: -0.06 }, clearY: 1.12 }),
  welder: Object.freeze({ z: -1.95, home: { x: 0.05, y: 1.45, z: -1.66, yaw: 0 }, clear: 0.16 }),
  bin: Object.freeze({ dx: -0.97, z: -0.62, top: 0.85, spots: { BracketShell: -0.06, ForkCrown: 0.06 } }),
  // The fixture turns about this axis, which lies in the frame's own plane, `below` under the bottom bracket.
  jig: Object.freeze({ axisY: 0.9, z: -0.9, below: 0.1, plate: -0.15 }),
  // The hook rail: straight above the fixtures, then across to the line's middle.
  rail: Object.freeze({ corners: [[-4.45, -0.9], [3.45, -0.9], [4.15, 0], [4.95, 0]], radius: 0.3, storeX: -4.24, speed: 0.48, ramp: 0.5 }),
  hook: Object.freeze({ onTube: 0.04, sway: 0.056, under: 0.045 }),
  // Seconds within one frame's 450: when each part of the work happens.
  times: Object.freeze({ intake: 14, item: 10, weld: 138, joint: 43, tilt: 400, hookLeaves: 290, hookDown: 406, unclamp: 413.5, foldBack: 415.5, lift: 417.2, output: 433, end: 450 }),
  between: 150,
  // Loading order: what lies lowest first, each held before the next comes. (A number: gripped that far from its middle.)
  loading: Object.freeze([
    ['BracketShell', 'Bracket shell'], ['SeatTube', 'Seat tube'], ['DownTube', 'Down tube'], ['TopTube', 'Top tube'], ['HeadTube', 'Head tube', 0.028], ['ForkCrown', 'Fork crown'],
    ['ChainStayR', 'Right chain stay'], ['SeatStayR', 'Right seat stay'], ['ForkLegR', 'Right fork leg'],
    ['ChainStayL', 'Left chain stay'], ['SeatStayL', 'Left seat stay'], ['ForkLegL', 'Left fork leg'],
  ]),
  // Welding: for each joint (JOINTS, in order) the side the torch comes from at each bead, in degrees in the frame's plane.
  torchFrom: Object.freeze([[75, 85, 62], [-180, -180, -90, -90], [60, 172, 172], [130], [-123], [0, 8, 8]].map((list) => list.map((a) => a * DEG))),
  colors: Object.freeze({ IDLE: '#f2a516', INFEED: '#4fb3e8', LOADING: '#e3a52b', WELDING: '#7fc8ff', HANGING: '#5d8de0', OUTPUT: '#39c46a', WAITING: '#f2a516', HOLDING: '#f2a516' }),
});

/**
 * The fixture's clamps, along the tubes: `at` metres from the tube's middle, `side` +1 / -1 which side the pivot
 * stands. 'over' presses on a tube; 'bridge' presses on a lower tube and carries the upper one that lies above it.
 */
export const CLAMPS = Object.freeze([
  { tube: 'SeatTube', at: 0.1, side: 1, kind: 'over' },
  { tube: 'DownTube', at: 0.09, side: -1, kind: 'over' },
  { tube: 'TopTube', at: 0.13, side: 1, kind: 'over' },
  { tube: 'TopTube', at: -0.17, side: 1, kind: 'over' },
  { tube: 'HeadTube', at: 0.063, side: -1, kind: 'over' },
  { tube: 'ChainStayR', at: -0.1, side: -1, kind: 'bridge' },
  { tube: 'ChainStayR', at: 0.13, side: -1, kind: 'bridge' },
  { tube: 'SeatStayR', at: -0.12, side: 1, kind: 'bridge' },
  { tube: 'SeatStayR', at: 0.12, side: 1, kind: 'bridge' },
  { tube: 'ForkLegR', at: -0.07, side: 1, kind: 'bridge' },
  { tube: 'ForkLegR', at: 0.07, side: 1, kind: 'bridge' },
  { tube: 'ChainStayL', at: 0.06, side: -1, kind: 'over' },
  { tube: 'SeatStayL', at: -0.06, side: 1, kind: 'over' },
  { tube: 'ForkLegL', at: 0.1, side: -1, kind: 'over' },
]);

/** Where the fixture's V-blocks stand under the tubes that lie directly in it. */
export const RESTS = Object.freeze([
  ['SeatTube', -0.07], ['SeatTube', 0.13], ['DownTube', -0.14], ['DownTube', 0.14], ['TopTube', -0.2], ['TopTube', 0.19], ['HeadTube', -0.06], ['HeadTube', 0.05],
  ['ChainStayR', -0.17], ['ChainStayR', 0.17], ['SeatStayR', -0.16], ['SeatStayR', 0.16], ['ForkLegR', -0.1], ['ForkLegR', 0.1],
].map(([tube, at]) => ({ tube, at })));

/** A tube or small part in the bike frame: its middle, the angle it lies at, and the point `along` metres on. */
export function inFrame(id) {
  const tube = CUT_TUBES.find((entry) => entry.id === id);
  const small = SMALL_PARTS.find((entry) => entry.id === id);
  const at = tube ? tube.inFrame.at : small.at;
  const angle = tube ? tube.inFrame.angle : 0;
  return { at, angle, point: (along, aside = 0) => [at[0] + Math.cos(angle) * along - Math.sin(angle) * aside, at[1] + Math.sin(angle) * along + Math.cos(angle) * aside, at[2]] };
}

export const ST2_STATES = Object.freeze({ IDLE: 'IDLE', INFEED: 'INFEED', LOADING: 'LOADING', WELDING: 'WELDING', HANGING: 'HANGING', OUTPUT: 'OUTPUT', WAITING: 'WAITING', HOLDING: 'HOLDING' });
