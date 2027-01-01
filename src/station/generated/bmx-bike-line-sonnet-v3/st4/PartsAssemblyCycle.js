import * as THREE from 'three';
import { disposeTree } from '../../../kit/Geometry.js';
import { OVERHEAD } from '../../../kit/Overhead.js';
import { StepSequencer } from '../../../kit/StepSequencer.js';
import { Timeline, queueTimeline } from '../../../kit/Timeline.js';
import { smoother, trapezoidDuration, trapezoidTravel } from '../../../kit/Motion.js';
import { standAlonePorts } from '../../../kit/Ports.js';
import {
  BIKE, HOOK_POINT, createBrake, createChain, createHandlebar, createPaintedFrame, createPedal, createProduct, createSeat, createWheel, removePart, setStage,
} from '../product/index.js';
import { PARTS, ST4 } from './PartsAssemblyDefinition.js';

const S = ST4.states;
const FACTORY = {
  RearWheel: () => createWheel('RearWheel'),
  FrontWheel: () => createWheel('FrontWheel'),
  LeftPedal: () => createPedal('LeftPedal'),
  RightPedal: () => createPedal('RightPedal'),
  Chain: () => createChain(),
  RearBrake: () => createBrake('RearBrake'),
  FrontBrake: () => createBrake('FrontBrake'),
  Seat: () => createSeat(),
  Handlebar: () => createHandlebar(),
};
const serialText = (serial) => `B-${String(serial).padStart(4, '0')}`;
const rad = THREE.MathUtils.degToRad;
const [HOOK_X, HOOK_Y] = HOOK_POINT.assembled;

/** Where the tool stands to hold a part whose origin is at `origin`, turned by `yaw` (radians). */
function holding(part, origin, yaw) {
  const [gx, gy, gz] = part.grasp;
  return {
    x: origin[0] + Math.cos(yaw) * gx + Math.sin(yaw) * gz, y: origin[1] + gy, z: origin[2] - Math.sin(yaw) * gx + Math.cos(yaw) * gz, yaw: yaw + rad(part.turn ?? 0),
  };
}

/** One bench: its two arms, stand, rack and hook, its own sequencer and the bike on its stand. */
class Bench {
  constructor(cycle, parts, index) {
    this.cycle = cycle;
    this.parts = parts;
    this.index = index;
    this.k = index + 1;
    this.x = parts.x;
    this.sequencer = new StepSequencer({
      plan: () => this.plan(),
      onStepStart: (step) => {
        this.status.state = step.state;
        this.status.step = step.label;
        Object.assign(this.status, step.status);
        if (step.state !== S.WAITING && step.state !== S.HOLDING) cycle.noteActive(this);
      },
    });
    this.ready = { ...ST4.fitter.ready, x: this.x + ST4.fitter.ready.x };
    this.helperHome = { ...ST4.tightener.home, x: this.x + ST4.tightener.home.x };
    this.kit = new Map();
    this.product = null;
    this.held = null;
    this.reset();
  }

  queue(state, label, duration, status = {}, callbacks = {}) { this.sequencer.queue(state, label, duration, status, callbacks); }

  reset() {
    const { arm, helper, stand, rack, hook, driver } = this.parts;
    this.sequencer.clear();
    if (this.held) disposeTree(this.held);
    this.held = null;
    this.product?.dispose();
    this.product = null;
    this.finished = null;
    this.status = { state: S.IDLE, step: 'Ready', unit: '—', hook: 'STOPPED', robot: 'HOME', gripper: 'OPEN', driver: 'OFF', installed: 0, total: ST4.partsPerBike, completed: 0 };
    arm.setTool(this.ready);
    arm.setGrip(0.08);
    arm.gripper.setHolding(false);
    helper.setTool(this.helperHome);
    driver.bit.rotation.x = 0;
    stand.set(0, 0);
    rack.sink(0);
    hook.root.visible = false;
    this.fillRack();
  }

