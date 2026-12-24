import * as THREE from 'three';
import { StepSequencer } from '../../../kit/StepSequencer.js';
import { queueToolMove, smoother, trapezoidDuration, trapezoidTravel } from '../../../kit/Motion.js';
import { queuePickPlace } from '../../../kit/PickPlace.js';
import { standAlonePorts } from '../../../kit/Ports.js';
import { disposeTree } from '../../../kit/Geometry.js';
import { createProduct, setStage } from '../product/index.js';
import { LEG_ASSEMBLY as D, LEG_STATES as S } from './LegAssemblyDefinition.js';

const GRASP = new THREE.Vector3(...D.grasp);

/**
 * The process, written around the ports. plan(): hand on the finished table (or hold), take the
 * next one (or wait), queue its whole work: intake, cradle down, four legs, clamp, lift, flip,
 * lower, release, output.
 */
export class LegAssemblyCycle {
  constructor({ parts, onUpdate, definition = D }) {
    this.parts = parts;
    this.definition = definition;
    this.onUpdate = onUpdate;
    this.speed = 1;
    this.running = false;
    this.items = new Set();
    this.finished = null;
    this.held = null;
    this.ports = standAlonePorts({ make: (serial) => createProduct({ stage: definition.takes, serial }) });
    this.sequencer = new StepSequencer({
      plan: () => this.plan(),
      onStepStart: (step) => {
        this.status.state = step.state;
        this.status.step = step.label;
        Object.assign(this.status, step.status);
      },
    });
    this.reset();
  }

  queue(state, label, duration, status = {}, callbacks = {}) {
    this.sequencer.queue(state, label, duration, status, callbacks);
  }

  start() {
    this.running = true;
    this.emit();
  }

  reset() {
    const { arm, conveyor, cradle, rack } = this.parts;
    this.running = false;
    this.sequencer.clear();
    if (this.held) { disposeTree(this.held); this.held = null; }
    this.items.forEach((product) => product.dispose());
    this.items.clear();
    this.finished = null;
    this.ports.reset?.();
    arm.setTool(D.arm.home);
    arm.setGrip(D.grip.open);
    arm.gripper.setHolding(false);
    conveyor.setFlap(0);
    cradle.set({ lift: 0, swingAngle: 0, clamp: 0 });
    rack.rackLegs.forEach((leg) => { leg.visible = true; });
    this.status = {
      state: S.IDLE, step: 'Ready', unit: '—', conveyor: 'STOPPED', robot: 'HOME', gripper: 'OPEN', cradle: 'OPEN',
      legs: 0, legTotal: D.legCount, completed: 0, speed: this.speed,
    };
    this.emit();
  }

  setSpeed(speed) {
    this.speed = speed;
    this.status.speed = speed;
  }

  update(delta) {
    if (this.running) this.sequencer.advance(delta * this.speed);
    const waiting = this.status.state === S.WAITING || this.status.state === S.HOLDING || this.status.state === S.RACK_EMPTY;
    this.parts.stackLight.set(!this.running ? 'off' : waiting ? 'wait' : 'run');
    this.emit();
  }

  emit() {
    this.onUpdate?.(this.status, this.running);
  }

  plan() {
    if (this.finished) {
      this.planHandOn();
      return;
    }
    const product = this.ports.input.take();
    if (!product) {
      this.queue(S.WAITING, this.ports.input.waiting, D.timing.wait, { conveyor: 'STOPPED' });
      return;
    }
    this.planTable(product);
  }

  planHandOn() {
    if (!this.ports.output.ready()) {
      this.queue(S.HOLDING, 'Holding: the next belt is full', D.timing.wait, { conveyor: 'STOPPED' });
      return;
    }
    const product = this.finished;
    this.queue(S.OUTPUT, `Table ${product.serial} handed on`, 0, {}, {
      onEnd: () => {
        this.finished = null;
        this.items.delete(product);
        this.ports.output.put(product);
        this.status.completed += 1;
        this.status.unit = '—';
        this.status.legs = 0;
      },
    });
  }

  /** A conveyor move of the table along X, eased by the trapezoid profile. */
  queueRide(product, from, to, state, label, extra = {}, onStart = null) {
    const distance = to - from;
    const duration = trapezoidDuration(distance, D.belt.speed, D.belt.ramp);
    this.queue(state, label, duration, { conveyor: 'RUNNING', ...extra }, {
      onStart,
      onUpdate: (progress, previous) => {
        const now = trapezoidTravel(progress * duration, distance, D.belt.speed, D.belt.ramp);
        const before = trapezoidTravel(previous * duration, distance, D.belt.speed, D.belt.ramp);
        product.root.position.x = from + now;
        this.parts.conveyor.advance(now - before);
      },
    });
  }

