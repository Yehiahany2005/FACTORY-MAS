// src/station/generated/miu-01-line-opus-edited-2/st6/PalletizingCycle.js
import * as THREE from 'three';
import { StepSequencer } from '../../../kit/StepSequencer.js';
import { queueToolMove, smoother, trapezoidDuration, trapezoidTravel } from '../../../kit/Motion.js';
import { queuePickPlace } from '../../../kit/PickPlace.js';
import { standAlonePorts } from '../../../kit/Ports.js';
import { cartonSlot, createEmptyUnit, createPallet, createProduct, PALLET, setFilm, setStage, toPalletCarton } from '../product/index.js';
import { PALLETIZING, PALLETIZING_STATES as S } from './PalletizingDefinition.js';

const pad = (n) => String(n).padStart(2, '0');

/**
 * The palletizer's process, written around its ports (kit Ports.js). `plan()` first hands on a
 * wrapped pallet standing on the out-stand (or holds), then takes cartons one at a time until 16
 * are queued (each intake is one 1/16 share of the spec's waiting step; WAITING when none is
 * offered), then queues the whole pallet: pallet in, 16 pick-and-places, arm home, to the wrapper,
 * wrapping, turn and release, out to the out-stand.
 *
 * Each carton taken becomes the pallet carton `Carton<NN>` at once (toPalletCarton) and the spent
 * cartoned product is disposed: 16 cartoned products make one palletized product. Alone, the
 * output keeps the last two pallets standing on the out-stand (spec: the oldest is removed when a
 * third arrives); in a line the line replaces the output port.
 */