  /** The next bike's nine parts in their places on the kit shelf. */
  fillRack() {
    PARTS.forEach((part) => {
      if (this.kit.has(part.id)) return;
      const object = FACTORY[part.id]();
      object.name = `Rack ${part.name.toLowerCase()} ${this.k}`;
      const [dx, y, z, yaw] = part.rack;
      object.position.set(dx - ST4.rack.dx, ST4.rack.shelf + y, z - ST4.rack.z);
      object.rotation.set(0, rad(yaw), 0, 'YZX');
      this.parts.rack.kit.add(object);
      this.kit.set(part.id, object);
    });
  }

  plan() {
    if (this.finished) { this.planHandOn(); return; }
    const { cycle } = this;
    if (!cycle.mayTake()) { this.queue(S.WAITING, 'Waiting for the hook', 0.05, {}); return; }
    const product = cycle.ports.input.take();
    if (!product) { this.queue(S.WAITING, cycle.ports.input.waiting, 0.5, {}); return; }
    cycle.tookOne();
    this.planBike(product);
  }

  planHandOn() {
    const { cycle } = this;
    if (!cycle.ports.output.ready()) { this.queue(S.HOLDING, 'Holding: the hook conveyor is full', 0.5, {}); return; }
    this.queue(S.OUTPUT, `Bike ${serialText(this.finished.serial)} handed on`, 0, { unit: '—' }, {
      onEnd: () => {
        const product = this.finished;
        this.finished = null;
        this.product = null;
        this.parts.hook.root.visible = false; // the line's own hook goes on from here
        cycle.ports.output.put(product);
        this.status.completed += 1;
      },
    });
  }

  /** One bike on one clock: 0 = its frame is taken, 600 = the finished bike is at the output. */
  planBike(product) {
    const plan = new Timeline();
    const steps = [];
    this.product = product;
    this.planHook(plan, steps, product);
    this.planParts(plan, steps, product);
    const { times: T } = ST4;
    steps.push(
      { state: S.ADJUSTING, label: 'Final check · spin wheels', until: T.hookDown + 2, status: { robot: 'HOME', driver: 'OFF' } },
      { state: S.ASSEMBLY, label: 'Hook coming down to the bike', until: T.hookHolds },
      { state: S.ASSEMBLY, label: 'Stand letting go of the bike', until: T.lift },
      { state: S.ASSEMBLY, label: 'Hanging the bike back on its hook', until: T.output, status: { hook: 'RUNNING' } },
      { state: S.OUTPUT, label: 'Hook carries bike away', until: T.end, status: { hook: 'RUNNING' } },
    );
    queueTimeline(this, plan, steps);
    this.queue(S.OUTPUT, 'Bike at the output', 0, { hook: 'STOPPED' }, { onEnd: () => { this.finished = product; } });
  }