  planTable(product) {
    const { conveyor, cradle, arm, rack, root } = this.parts;
    const c = D.cradle;
    const inAt = D.ports.input.at;
    const outAt = D.ports.output.at;
    const unit = `T-${String(product.serial).padStart(4, '0')}`;
    const beltY = D.belt.height;
    const place = (x, y, z) => product.root.position.set(x, y, z);

    // Intake: flap up, table in.
    this.queue(S.INFEED, 'Stop flap raised', D.timing.stopRaise, { conveyor: 'STOPPED', unit }, {
      onStart: () => {
        root.attach(product.root);
        product.root.position.set(...inAt);
        product.root.rotation.set(0, 0, 0);
        this.items.add(product);
      },
      onUpdate: (progress) => conveyor.setFlap(smoother(progress)),
    });
    this.queueRide(product, inAt[0], D.workX, S.INFEED, `Table ${product.serial} rolling to work position`);

    // The cradle arm swings down, empty.
    this.queue(S.LEG_FITTING, 'Cradle arm swinging down', c.swingDown, { conveyor: 'STOPPED', cradle: 'OPEN' }, {
      onUpdate: (progress) => cradle.set({ swingAngle: Math.PI * smoother(progress) }),
    });

    // Four legs.
    const yawQ = D.rackYaw;
    D.legs.forEach((def, i) => {
      const name = `Leg ${i + 1}`;
      const rackEuler = new THREE.Euler(0, yawQ, D.rackSwing, 'YZX');
      const from = new THREE.Vector3(...def.rack).add(GRASP.clone().applyEuler(rackEuler));
      const to = new THREE.Vector3(...def.end).add(new THREE.Vector3(D.workX, beltY, 0)).add(GRASP);
      let leg = null;
      this.queue(S.LEG_FITTING, `${name} ready in rack`, 0, {}, {
        onStart: () => {
          // The leg is the product's own Leg_n: taken out of the product, standing in the rack.
          leg = product.root.getObjectByName(def.id);
          root.attach(leg);
          leg.visible = true;
          leg.position.set(...def.rack);
          leg.rotation.set(0, yawQ, D.rackSwing, 'YZX');
          this.held = leg;
          rack.rackLegs[i].visible = false;
        },
      });
      queuePickPlace(this, {
        robot: arm,
        state: S.LEG_FITTING,
        name,
        from: { point: from, yaw: yawQ, swing: D.rackSwing },
        to: { point: to, yaw: 0, swing: 0 },
        clearY: D.clearY,
        gap: D.grip.gap,
        openGap: D.grip.open,
        timing: D.pickTiming,
        insert: new THREE.Vector3(...D.insert),
        status: { conveyor: 'STOPPED' },
        carry: (point, yaw, swing) => {
          const e = new THREE.Euler(0, yaw, swing, 'YZX');
          leg.rotation.copy(e);
          leg.position.copy(point).sub(GRASP.clone().applyEuler(e));
        },
        onPlace: () => {
          product.root.attach(leg);
          this.held = null;
          this.status.legs += 1;
        },
      });
      this.queue(S.LEG_FITTING, `Placing ${name}`, D.markTime, {});
      queueToolMove(this, arm, { y: D.clearY }, S.LEG_FITTING, 'Gripper rising', D.riseTime, { robot: 'CLEAR', gripper: 'OPEN' });
    });
    queueToolMove(this, arm, D.arm.home, S.LEG_FITTING, 'Arm returning home', D.homeTime, { robot: 'HOME', gripper: 'OPEN' }, null);
    this.queue(S.LEG_FITTING, 'Legs fitted', 0, {}, { onEnd: () => setStage(product, 'legged') });

    // Clamp.
    this.queue(S.CLAMPING, 'Cradle clamping table', c.clamp, { cradle: 'CLAMPED' }, {
      onUpdate: (progress) => cradle.set({ clamp: smoother(progress) }),
    });
    // Lift: carriage and table rise together.
    const tableAt = (lift, theta) => {
      product.root.rotation.set(theta, 0, 0);
      // The table's origin turns about the hub axis (x axis through the hub, z = 0).
      place(D.workX, c.hubY + lift - (c.hubY - beltY) * Math.cos(theta), -(c.hubY - beltY) * Math.sin(theta));
    };
    this.queue(S.FLIPPING, 'Cradle lifting table', c.liftTime, { cradle: 'LIFTED' }, {
      onUpdate: (progress) => {
        const lift = c.lift * smoother(progress);
        cradle.set({ lift });
        tableAt(lift, 0);
      },
    });
    this.queue(S.FLIPPING, 'Flipping table 180 degrees', c.flip, { cradle: 'FLIPPING' }, {
      onStart: () => rack.rackLegs.forEach((leg) => { leg.visible = true; }),
      onUpdate: (progress) => {
        const theta = Math.PI * smoother(progress);
        cradle.set({ swingAngle: Math.PI + theta });
        tableAt(c.lift, theta);
      },
      onEnd: () => cradle.set({ swingAngle: 0 }),
    });
    this.queue(S.FLIPPING, 'Cradle lowering table', c.liftTime, { cradle: 'LOWERED' }, {
      onUpdate: (progress) => {
        const lift = c.lift * (1 - smoother(progress));
        cradle.set({ lift });
        tableAt(lift, Math.PI);
      },
    });
    this.queue(S.CLAMPING, 'Cradle releasing table', c.unclamp, { cradle: 'OPEN' }, {
      onUpdate: (progress) => cradle.set({ clamp: 1 - smoother(progress) }),
    });

    // Output.
    this.queueRide(product, D.workX, outAt[0], S.OUTPUT, `Table ${product.serial} rolling out`, {}, () => conveyor.setFlap(0));
    this.queue(S.OUTPUT, `Table ${product.serial} at the output`, 0, {}, {
      onEnd: () => {
        // Swap to the product's upright part set (origin at the feet on the belt) once it is out.
        // The product's own Leg_n stay visible until here, in the upside-down frame, for the checks.
        setStage(product, D.gives);
        place(outAt[0], beltY, 0);
        this.finished = product;
      },
    });
  }
}
