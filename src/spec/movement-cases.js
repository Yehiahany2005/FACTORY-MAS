/*
 * Station documents with their movement and solid pieces written in by hand, for the tests of
 * checkMovement.js (30 December 2026). The original documents are not changed: each case copies one
 * and adds to the copy, only from what that document itself says.
 *
 *   CASES[name]()  → a station document
 */
import { inspectionSpec } from '../../agent/line-builder/inspection-station.mjs';
import bmxSt2 from './test-data/bmx-st2-first.json';
import bmxSt5 from './test-data/bmx-st5-first.json';
import miuSt2 from '../station/generated/miu-01-line-opus/st2/spec.json';
import rimSt1 from '../station/generated/rim-line-sonnet/st1/spec.json';
import rimSt2 from '../station/generated/rim-line-sonnet/st2/spec.json';
import rimLine from '../station/generated/rim-line-sonnet/line/line-spec.json';
import tableSt1 from '../station/generated/dining-table-line-sonnet/st1/spec.json';
import printerSt2 from '../station/printer-line/st2-frame/spec.json';

export const box = (id, name, size, at, more = {}) => ({ id, name, shape: 'box', size, at, ...more });
export const rod = (id, name, size, at, more = {}) => ({ id, name, shape: 'cylinder', size, at, ...more });
export const belt = (id, name, size, at) => box(id, name, size, at, { holds: 'rests', carries: { how: 'over', along: ['x'] } });
export const stay = (what, from, ...start) => ({ what, from, heldBy: { start } });
export const move = (what, from, to, movedBy, heldBy, more = {}) => ({ what, from, to, movedBy, heldBy, ...more });
export const set = (piece, to, when = 'before') => ({ piece, to, when });

/** A copy of a document with fields added: to the product, to equipment and tools by id, to steps by id. */
export function added(base, { product = {}, pieces = {}, tools = {}, steps = {}, edit = null }) {
  const spec = structuredClone(base);
  Object.assign(spec.products[0], product);
  const named = (list, id) => { const found = list.find((item) => item.id === id); if (!found) throw new Error(`the document has no '${id}'`); return found; };
  edit?.(spec);
  Object.entries(pieces).forEach(([id, own]) => { named(spec.equipment, id).pieces = own; });
  Object.entries(tools).forEach(([id, own]) => Object.assign(named(spec.equipment.flatMap((item) => item.tools ?? []), id), own));
  Object.entries(steps).forEach(([id, own]) => Object.assign(named(spec.process.steps, id), own));
  return spec;
}

// ---- Rims ST2: painting on a turntable ------------------------------------------------------------

