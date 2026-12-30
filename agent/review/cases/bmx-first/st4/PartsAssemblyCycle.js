import * as THREE from 'three';
import { disposeTree } from '../../../kit/Geometry.js';
import { StepSequencer } from '../../../kit/StepSequencer.js';
import { queueToolMove, smoother } from '../../../kit/Motion.js';
import { standAlonePorts } from '../../../kit/Ports.js';
import {
  BIKE, createBrake, createChain, createHandlebar, createPaintedFrame, createPedal, createProduct, createSeat, createWheel, removePart, setStage,
} from '../product/index.js';
import { BENCH_X, PARTS, ST4 } from './PartsAssemblyDefinition.js';
import { createTrolley } from './PartsAssemblyEquipment.js';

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
const euler = new THREE.Euler(0, 0, 0, 'YZX');
const quat = new THREE.Quaternion();

/** Turns a pose (position, yaw, swing in radians) of a part into where the tool point is. */
function toolPoint(origin, grasp, yaw) {
  euler.set(0, yaw, 0, 'YZX');
  quat.setFromEuler(euler);
  return new THREE.Vector3(...grasp).applyQuaternion(quat).add(origin);
}

/** A part follows the tool: position = tool point − R(yaw)·grasp. */
function carrier(part, grasp) {
  return (point, yaw) => {
    euler.set(0, yaw, 0, 'YZX');
    quat.setFromEuler(euler);
    part.position.copy(point).sub(new THREE.Vector3(...grasp).applyQuaternion(quat));
    part.rotation.set(0, yaw, 0, 'YZX');
  };
}

/**
 * kit queuePickPlace plus waypoints (`via`) for the transfer: the arm stands between the hook and
 * the stand, so a straight transfer would sweep through its own base axis.
 */
function queuePick(machine, { robot, state, name, from, to, clearY, gap, openGap, timing, carry, via = [], onPick, onPlace }) {
  const at = (pose, y) => ({ x: pose.point.x, y: y ?? pose.point.y, z: pose.point.z, yaw: pose.yaw });
  const status = (text, gripper) => ({ robot: text, gripper });
  let rise = null;
  machine.queue(state, 'Gripper clearing up', 0.2, status('CLEAR', 'OPEN'), {
    onStart: () => { rise = { ...robot.state }; },
    onUpdate: (p) => robot.setTool({ ...rise, y: THREE.MathUtils.lerp(rise.y, Math.max(rise.y, clearY), smoother(p)) }),
  });
  queueToolMove(machine, robot, at(from, clearY), state, `Moving to ${name}`, timing.approach, status('APPROACH', 'OPEN'), () => robot.setGrip(openGap));
  queueToolMove(machine, robot, at(from), state, `Descending to ${name}`, timing.descend, status('DESCEND', 'OPEN'));
  machine.queue(state, `Gripping ${name}`, timing.grip, status('GRIP', 'CLOSING'), {
    onStart: () => onPick?.(),
    onUpdate: (p) => robot.setGrip(THREE.MathUtils.lerp(openGap, gap, smoother(p))),
    onEnd: () => robot.gripper?.setHolding?.(true),
  });
  const follow = (_p, pose) => carry(new THREE.Vector3(pose.x, pose.y, pose.z), pose.yaw);
  queueToolMove(machine, robot, at(from, clearY), state, `Lifting ${name}`, timing.lift, status('LIFT', 'HOLDING'), follow);
  const legs = [...via.map((v) => ({ x: v.x, y: v.y, z: v.z, yaw: to.yaw })), at(to, clearY)];
  legs.forEach((leg) => queueToolMove(machine, robot, leg, state, `Transferring ${name}`, timing.transfer / legs.length, status('TRANSFER', 'HOLDING'), follow));
  queueToolMove(machine, robot, at(to), state, `Placing ${name}`, timing.place, status('PLACE', 'HOLDING'), follow);
  machine.queue(state, `Releasing ${name}`, timing.release, status('RELEASE', 'OPENING'), {
    onStart: () => { robot.gripper?.setHolding?.(false); onPlace?.(); },
    onUpdate: (p) => robot.setGrip(THREE.MathUtils.lerp(gap, openGap, smoother(p))),
  });
}

