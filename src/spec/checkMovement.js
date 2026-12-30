import { reachProblem } from './reach.js';
import { bodyOf, depth, footing, highest, lowest, middle, outside, turned } from './shapes.js';

/*
 * Can the process a station's document describes physically happen? Nothing is built for this: the
 * steps' `movement` says where the product is and what holds it, the equipment's `pieces` say what is
 * solid, and this file walks through one unit's cycle in small steps (and through a second one, which
 * finds every door and clamp where the first left it).
 *
 *   tracksMovement(spec)          whether the document says how its product moves at all. Older
 *                                 documents don't, and are left alone
 *   checkMovement(spec, report)   report.error(path, message, fix) and report.warn(path, message)
 *   missingMovement(spec)         → [{ path, message }]: what a new document still has to say
 *   handOver(spec, side)          → { what, above } | null: how far above its port's height the
 *                                 product's measuring point is at the 'input' or the 'output'
 *   movesOf(spec)                 → { nameOf, moves }: each step's movement, for the page
 *
 * The rules: clear path, support, no jumps, a real mover, held for work, order (doors and clamps),
 * reach, one job per robot, parts come from somewhere. They know shapes, holders and movers, never a
 * product or a machine by name. What simple shapes can't show is measured on the finished station.
 */

/** Metres two things may be in each other: they touch, and the shapes are simple. */
const TOUCH = 0.005;
/** Metres between two things that count as touching. */
const NEAR = 0.01;
/** Metres between the end of one step and the start of the next. */
const SAME_PLACE = 0.01;
/** Metres between two looks along a way. */
const STRIDE = 0.01;
/** Metres a pusher may travel before it meets the product. */
const PUSH_GAP = 0.3;
/** Metres of a machine's height that its solid pieces may leave open where the product passes. */
const UNTOLD = 0.05;
const AXES = { x: 0, y: 1, z: 2 };
const ROBOTS = new Set(['cartesianGantry', 'scara', 'sixAxisArm']);
/** Work that pushes the product about: resting on something is not enough. */
const FORCEFUL = new Set(['cut', 'drill', 'weld', 'screw']);
/** 'Painting robot returning home' names a machine, not work. */
const WORK_NAMES = /\b(cut|saw|drill|mill|grind|sand|weld|solder|screw|rivet|press|glu|paint|spray|coat|engrav)(?:s|ing|ting|ling|ding|e|es)?\b(?! (?:robot|arm|gun|head|tool|booth|cell|machine|station)\b)/i;
const WORK_ACTIONS = new Set(['custom', 'toolMove', 'adjust']);

const plus = (a, b) => a.map((value, i) => value + b[i]);
const minus = (a, b) => a.map((value, i) => value - b[i]);
const far = (a, b) => Math.hypot(...minus(a, b));
const floorFar = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const mm = (metres) => `${Math.round(Math.abs(metres) * 1000)} mm`;
const num = (value) => Math.round(value * 1000) / 1000;
const spot = (point) => `[${point.map(num).join(', ')}]`;
const seconds = (value) => `${Math.round(value * 10) / 10} s`;
const listed = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

export const tracksMovement = (spec) => spec.process.steps.some((step) => step.movement);
export const workOf = (step) => (step.work ?? (step.action === 'driveScrews' ? 'screw' : 'none'));

// ---- What the document says is there --------------------------------------------------------------

function worldOf(spec) {
  const pieces = new Map();
  const tools = new Map();
  const equipment = new Map();
  spec.equipment.forEach((item, i) => {
    equipment.set(item.id, { item, path: `/equipment/${i}` });
    (item.tools ?? []).forEach((tool) => tools.set(tool.id, {
      kind: 'tool', id: tool.id, name: tool.name, tool, robot: item,
      holds: tool.holds ?? ['parallelGripper', 'vacuumGripper'].includes(tool.kind),
      body: tool.size ? bodyOf([{ shape: 'box', size: tool.size, at: [0, tool.size[1] / 2, 0] }]) : null,
    }));
    (item.pieces ?? []).forEach((piece, p) => pieces.set(piece.id, {
      kind: 'piece', id: piece.id, name: piece.name, piece, item, path: `/equipment/${i}/pieces/${p}`,
      body: bodyOf([{ ...piece, at: [0, 0, 0] }]),
      places: new Map([[piece.position ?? 'start', piece.at], ...(piece.positions ?? []).map(({ id, at }) => [id, at])]),
    }));
  });
  const things = new Map();
  spec.products.forEach((product) => {
    const { size, carrier } = product;
    const own = product.pieces ?? (size ? [{ shape: 'box', size, at: product.center ?? [0, size[1] / 2, 0] }] : null);
    things.set(product.id, { kind: 'product', id: product.id, name: product.name, product, body: own && bodyOf(own) });
    if (carrier) things.set(carrier.id, { kind: 'carrier', id: carrier.id, name: carrier.name, product, body: bodyOf([{ shape: 'box', size: carrier.size, at: [0, carrier.size[1] / 2, 0] }]) });
    (product.containers ?? []).forEach((container) => things.set(container.id, { kind: 'container', id: container.id, name: container.name, product, body: null }));
    product.parts.forEach((part) => things.set(part.id, {
      kind: 'part', id: part.id, name: part.name, product, part,
      bodyAt: (turn) => bodyOf([{ shape: 'box', size: part.size, at: part.center ?? [0, 0, 0] }], [0, 0, 0], turn),
    }));
  });
  things.forEach((thing) => { if (thing.kind === 'part') thing.body = thing.bodyAt(thing.part.end ?? thing.part.start); });
  return { spec, pieces, tools, equipment, things };
}

/** Ids of holders or movers as what they are. An equipment's id stands for its pieces that do `job`. */
function resolve(world, ids, job) {
  return (ids ?? []).flatMap((id) => {
    if (id === 'worker' || id === 'gravity') return [{ kind: id, id, name: id === 'worker' ? 'a worker' : 'gravity' }];
    const known = world.pieces.get(id) ?? world.tools.get(id) ?? world.things.get(id);
    if (known) return [known];
    const item = world.equipment.get(id)?.item;
    return (item?.pieces ?? []).filter((piece) => piece[job]).map((piece) => world.pieces.get(piece.id));
  });
}

const label = ({ name, id, kind }) => (['worker', 'gravity'].includes(kind) ? name : `${name} (${id})`);

/** A part's pose in the station frame: poses on equipment are there already. */
const inStation = (world, thing, pose) => (world.equipment.has(pose.place) ? pose.at : plus(thing.product.frame.originAtWork, pose.at));