const RIM = { center: [0, 0.1, 0], pieces: [{ shape: 'cylinder', size: [0.45, 0.2, 0.45], at: [0, 0.1, 0] }] };
const IN_RIM = { enters: { what: 'CarRim', along: 'y' } };
const jaws = (radius, y, size, [x, z], stroke) => [90, 210, 330].map((degrees, i) => {
  const at = (r) => [x + r * Math.cos((degrees * Math.PI) / 180), y, z + r * Math.sin((degrees * Math.PI) / 180)];
  return box(`Jaw${i + 1}`, `Clamp jaw ${i + 1}`, size, at(radius), { position: 'in', positions: [{ id: 'out', at: at(radius + stroke) }], holds: 'clamps', grips: 'out', ...IN_RIM });
});
const JAWS = ['Jaw1', 'Jaw2', 'Jaw3'];
const door = (id, x) => [
  box(`${id}Lintel`, 'Fixed lintel', [0.1, 1.2, 0.9], [x, 2, 0]),
  box(`${id}Panel`, 'Door panel', [0.04, 0.48, 0.9], [x, 1.16, 0], { position: 'closed', positions: [{ id: 'open', at: [x, 1.64, 0] }] }),
];
const rimSt2Pieces = {
  InfeedBelt: [belt('InfeedTop', 'Infeed belt top', [2.35, 0.05, 0.55], [-1.575, 0.875, 0])],
  OutfeedBelt: [belt('OutfeedTop', 'Outfeed belt top', [2.35, 0.05, 0.55], [1.575, 0.875, 0])],
  Turntable: [
    rod('TableTop', 'Turntable top', [0.64, 0.08, 0.64], [0, 0.86, 0], { holds: 'rests', carries: { how: 'over', along: ['x'] } }),
    rod('HubSpigot', 'Hub spigot', [0.07, 0.08, 0.07], [0, 0.94, 0], IN_RIM),
    ...jaws(0.03, 0.94, [0.015, 0.04, 0.015], [0, 0], 0.01),
  ],
  EntryDoor: door('EntryDoor', -1.2),
  ExitDoor: door('ExitDoor', 1.2),
  RejectPusher: [box('PusherPlate', 'Pusher plate', [0.3, 0.14, 0.02], [2, 1, -0.36], { position: 'back', positions: [{ id: 'front', at: [2, 1, 0.365] }], carries: { how: 'with', along: ['z'] } })],
  RejectTable: [box('RejectTop', 'Reject table top', [0.8, 0.04, 0.6], [2, 0.88, 0.6], { holds: 'rests' })],
};
const onTable = [0, 0.9, 0];
const held = stay('CarRim', onTable, 'TableTop', ...JAWS);
const rimSt2After = {
  'arm-start': { movement: held }, 'spray-1': { movement: held, work: 'paint' }, 'spray-2': { movement: held, work: 'paint' },
  'arm-home': { movement: held }, dry: { movement: held },
  clamp: { movement: { what: 'CarRim', from: onTable, heldBy: { start: ['TableTop'], end: ['TableTop', ...JAWS] } }, pieceMoves: JAWS.map((jaw) => set(jaw, 'out', 'after')) },
  unclamp: { movement: { what: 'CarRim', from: onTable, heldBy: { start: ['TableTop', ...JAWS], end: ['TableTop'] } }, pieceMoves: JAWS.map((jaw) => set(jaw, 'in', 'after')) },
  'door-out-close': { movement: stay('CarRim', [2, 0.9, 0], 'OutfeedTop'), pieceMoves: [set('ExitDoorPanel', 'closed')] },
  camera: { movement: stay('CarRim', [2, 0.9, 0], 'OutfeedTop') },
  out: { movement: move('CarRim', [2, 0.9, 0], [2.5, 0.9, 0], ['OutfeedTop'], { start: ['OutfeedTop'] }) },
  'push-reject': { movement: move('CarRim', [2, 0.9, 0], [2, 0.9, 0.6], ['PusherPlate'], { start: ['OutfeedTop'], way: ['OutfeedTop', 'RejectTop'], end: ['RejectTop'] }), pieceMoves: [set('PusherPlate', 'back', 'after')] },
};

/** As it was built: the belt carries the rim onto the turntable, at the height of its spigot. */
const rimSt2Built = () => added(rimSt2, {
  product: RIM, pieces: rimSt2Pieces, tools: { SprayGun: { size: [0.05, 0.14, 0.05] } },
  steps: {
    ...rimSt2After,
    'door-in-open': { movement: stay('CarRim', [-1.6, 0.9, 0], 'InfeedTop'), pieceMoves: [set('EntryDoorPanel', 'open')] },
    'rim-in': { movement: move('CarRim', [-1.6, 0.9, 0], onTable, ['InfeedTop', 'TableTop'], { start: ['InfeedTop'], way: ['InfeedTop', 'TableTop'], end: ['TableTop'] }) },
    'door-in-close': { movement: stay('CarRim', onTable, 'TableTop'), pieceMoves: [set('EntryDoorPanel', 'closed')] },
    'door-out-open': { movement: stay('CarRim', onTable, 'TableTop'), pieceMoves: [set('ExitDoorPanel', 'open')] },
    'to-camera': { movement: move('CarRim', onTable, [2, 0.9, 0], ['TableTop', 'OutfeedTop'], { start: ['TableTop'], way: ['TableTop', 'OutfeedTop'], end: ['OutfeedTop'] }) },
  },
});