/** Waypoints round the arm's base axis (bench x, y, plan offsets from the axis), never closer than 0.55 m. */
const route = (x, y) => ({
  side: { x: x - 0.1, y: 1.2, z: ST4.arm.z + 0.95, yaw: 0 },
  front1: { x: x + 0.6, y, z: ST4.arm.z + 0.35, yaw: 0 },
  front0: { x: x + 0.6, y, z: ST4.arm.z - 0.35, yaw: 0 },
  back: { x: x - 0.45, y: 1.2, z: ST4.arm.z + 0.7, yaw: 0 },
});

/** One bench: its arm, stand and rack, its own sequencer and the bike on its stand. */
class Bench {
  constructor(cycle, parts, index) {
    this.cycle = cycle;
    this.parts = parts;
    this.index = index;
    this.k = index + 1;
    this.x = parts.x;
    this.arm = parts.arm;
    this.sequencer = new StepSequencer({
      plan: () => this.plan(),
      onStepStart: (step) => {
        this.status.state = step.state;
        this.status.step = step.label;
        Object.assign(this.status, step.status);
        if (step.state !== S.WAITING && step.state !== S.HOLDING) cycle.noteActive(this);
      },
    });
    this.home = { x: this.x + ST4.arm.homeDx, y: ST4.arm.homeY, z: ST4.arm.z, yaw: 0 };
    this.standRoot = new THREE.Vector3(this.x, ST4.stand.workY, ST4.stand.z);
    this.rackCopies = new Map();
    this.items = new Set();
    this.reset();
  }

  queue(state, label, duration, status = {}, callbacks = {}) { this.sequencer.queue(state, label, duration, status, callbacks); }

  reset() {
    this.sequencer.clear();
    this.items.forEach((item) => (item.dispose ? item.dispose() : disposeTree(item)));
    this.items.clear();
    this.product = null;
    this.finished = null;
    this.trolley = null;
    this.loose = null;
    this.status = { state: S.IDLE, step: 'Ready', unit: '—', hook: 'RUNNING', robot: 'HOME', gripper: 'OPEN', installed: 0, total: ST4.partsPerBike, completed: 0 };
    this.arm.setTool(this.home);
    this.arm.setGrip(ST4.grip.open);
    this.arm.gripper?.setHolding?.(false);
    this.refillRack();
  }

  /** Copies of the ten-part kit (minus the frame) waiting in the rack, named apart from the parts. */
  refillRack() {
    if (!this.rackCopies.size) {
      PARTS.filter((p) => p.start).forEach((p) => {
        const copy = FACTORY[p.id]();
        copy.name = `Rack ${p.name.toLowerCase()} ${this.k}`;
        this.applyStart(copy, p);
        this.cycle.parts.root.add(copy);
        this.rackCopies.set(p.id, copy);
      });
    }
    this.rackCopies.forEach((copy) => { copy.visible = true; });
  }

  startOrigin(p) { return new THREE.Vector3(p.start[0] + (this.x - BENCH_X[0]), p.start[1], p.start[2]); }

  applyStart(obj, p) {
    obj.position.copy(this.startOrigin(p));
    obj.rotation.set(0, THREE.MathUtils.degToRad(p.startYaw ?? 0), 0, 'YZX');
  }

  plan() {
    if (this.finished) { this.planHandOn(); return; }
    const { cycle } = this;
    if (!cycle.mayTake(this)) { this.queue(S.WAITING, 'Waiting for the hook', 0.05, {}); return; }
    const product = cycle.ports.input.take();
    if (!product) { this.queue(S.WAITING, cycle.ports.input.waiting, 0.5, {}); return; }
    cycle.tookOne(this);
    this.planBike(product);
  }

  planHandOn() {
    const { cycle } = this;
    if (!cycle.ports.output.ready()) { this.queue(S.HOLDING, 'Holding: the next belt is full', 0.5, {}); return; }
    this.queue(S.OUTPUT, `Bike ${serialText(this.finished.serial)} handed on`, 0, { unit: '—' }, { onEnd: () => this.handOn() });
  }

  /** Puts the finished bike on the line; after this it is no longer ours. */
  handOn() {
    const product = this.finished;
    this.finished = null;
    this.items.delete(product);
    if (this.trolley) { disposeTree(this.trolley); this.items.delete(this.trolley); this.trolley = null; }
    this.cycle.ports.output.put(product);
    this.status.completed += 1;
    this.product = null;
  }

  /** The stand-by pose and one step of the arm's way back, `seconds` long, with the arm's status. */
  armHome(state, label, seconds, status = {}) {
    const s = { robot: 'HOME', gripper: 'OPEN', ...status };
    queueToolMove(this, this.arm, route(this.x, 1.2).back, state, label, seconds * 0.55, s);
    queueToolMove(this, this.arm, this.home, state, label, seconds * 0.45, s);
  }