/** A pickPlace step says its movement with the part's own start, end and travel height. */
function pickPlace(world, step) {
  const thing = world.things.get(step.part);
  if (!thing?.part?.start || !thing.part.end) return null;
  const { start, end, grasp = [0, 0, 0], travelHeight } = thing.part;
  const [from, to] = [inStation(world, thing, start), inStation(world, thing, end)];
  const above = travelHeight != null
    ? thing.product.frame.originAtWork[1] + travelHeight - grasp[1]
    : Math.max(from[1], to[1]) + (world.spec.process.recipes.pickPlace?.clearance ?? 0.12);
  const height = Math.max(above, from[1], to[1]);
  const lowered = step.insert ? plus(to, step.insert) : to;
  return {
    what: step.part, from, to,
    via: [[from[0], height, from[2]], [lowered[0], height, lowered[2]], ...(step.insert ? [lowered] : [])],
    movedBy: [step.tool],
    heldBy: { start: [start.place], way: [step.tool], end: [end.place === 'assembled' ? thing.product.id : end.place] },
    turns: [start, end],
  };
}

function movementOf(world, step) {
  const recipe = step.action === 'pickPlace' ? pickPlace(world, step) : null;
  const { movement } = step;
  if (!movement) return recipe;
  const { start, way = start, end = way } = movement.heldBy;
  const moves = movement.to || movement.via?.length || recipe;
  return {
    ...(recipe ?? {}), ...movement,
    to: movement.to ?? recipe?.to ?? movement.from,
    via: movement.via ?? recipe?.via ?? [],
    movedBy: movement.movedBy ?? recipe?.movedBy ?? (moves ? [] : null),
    heldBy: { start, way: movement.heldBy.way ?? recipe?.heldBy.way ?? way, end: movement.heldBy.end ?? recipe?.heldBy.end ?? end },
  };
}

// ---- References, and what each piece says about itself ----------------------------------------------

function checkReferences(world, { error }) {
  const { spec, pieces, tools, things, equipment } = world;
  const seen = new Map([...equipment.keys(), ...tools.keys(), ...things.keys()].map((id) => [id, 'an object']));
  spec.equipment.forEach((item, i) => (item.pieces ?? []).forEach((piece, p) => {
    const path = `/equipment/${i}/pieces/${p}`;
    if (seen.has(piece.id)) error(`${path}/id`, `'${piece.id}' is already the id of ${seen.get(piece.id)}`, 'give the piece an id of its own');
    seen.set(piece.id, `a piece of ${item.id}`);
    if (piece.positions && !piece.position) error(path, `${piece.name} has other positions, but the one it starts in has no name`, "name it in 'position'");
    if (piece.grips && !pieces.get(piece.id).places.has(piece.grips)) error(`${path}/grips`, `${piece.name} has no position '${piece.grips}'`, `use one of ${[...pieces.get(piece.id).places.keys()].join(', ')}`);
    if (piece.holds === 'clamps' && piece.positions && !piece.grips) error(path, `${piece.name} clamps and moves, but doesn't say in which position it presses on the product`, "name that position in 'grips'");
    if (piece.enters && !things.has(piece.enters.what)) error(`${path}/enters/what`, `no product or part '${piece.enters.what}'`);
    if (!item.size) return;
    const center = item.envelopeCenter ? [item.envelopeCenter[0], 0, item.envelopeCenter[1]] : item.position;
    const points = pieces.get(piece.id).body.flatMap(({ poly, low, high }) => poly.flatMap(([x, z]) => [[x, low, z], [x, high, z]]));
    const over = Math.max(...points.map((point) => {
      const [x, , z] = turned(minus(plus(point, piece.at), center), { yaw: -(item.yaw ?? 0) });
      const y = point[1] + piece.at[1] - item.position[1];
      return Math.max(Math.abs(x) - item.size[0] / 2, Math.abs(z) - item.size[2] / 2, y - item.size[1], -y);
    }));
    if (over > 0.03) error(`${path}/at`, `${piece.name} reaches ${mm(over)} outside the size of ${item.id}`, `pieces are given in the station frame: check its place, or make ${item.id}'s size hold it`);
  }));
  const holder = (id) => id === 'worker' || pieces.has(id) || tools.has(id) || things.has(id) || equipment.has(id);
  spec.process.steps.forEach((step, i) => {
    const path = `/process/steps/${i}`;
    (step.pieceMoves ?? []).forEach(({ piece, to }, m) => {
      const known = pieces.get(piece);
      if (!known) error(`${path}/pieceMoves/${m}/piece`, `no solid piece '${piece}'`, "add it to its equipment's 'pieces'");
      else if (!known.places.has(to)) error(`${path}/pieceMoves/${m}/to`, `${known.name} has no position '${to}'`, `use one of ${[...known.places.keys()].join(', ')}, or add it to its 'positions'`);
    });
    if (step.action === 'toolChange' && !(step.robot && step.tool)) error(path, "a toolChange step needs 'robot' and 'tool' (the tool it takes)");
    if (step.toolPath && !step.robot) error(`${path}/toolPath`, "a toolPath needs the step's 'robot'");
    const { movement } = step;
    if (!movement) return;
    if (!things.has(movement.what)) error(`${path}/movement/what`, `no product, carrier or part '${movement.what}'`);
    const need = (ids, job, at, words) => (ids ?? []).forEach((id, k) => {
      if (id === 'gravity' && job === 'carries') return;
      if (!holder(id)) error(`${path}/movement/${at}/${k}`, `no piece, tool or carrier '${id}'`);
      else if (!resolve(world, [id], job).length) error(`${path}/movement/${at}/${k}`, `${id} has no solid piece that ${words}`, `give ${id} that piece, with its '${job}'`);
      else if (pieces.has(id) && !pieces.get(id).piece[job]) error(`${path}/movement/${at}/${k}`, `${label(pieces.get(id))} doesn't say how it ${words}`, `add '${job}' to it`);
      else if (tools.has(id) && !tools.get(id).holds) error(`${path}/movement/${at}/${k}`, `${label(tools.get(id))} is not a gripper: it can't hold or carry anything`, "use a gripper, or say 'holds: true' if this tool really grips");
    });
    ['start', 'way', 'end'].forEach((when) => need(movement.heldBy[when], 'holds', `heldBy/${when}`, 'holds the product'));
    need(movement.movedBy, 'carries', 'movedBy', 'moves the product');
  });
}

// ---- One robot, one job ----------------------------------------------------------------------------

