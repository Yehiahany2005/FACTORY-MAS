// The document check: can what a station's document describes physically happen? (Step 1 of
// docs/planning/Documents and ReviewFixer Improvements.md). First the rules, each with a small
// document that breaks it and one that keeps it; then real stations (movement-cases.js).
import { describe, expect, it } from 'vitest';
import { checkMovement, missingMovement, tracksMovement } from './checkMovement.js';
import { CASES, box, move, set, stay } from './movement-cases.js';
import { validateLineSpec } from './validateLineSpec.js';
import { validateSpec } from './validateSpec.js';
import { bodyOf, depth, footing, outside } from './shapes.js';
import rimLine from '../station/generated/rim-line-sonnet/line/line-spec.json';

const faults = (spec) => {
  const errors = [];
  checkMovement(spec, { error: (path, message, fix) => errors.push({ path, message, fix }), warn: () => {} });
  return errors;
};

// ---- A small station: a belt 0.9 m high from x -1.5 to 1.5, the product stops at x = 0 ---------------

const UNIT = 'CarRim';
const [STOP, OUT] = [[0, 0.9, 0], [0.57, 0.9, 0]];

/** The camera station with steps of its own between the ride in and the ride out. */
function small(steps = [], { equipment = [], edit = () => {} } = {}) {
  const spec = CASES.camera();
  spec.equipment = spec.equipment.filter(({ id }) => id !== 'CameraGate');
  const own = spec.process.steps;
  const [rideIn, rideOut] = [own[0], own.at(-1)];
  spec.process.steps = [rideIn, ...steps.map((step, i) => ({ id: `s${i}`, phase: 'work', state: 'CHECKING', name: `Step ${i}`, action: 'custom', duration: 2, ...step })), rideOut];
  spec.equipment.push(...equipment);
  const copy = structuredClone(spec); // the edits below never reach another test
  edit(copy, { rideIn: copy.process.steps[0], rideOut: copy.process.steps.at(-1) });
  return copy;
}
const machine = (id, size, at, pieces, more = {}) => ({ id, name: id, kind: 'custom', position: [at[0], 0, at[2]], size, pieces, ...more });
const arm = (id, tools, z = -0.8) => ({ id, name: `Robot ${id}`, kind: 'sixAxisArm', position: [0, 0, z], workspace: { reach: 1.2, y: [0.5, 1.8] }, tools });
const gripper = { id: 'Fingers', name: 'Gripper', kind: 'parallelGripper' };
const torch = { id: 'Torch', name: 'Torch', kind: 'custom' };
const waits = stay(UNIT, STOP, 'BeltTop');
const only = (spec, words) => {
  const found = faults(spec);
  expect(found.map(({ message }) => message)).toEqual([expect.stringMatching(words)]);
  expect(found[0].fix, 'it says no way out').toBeTruthy();
  return found[0];
};
const fine = (spec) => expect(faults(spec)).toEqual([]);