  planBike(product) {
    const { cycle, x } = this;
    const { input, output } = ST4.ports;
    const { hang } = ST4;
    const unit = serialText(product.serial);
    const root = cycle.parts.root;
    const hookX = x + hang.hookDx;
    const tuning = { ...ST4.timing };
    const openGap = ST4.grip.open;

    // ---- Intake: the hook brings the frame, stops over the bench, the frame is checked.
    this.queue(S.INFEED, `Frame ${unit} in`, 0, { unit, installed: 0, hook: 'RUNNING' }, {
      onEnd: () => {
        root.attach(product.root);
        product.root.position.set(...input.at);
        product.root.rotation.set(0, 0, 0);
        product.root.visible = false;
        this.product = product;
        this.items.add(product);
        this.trolley = createTrolley(cycle.parts.materials, `Hook trolley ${this.k}`);
        root.add(this.trolley);
        this.items.add(this.trolley);
        this.refillRack();
        cycle.railHolder = this;
      },
    });
    this.queue(S.INFEED, 'Hook stops over bench', 5, { hook: 'RUNNING' }, {
      onUpdate: (p) => {
        const r = product.root;
        r.position.x = THREE.MathUtils.lerp(input.at[0], hookX, smoother(p));
        r.visible = r.position.x > input.at[0] + 0.2;
        r.position.y = THREE.MathUtils.lerp(input.at[1], hang.hookRootY, smoother(Math.min(1, p * 2.5)));
        this.trolley.userData.hang(r.position.x - hang.hookDx + hang.trolleyDx, r.position.y);
      },
      onEnd: () => { this.status.hook = 'STOPPED'; },
    });
    // The arm swings round to the hook the long way (the hook is behind its A1 limit otherwise).
    const info = { installed: 0, hook: 'STOPPED', robot: 'APPROACH', gripper: 'OPEN' };
    const hookGrasp = { x: x + 0.05, y: PARTS[0].clearY, z: 0, yaw: 0 };
    const r = route(x, 1.2);
    [[r.side, 1], [r.front1, 0.8], [r.front0, 0.8], [hookGrasp, 1]].forEach(([to, seconds]) => queueToolMove(this, this.arm, to, S.INFEED, 'Painted frame checked', seconds, info));
    this.queue(S.INFEED, 'Painted frame checked', 1.4, { installed: 0, hook: 'STOPPED', robot: 'CLEAR' });

    // ---- The ten parts.
    PARTS.forEach((p, index) => this.planPart(product, p, index, tuning, openGap));

    // ---- Final check, the arm goes home.
    const wheels = () => ['RearWheel', 'FrontWheel'].map((id) => product.root.getObjectByName(id)).filter(Boolean);
    this.queue(S.ADJUSTING, 'Final check · spin wheels', 40, { robot: 'HOME' }, {
      onUpdate: (p) => wheels().forEach((wheel) => { wheel.rotation.z = -smoother(p) * Math.PI * 2 * 6; }),
      onEnd: () => wheels().forEach((wheel) => { wheel.rotation.z = 0; }),
    });
    this.armHome(S.ASSEMBLY, 'Arm returns home', 8, {});

    // ---- Hang the bike back on the hook and send it away.
    this.planHang(product, hang);
    this.queue(S.OUTPUT, 'Hook carries bike away', 6, { hook: 'RUNNING' }, {
      onUpdate: (p) => {
        const r = product.root;
        r.position.x = THREE.MathUtils.lerp(x, output.at[0], smoother(p));
        r.position.y = THREE.MathUtils.lerp(hang.rootY, output.at[1], smoother(p));
        this.trolley.position.x = r.position.x + hang.trolleyDx;
        r.visible = r.position.x < output.at[0] - 0.35;
      },
      onEnd: () => {
        product.root.position.set(...output.at);
        product.root.rotation.set(0, 0, 0);
        product.root.visible = true;
        this.finished = product;
        cycle.railHolder = null;
        if (cycle.ports.output.ready()) this.handOn();
      },
    });
  }