/** A robot that carries things with one tool and works with another has to change tools in between. */
function checkRobotJobs(world, { error }) {
  const { spec, tools, equipment } = world;
  const inHand = new Map();
  const told = new Set();
  spec.process.steps.forEach((step, i) => {
    const mover = (movementOf(world, step)?.movedBy ?? []).map((id) => tools.get(id)).find(Boolean);
    if (step.action === 'toolChange') { inHand.set(step.robot, { tool: step.tool, step }); return; }
    const works = workOf(step) !== 'none' && step.robot && step.tool;
    const used = works ? { robot: step.robot, tool: step.tool, job: workOf(step) } : mover && { robot: mover.robot.id, tool: mover.id, job: 'carry' };
    if (!used || !ROBOTS.has(equipment.get(used.robot)?.item.kind)) return;
    const before = inHand.get(used.robot);
    inHand.set(used.robot, { ...used, step });
    if (!before || before.tool === used.tool || told.has(used.robot)) return;
    // The kit's gripper head has a screwdriver beside the fingers: those two share one wrist.
    if ([before.tool, used.tool].some((id) => tools.get(id)?.tool.kind === 'screwdriver')) return;
    told.add(used.robot);
    const { name } = equipment.get(used.robot).item;
    const does = (job, tool) => (job === 'carry' ? `carries with ${tool}` : `${job}s with ${tool}`);
    error(`/process/steps/${i}/tool`, `${name} (${used.robot}) ${before.job ? does(before.job, before.tool) : `has ${before.tool}`} in '${before.step.name}' and then ${does(used.job, used.tool)} in '${step.name}', and no step changes its tool`, "give the two jobs to two robots, or add a step with the action 'toolChange' (and its time) before this one, and one that changes back");
  });
}

// ---- Walking through a cycle ------------------------------------------------------------------------

class Walk {
  constructor(world, fault, warn, { outcome, alone, places, second }) {
    Object.assign(this, { world, fault, warn, outcome, alone, second });
    /** Each piece's place now: { at, name }. A second unit finds the pieces where the first left them. */
    this.places = places ?? new Map([...world.pieces].map(([id, { piece }]) => [id, { at: piece.at, name: piece.position ?? 'start' }]));
    this.at = new Map(); // product, carrier or part → where it is
    this.held = new Map(); // → the ids that hold it
    this.jammed = new Set(); // pieces that closed on it: told then, not again as a thing in its way
    this.carried = new Set(); // pieces that went along with it
    this.placed = new Set(); // products that got a part here
    this.time = 0;
  }

  run() {
    const { steps } = this.world.spec.process;
    steps.forEach((step, i) => {
      if (step.onlyFor && step.onlyFor !== this.outcome) return;
      if (step.standAloneOnly && !this.alone) return;
      this.step(step, `/process/steps/${i}`);
      this.time += step.duration;
    });
    if (!this.alone && this.outcome === this.world.spec.process.outcomes?.[0]?.id) this.checkLeaves(steps);
    // A hook or a lift that went along with the product comes back for the next one (or is another one).
    this.carried.forEach((id) => { const { piece } = this.world.pieces.get(id); this.places.set(id, { at: piece.at, name: piece.position ?? 'start' }); });
    return this.places;
  }

  say(path, key, text, fix) {
    this.fault(path, key, this.second ? `For the next unit, which finds the machines as this one leaves them: ${text}` : text, fix);
  }

  bodyAt(id) {
    const { body } = this.world.pieces.get(id);
    return { body, at: this.places.get(id).at };
  }

  // ---- Holding ----

  /** Which of these holders really hold it here, and why the others don't. */
  holding(thing, at, ids, body = thing.body) {
    const good = [];
    const why = [];
    const tops = [];
    resolve(this.world, ids, 'holds').forEach((holder) => {
      if (holder.kind === 'tool') { if (holder.holds) good.push(holder); return; }
      if (holder.kind !== 'piece') { good.push(holder); return; }
      if (!body) { good.push(holder); return; }
      const { piece } = holder;
      const place = this.places.get(holder.id);
      if (piece.holds === 'rests') { tops.push(holder); return; }
      if (piece.grips && place.name !== piece.grips) { why.push(`${label(holder)} is ${place.name}`); return; }
      const inside = depth(body, holder.body, minus(at, place.at));
      if (inside < -NEAR) why.push(`${label(holder)} is ${mm(inside)} away from it`);
      else good.push(holder);
    });
    if (tops.length) {
      const problem = this.standing(thing, at, tops, body);
      if (problem) why.push(problem);
      else good.push(...tops);
    }
    // An equipment without pieces where a part waits (a table, a tray) counts: the part's place is checked apart.
    (ids ?? []).forEach((id) => { const known = this.world.equipment.get(id); if (known && !known.item.pieces) good.push({ kind: 'equipment', id, name: known.item.name }); });
    return { good, why };
  }

  /** Why it doesn't stand on these pieces here, or null when it does. */
  standing(thing, at, tops, body, moved = [0, 0, 0]) {
    const under = tops.map((top) => bodyShift(top.body, plus(this.places.get(top.id).at, top.piece.carries?.how === 'with' ? moved : [0, 0, 0])));
    const { gap, points } = footing(body, under, at, NEAR);
    const names = listed(tops.map(label));
    if (gap === Infinity) return `${names} ${tops.length > 1 ? 'are' : 'is'} not under it at ${spot(at)}`;
    if (!points.length) return gap > 0 ? `its underside is ${mm(gap)} above ${names}` : `its underside is ${mm(gap)} below the top of ${names}`;
    const center = plus([middle(body)[0], 0, middle(body)[1]], at);
    const beyond = outside(points, [center[0], center[2]]);
    return beyond > TOUCH ? `its middle is ${mm(beyond)} beyond where it stands on ${names}, so it tips over` : null;
  }

  // ---- One step ----

  step(step, path) {
    const movement = movementOf(this.world, step);
    const thing = movement && this.world.things.get(movement.what);
    if (!thing) {
      if (step.action === 'conveyorTravel') this.say(path, 'untold', `'${step.name}' moves the product, but doesn't say from where to where and what carries it`, "add its 'movement'");
      this.setPieces(step, 'before', path);
      this.checkWork(step, path, null);
      this.setPieces(step, 'after', path);
      this.checkStillHeld(step, path, null);
      this.checkToolPath(step, path);
      return;
    }
    const at = `${path}/movement`;
    this.checkAppears(thing, movement, step, at);
    this.checkFrom(thing, movement, step, at);
    this.at.set(thing.id, movement.from);
    this.held.set(thing.id, movement.heldBy.start);
    const stays = far(movement.from, movement.to) < 1e-6 && !movement.via.length;
    const startBody = thing.part ? thing.bodyAt(movement.turns?.[0] ?? thing.part.start) : thing.body;
    this.needHeld(thing, movement.from, movement.heldBy.start, `${at}/heldBy/start`, step, 'when it starts', startBody);
    this.setPieces(step, 'before', path, movement);
    this.checkWork(step, path, movement);
    if (stays) this.rest(thing, movement, step, at);
    else this.travel(thing, movement, step, at);
    this.at.set(thing.id, movement.to);
    this.held.set(thing.id, movement.heldBy.end);
    this.setPieces(step, 'after', path, movement);
    this.needHeld(thing, movement.to, movement.heldBy.end, `${at}/heldBy/${movement.heldBy.end === movement.heldBy.start ? 'start' : 'end'}`, step, 'when it ends', thing.body);
    if (thing.part?.end?.place === 'assembled' && far(movement.to, inStation(this.world, thing, thing.part.end)) < 0.02) this.fitted(thing, movement, step, at);
    this.checkStillHeld(step, path, thing);
    this.checkToolPath(step, path);
  }