describe('the rules', () => {
  it('leaves documents alone that say nothing about movement', () => {
    const spec = small();
    spec.process.steps.forEach((step) => { delete step.movement; });
    spec.equipment.forEach((item) => { delete item.pieces; });
    expect(tracksMovement(spec)).toBe(false);
    fine(spec);
    fine(small([{ movement: waits }]));
  });

  it('clear path: nothing solid on the way, with the place, the moment and the distance', () => {
    const post = (y) => machine('Post', [0.1, 1.3, 0.1], [0.3, 0, 0], [box('PostBar', 'Bar', [0.05, 0.1, 0.05], [0.3, y, 0])]);
    const found = only(small([], { equipment: [post(0.97)] }), /goes through Bar \(PostBar\) of Post, 50 mm deep, at about [\d.]+ s, in 'Unit rides in'|'Unit rides out'/);
    expect(found.fix).toMatch(/120 mm higher/);
    fine(small([], { equipment: [post(1.2)] }));
  });

  it('clear path: a machine that says nothing solid, but stands in the way', () => {
    const equipment = [{ ...machine('Oven', [0.4, 1.5, 0.8], [0.3, 0, 0]), pieces: undefined }];
    only(small([], { equipment }), /passes through the space of Oven .* doesn't say what is solid/);
  });

  it('clear path: an intended fit only along its direction', () => {
    const pin = [machine('Nest', [0.3, 1.1, 0.3], [0, 0, 0.7], [box('NestTop', 'Nest top', [0.3, 0.05, 0.3], [0, 0.875, 0.7], { holds: 'rests' }), box('Pin', 'Pin', [0.05, 0.1, 0.05], [0, 0.95, 0.7], { enters: { what: UNIT, along: 'y' } })])];
    const there = [0, 0.9, 0.7];
    const by = (via) => [
      { robot: 'A', movement: move(UNIT, STOP, there, ['Fingers'], { start: ['BeltTop'], way: ['Fingers'], end: ['NestTop'] }, { via }) },
      { robot: 'A', movement: move(UNIT, there, STOP, ['Fingers'], { start: ['NestTop'], way: ['Fingers'], end: ['BeltTop'] }, { via: [[0, 1.2, 0.7], [0, 1.2, 0]] }) },
    ];
    const equipment = [...pin, arm('A', [gripper], -0.3)];
    only(small(by([]), { equipment }), /goes through Pin \(Pin\) of Nest, 100 mm deep/);
    fine(small(by([[0, 1.2, 0], [0, 1.2, 0.7]]), { equipment }));
  });

  it("clear path: a robot's tool", () => {
    const equipment = [arm('A', [{ ...gripper, size: [0.1, 0.2, 0.1] }]), machine('Shelf', [0.3, 1.6, 0.3], [0.5, 0, -0.3], [box('ShelfTop', 'Shelf', [0.3, 0.05, 0.3], [0.5, 1.5, -0.3])])];
    const looks = (y) => [{ action: 'toolMove', robot: 'A', tool: 'Fingers', movement: waits, toolPath: [[0, y, -0.3], [0.5, y, -0.3]] }];
    only(small(looks(1.4), { equipment }), /Gripper \(Fingers\) goes through Shelf/);
    fine(small(looks(1.2), { equipment }));
  });

  it('support: a gap it falls into, and one it bridges', () => {
    const gap = (width) => (spec, { rideOut }) => {
      const half = 1.41;
      const belt = spec.equipment.find(({ id }) => id === 'LineBelt');
      belt.pieces = [[-1, 'BeltTop'], [1, 'BeltOut']].map(([side, id]) => ({ ...belt.pieces[0], id, size: [half - width / 2, 0.05, 0.55], at: [(side * (half + width / 2)) / 2 + 0.3, 0.875, 0] }));
      belt.size = [4, 0.9, 0.7];
      rideOut.movement = move(UNIT, STOP, OUT, ['BeltTop', 'BeltOut'], { start: ['BeltTop'], way: ['BeltTop', 'BeltOut'], end: ['BeltOut'] });
    };
    only(small([], { edit: gap(0.5) }), /nothing under it at about [\d.]+ s, in 'Unit rides out'.* so it tips over/);
    fine(small([], { edit: gap(0.1) }));
  });

  it('support: a holder at another height, open jaws, or none', () => {
    only(small([], { edit: (spec) => { spec.equipment.find(({ id }) => id === 'LineBelt').pieces[0].at[1] -= 0.08; } }), /Nothing holds .* underside is 80 mm above Belt top|nothing under it/);
    const jaws = [machine('Vice', [0.8, 1.2, 0.8], [0, 0, 0], [box('Jaw', 'Jaw', [0.1, 0.05, 0.02], [0, 1, 0.3], { position: 'open', positions: [{ id: 'shut', at: [0, 1, 0.235] }], holds: 'clamps', grips: 'shut' })])];
    const clamp = (pieceMoves) => [{ movement: { what: UNIT, from: STOP, heldBy: { start: ['BeltTop'], end: ['Jaw'] } }, ...(pieceMoves ? { pieceMoves } : {}) }, { movement: { what: UNIT, from: STOP, heldBy: { start: ['Jaw'], end: ['BeltTop'] } }, pieceMoves: [set('Jaw', 'open', 'after')] }];
    only(small(clamp(null), { equipment: jaws }), /Nothing holds .* Jaw \(Jaw\) is open/);
    fine(small(clamp([set('Jaw', 'shut', 'after')]), { equipment: jaws }));
  });

  it('no jumps: a step starts where the last one ended, held by the same thing', () => {
    only(small([{ movement: waits }], { edit: (_, { rideOut }) => { rideOut.movement.from = [0.2, 0.9, 0]; } }), /jumps: .* 200 mm away/);
    only(small([{ movement: stay(UNIT, STOP, 'Table') }, { movement: waits }], { equipment: [machine('Table', [0.4, 0.9, 0.4], [0, 0, 0], [box('Plate', 'Plate', [0.4, 0.05, 0.4], [0, 0.875, 0], { holds: 'rests' })])], edit: (spec) => { spec.process.steps[2].movement.heldBy.start = ['BeltTop', 'Plate']; } }), /changes hands between two steps/);
  });

  it('a real mover: a belt can\'t lift, and one that ends can\'t carry on', () => {
    const up = [0, 1.1, 0];
    const lift = [machine('Lift', [0.5, 1.2, 0.5], [0, 0, 0], [box('Platform', 'Platform', [0.4, 0.04, 0.4], [0, 0.88, 0], { holds: 'rests', carries: { how: 'with', along: ['y'] } })])];
    const raise = (by, holder) => [{ movement: move(UNIT, STOP, up, by, { start: ['BeltTop', ...holder], way: holder.length ? holder : ['worker'] }) }, { movement: move(UNIT, up, STOP, holder.length ? holder : ['worker'], { start: holder.length ? holder : ['worker'], end: ['BeltTop'] }) }];
    only(small(raise(['BeltTop'], [])), /goes up 200 mm in 'Step 0', and Belt top \(BeltTop\) can't move it that way/);
    fine(small(raise(['Platform'], ['Platform']), { equipment: lift }));
    only(small([], { edit: (_, { rideOut }) => { delete rideOut.movement.movedBy; } }), /nothing is named that moves it/);
  });

  it('held for work: resting on a belt is not enough to drill, but it is to paint', () => {
    only(small([{ movement: waits, work: 'drill' }]), /would push .* away: it only lies on Belt top/);
    fine(small([{ movement: waits, work: 'paint' }]));
    fine(small([{ movement: { what: UNIT, from: STOP, heldBy: { start: ['BeltTop'], end: ['BeltTop', 'Fingers'] } } }, { movement: stay(UNIT, STOP, 'BeltTop', 'Fingers'), work: 'drill' }], { equipment: [arm('A', [gripper])] }));
  });

  it('order: a closed door, a door that closes on it, and one the next unit finds closed', () => {
    const doors = [machine('Gate', [0.1, 2, 0.8], [0.3, 0, 0], [box('Door', 'Door', [0.04, 0.4, 0.6], [0.3, 1.11, 0], { position: 'shut', positions: [{ id: 'up', at: [0.3, 1.6, 0] }] })])];
    const after = { movement: stay(UNIT, OUT, 'BeltTop') };
    only(small([], { equipment: doors }), /goes through Door/);
    const opened = (more = []) => (spec, { rideOut }) => { rideOut.pieceMoves = [set('Door', 'up')]; spec.process.steps.push({ ...rideOut, id: 'z', name: 'Last', action: 'custom', pieceMoves: undefined, ...after, ...(more.length ? { pieceMoves: more } : {}) }); };
    fine(small([], { equipment: doors, edit: opened([set('Door', 'shut')]) }));
    const early = small([], { equipment: doors, edit: (_, { rideOut }) => { rideOut.pieceMoves = [set('Door', 'up')]; rideOut.movement.to = [0.4, 0.9, 0]; } });
    early.process.steps.push({ ...early.process.steps.at(-1), id: 'z', name: 'Last', action: 'custom', movement: stay(UNIT, [0.4, 0.9, 0], 'BeltTop'), pieceMoves: [set('Door', 'shut')] });
    only(early, /Door \(Door\) goes to 'shut' in 'Last' while .* is in its way/);
    const once = small([], { equipment: [machine('Stop', [0.1, 1.3, 0.3], [-0.2, 0, 0], [box('Bar', 'Bar', [0.04, 0.2, 0.2], [-0.3, 0.7, 0], { position: 'down', positions: [{ id: 'up', at: [-0.3, 1, 0] }] })])], edit: (spec) => { spec.equipment.at(-1).size = [0.4, 1.3, 0.3]; spec.process.steps.at(-1).pieceMoves = [set('Bar', 'up', 'after')]; } });
    only(once, /^For the next unit, .* goes through Bar/);
  });

  it('order: jaws that are still shut when it leaves', () => {
    const jaws = [machine('Vice', [0.8, 1.2, 0.8], [0, 0, 0], [box('Jaw', 'Jaw', [0.1, 0.05, 0.02], [0, 1, 0.3], { position: 'open', positions: [{ id: 'shut', at: [0, 1, 0.235] }], holds: 'clamps', grips: 'shut' })])];
    const steps = [{ movement: { what: UNIT, from: STOP, heldBy: { start: ['BeltTop'], end: ['BeltTop', 'Jaw'] } }, pieceMoves: [set('Jaw', 'shut', 'after')] }];
    only(small(steps, { equipment: jaws, edit: (_, { rideOut }) => { rideOut.movement.heldBy = { start: ['BeltTop', 'Jaw'], way: ['BeltTop'] }; } }), /Jaw \(Jaw\) is still shut when/);
    fine(small(steps, { equipment: jaws, edit: (_, { rideOut }) => { rideOut.movement.heldBy = { start: ['BeltTop', 'Jaw'], way: ['BeltTop'] }; rideOut.pieceMoves = [set('Jaw', 'open')]; } }));
  });

  it('reach: a point the gripper can\'t get to', () => {
    const carry = [{ movement: move(UNIT, STOP, [0, 1.3, 0], ['Fingers'], { start: ['BeltTop'], way: ['Fingers'] }) }, { movement: move(UNIT, [0, 1.3, 0], STOP, ['Fingers'], { start: ['Fingers'], end: ['BeltTop'] }) }];
    fine(small(carry, { equipment: [arm('A', [gripper])] }));
    expect(faults(small(carry, { equipment: [arm('A', [gripper], -2)] }))[0].message).toMatch(/can't carry .*beyond its reach of 1.2 m/);
  });

  it('one job per robot: carrying and welding needs a change of tool, or two robots', () => {
    const steps = (tool, more = []) => [
      { robot: 'A', tool: 'Fingers', movement: { what: UNIT, from: STOP, to: [0, 1, 0], movedBy: ['Fingers'], heldBy: { start: ['BeltTop'], way: ['Fingers'] } } },
      { robot: 'A', tool: 'Fingers', movement: { what: UNIT, from: [0, 1, 0], to: STOP, movedBy: ['Fingers'], heldBy: { start: ['Fingers'], end: ['BeltTop', 'Clamp'] } } },
      ...more,
      { robot: tool === 'Torch' ? 'A' : 'B', tool, movement: stay(UNIT, STOP, 'BeltTop', 'Clamp'), work: 'weld' },
      { movement: stay(UNIT, STOP, 'BeltTop', 'Clamp') },
    ];
    const clamp = machine('Vice', [0.8, 1.2, 0.8], [0, 0, 0], [box('Clamp', 'Clamp', [0.1, 0.05, 0.02], [0, 1, 0.235], { holds: 'clamps' })]);
    only(small(steps('Torch'), { equipment: [clamp, arm('A', [gripper, torch])] }), /carries with Fingers in 'Step 0' and then|carries with Fingers in 'Step 1' and then welds with Torch in 'Step 2', and no step changes its tool/);
    fine(small(steps('Torch', [{ action: 'toolChange', robot: 'A', tool: 'Torch', movement: stay(UNIT, STOP, 'BeltTop', 'Clamp') }]), { equipment: [clamp, arm('A', [gripper, torch])] }));
    fine(small(steps('Torch2'), { equipment: [clamp, arm('A', [gripper]), arm('B', [{ ...torch, id: 'Torch2' }], 0.8)] }));
  });

  it('parts come from somewhere: the product from its port', () => {
    only(small([], { edit: (spec) => { spec.process.steps.shift(); } }), /is first seen at \[0, 0.9, 0\] in 'Unit rides out', 0.57 m from where it comes in/);
    only(small([], { edit: (spec) => { spec.process.steps.pop(); } }), /is still at \[0, 0.9, 0\] when the last step ends/);
  });

  it('names that point at nothing are told alone', () => {
    const found = faults(small([{ movement: stay(UNIT, STOP, 'Nowhere'), pieceMoves: [set('Door', 'up')] }]));
    expect(found.map(({ path }) => path)).toEqual(['/process/steps/1/pieceMoves/0/piece', '/process/steps/1/movement/heldBy/start/0']);
    expect(faults(small([{ movement: stay(UNIT, STOP, 'Torch') }], { equipment: [arm('A', [torch])] }))[0].message).toMatch(/is not a gripper/);
    const outsideIt = small([], { equipment: [machine('CameraGate', [0.2, 1, 0.2], [0, 0, 1], [box('Pole', 'Pole', [0.05, 1, 0.05], [2, 0.5, 1])])] });
    expect(faults(outsideIt)[0].message).toMatch(/outside the size of CameraGate/);
  });

  it('says what a new document leaves out', () => {
    expect(missingMovement(CASES.camera())).toEqual([]);
    const spec = small([{ name: 'Welding the rim' }]);
    delete spec.process.steps[0].movement;
    expect(missingMovement(spec).map(({ path }) => path)).toEqual(['/process/steps/0', '/process/steps/1', '/process/steps/1']);
    // A machine's name is not work: 'Painting robot returning home'.
    expect(missingMovement(CASES.rimSt2Built())).toEqual([]);
    // The worked example the writer copies from leaves nothing out.
    expect(missingMovement(CASES.printer())).toEqual([]);
  });
});

describe('real stations', () => {
  const told = (name) => faults(CASES[name]());

  it('rims ST2 as it was built: the rim goes through the spigot and the jaws, in and out', () => {
    const found = told('rimSt2Built');
    expect(found.map(({ path }) => path)).toEqual(['/process/steps/1/movement', '/process/steps/11/movement']);
    found.forEach(({ message, fix }) => {
      expect(message).toMatch(/Hub spigot.*Jaw1.* of Turntable, 80 mm deep/);
      expect(fix).toMatch(/80 mm higher.*set the product down on it/);
    });
    expect(found[0].message).toContain('at about 4 s');
  });

  it('rims ST1: the rim goes through the open door leaf and the front wall, on the way its document gives', () => {
    const found = told('rimSt1Now');
    expect(found.map(({ message }) => message)).toEqual([expect.stringMatching(/LeftLeaf.*FrontLeft/), expect.stringMatching(/RightLeaf.*FrontRight/)]);
  });

  it('rims ST1 before its repair measures the rim from another point than ST2', () => {
    const errors = (st1) => validateLineSpec(rimLine, { stations: { 'rim-line-machining': CASES[st1](), 'rim-line-painting': CASES.rimSt2Placed() } }).errors.filter(({ message }) => /measure/.test(message));
    expect(errors('rimSt1Before')).toEqual([expect.objectContaining({ path: '/stations/0', message: expect.stringMatching(/different points: .* 0.1 m above the port's height/) })]);
    expect(errors('rimSt1Now')).toEqual([]);
  });

  it('BMX ST2 as first built: one robot carries and welds, and nothing else is wrong', () => {
    expect(told('bmxSt2First').map(({ message }) => message)).toEqual([expect.stringMatching(/carries with TubeGripperB .* welds with WeldTorchB/)]);
  });

  it('BMX ST5 as first built: the freed hook rises through the tube, and the wheels sink into the stand', () => {
    expect(told('bmxSt5First').map(({ message }) => message)).toEqual([expect.stringMatching(/J-hook .*in its way/), expect.stringMatching(/through .*Deck/), expect.stringMatching(/through Ramp/)]);
  });

  ['rimSt2Placed', 'tableDrilled', 'carPainted', 'camera', 'printer'].forEach((name) => it(`${name}: no false alarm, and quick`, () => {
    const spec = CASES[name]();
    const from = performance.now();
    expect(validateSpec(spec).errors).toEqual([]);
    expect(performance.now() - from).toBeLessThan(1500);
  }));
});

describe('the shapes', () => {
  const cube = bodyOf([{ shape: 'box', size: [1, 1, 1], at: [0, 0.5, 0] }]);
  const disc = bodyOf([{ shape: 'cylinder', size: [1, 0.2, 1], at: [0, 0.1, 0] }]);

  it('say how deep, how far, and what stands on what', () => {
    expect(depth(cube, cube, [0.9, 0, 0])).toBeCloseTo(0.1);
    expect(depth(cube, cube, [1.3, 0, 0])).toBeCloseTo(-0.3);
    expect(depth(disc, cube, [0.9, 0, 0.9])).toBeLessThan(0); // a corner of its box, not of the disc
    expect(depth(cube, bodyOf([{ shape: 'cylinder', axis: 'z', size: [0.4, 0.4, 1], at: [0, 0.2, 0] }]), [0.65, 0, 0])).toBeCloseTo(0.05, 1);
    expect(footing(cube, [cube], [0, 1.004, 0]).gap).toBeCloseTo(0.004);
    expect(footing(cube, [cube], [3, 1, 0]).gap).toBe(Infinity);
    expect(outside(footing(cube, [cube], [0.7, 1, 0]).points, [0.7, 0])).toBeCloseTo(0.2);
  });
});
