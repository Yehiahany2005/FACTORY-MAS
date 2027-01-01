// src/station/generated/bmx-bike-line-sonnet-v2/st2/St2Cycle.js
import * as THREE from 'three';
import { disposeTree } from '../../../kit/Geometry.js';
import { OVERHEAD } from '../../../kit/Overhead.js';
import { StepSequencer } from '../../../kit/StepSequencer.js';
import { Timeline, queueTimeline } from '../../../kit/Timeline.js';
import { smoother, trapezoidDuration, trapezoidTravel } from '../../../kit/Motion.js';
import { standAlonePorts } from '../../../kit/Ports.js';
import {
  CUT_TUBES, HOOK_FRAME, JOINTS, SMALL_PARTS, createBead, createProduct, createSmallPart, productMaterials, setStage,
} from '../product/index.js';
import { ST2, ST2_STATES as S, inFrame } from './St2Definition.js';

const serialText = (serial) => `B-${String(serial).padStart(3, '0')}`;
// The bottom bracket in the hung frame's own frame, whose origin is where the hook holds the top tube.
const BRACKET = [0, 1, 2].map((i) => HOOK_FRAME.at[i] + HOOK_FRAME.inner[i]);
const HOLD_Y = ST2.jig.axisY + ST2.jig.below - BRACKET[1]; // the top tube's height with the fixture upright

/** One weld cell: its own sequencer, its own product (handbook 14.3). */
class Machine {
  constructor(cycle, cell, index) {
    this.cycle = cycle;
    this.cell = cell;
    this.index = index;
    this.trayX = cell.x + ST2.loader.dx;
    this.home = { load: { x: cell.x + ST2.loader.home.x, y: ST2.loader.home.y, z: ST2.loader.home.z, yaw: 0 }, weld: { ...ST2.welder.home, x: cell.x + ST2.welder.home.x } };
    this.product = null;
    this.tray = null;
    this.finished = null;
    this.active = false;
    this.sequencer = new StepSequencer({ plan: () => this.plan(), onStepStart: (step) => cycle.stepStarted(this, step) });
  }

  queue(state, label, duration, status = {}, callbacks = {}) {
    this.sequencer.queue(state, label, duration, status, callbacks);
  }

  reset() {
    const { load, weld, jig, pin, hook, bin } = this.cell;
    this.sequencer.clear();
    if (this.tray) disposeTree(this.tray);
    this.tray = null;
    this.loose?.forEach((part) => disposeTree(part));
    this.loose = new Set();
    this.product?.dispose();
    this.product = null;
    this.finished = null;
    this.active = false;
    load.setTool(this.home.load);
    load.setGrip(ST2.loader.open);
    load.gripper.setHolding(false);
    weld.setTool(this.home.weld);
    this.arc(false);
    jig.tilt(0);
    jig.clamps.forEach((clamp) => clamp.set(0));
    Object.values(bin.parts).forEach((part) => part.rise(1));
    pin.position.z = -0.2;
    this.placeHook(0);
    hook.root.visible = false;
  }

  arc(on) {
    const { glow, light, sparks } = this.cell.torch;
    [glow, light, sparks].forEach((object) => { object.visible = on; });
  }

  sparks(seconds) {
    const { sparks, light } = this.cell.torch;
    const m = new THREE.Matrix4();
    for (let i = 0; i < sparks.count; i += 1) {
      const k = seconds * 2.5 + i * 0.37;
      const phase = k - Math.floor(k);
      const angle = i * 2.399 + Math.floor(k) * 1.7;
      const r = 0.14 * phase;
      m.setPosition(Math.cos(angle) * r, 0.05 * phase - 0.28 * phase * phase, Math.sin(angle) * r);
      sparks.setMatrixAt(i, m);
    }
    sparks.instanceMatrix.needsUpdate = true;
    light.intensity = 2.2 + 0.9 * Math.sin(seconds * 37) * Math.sin(seconds * 23);
  }