  /** A part reached its place in the product: from now on it goes where the product goes. */
  fitted(thing, movement, step, path) {
    const { product } = thing;
    this.placed.add(product.id);
    const carried = this.at.has(product.id) || (product.carrier && this.at.has(product.carrier.id));
    if (carried) this.at.delete(thing.id);
    else if (movement.heldBy.end.includes(product.id)) {
      this.say(path, `loose ${thing.id}`, `${label(thing)} is put in its place at ${spot(movement.to)}, but nothing holds the product there yet`, `add 'movement' to '${step.name}' and say in heldBy.end what holds the part (a jig's cradle or clamp)`);
    }
  }

  /** The first time something is there it has to come from somewhere. */
  checkAppears(thing, { from }, step, path) {
    if (this.at.has(thing.id)) return;
    const { spec } = this.world;
    if (thing.kind === 'part') {
      const { start, end } = thing.part;
      if (!start) this.say(path, `from ${thing.id}`, `${label(thing)} is there all at once in '${step.name}': no rack, tray, feeder or station before gives it`, "give the part a 'start' on the equipment or in the container it waits in");
      else if (step.action === 'pickPlace' && start.place === 'assembled' && end?.place === 'assembled') this.say(path, `from ${thing.id}`, `${label(thing)} is picked up in '${step.name}', but its start is already in the product`, 'let it start on a rack, tray or feeder, or in a container that comes with the product');
      else if (this.world.equipment.has(start.place) && far(from, start.at) > 0.02) this.say(path, `from ${thing.id}`, `${label(thing)} waits at ${spot(start.at)}, but '${step.name}' takes it from ${spot(from)}`, 'use the same place for both');
      return;
    }
    const { product } = thing;
    const { input } = spec.layout.ports;
    const reach = Math.max(0.1, ...[product.size, product.carrier?.size].filter(Boolean).map((size) => Math.max(size[0], size[2]) / 2));
    const carrier = product.carrier && thing.kind === 'product' ? this.at.get(product.carrier.id) : null;
    if (step.standAloneOnly || product.madeHere) return;
    if (carrier && floorFar(from, carrier) <= Math.max(product.carrier.size[0], product.carrier.size[2])) return;
    if (this.placed.has(product.id) && far(from, product.frame.originAtWork) < 0.02) return;
    if (floorFar(from, input.at) <= reach) return;
    this.say(`${path}/from`, `from ${thing.id}`, `${label(thing)} is first seen at ${spot(from)} in '${step.name}', ${num(floorFar(from, input.at))} m from where it comes in (${spot(input.at)})`, 'start at the input port, or say how it gets here');
  }

  checkFrom(thing, { from, heldBy }, step, path) {
    const last = this.at.get(thing.id);
    if (!last) return;
    if (far(last, from) > SAME_PLACE) this.say(`${path}/from`, 'jump', `${label(thing)} jumps: the step before leaves it at ${spot(last)}, and '${step.name}' starts with it at ${spot(from)}, ${mm(far(last, from))} away`, `start at ${spot(last)}, or add the step that moves it`);
    const ids = (list) => new Set(resolve(this.world, list, 'holds').map(({ id }) => id));
    const [before, now] = [ids(this.held.get(thing.id)), ids(heldBy.start)];
    if (before.size && now.size && ![...now].some((id) => before.has(id))) {
      this.say(`${path}/heldBy/start`, 'holder', `${label(thing)} changes hands between two steps: the step before ends with it held by ${[...before].join(', ')}, and '${step.name}' starts with ${[...now].join(', ')}`, 'let one step start with the old holder and end with the new one, both touching it');
    }
  }

  needHeld(thing, at, ids, path, step, when, body) {
    const { good, why } = this.holding(thing, at, ids, body);
    if (good.length || !resolve(this.world, ids, 'holds').length) return;
    // The next steps find it just as loose: said once.
    this.say(path, `* held ${thing.id} ${listed(why)}`, `Nothing holds ${label(thing)} ${when} '${step.name}': ${listed(why)}`, 'correct its position, or name what really holds it there');
  }

  /** What isn't named in this step stays where it was, so what held it must still hold it. */
  checkStillHeld(step, path, moved) {
    this.at.forEach((at, id) => {
      if (id === moved?.id || !step.pieceMoves) return;
      const thing = this.world.things.get(id);
      const { good, why } = this.holding(thing, at, this.held.get(id));
      if (!good.length && why.length) this.say(path, `dropped ${id}`, `After '${step.name}' nothing holds ${label(thing)}: ${listed(why)}`, "say in this step's 'movement' what holds it now");
    });
  }

  // ---- Pieces that move by themselves ----

  setPieces(step, when, path, movement = null) {
    (step.pieceMoves ?? []).forEach((move, m) => {
      if (move.when !== when) return;
      const moving = this.world.pieces.get(move.piece);
      const target = moving?.places.get(move.to);
      if (!target) return;
      const place = this.places.get(move.piece);
      this.jammed.delete(move.piece);
      this.sweep(moving, place, target, move, step, `${path}/pieceMoves/${m}`, movement);
      Object.assign(place, { at: target, name: move.to });
    });
  }

  sweep(moving, place, target, move, step, path) {
    const way = minus(target, place.at);
    const length = Math.hypot(...way);
    if (length < 1e-6) return;
    const { piece } = moving;
    const gripping = ['clamps', 'hangs', 'nests'].includes(piece.holds);
    const looks = Math.min(400, Math.ceil(length / STRIDE));
    const meets = (body, at) => {
      const first = depth(moving.body, body, minus(place.at, at));
      // A clamp or a hook may reach into what it holds, or let go of it. Right through is too far.
      if (gripping && Math.max(first, depth(moving.body, body, minus(target, at))) > TOUCH) return 0;
      let worst = 0;
      for (let k = 1; k <= looks; k += 1) worst = Math.max(worst, depth(moving.body, body, minus(plus(place.at, way.map((value) => (value * k) / looks)), at)));
      return worst > TOUCH && worst > first + 1e-6 ? worst : 0;
    };
    this.at.forEach((at, id) => {
      const thing = this.world.things.get(id);
      if (!thing.body || this.fits(piece, thing, way)) return;
      const inside = meets(thing.body, at);
      if (inside) this.jammed.add(piece.id);
      if (inside) this.say(path, `sweep ${piece.id} ${id}`, `${label(moving)} goes to '${move.to}' in '${step.name}' while ${label(thing)} is in its way at ${spot(at)} (${mm(inside)} into it)`, 'move the piece before the product comes or after it has gone, or change where the product stands');
    });
    this.world.pieces.forEach((other) => {
      if (other.item === moving.item || other.piece.carries?.how === 'over') return; // a stop pin comes up between the rollers
      const inside = meets(other.body, this.places.get(other.id).at);
      if (inside) this.say(path, `sweep ${piece.id} ${other.id}`, `${label(moving)} goes ${mm(inside)} into ${label(other)} of ${other.item.id} when it moves to '${move.to}' in '${step.name}'`, 'give it another position or way, or move one of the two');
    });
  }

