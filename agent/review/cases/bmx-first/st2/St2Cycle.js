// src/station/generated/bmx-bike-line-sonnet/st2/St2Cycle.js
import * as THREE from 'three';
import { disposeTree } from '../../../kit/Geometry.js';
import { StepSequencer } from '../../../kit/StepSequencer.js';
import { queueToolMove, smoother, trapezoidDuration, trapezoidTravel } from '../../../kit/Motion.js';
import { standAlonePorts } from '../../../kit/Ports.js';
import { CUT_TUBES, WELD_TUBES, createProduct, createTubeFoam, createWeldTube, removePart, setStage } from '../product/index.js';
import { ST2, ST2_STATES as S } from './St2Definition.js';

const lerp = (a, b, t) => a + (b - a) * t;
const serialText = (serial) => `B-${String(serial).padStart(3, '0')}`;

/** One weld cell: its own sequencer, its own product (handbook 14.3). */
class Machine {
  constructor(cycle, cell, index) {
    this.cycle = cycle;
    this.cell = cell;
    this.index = index;
    this.origin = new THREE.Vector3(cell.armX + ST2.jig.dx, ST2.jig.tableTop, ST2.jig.z);
    this.hookX = cell.armX + 0.7;
    this.product = null;
    this.rig = null;
    this.finished = null;
    this.active = false;
    this.swapped = false;
    this.sequencer = new StepSequencer({ plan: () => this.plan(), onStepStart: (step) => cycle.stepStarted(this, step) });
  }

  queue(state, label, duration, status = {}, callbacks = {}) {
    this.sequencer.queue(state, label, duration, status, callbacks);
  }

  reset() {
    const { arm, jig, pin, hook } = this.cell;
    this.sequencer.clear();
    if (this.rig) disposeTree(this.rig);
    this.rig = null;
    this.product?.dispose();
    this.product = null;
    this.finished = null;
    this.active = false;
    this.swapped = false;
    arm.setTool({ x: this.cell.armX + ST2.arm.homeDx, y: ST2.arm.homeY, z: ST2.arm.homeZ, yaw: 0 });
    arm.setGrip(ST2.grip.open);
    arm.gripper.setHolding(false);
    this.arc(false);
    jig.heads.forEach((head) => { head.position.y = head.userData.top ?? (head.userData.top = head.position.y); });
    pin.position.y = 0.79;
    hook.root.visible = false;
  }

  arc(on) {
    const { torch } = this.cell;
    torch.glow.visible = on;
    torch.light.visible = on;
    torch.sparks.visible = on;
  }

  sparks(seconds) {
    const { sparks } = this.cell.torch;
    const m = new THREE.Matrix4();
    for (let i = 0; i < 20; i += 1) {
      const k = seconds * 2.5 + i * 0.37;
      const phase = k - Math.floor(k);
      const angle = i * 2.399 + Math.floor(k) * 1.7;
      const r = 0.12 * phase;
      m.setPosition(-ST2.torchOffset + Math.cos(angle) * r, 0.02 - 0.3 * phase * phase, Math.sin(angle) * r);
      sparks.setMatrixAt(i, m);
    }
    sparks.instanceMatrix.needsUpdate = true;
  }