  /** This cell's hook, `s` metres along the rail from the store. */
  placeHook(s, hookY = OVERHEAD.hookY, sway = 0) {
    const { rail } = this.cycle.parts;
    this.cell.hook.set({ ...rail.pointAt(ST2.rail.storeX - ST2.rail.corners[0][0] + s), hookY, sway });
  }

  plan() {
    if (this.finished) {
      this.planHandOn();
      return;
    }
    const product = this.cycle.tryTake(this);
    if (!product) {
      this.queue(S.WAITING, this.cycle.ports.input.waiting ?? 'Waiting for a product', 0.5, {});
      return;
    }
    this.planWork(product);
  }

  planHandOn() {
    const product = this.finished;
    if (!this.cycle.ports.output.ready()) {
      this.queue(S.HOLDING, 'Holding: the hook conveyor is full', 0.5, {});
      return;
    }
    this.queue(S.OUTPUT, `Frame ${serialText(product.serial)} handed on`, 0, {}, {
      onEnd: () => {
        this.finished = null;
        this.product = null;
        this.active = false;
        this.cell.hook.root.visible = false; // the line's own hook goes on from here
        this.cycle.ports.output.put(product);
        this.cycle.count(this);
      },
    });
  }

  /** Everything the cell does for one tray, on one clock: 0 = the tray is taken, 450 = the frame is at the output. */
  planWork(product) {
    const plan = new Timeline();
    const steps = [];
    this.product = product;
    this.active = true;
    this.planTray(plan, steps, product);
    this.planLoading(plan, steps, product);
    this.planWelding(plan, steps, product);
    this.planHanging(plan, steps, product);
    queueTimeline(this, plan, steps);
    this.queue(S.OUTPUT, 'Frame at the output', 0, {}, { onEnd: () => { this.finished = product; } });
  }

  /** The tray rides in to its stop, waits there until it is empty, and rides on into the tray lift. */
  planTray(plan, steps, product) {
    const { parts } = this.cycle;
    const { pin } = this.cell;
    const inAt = ST2.ports.input.at;
    const T = ST2.times;
    const distance = this.trayX - inAt[0];
    // The recipe's intake is 14 s for every cell: farther cells get a faster feed.
    const speed = Math.max(ST2.belt.speed, distance / (13.35 - ST2.belt.ramp));
    const travel = trapezoidDuration(distance, speed, ST2.belt.ramp);
    const unit = serialText(product.serial);
    steps.push(
      { state: S.INFEED, label: `Tray ${unit} travelling to its stop`, until: travel, status: { conveyor: 'RUNNING', unit, tubes: 0, joints: 0, weld: 'OFF', robot: 'HOME' } },
      { state: S.INFEED, label: 'Tray held at its stop', until: T.intake, status: { conveyor: 'STOPPED' } },
    );
    plan.at(0, () => {
      parts.root.attach(product.root);
      product.root.position.set(...inAt);
      product.root.rotation.set(0, 0, 0);
      setStage(product, 'cut-set');
    });
    plan.at(T.intake - 0.05, () => {
      // The tray stays on the belt; the unit itself goes to the fixture, where its frame is built.
      this.tray = product.root.getObjectByName('TubeTray');
      parts.root.attach(this.tray);
      this.loose = new Set(CUT_TUBES.map(({ id }) => product.root.getObjectByName(id)));
      this.loose.forEach((tube) => parts.root.attach(tube));
      this.cell.jig.table.add(product.root);
      product.root.position.set(-BRACKET[0], ST2.jig.below - BRACKET[1], 0);
      product.root.rotation.set(0, 0, 0);
      this.cycle.infeedBusy = false;
    });
    const empty = T.intake + ST2.loading.length * T.item;
    const out = trapezoidDuration(ST2.belt.trayExit - this.trayX, ST2.belt.exitSpeed, 0.5);
    const rides = [[0, travel, inAt[0], (t) => trapezoidTravel(t, distance, speed, ST2.belt.ramp)], [empty, empty + out, this.trayX, (t) => trapezoidTravel(t, ST2.belt.trayExit - this.trayX, ST2.belt.exitSpeed, 0.5)]];
    let before = 0;
    plan.each((t) => {
      rides.forEach(([from, to, x, along]) => {
        if (t < from || (t > to && before >= to)) return;
        const now = along(Math.min(t, to) - from);
        parts.belt.advance(now - along(Math.max(before, from) - from));
        const tray = this.tray ?? (from === 0 ? product.root : null);
        if (tray) tray.position.x = x + now;
      });
      if (this.tray && t > empty + out) {
        const down = smoother((t - empty - out) / 2);
        this.tray.position.y = 0.9 - 0.8 * down;
        parts.lift.deck.position.y = -0.8 * down;
      }
      before = t;
    });
    plan.at(empty + out + 2, () => { disposeTree(this.tray); this.tray = null; parts.lift.deck.position.y = 0; });
    plan.value(-0.2, (z) => { pin.position.z = z; }).to(travel - 1, travel - 0.3, 0).to(empty - 0.6, empty, -0.2);
  }