  /** An intended fit, and the movement goes along it. */
  fits({ enters }, thing, way) {
    if (!enters) return false;
    const { product } = thing;
    if (enters.what !== thing.id && !(thing.kind !== 'part' && (enters.what === product.id || product.parts.some(({ id }) => id === enters.what)))) return false;
    const length = Math.hypot(...way);
    return length < 1e-6 || Math.abs(way[AXES[enters.along]]) >= 0.99 * length;
  }

  // ---- The product's own way ----

  /** It stays: held by the old holder or the new one all the while, and nothing solid is in it. */
  rest(thing, movement, step, path) {
    const { start, end } = movement.heldBy;
    this.needHeld(thing, movement.from, [...start, ...end], `${path}/heldBy/start`, step, 'during', thing.body);
    const hits = new Hits();
    // Where it stood before, what is in it was told then.
    if (this.looked === `${thing.id} ${spot(movement.from)}` && !step.pieceMoves) return;
    this.look(thing, thing.body, movement.from, [0, 0, 0], { holders: new Set(resolve(this.world, [...start, ...end], 'holds').map(({ id }) => id)), along: new Set(), time: this.time, hits });
    this.tellHits(hits, thing, step, path, `* in ${spot(movement.from)}`);
    this.looked = `${thing.id} ${spot(movement.from)}`;
  }

  travel(thing, movement, step, path) {
    const { world } = this;
    const points = [movement.from, ...movement.via, movement.to];
    const legs = points.slice(1).map((to, i) => ({ from: points[i], way: minus(to, points[i]) })).filter(({ way }) => Math.hypot(...way) > 1e-6);
    const total = legs.reduce((sum, { way }) => sum + Math.hypot(...way), 0);
    const holders = resolve(world, movement.heldBy.way, 'holds');
    const movers = resolve(world, movement.movedBy, 'carries');
    const goes = ({ kind, piece }) => kind === 'piece' && piece.carries?.how === 'with';
    const along = new Set(holders.filter(goes).map(({ id }) => id));
    // A paddle or a pusher waits beside the way, pushes when the product is there and goes back by itself.
    const pushers = new Set(movers.filter((mover) => goes(mover) && !along.has(mover.id)).map(({ id }) => id));
    if (!movers.length) {
      this.say(path, 'mover', `${label(thing)} moves ${num(total)} m in '${step.name}', but nothing is named that moves it`, "name it in 'movedBy': a belt's top, a gripper, a lift, a pusher");
    }
    this.checkReach(movers, movement, thing, points, step, path);
    this.checkLetGo(thing, movement, holders, along, step, path);

    // What holds it all the way: a tool, a person, or a piece that goes along with it.
    const firm = holders.filter((holder) => holder.kind !== 'piece' || (goes(holder) && holder.piece.holds !== 'rests'));
    const firmHolds = !firm.length ? null : this.holding(thing, movement.from, firm.map(({ id }) => id), thing.part ? thing.bodyAt(movement.turns?.[0] ?? thing.part.start) : thing.body);
    const tops = holders.filter(({ kind, piece }) => kind === 'piece' && piece.holds === 'rests');
    const fixed = holders.filter((holder) => holder.kind === 'piece' && holder.piece.holds !== 'rests' && !goes(holder));
    if (!firmHolds?.good.length && !tops.length) {
      const told = !this.holding(thing, movement.from, movement.heldBy.start).good.length;
      const why = told ? null : firmHolds?.why.length ? listed(firmHolds.why) : fixed.length ? `${listed(fixed.map(label))} ${fixed.length > 1 ? "don't" : "doesn't"} go along with it` : null;
      if (why) this.say(`${path}/heldBy/${movement.heldBy.way === movement.heldBy.start ? 'start' : 'way'}`, 'way', `Nothing holds ${label(thing)} on its way in '${step.name}': ${why}`, 'name a gripper, a carrier or a piece that carries it');
    }
    const closest = new Map([...pushers].map((id) => [id, Infinity]));
    const hits = new Hits();
    const toolHits = new Hits();
    const tool = movers.find(({ kind, body }) => kind === 'tool' && body);
    const grasp = this.graspOf(movement, thing);
    let gone = 0;
    // It wasn't held to begin with, or has nothing under it: told once, not for every rule it breaks.
    let fell = !this.holding(thing, movement.from, movement.heldBy.start, thing.part ? thing.bodyAt(movement.turns?.[0] ?? thing.part.start) : thing.body).good.length;
    let stopped = fell;
    legs.forEach(({ from, way }, l) => {
      const length = Math.hypot(...way);
      const axes = Object.keys(AXES).filter((axis) => Math.abs(way[AXES[axis]]) > Math.max(TOUCH, 0.02 * length));
      const able = (mover) => (['tool', 'worker'].includes(mover.kind) ? axes : mover.kind === 'gravity' ? (way[1] < -0.02 * length ? axes : []) : mover.piece.carries?.along ?? []);
      const missing = axes.filter((axis) => !movers.some((mover) => able(mover).includes(axis)));
      if (movers.length && missing.length && !stopped) {
        stopped = true;
        const up = missing.includes('y');
        this.say(`${path}/movedBy`, 'mover', `${label(thing)} goes ${up ? `${way[1] > 0 ? 'up' : 'down'} ${mm(way[1])}` : `${num(Math.abs(way[AXES[missing[0]]]))} m along ${missing[0]}`} in '${step.name}', and ${listed(movers.map(label))} can't move it that way`, up ? 'name a lift, a hoist or a gripper that does it, or keep it at one height' : 'name what moves it that way, or change the way');
      }
      const body = thing.part && movement.turns ? thing.bodyAt(movement.turns[l === 0 ? 0 : 1]) : thing.body;
      const riders = this.riders(thing);
      const looks = Math.max(1, Math.min(2000, Math.ceil(length / STRIDE)));
      for (let k = l === 0 ? 0 : 1; k <= looks; k += 1) {
        const at = plus(from, way.map((value) => (value * k) / looks));
        const moved = minus(at, movement.from);
        const time = this.time + (step.duration * (gone + (length * k) / looks)) / total;
        if (body) {
          if (!firmHolds?.good.length && tops.length && !fell) {
            const problem = this.standing(thing, at, tops, body, moved);
            if (problem) {
              fell = true;
              stopped = true;
              this.say(`${path}/heldBy`, 'support', `${label(thing)} has nothing under it at about ${seconds(time)}, in '${step.name}', at ${spot(at)}: ${problem}`, 'close the gap, or name what holds it there');
            }
          }
          const over = movers.filter(({ kind, piece }) => kind === 'piece' && piece.carries?.how === 'over');
          if (over.length === movers.length && over.length && !stopped && !over.some((mover) => footing(body, [bodyShift(mover.body, this.places.get(mover.id).at)], at, NEAR).points.length)) {
            stopped = true;
            this.say(`${path}/movedBy`, 'mover', `${label(thing)} stops at ${spot(at)} (about ${seconds(time)}) in '${step.name}': from there on it no longer touches ${listed(over.map(label))}`, 'name what moves it from there, or make that piece reach further');
          }
          closest.forEach((away, id) => { if (away > PUSH_GAP) closest.set(id, Math.min(away, -depth(body, this.world.pieces.get(id).body, minus(at, this.places.get(id).at)))); });
          this.look(thing, body, at, way, { holders: pushers, along, time, hits });
          riders.forEach(({ thing: rider, offset }) => this.look(rider, rider.body, plus(at, offset), way, { holders: pushers, along, time, hits }));
        }
        if (tool) this.lookTool(tool, plus(at, grasp), time, toolHits);
        along.forEach((id) => this.lookPiece(id, moved, time, toolHits));
      }
      gone += length;
    });
    closest.forEach((away, id) => {
      if (!thing.body || away <= PUSH_GAP) return;
      this.say(`${path}/movedBy`, `mover ${id}`, `${label(world.pieces.get(id))} never comes nearer than ${num(away)} m to ${label(thing)} in '${step.name}', so it can't move it`, 'name what really moves it, or bring that piece to its way');
    });
    this.tellHits(hits, thing, step, path);
    this.tellHits(toolHits, null, step, path);
    const shift = minus(movement.to, movement.from);
    along.forEach((id) => { const place = this.places.get(id); place.at = plus(place.at, shift); this.carried.add(id); });
  }