  planPart(product, p, index, timing, openGap) {
    const { arm, x } = this;
    const sr = this.standRoot;
    const endPose = BIKE.parts[p.id];
    const endOrigin = new THREE.Vector3(...endPose.at).add(sr);
    const endYaw = THREE.MathUtils.degToRad(endPose.yaw ?? 0);
    const startYaw = THREE.MathUtils.degToRad(p.startYaw ?? 0);
    const isFrame = p.id === 'PaintedFrame';
    const hang = ST4.hang;
    // Where the part's origin starts: the bracket of the hanging frame, or the rack.
    const startOrigin = isFrame ? new THREE.Vector3(x, hang.bracketY, 0) : this.startOrigin(p);
    const from = { point: toolPoint(startOrigin, p.grasp, startYaw), yaw: startYaw, swing: 0 };
    const to = { point: toolPoint(endOrigin, p.grasp, endYaw), yaw: endYaw, swing: 0 };
    const holder = { part: null };
    const state = S.ASSEMBLY;
    const via = [];
    if (isFrame) via.push(route(x, 1.3).front0, route(x, 1.3).front1);
    if (p.viaRel) via.push({ x: x + p.viaRel[0], y: p.viaRel[1], z: ST4.arm.z + p.viaRel[2] });

    this.queue(state, isFrame ? 'Frame taken off the hook' : `Taking ${p.name} from the rack`, 0, {}, {
      onEnd: () => {
        if (isFrame) {
          removePart(product, 'FrameFork');
          holder.part = createPaintedFrame();
          holder.part.position.copy(startOrigin);
          this.cycle.parts.root.add(holder.part);
          product.root.position.copy(sr);
          product.root.rotation.set(0, 0, 0);
        } else {
          holder.part = FACTORY[p.id]();
          this.applyStart(holder.part, p);
          this.cycle.parts.root.add(holder.part);
          this.rackCopies.get(p.id).visible = false;
        }
        this.loose = holder.part;
      },
    });
    queuePick(this, {
      robot: arm, state, name: p.name, from, to, clearY: p.clearY, gap: p.gap, openGap, timing, via,
      carry: (point, yaw) => carrier(holder.part, p.grasp)(point, yaw),
      onPlace: () => {
        product.root.attach(holder.part);
        holder.part.position.copy(endPose.at ? new THREE.Vector3(...endPose.at) : holder.part.position);
        holder.part.rotation.set(0, endYaw, 0, 'YZX');
        this.loose = null;
        this.status.installed = index + 1;
        if (isFrame && this.trolley) {
          disposeTree(this.trolley);
          this.items.delete(this.trolley);
          this.trolley = null;
          this.cycle.railHolder = null;
        }
      },
    });
    if (p.id === 'Seat') this.planFasten('Fastening seat clamp bolt', 30, { x: x - 0.2, y: 1.0, z: sr.z - 0.11 }, -Math.PI / 2, 1.15);
    if (p.id === 'Handlebar') this.planFasten('Fastening handlebar stem bolts', 70, { x: x + 0.5, y: 1.12, z: sr.z + 0.045 }, 2.8, 1.25);
    if (p.adjust) {
      const [label, seconds] = p.adjust;
      const rise = 0.5;
      const back = 1.5;
      queueToolMove(this, arm, { y: Math.max(p.clearY, 1.0) }, S.ADJUSTING, label, rise, { robot: 'CLEAR', gripper: 'OPEN' });
      this.armHome(S.ADJUSTING, label, back, {});
      this.queue(S.ADJUSTING, label, seconds - rise - back, { robot: 'HOME' });
    }
  }

  /** The electric driver goes to a bolt, runs while its bit turns, and backs off, all inside `seconds`. */
  planFasten(label, seconds, point, yaw, clearY) {
    const { arm } = this;
    const bit = this.parts.driver.userData.bit;
    const s = { robot: 'APPROACH', gripper: 'CLOSING' };
    queueToolMove(this, arm, { y: clearY }, S.FASTENING, label, 0.4, s, () => arm.setGrip(0.04));
    queueToolMove(this, arm, { x: point.x, y: clearY, z: point.z, yaw }, S.FASTENING, label, 1.0, s);
    queueToolMove(this, arm, { y: point.y }, S.FASTENING, label, 0.6, { robot: 'DESCEND', gripper: 'HOLDING' });
    this.queue(S.FASTENING, label, seconds - 2.5, { robot: 'PLACE', gripper: 'HOLDING', driver: 'RUNNING' }, {
      onUpdate: (p) => { bit.rotation.y = p * Math.PI * 2 * 40; },
      onEnd: () => { bit.rotation.y = 0; },
    });
    queueToolMove(this, arm, { y: clearY }, S.FASTENING, label, 0.5, { robot: 'CLEAR', gripper: 'OPEN', driver: 'OFF' });
  }