  /** The SCARA lays the parts in one by one; each is clamped before the gripper lets go. */
  planLoading(plan, steps, product) {
    const { cell } = this;
    const { load, jig, bin } = cell;
    const { loader, jig: J, times: T } = ST2;
    const arm = plan.robot(load, this.home.load);
    const grip = plan.value(loader.open, (gap) => load.setGrip(gap));
    const clamps = jig.clamps.map((clamp) => ({ ...clamp, move: plan.value(0, (amount) => clamp.set(amount)) }));
    this.clampMoves = clamps;
    const { root } = this.cycle.parts;
    ST2.loading.forEach(([id, name, off = 0], n) => {
      const t = T.intake + n * T.item;
      const tube = CUT_TUBES.find((entry) => entry.id === id);
      const small = SMALL_PARTS.find((entry) => entry.id === id);
      const { at, angle } = inFrame(id);
      const from = tube
        ? { x: this.trayX + tube.at[0] + off, y: 0.9 + tube.at[1], z: tube.at[2], yaw: 0 }
        : { x: cell.x + ST2.bin.dx + ST2.bin.spots[id], y: ST2.bin.top + 0.035, z: ST2.bin.z, yaw: 0 };
      const to = { x: cell.x + at[0] + Math.cos(angle) * off, y: J.axisY + at[2] + (small ? 0.025 : 0), z: J.z - J.below - at[1] - Math.sin(angle) * off, yaw: small ? 0 : angle };
      const wide = small ? small.radius * 2 + 0.018 : loader.open;
      const held = small ? small.radius * 2 + 0.006 : loader.grip;
      let part = null;
      arm.to(t, t + 1.9, { ...from, y: loader.clearY }).to(t + 1.9, t + 2.8, { y: from.y })
        .to(t + 3.3, t + 4.1, { y: loader.clearY }).to(t + 4.1, t + 6.5, { ...to, y: loader.clearY }).to(t + 6.5, t + 7.6, { y: to.y })
        .to(t + 8.8, t + 9.8, { y: loader.clearY });
      grip.to(t + 1, t + 1.8, wide).to(t + 2.8, t + 3.25, held).to(t + 8.4, t + 8.8, wide);
      plan.at(t + 3.25, () => {
        if (tube) part = [...this.loose].find((entry) => entry.name === id);
        else {
          part = createSmallPart(id);
          root.add(part);
          part.position.set(from.x, ST2.bin.top + 0.01, from.z);
          part.rotation.x = -Math.PI / 2;
          this.loose.add(part);
        }
        load.tool.attach(part);
        load.gripper.setHolding(true);
      });
      plan.at(t + 8.4, () => {
        this.loose.delete(part);
        product.root.attach(part);
        // Exactly in its place, however the arm's last millimetre came out.
        part.position.set(BRACKET[0] + at[0], BRACKET[1] + at[1], at[2]);
        load.gripper.setHolding(false);
        if (tube) this.cycle.bump(this, 'tubes', 1);
      });
      if (small) {
        const magazine = bin.parts[id];
        plan.value(1, (amount) => magazine.rise(amount)).to(t + 3.25, t + 3.26, 0).to(t + 4.4, t + 6, 1);
      }
      clamps.filter((clamp) => clamp.tube === id).forEach((clamp, c) => clamp.move.to(t + 7.6 + c * 0.1, t + 8.2 + c * 0.1, 1));
      const status = { robot: 'WORKING' };
      steps.push(
        { state: S.LOADING, label: `Fetching ${name}`, until: t + 3.3, status },
        { state: S.LOADING, label: `Placing ${name}`, until: t + 7.6, status },
        { state: S.LOADING, label: `Clamping ${name}`, until: t + T.item, status },
      );
    });
    const done = T.intake + ST2.loading.length * T.item;
    arm.to(done, done + 2.2, this.home.load);
    grip.to(done, done + 0.5, loader.open);
  }