  /** The product standing on its carrier goes along with it. */
  riders(thing) {
    if (thing.kind !== 'carrier') return [];
    const product = this.world.things.get(thing.product.id);
    const { parts, frame, size } = thing.product;
    // Built up on its carrier here, or taken off it: its finished size says nothing about it now.
    const later = this.world.spec.process.steps.some((step) => step.movement?.what === product.id);
    const building = parts.some((part) => part.handledHere && part.end?.place === 'assembled');
    if (!product.body || !size || later || building) return [];
    const at = this.world.spec.layout.workPosition;
    return [{ thing: product, offset: [frame.originAtWork[0] - at[0], thing.product.carrier.size[1], frame.originAtWork[2] - at[2]] }];
  }

  graspOf(movement, thing) {
    if (movement.grasp) return movement.grasp;
    if (thing.part?.grasp) return turned(thing.part.grasp, thing.part.end ?? {});
    if (!thing.body) return [0, 0, 0];
    const [x, z] = middle(thing.body);
    return [x, highest(thing.body), z];
  }

  checkReach(movers, movement, thing, points, step, path) {
    const mover = movers.find(({ kind }) => kind === 'tool');
    // The kit's own pick and place is checked with the part's poses (validateSpec).
    if (!mover || !ROBOTS.has(mover.robot.kind) || movement.turns) return;
    const grasp = this.graspOf(movement, thing);
    const bad = points.map((point) => plus(point, grasp)).map((point) => ({ point, problem: reachProblem(mover.robot, point) })).find(({ problem }) => problem);
    if (bad) this.say(path, 'reach', `${mover.robot.name} can't carry ${label(thing)} through ${spot(bad.point)} in '${step.name}': ${bad.problem}`, 'move the robot or the point, or take another way');
  }

  /** What held it must let go before it leaves. */
  checkLetGo(thing, movement, holders, along, step, path) {
    resolve(this.world, movement.heldBy.start, 'holds').forEach((holder) => {
      if (holder.kind !== 'piece' || holder.piece.holds !== 'clamps' || !holder.piece.grips || along.has(holder.id)) return;
      if (this.places.get(holder.id).name !== holder.piece.grips) return;
      this.say(`${path}/heldBy/start`, `shut ${holder.id}`, `${label(holder)} is still ${holder.piece.grips} when ${label(thing)} moves away in '${step.name}'`, "open it first, with this step's 'pieceMoves' (when: before)");
    });
  }

  // ---- What is in the way ----

  look(thing, body, at, way, { holders, along, time, hits }) {
    if (!body) return;
    this.world.pieces.forEach((other) => {
      if (along.has(other.id) || this.jammed.has(other.id)) return;
      const { piece } = other;
      const place = this.places.get(other.id);
      const move = minus(at, place.at);
      if (apart(body, other.body, move)) return;
      const inside = depth(body, other.body, move);
      if (inside <= TOUCH) return;
      if (holders.has(other.id) && piece.holds !== 'rests') return; // what holds or pushes it touches it
      const length = Math.hypot(...way);
      // It lies in its nest, is set down into it from above, or is lifted out of it.
      if (piece.holds === 'nests' && (length < 1e-6 || Math.abs(way[1]) >= 0.99 * length)) return;
      const shut = piece.grips && place.name === piece.grips && length > 0;
      if (this.fits(piece, thing, way) && !shut) return;
      hits.add(other, inside, { time, at, shut: shut && this.fits(piece, thing, way), sideways: Boolean(piece.enters) && !shut, low: lowest(body) + at[1], top: highest(other.body) + place.at[1] });
    });
    this.world.equipment.forEach(({ item }) => {
      if (['floor', 'cartesianGantry', 'scara', 'sixAxisArm'].includes(item.kind) || !item.size) return;
      const envelope = this.envelope(item);
      if (apart(body, envelope, at) || depth(body, envelope, at) <= TOUCH) return;
      if (!item.pieces) {
        this.say(this.world.equipment.get(item.id).path, `unknown ${item.id}`, `${label(thing)} passes through the space of ${item.name} (${item.id}) at ${spot(at)}, and the document doesn't say what is solid there`, `give ${item.id} its solid 'pieces', or keep the product out of it`);
      } else if (!this.second && !['palletConveyor', 'beltConveyor'].includes(item.kind)) {
        const top = Math.max(...item.pieces.flatMap((piece) => { const known = this.world.pieces.get(piece.id); return [...known.places.values()].map((place) => highest(known.body) + place[1]); }));
        const full = item.position[1] + item.size[1];
        const over = Math.min(full, highest(body) + at[1]) - Math.max(top, lowest(body) + at[1]);
        if (over > UNTOLD) this.warn(this.world.equipment.get(item.id).path, `top ${item.id}`, `${item.name} (${item.id}) is ${num(full)} m high, but its solid pieces end at ${num(top)} m, and the product passes over it at ${num(lowest(body) + at[1])} m: give the piece that stands there, or the size without it`);
      }
    });
  }