  /** The hook: brings the frame to the stand, waits above it, and takes the finished bike away. */
  planHook(plan, steps, product) {
    const { x } = this;
    const { hook, path, stand } = this.parts;
    const { times: T, rail, hook: H, stand: D } = ST4;
    const { root } = this.cycle.parts;
    const unit = serialText(product.serial);
    // How far along its way the bench is: where the siding runs straight over the stand.
    let over = 0;
    for (let s = 0; s < path.length; s += 0.002) {
      const at = path.pointAt(s);
      if (Math.abs(at.z - D.z) < 0.001 && at.x <= x + HOOK_X) over = s;
    }
    const inSeconds = Math.min(T.lower - 0.5, trapezoidDuration(over, rail.speed, rail.ramp));
    const inSpeed = over / (inSeconds - rail.ramp);
    const away = path.length - over;
    const outSeconds = Math.min(T.end - T.hung, trapezoidDuration(away, rail.speed, rail.ramp));
    const outSpeed = away / (outSeconds - rail.ramp);
    const standing = D.workY + HOOK_Y;
    const y = plan.value(OVERHEAD.hookY, () => {});
    y.to(T.lower, T.landed, standing).to(T.landed + 1.5, T.landed + 2.3, standing - H.under).to(T.hookFree, T.hookUp, OVERHEAD.hookY)
      .to(T.hookDown, T.hookUnder, standing - H.under).to(T.hookHolds - 0.9, T.hookHolds, standing).to(T.lift, T.hung, OVERHEAD.hookY);
    const sway = plan.value(0, () => {});
    sway.to(T.landed + 2.3, T.hookFree, H.sway).to(T.hookFree + 3, T.hookUp, 0).to(T.hookDown, T.hookDown + 2.5, H.sway).to(T.hookUnder, T.hookHolds - 0.9, 0);
    const slide = plan.value(0, () => {}).to(T.landed, T.landed + 0.8, 1).to(T.jawsOpen + 0.7, T.lift, 0);
    const grip = plan.value(0, () => {}).to(T.landed + 0.8, T.jaws, 1).to(T.jawsOpen, T.jawsOpen + 0.7, 0);

    let state = 'coming';
    plan.at(0, () => {
      root.attach(product.root);
      product.root.rotation.set(0, 0, 0);
      hook.root.visible = true;
    });
    plan.at(T.landed, () => {
      // The frame stands on the bench: from here it is built up in the bike's own frame.
      state = 'standing';
      removePart(product, 'FrameFork');
      const frame = createPaintedFrame(product.data.colour);
      frame.position.set(...BIKE.parts.PaintedFrame.at);
      product.root.add(frame);
      product.root.position.set(x, D.workY, D.z);
      this.status.installed = 1;
    });
    plan.at(T.hookHolds, () => { state = 'hanging'; setStage(product, 'assembled'); });
    plan.each((t) => {
      const s = t < inSeconds ? trapezoidTravel(t, over, inSpeed, rail.ramp)
        : t < T.end - outSeconds ? over : over + trapezoidTravel(Math.min(t - (T.end - outSeconds), outSeconds), away, outSpeed, rail.ramp);
      hook.set({ ...path.pointAt(s), hookY: y.at(t), sway: sway.at(t) });
      const { x: hx, z: hz, hookY } = hook.state;
      if (state === 'coming') product.root.position.set(hx, hookY, hz);
      else if (state === 'hanging') product.root.position.set(hx - HOOK_X, hookY - HOOK_Y, hz);
      stand.set(slide.at(t), grip.at(t));
    });
    // Both wheels are spun once before the bike leaves.
    plan.each((t) => {
      if (t < T.spin || t > T.spinEnd + 0.1) return;
      const angle = -smoother((t - T.spin) / (T.spinEnd - T.spin)) * Math.PI * 12;
      ['RearWheel', 'FrontWheel'].forEach((id) => { const wheel = product.root.getObjectByName(id); if (wheel) wheel.rotation.z = angle; });
    });
    steps.push(
      { state: S.INFEED, label: `Frame ${unit} coming in on its hook`, until: T.intake, status: { unit, installed: 0, hook: 'RUNNING', robot: 'FETCHING', driver: 'OFF' } },
      { state: S.ASSEMBLY, label: 'Frame turning in over the bench', until: T.lower },
      { state: S.ASSEMBLY, label: 'Placing Painted frame', until: T.landed, status: { hook: 'STOPPED' } },
      { state: S.ASSEMBLY, label: 'Stand jaws closing on the frame', until: T.jaws },
      { state: S.ASSEMBLY, label: 'Hook leaving the frame', until: T.first },
    );
  }

