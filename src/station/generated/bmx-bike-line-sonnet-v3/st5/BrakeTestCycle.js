import * as THREE from 'three';
import { StepSequencer } from '../../../kit/StepSequencer.js';
import { smoother, trapezoidDuration, trapezoidTravel } from '../../../kit/Motion.js';
import { standAlonePorts } from '../../../kit/Ports.js';
import { createProduct, setStage } from '../product/index.js';
import { TEST, TEST_STATES } from './BrakeTestDefinition.js';

const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (t) => Math.min(1, Math.max(0, t));
const serialText = (serial) => `B-${String(serial).padStart(4, '0')}`;

/**
 * The station's process, written around its ports: `plan()` hands on the finished bike, or takes
 * the next one (waiting while none is offered) and queues all its steps. Every motion is a
 * function of a step's progress, so it looks the same at any speed.
 */
export class BrakeTestCycle {
  constructor({ parts, onUpdate, definition = TEST }) {
    this.parts = parts;
    this.definition = definition;
    this.onUpdate = onUpdate;
    this.speed = 1;
    this.running = false;
    this.items = new Set();
    this.finished = null;
    this.product = null;
    this.ports = standAlonePorts({ make: (serial) => createProduct({ stage: definition.takes, serial, colour: serial % 2 === 1 ? 'blue' : 'red' }) });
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
    this.running = false;
    this.sequencer.clear();
    this.items.forEach((product) => product.dispose());
    this.items.clear();
    this.finished = null;
    this.product = null;
    this.ports.reset?.();
    const { hoist, bike } = this.definition;
    this.pose = { carriageX: hoist.startX, hookRef: bike.hangY + hoist.hookToBike, hookZ: 0, bikeX: 0, bikeY: bike.hangY, clamp: 0, front: 0, rear: 0, roll: 0 };
    this.arrival = null;
    this.omega = { front: 0, rear: 0 };
    this.angle = { front: 0, rear: 0, rollerFront: 0, rollerRear: 0 };
    this.status = {
      state: TEST_STATES.IDLE, step: 'Ready', unit: '—', hoist: 'IDLE', clamps: 'OPEN', rollers: 'STOPPED', brake: 'OFF', lamp: 'OFF',
      wheelRpm: 0, brakes: 0, brakeTotal: 2, completed: 0, cycles: 0, rejects: 0, speed: this.speed,
    };
    this.apply();
    this.emit();
  }

  setSpeed(speed) {
    this.speed = speed;
    this.status.speed = speed;
  }

  update(delta) {
    if (this.running) this.sequencer.advance(delta * this.speed);
    const waiting = this.status.state === TEST_STATES.WAITING || this.status.state === TEST_STATES.HOLDING;
    this.parts.stackLight.set(!this.running ? 'off' : waiting ? 'wait' : 'run');
    this.emit();
  }

  emit() {
    this.onUpdate?.(this.status, this.running);
  }

  /** Puts every moving thing where `this.pose` says. */
  apply() {
    const { hoist, clamp, squeezers, rollers, lamp } = this.parts;
    const p = this.pose;
    hoist.root.visible = Boolean(this.product) && p.carriageX < this.definition.hoist.returnX;
    hoist.set({ x: p.carriageX, hookY: p.hookRef, sway: p.hookZ });
    clamp.set(p.clamp);
    squeezers.set(p.front, p.rear);
    rollers.set({ front: this.angle.rollerFront, rear: this.angle.rollerRear });
    lamp.set(this.status.lamp === 'GREEN');
    const root = this.product?.root;
    if (!root) return;
    const k = this.arrival ? 1 - smoother(this.arrival.k) : 0;
    root.position.set(p.bikeX + (this.arrival ? this.arrival.offset.x * k : 0), p.bikeY + (this.arrival ? this.arrival.offset.y * k : 0), this.arrival ? this.arrival.offset.z * k : 0);
    const wheels = { FrontWheel: this.angle.front, RearWheel: this.angle.rear };
    Object.entries(wheels).forEach(([name, spin]) => this.turnWheel(root.getObjectByName(name), -(spin + p.roll)));
  }

  /**
   * Turns a wheel to `angle` (about its Z). The tyre, rim and hub look the same turned, so only the
   * spokes (their vertices, so that their bounding box stays true) and the valve stem move.
   */
  turnWheel(wheel, angle) {
    if (!wheel) return;
    const delta = angle - (wheel.userData.turned ?? 0);
    if (Math.abs(delta) < 1e-6) return;
    wheel.userData.turned = angle;
    const spokes = wheel.getObjectByName('Spokes');
    if (spokes) {
      spokes.geometry.rotateZ(delta);
      spokes.geometry.computeBoundingBox();
      spokes.geometry.computeBoundingSphere();
    }
    const valve = wheel.getObjectByName('Valve stem');
    if (valve) {
      valve.userData.home ??= valve.position.clone();
      valve.position.set(-Math.sin(angle) * valve.userData.home.y, Math.cos(angle) * valve.userData.home.y, valve.userData.home.z);
      valve.rotation.z = angle;
    }
  }