/** The same station with a second robot that lifts the rim onto the spigot and off it again. */
const rimSt2Placed = () => added(rimSt2, {
  product: RIM, pieces: rimSt2Pieces, tools: { SprayGun: { size: [0.05, 0.14, 0.05] } },
  edit: (spec) => {
    spec.equipment.push({ id: 'LoadArm', name: 'Loading robot', kind: 'sixAxisArm', position: [0, 0, 0.75], size: [0.5, 1.5, 0.5], workspace: { x: [-1, 1], y: [0.95, 1.6], reach: 1.15 }, home: { x: 0, y: 1.5, z: 0.25 }, tools: [{ id: 'RimCups', name: 'Vacuum cups', kind: 'vacuumGripper' }] });
    const { steps } = spec.process;
    const at = (id) => steps.findIndex((step) => step.id === id);
    const arm = { action: 'custom', duration: 3, robot: 'LoadArm', tool: 'RimCups', part: 'RimBody' };
    const [left, right] = [[-0.7, 0.9, 0], [0.7, 0.9, 0]];
    const over = ([x]) => [x, 1.1, 0];
    steps.splice(at('clamp'), 0, { id: 'set-rim', phase: 'work', state: 'PAINTING', name: 'Loading robot setting rim on turntable', ...arm, movement: move('CarRim', left, onTable, ['RimCups'], { start: ['InfeedTop'], way: ['RimCups'], end: ['TableTop'] }, { via: [over(left), over(onTable)] }) });
    steps.splice(at('door-out-open'), 0, { id: 'take-rim', phase: 'work', state: 'DRYING', name: 'Loading robot lifting rim onto belt', ...arm, movement: move('CarRim', onTable, right, ['RimCups'], { start: ['TableTop'], way: ['RimCups'], end: ['OutfeedTop'] }, { via: [over(onTable), over(right)] }) });
    steps[at('dry')].duration -= 6;
    Object.assign(steps[at('rim-in')], { distance: 0.9, duration: 2.2, movement: move('CarRim', [-1.6, 0.9, 0], left, ['InfeedTop'], { start: ['InfeedTop'] }) });
    Object.assign(steps[at('to-camera')], { distance: 1.3, duration: 3, movement: move('CarRim', right, [2, 0.9, 0], ['OutfeedTop'], { start: ['OutfeedTop'] }) });
  },
  steps: {
    ...rimSt2After,
    'door-in-open': { movement: stay('CarRim', [-1.6, 0.9, 0], 'InfeedTop'), pieceMoves: [set('EntryDoorPanel', 'open')] },
    'door-in-close': { movement: stay('CarRim', [-0.7, 0.9, 0], 'InfeedTop'), pieceMoves: [set('EntryDoorPanel', 'closed')] },
    'door-out-open': { movement: stay('CarRim', [0.7, 0.9, 0], 'OutfeedTop'), pieceMoves: [set('ExitDoorPanel', 'open')] },
  },
});

// ---- Rims ST1: machining ---------------------------------------------------------------------------

