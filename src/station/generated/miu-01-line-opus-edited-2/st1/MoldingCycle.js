// src/station/generated/miu-01-line-opus-edited-2/st1/MoldingCycle.js
import * as THREE from 'three';
import { StepSequencer } from '../../../kit/StepSequencer.js';
import { queueToolMove, smoother, trapezoidDuration, trapezoidTravel } from '../../../kit/Motion.js';
import { queuePickPlace } from '../../../kit/PickPlace.js';
import { standAlonePorts } from '../../../kit/Ports.js';
import { disposeTree } from '../../../kit/Geometry.js';
import { setLamp } from '../../../kit/Materials.js';
import { createCarBody, createProduct, setStage } from '../product/index.js';
import { MOLDING, MOLDING_STATES } from './MoldingDefinition.js';

const S = MOLDING_STATES;
const serialText = (serial) => `B-${String(serial).padStart(4, '0')}`;

/**
 * The molding cell's process, around its ports (kit Ports.js). `plan()` first hands on a finished
 * body (or holds while the belt towards ST2 is full), then takes the next raw product (granulate,
 * shown as a heap in the hopper), and queues one 40 s machine cycle: close, inject, cool, open
 * (the body appears on the ejector tray), take-out by the SCARA onto the belt, SCARA home, release
 * and the ride to the output port. The body is the product's `CarBody`: it is attached to the
 * product when it is set on the belt, and `setStage(product, 'body')` removes the granulate.
 */
export class MoldingCycle {
  constructor({ parts, onUpdate, definition = MOLDING }) {
    this.parts = parts;
    this.definition = definition;
    this.onUpdate = onUpdate;
    this.speed = 1;
    this.running = false;
    this.items = new Set();
    this.loose = new Set();
    this.finished = null;
    this.ports = standAlonePorts({ make: (serial) => createProduct({ stage: 'raw', serial }), waiting: 'Waiting for granulate' });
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
    const { scara, materials } = this.parts;
    this.running = false;
    this.sequencer.clear();
    this.items.forEach((product) => product.dispose());
    this.items.clear();
    this.loose.forEach((object) => disposeTree(object));
    this.loose.clear();
    this.finished = null;
    this.ports.reset?.();
    this.setMould(1);
    setLamp(materials.nozzleGlow, false);
    scara.setTool(this.definition.scara.home);
    scara.setGrip(this.definition.grip.open);
    scara.gripper.setHolding(false);
    this.status = {
      state: S.IDLE,
      step: 'Ready',
      unit: '—',
      mould: 'OPEN',
      robot: 'HOME',
      gripper: 'OPEN',
      belt: 'STOPPED',
      bodyOnBelt: 0,
      completed: 0,
      rejects: 0,
      cycles: 0,
      speed: this.speed,
    };
    this.emit();
  }

  setSpeed(speed) {
    this.speed = speed;
    this.status.speed = speed;
  }

  update(delta) {
    if (this.running) this.sequencer.advance(delta * this.speed);
    const waiting = this.status.state === S.WAITING || this.status.state === S.HOLDING;
    this.parts.stackLight.set(!this.running ? 'off' : waiting ? 'wait' : 'run');
    this.emit();
  }

  emit() {
    this.onUpdate?.(this.status, this.running);
  }

  /** 0 closed … 1 open: the moving platen, half, cylinder and rod slide together. */
  setMould(open) {
    const { movingPlaten } = this.definition.machine;
    this.parts.moving.position.x = (movingPlaten.openX - movingPlaten.closedX) * open;
  }

  plan() {
    if (this.finished) {
      this.planHandOn();
      return;
    }
    const product = this.ports.input.take();
    if (!product) {
      this.queue(S.WAITING, this.ports.input.waiting, this.definition.timing.wait, { belt: 'STOPPED', unit: '—' });
      return;
    }
    this.planBody(product);
  }

  /** Hands the finished body on, or holds it at the output port while the belt beyond is full. */
  planHandOn() {
    if (!this.ports.output.ready()) {
      this.queue(S.HOLDING, 'Holding: the belt to Painting is full', this.definition.timing.wait, { belt: 'STOPPED' });
      return;
    }
    const product = this.finished;
    this.queue(S.OUTPUT, `Body ${serialText(product.serial)} handed on`, 0, {}, {
      onEnd: () => {
        this.finished = null;
        this.items.delete(product);
        this.ports.output.put(product);
        this.status.bodyOnBelt = 0;
        this.status.unit = '—';
      },
    });
  }