  /** The welding robot goes from bead to bead, the arc on only while it stands at one. */
  planWelding(plan, steps, product) {
    const { cell } = this;
    const { weld } = cell;
    const { welder, jig: J, times: T } = ST2;
    const torch = plan.robot(weld, this.home.weld);
    const status = { robot: 'WORKING' };
    const burns = [];
    JOINTS.forEach((joint, j) => {
      const start = T.weld + j * T.joint;
      const share = T.joint / joint.at.length;
      joint.at.forEach(([x, y, z], b) => {
        const t = start + b * share;
        const from = ST2.torchFrom[j][b];
        const point = {
          x: cell.x + x + Math.cos(from) * 0.03, y: J.axisY + z + 0.018, z: J.z - J.below - y - Math.sin(from) * 0.03, yaw: from,
        };
        const over = { ...point, y: J.axisY + welder.clear };
        const lit = t + 3.4;
        const dark = t + share - 1;
        torch.to(t, t + 2.2, over).to(t + 2.2, t + 3.2, point);
        // A slow weave along the seam.
        const weaves = Math.max(2, Math.round((dark - lit) / 2.5));
        for (let w = 0; w < weaves; w += 1) {
          const a = lit + ((dark - lit) * w) / weaves;
          const e = lit + ((dark - lit) * (w + 1)) / weaves;
          const side = w === weaves - 1 ? 0 : w % 2 ? -1 : 1;
          torch.to(a, e, { x: point.x - Math.sin(from) * 0.008 * side, z: point.z - Math.cos(from) * 0.008 * side });
        }
        torch.to(dark, dark + 1, over);
        let bead = null;
        burns.push([lit, dark]);
        plan.at(lit, () => {
          bead = createBead(productMaterials().silver, [BRACKET[0] + x, BRACKET[1] + y, z], `Bead ${j + 1}.${b + 1}`);
          product.root.add(bead);
          this.arc(true);
          this.cycle.weld(this, 'ARC');
        });
        plan.each((at) => { if (bead?.parent) bead.scale.setScalar(Math.max(0.05, smoother((at - lit) / (dark - lit)))); });
        plan.at(dark, () => { this.arc(false); this.cycle.weld(this, 'OFF'); });
      });
      plan.at(start + T.joint - 0.02, () => this.cycle.bump(this, 'joints', 1));
      steps.push({ state: S.WELDING, label: `Welding joint ${j + 1}/6 · ${joint.name}`, until: start + T.joint, status });
    });
    const end = T.weld + JOINTS.length * T.joint;
    torch.to(end, end + 3.4, this.home.weld);
    plan.each((t) => { if (burns.some(([a, b]) => t >= a && t < b)) this.sparks(t); });
    // The joints are closed: from here the ten tubes are one frame.
    plan.at(end + 0.5, () => setStage(product, 'welded'));
    steps.push({ state: S.WELDING, label: 'Torch clear, seams cooling', until: T.tilt, status: { weld: 'OFF', robot: 'HOME' } });
  }