/** `up`: metres the rim's measuring point is above its underside (0.1 before the repair, 0 now). */
const rimSt1At = (up) => {
  const at = (x, y, z) => [x, y + up, z];
  const [pin, chuck, out] = [[-0.7, 0], [0.2, -1.7], [1.1, 0]];
  const low = ([x, z]) => at(x, 0.9, z);
  const high = ([x, z]) => at(x, 1.1, z);
  const grasp = { grasp: [0, 0.1 - up, 0] };
  const arm = (from, to, start, end, more = {}) => move('CarRim', from, to, ['RimGripper'], { start: [start].flat(), way: ['RimGripper'], end: [end].flat() }, { ...grasp, ...more });
  const chucked = ['RotaryTable', ...JAWS];
  const inMachine = stay('CarRim', low(chuck), ...chucked);
  const leaf = (id, name, open, closed) => box(id, name, [0.6, 1.04, 0.03], [open, 1.38, -1.155], { position: 'open', positions: [{ id: 'closed', at: [closed, 1.38, -1.155] }] });
  return added(rimSt1, {
    product: { center: [0, 0.1 - up, 0], pieces: [{ shape: 'cylinder', size: [0.45, 0.2, 0.45], at: [0, 0.1 - up, 0] }] },
    edit: (spec) => { spec.products[0].frame.originAtWork = low(chuck); },
    tools: { RimGripper: { holds: true } },
    pieces: {
      InfeedConveyor: [
        belt('InfeedTop', 'Infeed belt top', [2.6, 0.05, 0.55], [-1.7, 0.875, 0]),
        rod('StopPin', 'Stop pin', [0.03, 0.12, 0.03], [-0.455, 0.84, 0], { position: 'down', positions: [{ id: 'up', at: [-0.455, 0.96, 0] }] }),
      ],
      OutfeedConveyor: [belt('OutfeedTop', 'Outfeed belt top', [2.2, 0.05, 0.55], [1.9, 0.875, 0])],
      CncMachine: [
        box('Cabinet', 'Cabinet', [2.4, 0.86, 1.06], [0.2, 0.43, -1.67]),
        rod('RotaryTable', 'Rotary table', [0.6, 0.04, 0.6], [0.2, 0.88, -1.7], { holds: 'rests' }),
        ...jaws(0.05, 0.925, [0.02, 0.05, 0.02], chuck, 0.015),
        box('BackWall', 'Back wall', [2.28, 1.18, 0.06], [0.2, 1.45, -2.17]),
        box('FrontLeft', 'Front wall, left part', [0.6, 1.18, 0.06], [-0.7, 1.45, -1.2]),
        box('FrontRight', 'Front wall, right part', [0.6, 1.18, 0.06], [1.1, 1.45, -1.2]),
        box('Lintel', 'Lintel', [1.2, 0.14, 0.06], [0.2, 1.97, -1.2]),
        leaf('LeftLeaf', 'Left door leaf', -0.65, -0.1), leaf('RightLeaf', 'Right door leaf', 1.05, 0.5),
        box('Roof', 'Roof', [2.4, 0.06, 1.06], [0.2, 2.07, -1.67]),
      ],
    },
    steps: {
      'stop-pin-raise': { movement: stay('CarRim', at(-2.2, 0.9, 0), 'InfeedTop'), pieceMoves: [set('StopPin', 'up')] },
      'rim-to-pin': { movement: move('CarRim', at(-2.2, 0.9, 0), low(pin), ['InfeedTop'], { start: ['InfeedTop'] }) },
      'arm-pick': { movement: arm(low(pin), high(pin), 'InfeedTop', 'RimGripper'), pieceMoves: [set('StopPin', 'down')] },
      'arm-carry-in': { movement: arm(high(pin), high(chuck), 'RimGripper', 'RimGripper', { via: [at(-0.6, 1.1, -0.85)] }) },
      'arm-set': { movement: arm(high(chuck), low(chuck), 'RimGripper', chucked), pieceMoves: JAWS.map((jaw) => set(jaw, 'out', 'after')) },
      'door-close': { movement: inMachine, pieceMoves: [set('LeftLeaf', 'closed'), set('RightLeaf', 'closed')] },
      'cnc-cut': { movement: inMachine, work: 'cut' },
      'cnc-drill': { movement: inMachine, work: 'drill' },
      'door-open': { movement: { what: 'CarRim', from: low(chuck), heldBy: { start: chucked, end: ['RotaryTable'] } }, pieceMoves: [set('LeftLeaf', 'open'), set('RightLeaf', 'open'), ...JAWS.map((jaw) => set(jaw, 'in', 'after'))] },
      'arm-take': { movement: arm(low(chuck), high(chuck), 'RotaryTable', 'RimGripper') },
      'arm-carry-out': { movement: arm(high(chuck), high(out), 'RimGripper', 'RimGripper', { via: [at(1, 1.1, -0.85)] }) },
      'arm-place-out': { movement: arm(high(out), low(out), 'RimGripper', 'OutfeedTop') },
      'rim-out': { movement: move('CarRim', low(out), at(2.5, 0.9, 0), ['OutfeedTop'], { start: ['OutfeedTop'] }) },
    },
  });
};