  /** The test station's names for the bike's parts (PRODUCT.md): wraps and renames; `unalias` undoes it. */
  alias(product) {
    const { root } = product;
    const rename = (from, to) => { const part = root.getObjectByName(from); if (part) part.name = to; };
    const wrap = (name, members) => {
      const wrapper = new THREE.Group();
      wrapper.name = name;
      root.add(wrapper);
      members.forEach((member) => { const part = root.getObjectByName(member); if (part) wrapper.add(part); });
    };
    rename('PaintedFrame', 'BikeFrame');
    rename('Handlebar', 'Handlebars');
    wrap('Pedals', ['LeftPedal', 'RightPedal']);
    wrap('BrakeSet', ['RearBrake', 'FrontBrake']);
  }

  unalias(product) {
    const { root } = product;
    ['Pedals', 'BrakeSet'].forEach((name) => {
      const wrapper = root.getObjectByName(name);
      if (!wrapper) return;
      [...wrapper.children].forEach((child) => root.add(child));
      root.remove(wrapper);
    });
    const rename = (from, to) => { const part = root.getObjectByName(from); if (part) part.name = to; };
    rename('BikeFrame', 'PaintedFrame');
    rename('Handlebars', 'Handlebar');
  }

  /** Advances the spin angles by `dt` seconds at the current speeds and refreshes the read-out. */
  integrate(dt) {
    const { rollerRatio } = this.definition;
    this.angle.front += this.omega.front * dt;
    this.angle.rear += this.omega.rear * dt;
    this.angle.rollerFront += this.omega.front * rollerRatio * dt;
    this.angle.rollerRear += this.omega.rear * rollerRatio * dt;
    this.status.wheelRpm = Math.round((Math.max(this.omega.front, this.omega.rear) * 60) / (2 * Math.PI));
  }

  /** Queues the spec step `id`; `update(progress, seconds)` sets the pose and speeds. */
  step(id, { onStart, update, onEnd } = {}) {
    const [, state, label, duration, status] = this.definition.stepOrder.find((entry) => entry[0] === id);
    this.queue(state, label, duration, status, {
      onStart,
      onUpdate: (progress, previous) => {
        update?.(progress, progress * duration);
        this.integrate((progress - previous) * duration);
        this.apply();
      },
      onEnd: () => {
        update?.(1, duration);
        this.apply();
        onEnd?.();
      },
    });
  }

  plan() {
    if (this.finished) {
      this.planHandOn();
      return;
    }
    const product = this.ports.input.take();
    if (!product) {
      this.queue(TEST_STATES.WAITING, this.ports.input.waiting, this.definition.timing.wait, {});
      return;
    }
    this.planBike(product);
  }

  planHandOn() {
    if (!this.ports.output.ready()) {
      this.queue(TEST_STATES.HOLDING, 'Holding: nowhere to put the bike', this.definition.timing.wait, {});
      return;
    }
    const product = this.finished;
    this.queue(TEST_STATES.OUTPUT, `Bike ${serialText(product.serial)} handed on`, 0, {}, {
      onEnd: () => {
        this.finished = null;
        this.product = null;
        this.unalias(product);
        this.items.delete(product);
        this.ports.output.put(product);
        this.status.completed += 1;
      },
    });
  }