  planBody(product) {
    const d = this.definition;
    const { timing, machine, belt, body: bodyDef, grip, scara: scaraDef } = d;
    const { root, scara, conveyor, materials } = this.parts;
    const unit = serialText(product.serial);
    const clearY = bodyDef.pick[1] + bodyDef.travelHeight;
    let body = null;

    // Intake: the raw product (granulate) joins the station as a heap in the hopper.
    const mouldMove = (from, to) => (progress) => this.setMould(from + (to - from) * smoother(progress));
    this.queue(S.CLOSING, 'Mould closing', timing.close, { mould: 'CLOSING', robot: 'HOME', gripper: 'OPEN', bodyOnBelt: 0, belt: 'STOPPED', unit }, {
      onStart: () => {
        root.attach(product.root);
        product.root.position.set(machine.hopper.x, machine.hopper.granulate.y + 0.018, machine.axisZ);
        product.root.rotation.set(0, 0, 0);
        this.items.add(product);
      },
      onUpdate: mouldMove(1, 0),
    });
    this.queue(S.MOLDING, 'Injecting plastic', timing.inject, { mould: 'INJECTING' }, {
      onStart: () => setLamp(materials.nozzleGlow, true),
      onUpdate: (progress) => setLamp(materials.nozzleGlow, true, 0.6 + 1.2 * Math.sin(Math.PI * Math.min(1, progress * 1.5))),
      onEnd: () => setLamp(materials.nozzleGlow, false),
    });
    this.queue(S.MOLDING, 'Cooling in mould', timing.cool, { mould: 'COOLING' });
    this.queue(S.MOLDING, 'Mould opening · body ejected', timing.open, { mould: 'OPENING' }, {
      onUpdate: mouldMove(0, 1),
      onEnd: () => {
        // Pushed out by the ejector pins: the body lies on the tray, hood towards +X.
        body = createCarBody('body');
        body.position.set(...bodyDef.pick);
        root.add(body);
        this.loose.add(body);
      },
    });

    // Take-out: the SCARA sets the body on the belt; it becomes the product's CarBody.
    queuePickPlace(this, {
      robot: scara,
      state: S.TAKE_OUT,
      name: 'Gray car body',
      from: { point: new THREE.Vector3(...bodyDef.pick), yaw: 0, swing: 0 },
      to: { point: new THREE.Vector3(...bodyDef.place), yaw: 0, swing: 0 },
      clearY,
      gap: grip.gap,
      openGap: grip.open,
      timing: timing.pickPlace,
      status: { mould: 'OPEN' },
      carry: (point, yaw) => {
        body.position.copy(point);
        body.rotation.set(0, yaw, 0);
      },
      onPlace: () => {
        product.root.position.set(belt.putX, belt.height, 0);
        product.root.rotation.set(0, 0, 0);
        product.root.attach(body);
        this.loose.delete(body);
        body.position.set(...bodyDef.bodyAt);
        body.rotation.set(0, 0, 0);
        setStage(product, 'body');
      },
    });
    queueToolMove(this, scara, { y: clearY }, S.TAKE_OUT, 'SCARA returning home', timing.rise, { robot: 'HOME', gripper: 'OPEN' });
    queueToolMove(this, scara, scaraDef.home, S.TAKE_OUT, 'SCARA returning home', timing.home, { robot: 'HOME', gripper: 'OPEN' });

    // Output: release onto the belt, then ride to the output port.
    this.queue(S.OUTPUT, 'Releasing body to belt', timing.release, { bodyOnBelt: 1, belt: 'RELEASE' });
    const distance = d.ports.output.at[0] - belt.putX;
    const duration = trapezoidDuration(distance, belt.speed, belt.ramp);
    this.queue(S.OUTPUT, 'Body riding to output end', duration, { belt: 'RUNNING' }, {
      onUpdate: (progress, previous) => {
        const now = trapezoidTravel(progress * duration, distance, belt.speed, belt.ramp);
        const before = trapezoidTravel(previous * duration, distance, belt.speed, belt.ramp);
        product.root.position.x = belt.putX + now;
        conveyor.advance(now - before);
      },
      onEnd: () => {
        this.finished = product;
        this.status.completed += 1;
        this.status.belt = 'STOPPED';
      },
    });
    this.queue(S.OUTPUT, 'Cycle complete', 0, {}, { onEnd: () => { this.status.cycles += 1; } });
  }
}