// ---- BMX ST2: frame welding, as first built ----------------------------------------------------------

const bmxSt2First = () => {
  const jig = [0.55, 0.3, -1.2];
  const up = [0.55, 0.8, -1.2];
  const railed = [0.55, 1.05, -1.2];
  const clamps = [[0.36, 0.5], [0.49, 0.65], [0.73, 0.65], [0.97, 0.7]].map(([x, y], i) => box(`JigClamp${i + 1}`, `Clamp head ${i + 1}`, [0.04, 0.04, 0.02], [x, y, -1.14], { position: 'open', positions: [{ id: 'closed', at: [x, y, -1.172] }], holds: 'clamps', grips: 'closed' }));
  const shut = clamps.map(({ id }) => id);
  const clamped = stay('BmxBike', jig, ...shut);
  const loads = Object.fromEntries(bmxSt2.process.steps.filter((step) => step.action === 'pickPlace').map((step) => {
    const part = bmxSt2.products[0].parts.find(({ id }) => id === step.part);
    return [step.id, { movement: { what: step.part, from: part.start.at.map((value, i) => value + jig[i]), heldBy: { start: ['TubeFoam'], way: ['TubeGripperB'], end: ['JigCradle'] } } }];
  }));
  return added(bmxSt2, {
    product: { pieces: [{ shape: 'box', size: [1.04, 0.62, 0.035], at: [0.02, 0.41, 0] }] },
    pieces: {
      TrayBelt: [belt('TrayBeltTop', 'Belt top', [8.1, 0.05, 0.5], [-0.45, 0.875, 0])],
      HookConveyor: [box('FrameHook', 'Lowered hook', [0.02, 0.1, 0.02], [0.55, 1.77, -1.2], { position: 'up', positions: [{ id: 'low', at: [0.55, 1.55, -1.2] }], holds: 'hangs', carries: { how: 'with', along: ['x', 'y', 'z'] } })],
      WeldJigB: [
        box('JigTable', 'Jig table', [0.8, 0.3, 0.4], [0.7, 0.15, -1.2], { holds: 'rests' }),
        box('JigCradle', 'Tube cradles', [0.8, 0.6, 0.03], [0.7, 0.65, -1.2], { holds: 'nests' }),
        ...clamps,
      ],
      WeldJigC: [box('JigTableC', 'Jig table', [0.8, 0.3, 0.4], [3.7, 0.15, -1.2]), box('JigTowersC', 'Clamp towers', [0.65, 0.65, 0.12], [3.7, 0.625, -1.14])],
    },
    steps: {
      ...loads,
      'tray-in': { movement: move('TubeTray', [-3.9, 0.9, 0], [0, 0.9, 0], ['TrayBeltTop'], { start: ['TrayBeltTop'] }) },
      'tray-stop': { movement: stay('TubeTray', [0, 0.9, 0], 'TrayBeltTop') },
      clamp: { movement: { what: 'BmxBike', from: jig, heldBy: { start: ['JigCradle'], end: shut } }, pieceMoves: shut.map((id) => set(id, 'closed', 'after')) },
      ...Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [`weld-${n}`, { movement: clamped, work: 'weld' }])),
      inspect: { movement: clamped },
      'grip-frame': { movement: { what: 'BmxBike', from: jig, heldBy: { start: shut, end: ['TubeGripperB'] } }, pieceMoves: shut.map((id) => set(id, 'open', 'after')) },
      'lift-hang': { movement: move('BmxBike', jig, up, ['TubeGripperB'], { start: ['TubeGripperB'], end: ['TubeGripperB', 'FrameHook'] }, { grasp: [0, 0.62, 0] }), pieceMoves: [set('FrameHook', 'low', 'after')] },
      'hook-release': { movement: { what: 'BmxBike', from: up, heldBy: { start: ['TubeGripperB', 'FrameHook'], end: ['FrameHook'] } } },
      home: { movement: stay('BmxBike', up, 'FrameHook') },
      'hoist-up': { movement: move('BmxBike', up, railed, ['FrameHook'], { start: ['FrameHook'] }) },
      'hook-out': { movement: move('BmxBike', railed, [4.4, 1.05, 0], ['FrameHook'], { start: ['FrameHook'] }, { via: [[4.1, 1.05, -1.2]] }) },
    },
  });
};