  /** The fixture stands the frame up; the hook takes it by the top tube, the clamps open, the fixture lies down again. */
  planHanging(plan, steps, product) {
    const { cell } = this;
    const { jig } = cell;
    const { rail: R, hook: H, times: T } = ST2;
    const above = OVERHEAD.hookY;
    plan.value(0, (amount) => jig.tilt(amount)).to(T.tilt, T.tilt + 6, 1).to(T.foldBack, T.foldBack + 6, 0);
    this.clampMoves.forEach((clamp, n) => clamp.move.to(T.unclamp + n * 0.05, T.unclamp + 0.9 + n * 0.05, 0));

    const along = cell.x + H.onTube - R.storeX;
    const { rail } = this.cycle.parts;
    const total = rail.length - (R.storeX - R.corners[0][0]) - (R.corners.at(-1)[0] - ST2.ports.output.at[0]);
    const inSeconds = trapezoidDuration(along, R.speed, R.ramp);
    const outSeconds = trapezoidDuration(total - along, R.speed, R.ramp);
    const y = plan.value(above, () => {});
    y.to(T.hookDown, T.hookDown + 4.5, HOLD_Y - H.under).to(T.hookDown + 5.5, T.hookDown + 6.5, HOLD_Y).to(T.lift, T.lift + 7, above);
    const sway = plan.value(0, () => {});
    sway.to(T.hookDown, T.hookDown + 2, H.sway).to(T.hookDown + 4.5, T.hookDown + 5.5, 0);
    plan.at(T.hookLeaves, () => { cell.hook.root.visible = true; });
    plan.at(T.hookDown + 6.5, () => this.cycle.parts.root.attach(product.root));
    plan.each((t) => {
      if (t < T.hookLeaves) return;
      const s = t < T.hookLeaves + inSeconds ? trapezoidTravel(t - T.hookLeaves, along, R.speed, R.ramp)
        : t < T.end - outSeconds ? along : along + trapezoidTravel(Math.min(t - (T.end - outSeconds), outSeconds), total - along, R.speed, R.ramp);
      this.placeHook(s, y.at(t), sway.at(t));
      if (t >= T.hookDown + 6.5) {
        const { x, z } = cell.hook.state;
        product.root.position.set(x, y.at(t), z);
        product.root.rotation.set(0, 0, 0);
      }
    });
    const hanging = (label, until, status = {}) => steps.push({ state: S.HANGING, label, until, status });
    hanging('Fixture standing the frame up', T.hookDown, { robot: 'HOME' });
    hanging('Hook coming down to the top tube', T.hookDown + 4.5);
    hanging('Hook taking the frame by the top tube', T.unclamp);
    hanging('Clamps opening', T.foldBack);
    hanging('Fixture lying back', T.lift);
    hanging('Lifting frame onto the rail', T.output);
    steps.push({ state: S.OUTPUT, label: 'Frame travelling on the hook to the output', until: T.end, status: { conveyor: 'RUNNING' } });
  }
}

/** The station's process: three machines, one input, one output. */
export class WeldingCycle {
  constructor({ parts, onUpdate }) {
    this.parts = parts;
    this.onUpdate = onUpdate;
    this.speed = 1;
    this.running = false;
    this.time = 0;
    this.ports = standAlonePorts({ make: (serial) => createProduct({ stage: 'cut-set', serial }) });
    this.machines = parts.cells.map((cell, index) => new Machine(this, cell, index));
    this.sequencers = this.machines.map((machine) => machine.sequencer);
    this.sequencer = this.sequencers[0];
    this.reset();
  }