  envelope(item) {
    this.envelopes ??= new Map();
    if (!this.envelopes.has(item.id)) {
      const [x, z] = item.envelopeCenter ?? [item.position[0], item.position[2]];
      this.envelopes.set(item.id, bodyOf([{ shape: 'box', size: item.size, at: [x, item.position[1] + item.size[1] / 2, z], yaw: item.yaw }]));
    }
    return this.envelopes.get(item.id);
  }

  lookTool(tool, at, time, hits, thing = null) {
    this.world.pieces.forEach((other) => {
      if (other.item === tool.robot) return;
      const move = minus(at, this.places.get(other.id).at);
      if (apart(tool.body, other.body, move)) return;
      const inside = depth(tool.body, other.body, move);
      if (inside > TOUCH) hits.add(other, inside, { time, at, who: tool });
    });
    if (!thing?.body) return;
    const inside = depth(tool.body, thing.body, minus(at, this.at.get(thing.id)));
    if (inside > TOUCH) hits.add(thing, inside, { time, at, who: tool });
  }

  /** A piece that goes along with the product, against the pieces of the other machines. */
  lookPiece(id, moved, time, hits) {
    const own = this.world.pieces.get(id);
    const at = plus(this.places.get(id).at, moved);
    this.world.pieces.forEach((other) => {
      if (other.item === own.item || other.piece.carries?.how === 'over') return;
      const move = minus(at, this.places.get(other.id).at);
      if (apart(own.body, other.body, move)) return;
      const inside = depth(own.body, other.body, move);
      if (inside > TOUCH) hits.add(other, inside, { time, at, who: own });
    });
  }

  tellHits(hits, thing, step, path, place = '') {
    hits.byItem().forEach(({ names, item, inside, time, at, shut, sideways, low, top, who, opens }) => {
      const mover = thing ?? who;
      const where = item ? `${names} of ${item.id}` : names;
      const moment = `at about ${seconds(time)}, in '${step.name}', with it at ${spot(at)}`;
      const key = `${place}through ${item?.id ?? names} ${mover.id}`;
      if (shut) this.say(path, key, `${label(mover)} meets ${where} while still closed, ${moment}`, "open it first, with 'pieceMoves' (when: before)");
      else {
        const up = thing && top != null ? top - low : 0;
        const higher = up > 0 && up < 0.5 ? `take it at least ${mm(up)} higher, or round it` : `take it another way, at least ${mm(inside)} further off`;
        const fit = !thing ? '' : sideways ? "; it goes into the product by design, but only along the direction its 'enters' gives: set the product down on it (a gripper or a lift)" : `${opens ? "; or move it aside first, with 'pieceMoves'" : ''}; only if it goes into the product by design, give it 'enters'`;
        this.say(path, key, `${label(mover)} goes through ${where}, ${mm(inside)} deep, ${moment}${thing && top != null ? ` (its underside at ${num(low)} m, the top of that at ${num(top)} m)` : ''}`, `${higher}${fit}`);
      }
    });
  }

  // ---- Work, and tools that move on their own ----

  checkWork(step, path, movement) {
    const work = workOf(step);
    if (work === 'none') return;
    const thing = this.workedOn(step, movement);
    if (!thing) {
      this.say(path, 'work', `'${step.name}' works on the product, but no step before it says where the product is and what holds it`, "add 'movement' to the steps before it");
      return;
    }
    const ids = movement?.what === thing.id ? movement.heldBy.start : this.held.get(thing.id);
    const { good } = this.holding(thing, this.at.get(thing.id), ids);
    if (!good.length || !FORCEFUL.has(work) || good.some((holder) => this.firm(holder))) return;
    this.say(path, 'work', `'${step.name}' would push ${label(thing)} away: it only lies on ${listed(good.map(label))}, and nothing keeps it in place`, `clamp it first, or hold it in a nest or with pins, and name that in 'heldBy'`);
  }

  workedOn(step, movement) {
    const { things } = this.world;
    const part = things.get(step.part);
    const product = part?.product ?? things.get(movement?.what)?.product;
    const candidates = [movement?.what, ...(product ? [product.id, product.carrier?.id] : []), ...[...this.at.keys()].filter((id) => things.get(id).kind !== 'part'), ...[...this.at.keys()].reverse()];
    return things.get(candidates.find((id) => id && this.at.has(id)));
  }

  /** Does it keep the product from sliding away? Standing on its carrier counts when the carrier is kept. */
  firm(holder) {
    if (['tool', 'worker'].includes(holder.kind)) return true;
    if (holder.kind === 'piece') return ['clamps', 'nests'].includes(holder.piece.holds);
    if (!this.at.has(holder.id)) return false;
    return this.holding(holder, this.at.get(holder.id), this.held.get(holder.id)).good.some((next) => this.firm(next));
  }

  checkToolPath(step, path) {
    const tool = this.world.tools.get(step.tool);
    if (!step.toolPath || !tool) return;
    const { robot } = tool;
    const bad = ROBOTS.has(robot.kind) && step.toolPath.map((point) => ({ point, problem: reachProblem(robot, point) })).find(({ problem }) => problem);
    if (bad) this.say(`${path}/toolPath`, 'reach', `${robot.name} can't take ${label(tool)} to ${spot(bad.point)} in '${step.name}': ${bad.problem}`, 'move the robot or the point');
    if (!tool.body) return;
    const hits = new Hits();
    const thing = workOf(step) === 'none' ? this.workedOn(step, null) : null;
    const { toolPath } = step;
    toolPath.forEach((point, i) => {
      const from = toolPath[Math.max(0, i - 1)];
      const looks = Math.max(1, Math.ceil(far(from, point) / STRIDE));
      for (let k = 1; k <= looks; k += 1) {
        const at = plus(from, minus(point, from).map((value) => (value * k) / looks));
        this.lookTool(tool, at, this.time + (step.duration * (Math.max(0, i - 1) + k / looks)) / Math.max(1, toolPath.length - 1), hits, thing);
      }
    });
    this.tellHits(hits, null, step, `${path}/toolPath`);
  }