// ---- BMX ST5: brake testing, as first built ------------------------------------------------------------

const bmxSt5First = () => {
  const [entry, over, stand] = [[-1.52, 1.22, 0], [0, 1.22, 0], [0, 0.08, 0]];
  const wheel = (x) => ({ shape: 'cylinder', axis: 'z', size: [0.5, 0.5, 0.05], at: [x, 0.25, 0] });
  const pad = (id, side) => box(id, 'Frame clamp pad', [0.03, 0.06, 0.012], [-0.09, 0.45, side * 0.126], { position: 'open', positions: [{ id: 'closed', at: [-0.09, 0.45, side * 0.024] }], holds: 'clamps', grips: 'closed' });
  const pads = ['PadFront', 'PadRear'];
  const cradles = ['RearRollers', 'FrontRollers'];
  const clamped = stay('BmxBike', stand, ...cradles, ...pads);
  const free = stay('BmxBike', stand, ...cradles);
  return added(bmxSt5, {
    product: { pieces: [
      wheel(-0.5), wheel(0.5),
      { shape: 'box', size: [0.547, 0.032, 0.032], at: [0.107, 0.6, 0] },
      { shape: 'box', size: [0.05, 0.4, 0.032], at: [-0.1, 0.48, 0] },
      { shape: 'box', size: [0.08, 0.25, 0.72], at: [0.42, 0.82, 0] },
      { shape: 'box', size: [0.26, 0.1, 0.14], at: [-0.2, 0.7, 0] },
    ] },
    pieces: {
      HookConveyor: [box('Rail', 'Rail', [3.1, 0.12, 0.1], [-0.8, 2.3, 0])],
      BikeHoist: [box('JHook', 'J-hook', [0.06, 0.012, 0.03], [-1.44, 1.794, 0], { position: 'entry', positions: [{ id: 'freed', at: [0.08, 0.614, 0] }, { id: 'raised', at: [0.08, 1.8, 0] }], holds: 'hangs', carries: { how: 'with', along: ['x', 'y'] } })],
      TestStand: [
        box('Deck', 'Deck', [1.6, 0.06, 1.1], [0, 0.03, 0]),
        box('RearRollers', 'Rear pair of rollers', [0.3, 0.02, 0.14], [-0.5, 0.07, 0], { holds: 'nests' }),
        box('FrontRollers', 'Front pair of rollers', [0.3, 0.02, 0.14], [0.5, 0.07, 0], { holds: 'nests' }),
        pad('PadFront', 1), pad('PadRear', -1),
      ],
      BrakeActuator: [-0.5, 0.5].flatMap((x, i) => [-0.5, 0.5].map((z, k) => box(`Post${2 * i + k + 1}`, 'Squeezer post', [0.06, 0.54, 0.06], [x, 0.33, z]))),
      StatusLamp: [box('LampMast', 'Lamp mast', [0.04, 0.8, 0.04], [-0.2, 0.46, 0.5])],
      ExitRamp: [box('RampEdge', 'Ramp, high end', [0.1, 0.06, 0.5], [0.85, 0.03, 0])],
    },
    steps: {
      'hook-in': { movement: move('BmxBike', entry, over, ['JHook'], { start: ['JHook'] }) },
      locate: { movement: stay('BmxBike', over, 'JHook') },
      lower: { movement: move('BmxBike', over, stand, ['JHook'], { start: ['JHook'], end: [...cradles, 'JHook'] }) },
      clamp: { movement: { what: 'BmxBike', from: stand, heldBy: { start: [...cradles, 'JHook'], end: [...cradles, ...pads] } }, pieceMoves: [...pads.map((id) => set(id, 'closed')), set('JHook', 'freed', 'after')] },
      'spin-up': { movement: clamped }, 'spin-test': { movement: clamped }, 'brake-front': { movement: clamped }, 'brake-rear': { movement: clamped }, green: { movement: clamped },
      release: { movement: { what: 'BmxBike', from: stand, heldBy: { start: [...cradles, ...pads], end: cradles } }, pieceMoves: pads.map((id) => set(id, 'open', 'after')) },
      'hoist-up': { movement: free, pieceMoves: [set('JHook', 'raised')] },
      'hoist-back': { movement: free, pieceMoves: [set('JHook', 'entry')] },
      worker: { movement: { what: 'BmxBike', from: stand, heldBy: { start: cradles, end: ['worker'] } } },
      'roll-out': { movement: move('BmxBike', stand, [1.55, 0, 0], ['worker'], { start: ['worker'] }, { via: [[0.3, 0.08, 0], [0.31, 0.06, 0], [0.99, 0.06, 0], [1, 0, 0]] }) },
    },
  });
};