  /** The two arms: one fits a part and fetches the next, the other tightens what was just fitted. */
  planParts(plan, steps, product) {
    const { x } = this;
    const { arm, helper, driver, rack } = this.parts;
    const { times: T, stand: D, tightener } = ST4;
    const fit = plan.robot(arm, this.ready);
    const nut = plan.robot(helper, this.helperHome);
    const grip = plan.value(0.08, (gap) => arm.setGrip(gap));
    const runs = [];

    const fetch = (part, t) => {
      const [dx, y, z, yaw] = part.rack;
      const at = holding(part, [x + dx, ST4.rack.shelf + y, z], rad(yaw));
      // Straight up and down over the shelf, high enough for what stands on it.
      const high = Math.max(1.2, at.y + 0.3);
      fit.to(t, t + 4, { ...at, y: high }).to(t + 4, t + 6.5, { y: at.y }).to(t + 7.5, t + 10.5, { y: high + 0.1 }).to(t + 10.5, t + 14, { x: this.ready.x, y: this.ready.y, z: this.ready.z });
      grip.to(t + 1, t + 3, part.width + 0.036).to(t + 6.5, t + 7.3, part.width + 0.007);
      plan.at(t + 7.3, () => {
        this.held = this.kit.get(part.id);
        this.kit.delete(part.id);
        this.held.name = part.id;
        arm.tool.attach(this.held);
        arm.gripper.setHolding(true);
        this.status.gripper = 'HOLDING';
      });
    };

    fetch(PARTS[0], T.fetch);
    PARTS.forEach((part, n) => {
      const t = T.first + n * T.part;
      const pose = BIKE.parts[part.id];
      const at = [x + pose.at[0], D.workY + pose.at[1], D.z + pose.at[2]];
      const goal = holding(part, at, rad(pose.yaw ?? 0));
      // In: round by its way points, then along the way its fit allows, the last bit slowly.
      const legs = [...part.via.map(([dx, y, z]) => ({ x: x + dx, y, z, yaw: goal.yaw })), ...part.entry.map(([dx, dy, dz]) => ({ ...goal, x: goal.x + dx, y: goal.y + dy, z: goal.z + dz }))];
      const each = 11 / legs.length;
      legs.forEach((leg, i) => fit.to(t + i * each, t + (i + 1) * each, leg));
      fit.to(t + 11, t + 15, goal);
      const [ox, oy, oz] = part.leave;
      fit.to(t + 17.2, t + 19.4, { x: goal.x + ox, y: goal.y + oy, z: goal.z + oz });
      grip.to(t + 16.2, t + 17.1, part.width + 0.036);
      plan.at(t + 16.2, () => {
        product.root.attach(this.held);
        this.held.position.set(...pose.at);
        this.held.rotation.set(0, rad(pose.yaw ?? 0), 0, 'YZX');
        this.held = null;
        arm.gripper.setHolding(false);
        this.status.installed = n + 2;
        this.status.gripper = 'OPEN';
      });

      // The nutrunner: to the first bolt, run, back off, over to the second, run, home.
      const spots = part.bolts.map(([bx, by, bz, heading, cross = 0, height = n < 7 ? 0.95 : 1.12]) => {
        const yaw = rad(heading);
        const reach = tightener.reach - 0.004;
        const point = { x: x + bx - Math.cos(yaw) * reach, y: D.workY + by, z: D.z + bz + Math.sin(yaw) * reach, yaw };
        const back = { ...point, x: point.x - Math.cos(yaw) * 0.07, z: point.z + Math.sin(yaw) * 0.07 };
        // High enough over the bike to change sides.
        const over = { ...back, x: back.x + cross, y: Math.max(height, back.y + 0.2) };
        // It comes and goes on the arms' side of the bike, above it.
        return { point, back, over, down: { ...over, y: back.y }, near: { ...over, y: Math.max(height, 0.95), z: Math.min(over.z, D.z - 0.24) } };
      });
      const begin = t + T.fitted;
      const half = (T.part - T.fitted - 1) / 2;
      spots.forEach(({ point, back, over, down, near }, i) => {
        const b = begin + i * half;
        nut.to(b, b + 1.8, near).to(b + 1.8, b + 3, over).to(b + 3, b + 4.2, down).to(b + 4.2, b + 5, back).to(b + 5, b + 6, point).to(b + half - 3, b + half - 2.4, back).to(b + half - 2.4, b + half - 1.7, down).to(b + half - 1.7, b + half - 0.9, over).to(b + half - 0.9, b + half, near);
        runs.push([b + 6, b + half - 3]);
      });
      const done = begin + 2 * half;
      nut.to(done, done + 2.6, this.helperHome);

      if (PARTS[n + 1]) fetch(PARTS[n + 1], t + T.fitted);
      else fit.to(t + T.fitted, t + T.fitted + 4, this.ready);
      const next = PARTS[n + 1];
      steps.push(
        { state: S.ASSEMBLY, label: `Carrying ${part.name} to the bike`, until: t + 11, status: { robot: 'CARRYING', driver: 'OFF' } },
        { state: S.ASSEMBLY, label: `Placing ${part.name}`, until: t + 16.2, status: { robot: 'PLACE' } },
        { state: S.ASSEMBLY, label: `Releasing ${part.name}`, until: t + T.fitted, status: { robot: 'RELEASE' } },
        { state: S.FASTENING, label: part.task, until: t + T.part, status: { robot: next ? 'FETCHING' : 'HOME', driver: 'RUNNING' } },
      );
    });
    let angle = 0;
    let before = 0;
    plan.each((t) => {
      if (runs.some(([a, b]) => t >= a && t < b)) angle += (t - before) * 14;
      before = t;
      driver.bit.rotation.x = angle % (Math.PI * 2);
    });

    // The empty shelf goes down for the next kit once the last part is off it.
    const empty = T.first + (PARTS.length - 1) * T.part + 4;
    plan.value(0, (amount) => rack.sink(amount)).to(empty, empty + 5, 1).to(empty + 7, empty + 12, 0);
    plan.at(empty + 6, () => this.fillRack());
  }
}