export class PalletizingCycle {
  constructor({ parts, onUpdate, definition = PALLETIZING }) {
    this.parts = parts;
    this.definition = definition;
    this.onUpdate = onUpdate;
    this.speed = 1;
    this.running = false;
    this.items = new Set(); // loose pallet cartons and products in the station
    this.queued = []; // pallet cartons waiting on the belt, in order
    this.finished = null;
    this.stand = []; // alone: pallets kept on the out-stand (oldest first)
    this.stepExtras = new Map();
    this.ports = standAlonePorts({ make: (serial) => createProduct({ stage: 'cartoned', serial }), waiting: 'Waiting for ST5 · Carton packing' });
    this.ports.output = {
      ready: () => true,
      put: (product) => { this.stand.push(product); },
    };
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

  /** What the kit's recipes call. A label in `stepExtras` gets an extra onStart/onUpdate. */
  queue(state, label, duration, status = {}, callbacks = {}) {
    const extra = this.stepExtras.get(label);
    if (extra) {
      this.stepExtras.delete(label);
      const { onStart, onUpdate } = callbacks;
      callbacks = {
        ...callbacks,
        onStart: () => { onStart?.(); extra.onStart?.(); },
        onUpdate: (p, prev, step) => { onUpdate?.(p, prev, step); extra.onUpdate?.(p, prev); },
      };
    }
    this.sequencer.queue(state, label, duration, status, callbacks);
  }

  start() {
    this.running = true;
    this.emit();
  }

  reset() {
    const { arm, magazine, wrapper } = this.parts;
    const d = this.definition;
    this.running = false;
    this.sequencer.clear();
    this.stepExtras.clear();
    this.items.forEach((item) => item.dispose());
    this.items.clear();
    this.stand.forEach((product) => product.dispose());
    this.stand = [];
    this.queued = [];
    this.finished = null;
    this.palletSerial = 0;
    this.ports.reset?.();
    if ('standing' in this.ports.input) this.ports.input.standing = 0;
    arm.setTool(d.arm.home);
    arm.setGrip(d.grip.open);
    arm.gripper.setHolding(false);
    magazine.setPusher(0);
    magazine.setStack(0);
    wrapper.turntable.rotation.y = 0;
    wrapper.setCarriage(d.wrapper.carriage.low, 0);
    wrapper.lamp(false);
    this.status = {
      state: S.IDLE,
      step: 'Ready',
      unit: '—',
      robot: 'HOME',
      gripper: 'OPEN',
      cartons: 0,
      cartonTotal: d.cartonsPerPallet,
      queued: 0,
      wrap: 'IDLE',
      completed: 0,
      rejects: 0,
      merged: 0,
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

  /** A loose object made here, wrapped so reset() can free it like a product. */
  track(object) {
    const item = { root: object, dispose: () => { object.removeFromParent(); object.traverse((o) => o.geometry?.dispose?.()); } };
    this.items.add(item);
    return item;
  }

  plan() {
    if (this.finished) {
      this.planHandOn();
      return;
    }
    if (this.queued.length < this.definition.cartonsPerPallet) {
      const product = this.ports.input.take();
      if (!product) {
        const { length } = this.queued;
        const label = length ? `Collecting cartons ${length}/${this.definition.cartonsPerPallet}` : this.ports.input.waiting;
        this.queue(S.WAITING, label, this.definition.timing.wait, { robot: 'HOME' });
        return;
      }
      this.planIntake(product);
      return;
    }
    this.planPallet();
  }

  planHandOn() {
    if (!this.ports.output.ready()) {
      this.queue(S.HOLDING, 'Holding: the out-stand holds 2 pallets', this.definition.timing.wait, {});
      return;
    }
    const product = this.finished;
    this.queue(S.OUTPUT, `Pallet P-${String(product.serial).padStart(3, '0')} handed on`, 0, {}, {
      onEnd: () => {
        this.finished = null;
        this.items.delete(product);
        this.ports.output.put(product);
        this.status.completed += 1;
        // 16 cartons went in, one pallet came out: 15 units were packed into it.
        this.status.merged += this.definition.cartonsPerPallet - 1;
        this.status.unit = '—';
      },
    });
  }

  /** Queue x of the carton at queue place `k` (0 at the end stop). */
  queueX(k) {
    const q = this.definition.queue;
    return q.pickX - q.pitch * k;
  }

  /**
   * How many cartons can stand in the queue and be seen: in a line all of them, back along the belt
   * that brings them (`ports.input.places`, kit Line.js); alone, what fits on this station's belt.
   */
  get visiblePlaces() {
    return Math.max(this.definition.queue.visible, this.ports.input.places ?? 0);
  }

  /** The cartons standing in the queue; the line keeps the ones behind them clear of it. */
  setQueued(count) {
    this.status.queued = count;
    if ('standing' in this.ports.input) this.ports.input.standing = count;
  }

  /**
   * One carton comes in and joins the queue (1/16 of the waiting step). In a line it has ridden to
   * its place in the queue on the belt and stays there; alone it appears at the belt's start.
   */
  planIntake(product) {
    const d = this.definition;
    const q = d.queue;
    const n = this.queued.length + 1;
    const k = n - 1;
    const duration = d.timing.waitCartons / d.cartonsPerPallet;
    const target = this.queueX(k);
    const seen = k < this.visiblePlaces;
    const inLine = Boolean(product.root.parent);
    let from = target;
    let distance = 0;
    let rideTime = 0;
    let carton = null;
    const status = n === 1 ? { cartons: 0, wrap: 'IDLE', robot: 'HOME', gripper: 'OPEN' } : {};
    this.queue(S.INFEED, `Waiting for 16 cartons (${n}/16 in)`, duration, status, {
      onStart: () => {
        carton = toPalletCarton(product, n);
        product.dispose();
        this.parts.root.attach(carton);
        if (inLine) from = Math.min(target, carton.position.x);
        else {
          from = seen ? Math.min(target, q.entryX) : this.queueX(q.visible - 1) - 0.18;
          carton.rotation.set(0, d.queue.yaw, 0);
        }
        carton.position.set(from, q.cartonY, 0);
        carton.visible = seen;
        distance = seen ? target - from : 0;
        rideTime = distance > 1e-6 ? trapezoidDuration(distance, d.belt.speed, d.belt.ramp) : 0;
        this.track(carton);
        this.queued.push(carton);
        this.setQueued(this.queued.length);
      },
      onUpdate: (progress, previous) => {
        if (rideTime <= 0) return;
        // A line in a hurry (a simulated run) may give the step less time than the ride needs.
        const pace = Math.max(1, rideTime / duration);
        const t = Math.min(progress * duration * pace, rideTime);
        const t0 = Math.min(previous * duration * pace, rideTime);
        const now = trapezoidTravel(t, distance, d.belt.speed, d.belt.ramp);
        carton.position.x = from + now;
        this.parts.belt.advance(now - trapezoidTravel(t0, distance, d.belt.speed, d.belt.ramp));
      },
    });
  }

  planPallet() {
    const d = this.definition;
    const p = d.pallet;
    const { root, magazine, rollers, arm, wrapper, belt } = this.parts;
    const serial = (this.palletSerial += 1);
    const tag = `P-${String(serial).padStart(3, '0')}`;
    const cartons = this.queued;
    this.queued = [];
    let unit = null;

    // Pallet in: the pusher slides the lowest pallet of the stack onto the rollers.
    const pushShare = 0.65;
    this.queue(S.INFEED, 'Empty pallet placed on conveyor', d.timing.palletIn, { unit: tag, cartons: 0, wrap: 'IDLE' }, {
      onStart: () => {
        unit = createEmptyUnit({ serial, stage: 'cartoned' });
        const pallet = createPallet();
        unit.root.add(pallet);
        pallet.position.set(...PALLET.at);
        unit.root.position.set(p.stackX, p.deckTop, p.magazineZ);
        root.add(unit.root);
        this.items.add(unit);
        magazine.setStack(1);
      },
      onUpdate: (progress) => {
        const stroke = d.magazine.pusher.stroke;
        if (progress <= pushShare) {
          const s = smoother(progress / pushShare);
          magazine.setPusher(stroke * s);
          unit.root.position.z = p.magazineZ - stroke * s;
          magazine.setStack(1);
        } else {
          const s = smoother((progress - pushShare) / (1 - pushShare));
          magazine.setPusher(stroke * (1 - s));
          unit.root.position.z = 0;
          magazine.setStack(1 - s);
        }
      },
    });

    // The 16 cartons, row by row.
    const { gap, open } = d.grip;
    const placeY = p.deckTop + d.cartonSize[1] / 2;
    cartons.forEach((carton, index) => {
      const n = index + 1;
      const name = `Carton ${pad(n)}`;
      const slot = cartonSlot(n);
      // While this carton is carried away, the belt brings the queue up one place.
      this.stepExtras.set(`Transferring ${name}`, this.queueShift(cartons, index));
      queuePickPlace(this, {
        robot: arm,
        state: S.PALLETIZING,
        name,
        // It stands on the belt as ST5 sent it; the fingers go into the gaps of the
        // queue, and the arm turns it a quarter on the way to its slot.
        from: { point: new THREE.Vector3(d.queue.pickX, d.queue.cartonY, 0), yaw: d.queue.yaw, swing: 0 },
        to: { point: new THREE.Vector3(p.stackX + slot.x, placeY, slot.z), yaw: 0, swing: 0 },
        clearY: d.clearY,
        gap,
        openGap: open,
        timing: d.timing.pickPlace,
        carry: (point, yaw) => {
          carton.position.copy(point);
          carton.rotation.set(0, yaw, 0);
        },
        onPlace: () => {
          unit.root.attach(carton);
          carton.position.copy(slot);
          carton.rotation.set(0, 0, 0);
          this.items.forEach((item) => { if (item.root === carton) this.items.delete(item); });
          this.status.cartons += 1;
        },
      });
    });
    // Arm home: straight up first, then home (the spec's one 1.6 s step, split).
    queueToolMove(this, arm, { y: d.clearY }, S.PALLETIZING, 'Arm returning home', d.timing.armRise, { robot: 'CLEAR', gripper: 'OPEN' });
    queueToolMove(this, arm, d.arm.home, S.PALLETIZING, 'Arm returning home', d.timing.armHome, { robot: 'HOME', gripper: 'OPEN' });

    // Rollers carry the pallet onto the wrapper's turntable.
    const { speed, ramp } = d.timing.conveyor;
    const ride = (from, to, state, label, status, extra) => {
      const distance = to - from;
      const duration = trapezoidDuration(distance, speed, ramp);
      this.queue(state, label, duration, status, {
        onUpdate: (progress, previous) => {
          const now = trapezoidTravel(progress * duration, distance, speed, ramp);
          const before = trapezoidTravel(previous * duration, distance, speed, ramp);
          unit.root.position.x = from + now;
          extra?.(unit.root.position.x, now - before);
        },
      });
    };
    ride(p.stackX, p.wrapperX, S.WRAPPING, 'Pallet moves to the wrapper', {}, (x, step) => {
      if (x < d.rollers.to + 0.6) rollers.spin(step);
    });

    // Wrapping: the turntable turns 12 times; the carriage stays low, spirals up, stays high.
    const w = d.wrapper;
    const total = d.timing.wrap.reduce((sum, [, t]) => sum + t, 0);
    const angle = w.turns * Math.PI * 2;
    const turnRamp = 3;
    const turnSpeed = angle / (total - turnRamp);
    let elapsed = 0;
    const film = [[0, 0.15], [0.15, 0.9], [0.9, 1]];
    const lift = [[0, 0], [0, 1], [1, 1]];
    d.timing.wrap.forEach(([what, duration], i) => {
      const offset = elapsed;
      elapsed += duration;
      this.queue(S.WRAPPING, `Stretch wrapping the load · ${what}`, duration, { wrap: 'WRAPPING' }, {
        onStart: () => { if (i === 0) wrapper.lamp(true); },
        onUpdate: (progress) => {
          const t = offset + progress * duration;
          const a = trapezoidTravel(t, angle, turnSpeed, turnRamp);
          wrapper.turntable.rotation.y = a % (Math.PI * 2);
          unit.root.rotation.y = wrapper.turntable.rotation.y;
          const [f0, f1] = film[i];
          setFilm(unit, f0 + (f1 - f0) * (i === 1 ? progress : smoother(progress)));
          const [l0, l1] = lift[i];
          const up = l0 + (l1 - l0) * smoother(progress);
          wrapper.setCarriage(w.carriage.low + (w.carriage.high - w.carriage.low) * up, a * 3);
        },
        onEnd: () => {
          if (i === d.timing.wrap.length - 1) {
            wrapper.turntable.rotation.y = 0;
            unit.root.rotation.y = 0;
            setFilm(unit, 1);
            setStage(unit, 'palletized');
            wrapper.lamp(false);
          }
        },
      });
    });

    // Turn 90° and release; alone, the pallets on the stand make room (oldest leaves at the third).
    let moving = null;
    this.queue(S.OUTPUT, 'Turntable turns pallet and releases it', d.timing.turnRelease, { wrap: 'DONE' }, {
      onStart: () => {
        if (this.stand.length >= 2) this.stand.shift().dispose();
        moving = this.stand.length ? this.stand[this.stand.length - 1] : null;
      },
      onUpdate: (progress) => {
        const s = smoother(progress);
        wrapper.turntable.rotation.y = (Math.PI / 2) * s;
        unit.root.rotation.y = wrapper.turntable.rotation.y;
        wrapper.setCarriage(w.carriage.high + (w.carriage.low - w.carriage.high) * s, 0);
        if (moving) moving.root.position.z = d.outStand.places[0] + (d.outStand.places[1] - d.outStand.places[0]) * s;
      },
      onEnd: () => { wrapper.turntable.rotation.y = 0; },
    });
    ride(p.wrapperX, p.outX, S.OUTPUT, 'Wrapped pallet to the out-stand', {});
    this.queue(S.OUTPUT, `Pallet ${tag} on the out-stand`, 0, {}, { onEnd: () => { this.finished = unit; } });
    void belt;
  }

  /** Step extras: the queued cartons behind `index` move up one place on the belt. */
  queueShift(cartons, index) {
    const d = this.definition;
    const q = d.queue;
    let moves = [];
    return {
      onStart: () => {
        moves = [];
        // The one picked has left the belt: whatever waits behind in the line moves up as well.
        this.setQueued(cartons.length - index - 1);
        const visible = this.visiblePlaces;
        cartons.slice(index + 1).forEach((carton, j) => {
          const place = j + 1; // queue place before the move
          if (place < visible) moves.push({ carton, from: this.queueX(place), to: this.queueX(place - 1) });
          else if (place === visible) {
            carton.visible = true;
            moves.push({ carton, from: this.queueX(place - 1) - 0.18, to: this.queueX(place - 1) });
          }
        });
      },
      onUpdate: (progress, previous) => {
        moves.forEach(({ carton, from, to }) => { carton.position.x = from + (to - from) * smoother(progress); });
        if (moves.length) this.parts.belt.advance(q.pitch * (smoother(progress) - smoother(previous)));
      },
    };
  }
}