  clamps(amount) {
    this.cell.jig.heads.forEach((head) => { head.position.y = head.userData.top - 0.03 * amount; });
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
        // Handed on as the line expects it: facing the flow.
        product.root.rotation.set(0, 0, 0);
        this.cycle.ports.output.put(product);
        this.cycle.count(this);
      },
    });
  }

  /** Queues everything this arm does for one tray, from taking it to the frame at the output. */
  planWork(product) {
    const { cell, origin, cycle } = this;
    const { arm, pin, hook } = cell;
    const root = cycle.parts.root;
    const inAt = ST2.ports.input.at;
    const tubes = {};
    this.product = product;
    this.active = true;
    this.swapped = false;
    const t = ST2.timing;
    const toolAt = (v) => ({ x: v.x, y: v.y, z: v.z });

    // ---- intake: the tray joins the belt at the input point, waits for its turn, rides to the stop.
    const distance = cell.armX - inAt[0];
    // The spec's tray-in is 13.35 s for every arm: farther arms get a faster feed.
    const speed = Math.max(ST2.belt.speed, distance / (13.35 - ST2.belt.ramp));
    const travel = trapezoidDuration(distance, speed, ST2.belt.ramp);
    const pad = Math.max(0, ST2.intake - travel - 0.65);
    const rig = new THREE.Group();
    rig.name = `Tray set ${product.serial}`;
    this.queue(S.INFEED, `Tray ${serialText(product.serial)} on the belt`, 0, { conveyor: 'STOPPED', unit: serialText(product.serial), tubes: 0, joints: 0, weld: 'OFF', robot: 'HOME' }, {
      onStart: () => {
        root.attach(product.root);
        product.root.position.set(...inAt);
        product.root.rotation.set(0, 0, 0);
        CUT_TUBES.forEach(({ id }) => removePart(product, id));
        root.add(rig);
        rig.position.set(...inAt);
        const tray = product.root.getObjectByName('TubeTray');
        if (tray) rig.attach(tray);
        const foam = createTubeFoam();
        foam.position.set(0, 0.03, 0);
        rig.add(foam);
        ST2.tubes.forEach((id, i) => {
          const tube = createWeldTube(id);
          tube.position.set(0, 0.058, (i - 2.5) * 0.065);
          tube.rotation.set(0, 0, 0);
          rig.add(tube);
          tubes[id] = tube;
        });
        this.rig = rig;
      },
    });
    this.queue(S.INFEED, `Tray ${serialText(product.serial)} travelling to the arm's stop`, travel, { conveyor: 'RUNNING' }, {
      onUpdate: (progress, previous) => {
        const now = trapezoidTravel(progress * travel, distance, speed, ST2.belt.ramp);
        const before = trapezoidTravel(previous * travel, distance, speed, ST2.belt.ramp);
        rig.position.x = inAt[0] + now;
        cycle.parts.belt.advance(now - before);
      },
      onEnd: () => { cycle.infeedBusy = false; },
    });
    this.queue(S.INFEED, 'Stop pin raised, tray held', 0.65, { conveyor: 'STOPPED' }, {
      onUpdate: (progress) => { pin.position.y = lerp(0.79, 0.86, smoother(progress)); },
      onEnd: () => {
        // From here the product is at its jig: the frame is built there.
        product.root.position.copy(origin);
      },
    });
    if (pad > 0) this.queue(S.INFEED, 'Tray held at the arm\'s stop', pad, { conveyor: 'STOPPED' });

    // ---- loading: six tubes, one pick-and-place each.
    const clearY = ST2.clearY;
    const wp = new THREE.Vector3(cell.armX + ST2.waypoint.dx, clearY, ST2.waypoint.z);
    const wl = new THREE.Vector3(cell.armX - 0.5, clearY, -0.3);
    ST2.tubes.forEach((id, index) => {
      const spec = WELD_TUBES.find((tube) => tube.id === id);
      const name = ST2.tubeNames[id];
      const pick = new THREE.Vector3(cell.armX, 0.958, (index - 2.5) * 0.065);
      const place = new THREE.Vector3(origin.x + spec.at[0], origin.y + spec.at[1], origin.z + spec.at[2]);
      const swing = THREE.MathUtils.degToRad(spec.swing);
      const working = { robot: 'WORKING' };
      const carry = (pose, amount) => {
        const tube = tubes[id];
        tube.position.set(pose.x, pose.y, pose.z);
        tube.rotation.set(0, 0, swing * amount, 'YZX');
      };
      if (index === 0) {
        queueToolMove(this, arm, { y: clearY }, S.LOADING, 'Gripper clearing up', t.clear, working);
        queueToolMove(this, arm, toolAt(wl), S.LOADING, 'Gripper clearing up', 0.4, working);
      } else {
        queueToolMove(this, arm, { y: clearY }, S.LOADING, 'Gripper clearing up', 0.1, working);
        queueToolMove(this, arm, toolAt(wp), S.LOADING, 'Gripper clearing up', 0.5, working);
      }
      queueToolMove(this, arm, { x: pick.x, y: clearY, z: pick.z, yaw: 0 }, S.LOADING, `Moving to ${name}`, t.approach, working, () => arm.setGrip(ST2.grip.open));
      queueToolMove(this, arm, { y: pick.y }, S.LOADING, `Descending to ${name}`, t.descend, working);
      this.queue(S.LOADING, `Gripping ${name}`, t.grip, working, {
        onStart: () => {
          arm.setGrip(ST2.grip.gap);
          arm.gripper.setHolding(true);
          root.attach(tubes[id]);
        },
      });
      queueToolMove(this, arm, { y: clearY }, S.LOADING, `Lifting ${name}`, t.lift, working, (p, pose) => carry(pose, 0));
      queueToolMove(this, arm, toolAt(wp), S.LOADING, `Transferring ${name}`, t.transfer / 2, working, (p, pose) => carry(pose, 0.5 * smoother(p)));
      queueToolMove(this, arm, { x: place.x, y: clearY, z: place.z }, S.LOADING, `Transferring ${name}`, t.transfer / 2, working, (p, pose) => carry(pose, 0.5 + 0.5 * smoother(p)));
      queueToolMove(this, arm, { y: place.y }, S.LOADING, `Placing ${name}`, t.place, working, (p, pose) => carry(pose, 1));
      this.queue(S.LOADING, `Releasing ${name}`, t.release, working, {
        onStart: () => {
          arm.setGrip(ST2.grip.open);
          arm.gripper.setHolding(false);
          product.root.attach(tubes[id]);
          cycle.bump(this, 'tubes', 1);
        },
      });
    });
    queueToolMove(this, arm, { y: clearY }, S.LOADING, 'Gripper rising', 0.1, { robot: 'WORKING' });

    // ---- clamp: the jig closes, the operator takes the empty tray off the belt.
    this.queue(S.LOADING, 'Jig clamps close on the tubes', 3 - 0.1, { robot: 'WORKING' }, {
      onUpdate: (progress) => {
        this.clamps(smoother(progress * 2));
        pin.position.y = lerp(0.86, 0.79, smoother(progress * 3));
        rig.position.z = 1.4 * smoother(Math.max(0, (progress - 0.3) / 0.7));
      },
      onEnd: () => {
        disposeTree(rig);
        this.rig = null;
      },
    });

    // ---- welding: six joints.
    const weldPoint = (joint) => new THREE.Vector3(origin.x + joint.at[0] + ST2.torchOffset, origin.y + joint.at[1] + 0.065, origin.z);
    ST2.joints.forEach((joint, index) => {
      const centre = weldPoint(joint);
      let from = null;
      this.queue(S.WELDING, `Welding joint ${index + 1}/6 · ${joint.name}`, ST2.weld, { weld: 'ARC', robot: 'WORKING' }, {
        onStart: () => {
          from = arm.toolPoint().clone();
          this.arc(true);
        },
        onUpdate: (progress) => {
          const approach = 0.06;
          const radius = 0.02;
          let target;
          if (progress < approach) {
            const start = centre.clone().add(new THREE.Vector3(radius, 0, 0));
            target = from.clone().lerp(start, smoother(progress / approach));
          } else {
            const angle = Math.PI * 4 * ((progress - approach) / (1 - approach));
            target = centre.clone().add(new THREE.Vector3(Math.cos(angle) * radius, 0, Math.sin(angle) * radius));
          }
          arm.setTool({ x: target.x, y: target.y, z: target.z });
          this.sparks(progress * ST2.weld);
        },
        onEnd: () => {
          this.arc(false);
          cycle.bump(this, 'joints', 1);
        },
      });
    });
    // Weld inspection: the torch backs off and the arm looks over the frame.
    const view = new THREE.Vector3(origin.x + 0.2, 1.1, -0.95);
    queueToolMove(this, arm, toolAt(view), S.WELDING, 'Weld inspection', 3, { weld: 'OFF', robot: 'WORKING' }, () => arm.setGrip(ST2.grip.open));
    this.queue(S.WELDING, 'Weld inspection', 10.4 - 3, { weld: 'OFF' });

    // ---- hanging.
    const gp = new THREE.Vector3(...ST2.gripPoint).add(origin);
    const above = gp.clone().add(new THREE.Vector3(0, 0.15, 0));
    const hung = ST2.hook.hung;
    const hookZ = ST2.jig.z;
    queueToolMove(this, arm, { ...toolAt(above), yaw: 90 }, S.HANGING, 'Gripping frame at the seat cluster', 2.4, { robot: 'WORKING' }, (p) => {
      this.clamps(1 - smoother(Math.min(1, p * 1.5)));
      hook.root.visible = true;
      hook.place(this.hookX, lerp(ST2.hook.travel, hung, smoother(p)), hookZ);
    });
    queueToolMove(this, arm, { y: gp.y }, S.HANGING, 'Gripping frame at the seat cluster', 1.0, {});
    this.queue(S.HANGING, 'Gripping frame at the seat cluster', 0.6, {}, {
      onStart: () => {
        arm.setGrip(ST2.grip.gap);
        arm.gripper.setHolding(true);
      },
    });
    queueToolMove(this, arm, { y: gp.y + 0.5 }, S.HANGING, 'Lifting frame onto hook', 8, {}, (p, pose) => {
      product.root.position.set(pose.x - ST2.gripPoint[0], pose.y - ST2.gripPoint[1], pose.z - ST2.gripPoint[2]);
    });
    this.queue(S.HANGING, 'Releasing frame to hook', 3, {}, {
      onStart: () => {
        arm.setGrip(ST2.grip.open);
        arm.gripper.setHolding(false);
      },
    });
    queueToolMove(this, arm, { y: gp.y + 0.58, yaw: 0 }, S.HANGING, 'Arm returning home', 0.8, {});
    queueToolMove(this, arm, toolAt(wp), S.HANGING, 'Arm returning home', 0.7, {});
    queueToolMove(this, arm, toolAt(wl), S.HANGING, 'Arm returning home', 0.7, {});
    queueToolMove(this, arm, { x: cell.armX + ST2.arm.homeDx, y: ST2.arm.homeY, z: ST2.arm.homeZ }, S.HANGING, 'Arm returning home', 0.8, { robot: 'HOME' });

    // ---- output: the hoist raises the hook, the chain carries the frame to the output point.
    const frameAt = (x, y, z) => {
      // The same welded tubes hang from the hook the whole way; the offset turns with the frame.
      const a = product.root.rotation.y;
      product.root.position.set(x - 0.15 * Math.cos(a), y - 0.62, z + 0.15 * Math.sin(a));
      hook.place(x, y, z);
    };
    this.queue(S.OUTPUT, 'Hook rising to the rail', 0.65, { robot: 'HOME' }, {
      onUpdate: (progress) => {
        frameAt(this.hookX, lerp(hung, ST2.hook.travel, smoother(progress)), hookZ);
      },
    });
    const { railEnd } = ST2.hook;
    const first = railEnd - this.hookX;
    const slant = Math.hypot(0.3, 1.2);
    const total = first + slant;
    const outDuration = 16.35;
    this.queue(S.OUTPUT, 'Frame travelling on the hook to the output', outDuration, { conveyor: 'RUNNING' }, {
      onUpdate: (progress) => {
        const s = trapezoidTravel(progress * outDuration, total, total / (outDuration - 0.35), 0.35);
        let x;
        let z;
        if (s <= first) { x = this.hookX + s; z = hookZ; } else { const u = (s - first) / slant; x = railEnd + 0.3 * u; z = hookZ + 1.2 * u; }
        const down = smoother(Math.max(0, (progress - 0.91) / 0.09));
        frameAt(x, lerp(ST2.hook.travel, ST2.ports.output.at[1], down), z);
        // On the bend the frame turns with the rail (nose first), so it stays inside the footprint.
        product.root.rotation.y = -(Math.PI / 2) * smoother(Math.min(1, Math.max(0, (s - (first - 0.8)) / 1.1)));
      },
      onEnd: () => {
        hook.root.visible = false;
        setStage(product, 'welded');
        product.root.position.set(...ST2.ports.output.at);
        this.finished = product;
      },
    });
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
    this.machines.forEach((machine) => machine.reset());
    this.ports.reset?.();
    const status = {
      state: S.IDLE, step: 'Ready', unit: '—', conveyor: 'STOPPED', weld: 'OFF', robot: 'HOME',
      robotA: 'IDLE', robotB: 'IDLE', robotC: 'IDLE',
      tubes: 0, tubeTotal: 6, joints: 0, jointTotal: 6,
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
