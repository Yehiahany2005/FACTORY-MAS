import { StepSequencer } from '../../../kit/StepSequencer.js';
import { smoother, trapezoidTravel } from '../../../kit/Motion.js';
import { standAlonePorts } from '../../../kit/Ports.js';
import { createProduct } from '../product/index.js';
import { ST3, ST3_STATES } from './St3Definition.js';

const serialText = (serial) => `CR-${String(serial).padStart(4, '0')}`;

/**
 * The hut's process, written around its ports: hand on the finished rim (or hold), take the next
 * one (or wait), then: rim squared up, pusher slides, pusher returns (the stack settles), belt
 * carries the rim to the output port. Alone, the ports make a cast rim and remove the finished one.
 */
export class St3Cycle {
  constructor({ parts, onUpdate }) {
    this.parts = parts;
    this.onUpdate = onUpdate;
    this.speed = 1;
    this.running = false;
    this.items = new Set();
    this.finished = null;
    this.ports = standAlonePorts({ make: (serial) => createProduct({ stage: ST3.takes, serial }) });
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
    this.ports.reset?.();
    this.layoutStack(false);
    this.parts.pusher.position.x = ST3.magazine.pusherBack;
    this.status = {
      state: ST3_STATES.IDLE,
      step: 'Ready',
      unit: '—',
      conveyor: 'STOPPED',
      pusher: 'BACK',
      pushed: 0,
      completed: 0,
      cycles: 0,
      speed: this.speed,
    };
    this.emit();
  }

  /** Stack rims at slots 1..5 above the shelf (`settled` false) or settled one slot down. */
  layoutStack(settled) {
    this.settled = settled;
    this.order = [...this.parts.stackRims];
    this.order.forEach((rim, i) => {
      rim.visible = true;
      rim.scale.setScalar(1);
      rim.position.y = ST3.beltHeight + ST3.magazine.slot * (i + (settled ? 0 : 1));
    });
  }

  setSpeed(speed) {
    this.speed = speed;
    this.status.speed = speed;
  }

  update(delta) {
    if (this.running) this.sequencer.advance(delta * this.speed);
    const waiting = this.status.state === ST3_STATES.WAITING || this.status.state === ST3_STATES.HOLDING;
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
      this.queue(ST3_STATES.WAITING, this.ports.input.waiting, ST3.timing.wait, { conveyor: 'STOPPED' });
      return;
    }
    this.planRim(product);
  }

  planHandOn() {
    if (!this.ports.output.ready()) {
      this.queue(ST3_STATES.HOLDING, 'Holding: the next belt is full', ST3.timing.wait, { conveyor: 'STOPPED' });
      return;
    }
    const product = this.finished;
    this.queue(ST3_STATES.CONVEYING, `Rim ${serialText(product.serial)} handed on`, 0, {}, {
      onEnd: () => {
        this.finished = null;
        this.items.delete(product);
        this.ports.output.put(product);
        this.status.completed += 1;
        this.status.unit = '—';
      },
    });
  }

  planRim(product) {
    const { root, pusher, conveyor } = this.parts;
    const { ports, belt, timing, magazine, beltHeight } = ST3;
    const unit = serialText(product.serial);
    const [inX] = ports.input.at;
    const pushLength = magazine.pusherForward - magazine.pusherBack;

    // The rim joins the station where it stands (the shelf); the stack's bottom rim, if any, is
    // the same rim, so it goes to the top of the stack as the "new rim".
    this.queue(ST3_STATES.LOADING, `Rim ${unit} taken`, 0, { unit, pushed: 0, pusher: 'BACK', conveyor: 'STOPPED' }, {
      onEnd: () => {
        root.attach(product.root);
        product.root.position.set(...ports.input.at);
        product.root.rotation.set(0, 0, 0);
        this.items.add(product);
        if (this.settled) {
          const bottom = this.order.shift();
          bottom.scale.setScalar(1);
          bottom.position.y = beltHeight + magazine.slot * magazine.stackCount;
          this.order.push(bottom);
          this.settled = false;
        }
      },
    });
    // 1. Rim squared up, ready to release.
    this.queue(ST3_STATES.LOADING, 'Rim squared up · ready to release', timing.ready, { pushed: 0, pusher: 'BACK', conveyor: 'STOPPED' });
    // 2. The pusher slides the rim out under the gate onto the belt, at an even speed.
    this.queue(ST3_STATES.RELEASING, 'Pusher sliding rim onto belt', timing.push, { pusher: 'PUSHING', conveyor: 'STOPPED' }, {
      onUpdate: (progress) => {
        pusher.position.x = magazine.pusherBack + pushLength * progress;
        product.root.position.x = inX + pushLength * progress;
      },
      onEnd: () => { this.status.pushed = 1; },
    });
    // 3. The pusher goes back; as it clears, the stack settles one rim down.
    let settleFrom = [];
    this.queue(ST3_STATES.RELEASING, 'Pusher returning · stack settles', timing.back, { pusher: 'RETURNING', conveyor: 'STOPPED', pushed: 1 }, {
      onStart: () => { settleFrom = this.order.map((rim) => rim.position.y); },
      onUpdate: (progress) => {
        pusher.position.x = magazine.pusherForward - pushLength * smoother(Math.min(1, progress / 0.6));
        const settle = smoother(Math.max(0, (progress - 0.45) / 0.55));
        this.order.forEach((rim, i) => { rim.position.y = settleFrom[i] - magazine.slot * settle; });
      },
      onEnd: () => {
        this.settled = true;
        // The rim now on the shelf is a little smaller than the next product, so the two never overlap exactly.
        this.order[0].scale.setScalar(0.97);
      },
    });
    // 4. The belt carries the rim out of the hut to the output port.
    const from = inX + pushLength;
    const distance = ports.output.at[0] - from;
    this.queue(ST3_STATES.CONVEYING, 'Belt carrying rim out of the hut', timing.carry, { conveyor: 'RUNNING', pusher: 'BACK' }, {
      onUpdate: (progress, previous) => {
        const now = trapezoidTravel(progress * timing.carry, distance, belt.speed, belt.ramp);
        const before = trapezoidTravel(previous * timing.carry, distance, belt.speed, belt.ramp);
        product.root.position.x = from + now;
        conveyor.advance(now - before);
      },
    });
    this.queue(ST3_STATES.CONVEYING, `Rim ${unit} at the output`, 0, { conveyor: 'STOPPED' }, {
      onEnd: () => {
        product.root.position.x = ports.output.at[0];
        this.finished = product;
        this.status.cycles += 1;
      },
    });
  }
}