  planHang(product, hang) {
    const { arm, x } = this;
    const sr = this.standRoot;
    const GX = 0.25; // the bike is held at the top tube's front part so its tail and front stay inside the station
    const grasp = [GX, 0.47, 0];
    const g0 = new THREE.Vector3(x + GX, sr.y + 0.27 + 0.2, sr.z);
    const hookPoint = new THREE.Vector3(x + GX, hang.rootY + 0.47, 0);
    const state = S.OUTPUT;
    const r = route(x, 1.2);
    const rootAt = (pose) => product.root.position.set(pose.x - grasp[0], pose.y - grasp[1], pose.z - grasp[2]);
    const st = (robot, gripper) => ({ robot, gripper });
    queueToolMove(this, arm, { x: g0.x, y: 1.2, z: g0.z, yaw: 0 }, state, 'Arm to bike', 2.5, st('APPROACH', 'OPEN'), () => arm.setGrip(ST4.grip.open));
    queueToolMove(this, arm, { x: g0.x, y: g0.y, z: g0.z }, state, 'Descending to bike', 0.8, st('DESCEND', 'OPEN'));
    this.queue(state, 'Gripping bike by the top tube', 0.5, st('GRIP', 'CLOSING'), {
      onUpdate: (p) => arm.setGrip(THREE.MathUtils.lerp(ST4.grip.open, 0.04, smoother(p))),
      onEnd: () => arm.gripper?.setHolding?.(true),
    });
    const carry = (_p, pose) => rootAt(pose);
    queueToolMove(this, arm, { y: 1.2 }, state, 'Lifting bike', 1.2, st('LIFT', 'HOLDING'), carry);
    queueToolMove(this, arm, r.front1, state, 'Carrying bike round the arm', 1.3, st('TRANSFER', 'HOLDING'), carry);
    queueToolMove(this, arm, r.front0, state, 'Carrying bike round the arm', 1.3, st('TRANSFER', 'HOLDING'), carry);
    queueToolMove(this, arm, { x: hookPoint.x, y: hookPoint.y - 0.1, z: hookPoint.z }, state, 'Carrying bike to the hook', 1.4, st('TRANSFER', 'HOLDING'), carry);
    this.queue(state, 'Hook trolley arrives', 0, {}, {
      onEnd: () => {
        this.trolley = createTrolley(this.cycle.parts.materials, `Hook trolley ${this.k}`);
        this.trolley.userData.hang(x + hang.trolleyDx, 1.7, false);
        this.cycle.parts.root.add(this.trolley);
        this.items.add(this.trolley);
        this.cycle.railHolder = this;
      },
    });
    queueToolMove(this, arm, { y: hookPoint.y }, state, 'Hanging bike on hook', 1.5, st('PLACE', 'HOLDING'), carry);
    this.queue(state, 'Releasing bike', 0.5, st('RELEASE', 'OPENING'), {
      onStart: () => {
        arm.gripper?.setHolding?.(false);
        setStage(product, 'assembled');
        product.root.position.set(x, hang.rootY, 0);
      },
      onUpdate: (p) => arm.setGrip(THREE.MathUtils.lerp(0.04, ST4.grip.open, smoother(p))),
    });
    const out = { robot: 'HOME', gripper: 'OPEN' };
    queueToolMove(this, arm, r.front0, state, 'Arm clears the hook', 0.8, out);
    queueToolMove(this, arm, r.front1, state, 'Arm clears the hook', 0.8, out);
    queueToolMove(this, arm, r.side, state, 'Arm clears the hook', 0.7, out);
    queueToolMove(this, arm, this.home, state, 'Arm clears the hook', 0.7, out);
  }
}

export class PartsAssemblyCycle {
  constructor({ parts, onUpdate }) {
    this.parts = parts;
    this.onUpdate = onUpdate;
    this.speed = 1;
    this.running = false;
    this.ports = standAlonePorts({ make: (serial) => createProduct({ stage: 'painted', serial }) });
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
    this.railHolder = null;
    this.latest = null;
    this.ports.reset?.();
    this.benches.forEach((bench) => bench.reset());
    this.status = this.buildStatus();
    this.emit();
  }

  setSpeed(speed) { this.speed = speed; this.status.speed = speed; }

  queue() { /* the benches queue their own steps */ }

  noteActive(bench) { this.latest = bench; }

  /** A bench may take a frame when the hook is free and 150 s have passed since the last one. */
  mayTake(bench) {
    if (this.railHolder && this.railHolder !== bench) return false;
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