// ---- Stations that work ------------------------------------------------------------------------------

/** The table's first station: rollers, a stop pin, two clamps and a drill on a gantry. */
const tableDrilled = () => {
  const [entry, work, exit] = [[-0.9, 0.85, 0], [0, 0.85, 0], [0.9, 0.85, 0]];
  const pads = ['PadFront', 'PadRear'];
  const pad = (id, side) => box(id, 'Clamp pad', [0.2, 0.03, 0.01], [0, 0.87, side * 0.475], { position: 'open', positions: [{ id: 'closed', at: [0, 0.87, side * 0.405] }], holds: 'clamps', grips: 'closed' });
  const clamped = stay('DiningTable', work, 'Rollers', ...pads);
  const holes = [[-0.7, -0.3], [0.7, -0.3], [0.7, 0.3], [-0.7, 0.3]];
  return added(tableSt1, {
    product: { center: [0, 0.02, 0], pieces: [{ shape: 'box', size: [1.6, 0.04, 0.8], at: [0, 0.02, 0] }] },
    pieces: {
      RollerConveyor: [belt('Rollers', 'Driven rollers', [4.4, 0.06, 0.95], [0, 0.82, 0])],
      TableStop: [rod('StopPin', 'Stop pin', [0.024, 0.13, 0.024], [0.812, 0.735, 0], { position: 'down', positions: [{ id: 'up', at: [0.812, 0.865, 0] }] })],
      LocatingClamps: [pad('PadFront', 1), pad('PadRear', -1)],
    },
    tools: { DrillHead: { size: [0.14, 0.32, 0.14] } },
    steps: {
      'stop-raise': { movement: stay('DiningTable', entry, 'Rollers'), pieceMoves: [set('StopPin', 'up')] },
      'table-in': { movement: move('DiningTable', entry, work, ['Rollers'], { start: ['Rollers'] }) },
      locate: { movement: { what: 'DiningTable', from: work, heldBy: { start: ['Rollers'], end: ['Rollers', ...pads] } }, pieceMoves: pads.map((id) => set(id, 'closed', 'after')) },
      ...Object.fromEntries(holes.map(([x, z], i) => [`drill-hole-${i + 1}`, { movement: clamped, work: 'drill', toolPath: [[x, 1.05, z], [x, 0.855, z], [x, 1.05, z]] }])),
      home: { movement: clamped, toolPath: [[-0.7, 1.05, 0.3], [0, 1.75, 0]] },
      release: { movement: { what: 'DiningTable', from: work, heldBy: { start: ['Rollers', ...pads], end: ['Rollers'] } }, pieceMoves: [...pads.map((id) => set(id, 'open', 'after')), set('StopPin', 'down', 'after')] },
      'table-out': { movement: move('DiningTable', work, exit, ['Rollers'], { start: ['Rollers'] }) },
    },
  });
};