  checkLeaves(steps) {
    const { spec, things } = this.world;
    const { output } = spec.layout.ports;
    const units = [...this.at].filter(([id]) => ['product', 'carrier'].includes(things.get(id).kind));
    if (!units.length) return;
    const near = ([id, at]) => {
      const { product } = things.get(id);
      return floorFar(at, output.at) <= Math.max(0.1, ...[product.size, product.carrier?.size].filter(Boolean).map((size) => Math.max(size[0], size[2]) / 2));
    };
    if (units.some(near)) return;
    const [id, at] = units.at(-1);
    this.say(`/process/steps/${steps.length - 1}`, 'leaves', `${label(things.get(id))} is still at ${spot(at)} when the last step ends, not where it leaves the station (${spot(output.at)})`, 'add the step that takes it to the output port, or correct the port');
  }
}

const bodyShift = (body, [dx, dy, dz]) => body.map(({ poly, normals, low, high }) => ({ poly: poly.map(([x, z]) => [x + dx, z + dz]), normals, low: low + dy, high: high + dy }));

/** A quick look: the boxes round two bodies don't meet. */
const boxes = new WeakMap();
function boxOf(body) {
  if (!boxes.has(body)) {
    const points = body.flatMap(({ poly }) => poly);
    const range = (values) => [Math.min(...values), Math.max(...values)];
    boxes.set(body, [range(points.map(([x]) => x)), [lowest(body), highest(body)], range(points.map(([, z]) => z))]);
  }
  return boxes.get(body);
}
const apart = (a, b, move) => boxOf(a).some(([low, high], i) => low + move[i] > boxOf(b)[i][1] || high + move[i] < boxOf(b)[i][0]);

/** What was met on a way: the deepest per piece, told together per machine. */
class Hits {
  constructor() { this.all = new Map(); }

  add(other, inside, seen) {
    const key = `${other.id} ${seen.who?.id ?? ''}`;
    const known = this.all.get(key);
    if (!known) this.all.set(key, { other, inside, ...seen });
    else if (inside > known.inside) Object.assign(known, { inside, at: seen.at, low: seen.low, top: seen.top, shut: known.shut && seen.shut, sideways: known.sideways || seen.sideways });
  }

  byItem() {
    const items = new Map();
    this.all.forEach((hit) => {
      const key = `${hit.other.item?.id ?? hit.other.id} ${hit.who?.id ?? ''}`;
      items.set(key, [...(items.get(key) ?? []), hit]);
    });
    return [...items.values()].map((list) => {
      const deepest = list.reduce((a, b) => (b.inside > a.inside ? b : a));
      return { ...deepest, item: deepest.other.item, names: listed(list.map(({ other }) => label(other))), time: Math.min(...list.map(({ time }) => time)), shut: list.every(({ shut }) => shut), opens: list.some(({ other }) => other.piece?.positions), top: Math.max(...list.map(({ top }) => top ?? -Infinity)) };
    }).map((hit) => ({ ...hit, top: Number.isFinite(hit.top) ? hit.top : null }));
  }
}

// ---- All of it --------------------------------------------------------------------------------------

export function checkMovement(spec, report) {
  if (!tracksMovement(spec) && !spec.equipment.some((item) => item.pieces)) return;
  const world = worldOf(spec);
  let sound = true;
  const error = (...given) => { sound = false; report.error(...given); };
  checkReferences(world, { error });
  // A walk with names that point at nothing would only add noise.
  if (!sound || !tracksMovement(spec)) return;
  checkRobotJobs(world, report);
  const told = new Set();
  const once = (tell) => (path, key, ...rest) => {
    const id = key.startsWith('*') ? key : `${path} ${key}`; // '*': one and the same fault in any step
    if (told.has(id)) return;
    told.add(id);
    tell(path, ...rest);
  };
  const outcomes = spec.process.outcomes?.map(({ id }) => id) ?? [undefined];
  const alone = spec.process.steps.some((step) => step.standAloneOnly);
  [...(alone ? [true] : []), false].forEach((withLifts) => outcomes.forEach((outcome) => {
    const walk = (more) => new Walk(world, once(report.error), once(report.warn), { outcome, alone: withLifts, ...more }).run();
    const places = walk({});
    walk({ places, second: true });
  }));
}

/** What a new document has to say so that the check above can read it. */
export function missingMovement(spec) {
  const missing = [];
  const need = (path, message) => missing.push({ path, message });
  spec.products.forEach((product, p) => {
    if (!product.size) need(`/products/${p}`, `give ${product.id} its 'size'`);
  });
  spec.process.steps.forEach((step, i) => {
    const path = `/process/steps/${i}`;
    // Alone, a lift stands in for the neighbour that isn't there: how it brings the product is no claim.
    if (step.standAloneOnly) return;
    if (!step.movement && !['pickPlace', 'driveScrews', 'toolChange'].includes(step.action)) {
      need(path, `'${step.name}' doesn't say where the product is and what holds it: add its 'movement' (when it stays: 'what', 'from' and 'heldBy.start')`);
    }
    if (!step.work && WORK_ACTIONS.has(step.action) && WORK_NAMES.test(step.name)) {
      need(path, `'${step.name}' sounds like work on the product: say which in 'work' (or 'none')`);
    }
  });
  return missing;
}

/** Every step's movement with the kit's pick and place worked out, for who shows it (timetable.js); null: it says none. */
export function movesOf(spec) {
  const world = worldOf(spec);
  const nameOf = (id) => ({ worker: 'a person', gravity: 'its own weight' }[id] ?? (world.pieces.get(id) ?? world.tools.get(id) ?? world.things.get(id))?.name ?? world.equipment.get(id)?.item.name ?? id);
  return { nameOf, moves: spec.process.steps.map((step) => movementOf(world, step)) };
}

export function handOver(spec, side) {
  // The line's checks also read documents that aren't finished.
  if (!spec.process?.steps?.length || !spec.layout?.ports?.[side]?.at) return null;
  const products = new Set((spec.products ?? []).flatMap(({ id, carrier }) => [id, carrier?.id]));
  const usual = spec.process.outcomes?.[0]?.id;
  const moves = spec.process.steps
    .filter((step) => !step.standAloneOnly && (!step.onlyFor || step.onlyFor === usual) && products.has(step.movement?.what))
    .map((step) => step.movement);
  const move = side === 'input' ? moves[0] : moves.at(-1);
  if (!move) return null;
  const point = side === 'input' ? move.from : move.to ?? move.from;
  return { what: move.what, above: num(point[1] - spec.layout.ports[side].at[1]) };
}