  /** What the kit's recipes call on a single-machine cycle; here every machine has its own queue(). */
  queue(...args) {
    this.machines[0].queue(...args);
  }

  start() {
    this.running = true;
    this.emit();
  }

  reset() {
    this.running = false;
    this.time = 0;
    this.nextTake = 0;
    this.turn = 0;
    this.infeedBusy = false;
    this.parts.lift.deck.position.y = 0;
    this.machines.forEach((machine) => machine.reset());
    this.ports.reset?.();
    const status = {
      state: S.IDLE, step: 'Ready', unit: '—', conveyor: 'STOPPED', weld: 'OFF', robot: 'HOME',
      robotA: 'IDLE', robotB: 'IDLE', robotC: 'IDLE',
      tubes: 0, tubeTotal: CUT_TUBES.length, joints: 0, jointTotal: 6,
      framesA: 0, framesB: 0, framesC: 0, completed: 0, rejects: 0, speed: this.speed,
    };
    this.machines.forEach(({ cell }) => {
      Object.assign(status, {
        [`machine${cell.n}_state`]: S.IDLE, [`machine${cell.n}_step`]: 'Ready', [`machine${cell.n}_unit`]: '—',
        [`machine${cell.n}_conveyor`]: 'STOPPED', [`machine${cell.n}_weld`]: 'OFF', [`machine${cell.n}_robot`]: 'HOME',
        [`machine${cell.n}_tubes`]: 0, [`machine${cell.n}_joints`]: 0, [`machine${cell.n}_completed`]: 0,
      });
    });
    this.status = status;
    this.emit();
  }

  setSpeed(speed) {
    this.speed = speed;
    this.status.speed = speed;
  }

  update(delta) {
    if (this.running) {
      this.time += delta * this.speed;
      this.machines.forEach((machine) => machine.sequencer.advance(delta * this.speed));
    }
    const busy = this.machines.some((m) => m.active);
    const holding = this.machines.some((m) => m.finished);
    this.parts.stackLight.set(!this.running ? 'off' : !busy || holding && this.status.state === S.HOLDING ? 'wait' : 'run');
    this.emit();
  }

  emit() {
    this.onUpdate?.(this.status, this.running);
  }

  /** Takes the next tray for `machine` when it is this arm's turn, an arm is free and 150 s have passed. */
  tryTake(machine) {
    if (this.time + 1e-6 < this.nextTake || this.infeedBusy || this.turn !== machine.index) return null;
    const product = this.ports.input.take();
    if (!product) return null;
    this.nextTake = this.time + ST2.between;
    this.turn = (this.turn + 1) % this.machines.length;
    this.infeedBusy = true;
    return product;
  }

  stepStarted(machine, step) {
    const { n, id } = machine.cell;
    const s = this.status;
    s[`machine${n}_state`] = step.state;
    s[`machine${n}_step`] = step.label;
    Object.entries(step.status ?? {}).forEach(([key, value]) => {
      s[`machine${n}_${key}`] = value;
      s[key] = value;
    });
    const waiting = step.state === S.WAITING || step.state === S.HOLDING;
    s[`robot${id}`] = ['LOADING', 'WELDING', 'HANGING'].includes(step.state) ? step.state : 'IDLE';
    if (!waiting || !this.machines.some((m) => m.active)) {
      s.state = step.state;
      s.step = step.label;
    }
    if (step.status?.unit !== undefined) s[`machine${n}_unit`] = step.status.unit;
  }

  weld(machine, value) {
    this.status[`machine${machine.cell.n}_weld`] = value;
    this.status.weld = value;
  }

  bump(machine, key, amount) {
    const { n } = machine.cell;
    this.status[`machine${n}_${key}`] += amount;
    this.status[key] = this.status[`machine${n}_${key}`];
  }

  count(machine) {
    const { n, id } = machine.cell;
    this.status[`machine${n}_completed`] += 1;
    this.status[`frames${id}`] += 1;
    this.status.completed += 1;
  }
}