/** The model car's paint station: two turns over cross belts, and a booth with doors. The rear booth's way. */
const carPainted = () => {
  const across = (id, name, x) => [
    box(id, name, [0.22, 0.05, 2.22], [x, 0.875, 0], { holds: 'rests', carries: { how: 'over', along: ['z'] } }),
    box(`${id}Paddle`, 'Pusher paddle', [0.01, 0.04, 0.14], [x - 0.1, 0.92, x < 0 ? -1 : 0], { carries: { how: 'with', along: ['x'] } }),
  ];
  const booth = (n, z) => [
    belt(`BoothBelt${n}`, 'Booth belt', [2.08, 0.05, 0.22], [0, 0.875, z]),
    ...[-0.665, 0.665].map((x, i) => box(`Door${n}${i + 1}`, 'Tunnel door', [0.01, 0.15, 0.26], [x, 1.25, z], { position: 'open', positions: [{ id: 'closed', at: [x, 0.976, z] }] })),
    ...[-0.65, 0.65].map((x, i) => box(`EndPanel${n}${i + 1}`, 'End panel', [0.01, 0.6, 1], [x, 1.35, z])),
    box(`Roof${n}`, 'Booth roof', [1.3, 0.04, 0.9], [0, 1.68, z]),
  ];
  const [port, booth1, out] = [[-1.9, 0.9, 0], [0, 0.9, -1], [1.9, 0.9, 0]];
  const inBooth = stay('MiuCar', booth1, 'BoothBelt1');
  const [inBelts, outBelts] = [['InfeedTop', 'DivertBelt', 'BoothBelt1'], ['BoothBelt1', 'MergeBelt', 'OutfeedTop']];
  return added(miuSt2, {
    pieces: {
      InfeedBelt: [belt('InfeedTop', 'Infeed belt top', [0.99, 0.05, 0.22], [-1.855, 0.875, 0])],
      OutfeedBelt: [belt('OutfeedTop', 'Outfeed belt top', [0.99, 0.05, 0.22], [1.855, 0.875, 0])],
      Diverter: across('DivertBelt', 'Diverter cross belt', -1.2), Merger: across('MergeBelt', 'Merge cross belt', 1.2),
      PaintBooth1: booth(1, -1), PaintBooth2: booth(2, 1),
    },
    steps: {
      divert: { movement: stay('MiuCar', port, 'InfeedTop') },
      'body-in': { movement: move('MiuCar', port, booth1, [...inBelts, 'DivertBeltPaddle'], { start: ['InfeedTop'], way: inBelts, end: ['BoothBelt1'] }, { via: [[-1.2, 0.9, 0], [-1.2, 0.9, -1]] }) },
      'doors-close': { movement: inBooth, pieceMoves: [set('Door11', 'closed'), set('Door12', 'closed')] },
      'red-coat': { movement: inBooth, work: 'paint' }, 'red-dry': { movement: inBooth }, stripes: { movement: inBooth, work: 'paint' }, 'roof-text': { movement: inBooth, work: 'paint' },
      'finish-check': { movement: inBooth, pieceMoves: [set('Door11', 'open', 'after'), set('Door12', 'open', 'after')] },
      release: { movement: inBooth },
      'reject-takeoff': { movement: move('MiuCar', booth1, [0.8, 1.3, -1.3], ['worker'], { start: ['BoothBelt1'], way: ['worker'] }, { via: [[0.8, 0.9, -1], [0.8, 1.3, -1]] }) },
      'body-out': { movement: move('MiuCar', booth1, out, [...outBelts, 'MergeBeltPaddle'], { start: ['BoothBelt1'], way: outBelts, end: ['OutfeedTop'] }, { via: [[1.2, 0.9, -1], [1.2, 0.9, 0]] }) },
    },
  });
};

const camera = () => inspectionSpec({ line: { ...rimLine, stations: [...rimLine.stations, { id: 'rim-line-look', code: 'ST3', name: 'Check', does: 'Looks at the rim.', takes: 'painted', gives: 'painted' }] }, index: 2, like: rimSt2 });

export const CASES = {
  rimSt2Built, rimSt2Placed, rimSt1Before: () => rimSt1At(0.1), rimSt1Now: () => rimSt1At(0), bmxSt2First, bmxSt5First,
  tableDrilled, carPainted, camera, printer: () => structuredClone(printerSt2),
};