  planBike(product) {
    const { hoist, bike, exit, wheelOmega } = this.definition;
    const { hookToBike } = hoist;
    const bikeOf = (carriageX) => carriageX - hoist.bikeBehind;
    const p = () => this.pose;
    const hangRef = bike.hangY + hookToBike;
    const lowRef = bike.standY + hookToBike;

    // 1. In: the carriage brings the bike from the input point to the stand.
    const distance = hoist.endX - hoist.startX;
    const travel = trapezoidDuration(distance, 0.3, 0.3);
    this.step('hook-in', {
      onStart: () => {
        const { root } = this.parts;
        root.attach(product.root);
        product.root.rotation.set(0, 0, 0);
        // A bike that stands at the station's origin was not placed by a line: put it at the input point.
        if (product.root.position.length() < 0.01) product.root.position.set(bikeOf(hoist.startX), bike.hangY, 0);
        const from = product.root.position.clone();
        this.arrival = { offset: from.sub(new THREE.Vector3(bikeOf(hoist.startX), bike.hangY, 0)), k: 0 };
        this.product = product;
        this.items.add(product);
        this.alias(product);
        this.status.unit = serialText(product.serial);
        Object.assign(p(), { carriageX: hoist.startX, hookRef: hangRef, hookZ: 0, bikeY: bike.hangY, clamp: 0, front: 0, rear: 0, roll: 0 });
        this.omega.front = 0;
        this.omega.rear = 0;
      },
      update: (progress, seconds) => {
        const x = hoist.startX + trapezoidTravel(progress * travel, distance, 0.3, 0.3);
        p().carriageX = x;
        p().bikeX = bikeOf(x);
        if (this.arrival) this.arrival.k = clamp01(seconds / 0.8);
      },
      onEnd: () => { this.arrival = null; },
    });
    // The hook conveyor's own step is 5.63 s: the trapezoid above needs `travel`; keep them equal.
    this.step('locate');
    // 2. Lowered onto the rollers.
    this.step('lower', {
      update: (progress) => {
        p().bikeY = lerp(bike.hangY, bike.standY, smoother(progress));
        p().hookRef = p().bikeY + hookToBike;
      },
    });
    // 3. Clamped by the frame; the hook drops a little to free the top tube.
    this.step('clamp', {
      update: (progress, seconds) => {
        p().clamp = smoother(seconds / 3);
        p().hookRef = lowRef - hoist.under * smoother((seconds - 3.2) / 0.8);
      },
    });
    // 4. Spin up and hold test speed.
    this.step('spin-up', {
      update: (progress) => { this.omega.front = wheelOmega * smoother(progress); this.omega.rear = this.omega.front; },
    });
    this.step('spin-test', { update: () => { this.omega.front = wheelOmega; this.omega.rear = wheelOmega; } });
    // 5. Each brake in turn.
    [['brake-front', 'front'], ['brake-rear', 'rear']].forEach(([id, wheel]) => {
      let counted = false;
      this.step(id, {
        onStart: () => { counted = false; },
        update: (progress, seconds) => {
          const pads = seconds < 1.5 ? smoother(seconds / 1.5) : seconds < 9.5 ? 1 : 1 - smoother((seconds - 9.5) / 1.5);
          p()[wheel] = pads;
          this.omega[wheel] = wheelOmega * (1 - smoother((seconds - 1.4) / 3));
          if (seconds >= 4.5 && !counted) {
            counted = true;
            this.status.brakes += 1;
          }
        },
      });
    });
    // 6. Green light; the bike now counts as tested.
    this.step('green', {
      onStart: () => { this.unalias(product);
        setStage(product, this.definition.gives);
        this.alias(product); this.omega.front = 0; this.omega.rear = 0; },
    });
    // 7. Out: clamps open, the empty hook runs on into its return, the worker rolls the bike away.
    this.step('release', { update: (progress) => { p().clamp = 1 - smoother(progress); } });
    this.step('hoist-up', {
      update: (progress, seconds) => {
        p().hookZ = hoist.sway * smoother(seconds / 1);
        p().hookRef = lerp(lowRef - hoist.under, hangRef, smoother((seconds - 1) / 4));
      },
    });
    this.step('hoist-back', {
      update: (progress, seconds) => {
        p().carriageX = lerp(hoist.endX, hoist.returnX, smoother(progress));
        p().hookZ = hoist.sway * (1 - smoother(seconds / 0.6));
      },
    });
    this.step('worker');
    const rise = (x) => {
      // Height of a wheel's support at x: on the rollers, the deck, the ramp, then the floor.
      if (x <= 0.65) return exit.rollersY;
      if (x <= exit.deckEdge) return lerp(exit.rollersY, exit.deckY, (x - 0.65) / (exit.deckEdge - 0.65));
      if (x <= exit.floorX) return lerp(exit.deckY, 0, (x - exit.deckEdge) / (exit.floorX - exit.deckEdge));
      return 0;
    };
    this.step('roll-out', {
      update: (progress) => {
        const x = exit.rollX * smoother(progress);
        const support = Math.max(rise(x - 0.5), rise(x + 0.5));
        p().bikeX = x;
        p().bikeY = x < 0.15 ? lerp(bike.standY, support, x / 0.15) : support;
        p().roll = x / bike.wheelRadius;
      },
    });
    this.queue(TEST_STATES.OUTPUT, 'Cycle complete', 0, {}, {
      onEnd: () => {
        this.status.cycles += 1;
        this.finished = product;
      },
    });
  }
}