export class PartsAssemblyCycle {
  constructor({ parts, onUpdate }) {
    this.parts = parts;
    this.onUpdate = onUpdate;
    this.speed = 1;
    this.running = false;
    this.ports = standAlonePorts({ make: (serial) => createProduct({ stage: 'painted', serial, colour: serial % 2 === 1 ? 'blue' : 'red' }) });
    this.benches = parts.benches.map((bench, index) => new Bench(this, bench, index));
    this.sequencers = this.benches.map((bench) => bench.sequencer);
    this.sequencer = this.sequencers[0];
    this.reset();
  }

  start() { this.running = true; this.emit(); }

  reset() {
    this.running = false;
    this.clock = 0;
    this.lastTake = -Infinity;
    this.latest = null;
    this.ports.reset?.();
    this.benches.forEach((bench) => bench.reset());
    this.status = this.buildStatus();
    this.emit();
  }

  setSpeed(speed) { this.speed = speed; this.status.speed = speed; }

  queue() { /* the benches queue their own steps */ }

  noteActive(bench) { this.latest = bench; }

  /** A bench may take a frame when 150 s have passed since the last one, so the main rail is clear. */
  mayTake() {
    return this.clock - this.lastTake >= ST4.intakeInterval - 0.05;
  }

  tookOne() { this.lastTake = this.clock; }

  update(delta) {
    if (this.running) {
      this.clock += delta * this.speed;
      this.benches.forEach((bench) => bench.sequencer.advance(delta * this.speed));
    }
    this.status = this.buildStatus();
    const waiting = this.benches.every((b) => b.status.state === S.WAITING || b.status.state === S.HOLDING || b.status.state === S.IDLE);
    this.parts.stackLight.set(!this.running ? 'off' : waiting ? 'wait' : 'run');
    this.emit();
  }

  buildStatus() {
    const lead = this.latest ?? this.benches[0];
    const idle = this.benches.every((b) => b.status.state === S.WAITING || b.status.state === S.HOLDING);
    const state = !this.running ? S.IDLE : idle ? (this.benches.some((b) => b.status.state === S.HOLDING) ? S.HOLDING : S.WAITING) : lead.status.state;
    const status = {
      state,
      step: idle || !this.running ? this.benches[0].status.step : lead.status.step,
      unit: lead.status.unit,
      hook: lead.status.hook,
      robot: lead.status.robot,
      gripper: lead.status.gripper,
      driver: lead.status.driver,
      installed: lead.status.installed,
      total: ST4.partsPerBike,
      completed: this.benches.reduce((sum, b) => sum + b.status.completed, 0),
      rejects: 0,
      speed: this.speed,
    };
    this.benches.forEach((b, i) => {
      const n = i + 1;
      Object.entries(b.status).forEach(([key, value]) => { status[`machine${n}_${key}`] = value; });
      status[`bench${n}`] = `${b.status.state} · ${b.status.completed} built`;
    });
    return status;
  }

  emit() { this.onUpdate?.(this.status, this.running); }
}
