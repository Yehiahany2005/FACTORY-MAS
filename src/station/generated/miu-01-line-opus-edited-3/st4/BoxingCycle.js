// src/station/generated/miu-01-line-opus-edited-3/st4/BoxingCycle.js
import * as THREE from 'three';
import { StepSequencer } from '../../../kit/StepSequencer.js';
import { queueToolMove, smoother, trapezoidDuration, trapezoidTravel } from '../../../kit/Motion.js';
import { queuePickPlace } from '../../../kit/PickPlace.js';
import { standAlonePorts } from '../../../kit/Ports.js';
import { disposeTree } from '../../../kit/Geometry.js';
import { setLamp } from '../../../kit/Materials.js';
import { createBlackBase, createClearCover, createProduct, setStage } from '../product/index.js';
import { BOXING, BOXING_STATES as S } from './BoxingDefinition.js';

const vec = (array) => new THREE.Vector3(...array);

/**
 * The boxing process, written around its ports (kit Ports.js). `plan()` first hands on a boxed
 * car (or holds while the next belt is full), then takes the next car (or waits while none is
 * there) and queues its whole work at once: ride in, stop, base, car, cover, snap, check, home,
 * ride out. Alone, the input makes a new 'assembled' car and the output removes the boxed one.
 *
 * The arriving product is boxed in place: its `CarBody` is set loose on the belt, its root
 * (`MiuCar`, the box frame) moves to the work position, and the base, the car and the cover are
 * attached to it as they are placed; `setStage(product, 'boxed')` finishes it.
 */
export class BoxingCycle {
  constructor({ parts, onUpdate, definition = BOXING }) {
    this.parts = parts;
    this.definition = definition;
    this.onUpdate = onUpdate;
    this.speed = 1;
    this.running = false;
    this.items = new Set();
    this.loose = new Set();
    this.finished = null;
    this.ports = standAlonePorts({ make: (serial) => createProduct({ stage: 'assembled', serial }) });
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

  /** What the kit's motion recipes call to add a step. */
  queue(state, label, duration, status = {}, callbacks = {}) {
    this.sequencer.queue(state, label, duration, status, callbacks);
  }

  start() {
    this.running = true;
    this.emit();
  }

  reset() {
    const { robot, baseMagazine, coverMagazine, checkCamera } = this.parts;
    const { home, openGap } = this.definition.robot;
    this.running = false;
    this.sequencer.clear();
    // Loose parts still in the station (carried, or a car set loose from its product) go too.
    this.loose.forEach((object) => disposeTree(object));
    this.loose.clear();
    this.items.forEach((product) => product.dispose());
    this.items.clear();
    this.finished = null;
    this.ports.reset?.();
    robot.setTool(home);
    robot.setGrip(openGap);
    robot.gripper.setHolding(false);
    [baseMagazine, coverMagazine].forEach((magazine) => {
      magazine.stack.position.y = 0;
      magazine.copies.forEach((copy) => { copy.visible = true; });
    });
    setLamp(checkCamera.lamp, false);
    this.status = {
      state: S.IDLE,
      step: 'Ready',
      unit: '—',
      conveyor: 'STOPPED',
      robot: 'HOME',
      gripper: 'OPEN',
      fitted: 0,
      fitTotal: 3,
      snap: 'OPEN',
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

  plan() {
    if (this.finished) {
      this.planHandOn();
      return;
    }
    const product = this.ports.input.take();
    if (!product) {
      this.queue(S.WAITING, this.ports.input.waiting, this.definition.timing.wait, { conveyor: 'STOPPED', unit: '—' });
      return;
    }
    this.planBox(product);
  }

  /** Hands the boxed car on, or holds it at the output point while the next belt is full. */
  planHandOn() {
    if (!this.ports.output.ready()) {
      this.queue(S.HOLDING, 'Holding: the belt to ST5 is full', this.definition.timing.wait, { conveyor: 'STOPPED' });
      return;
    }
    const product = this.finished;
    this.queue(S.OUTPUT, `Boxed car ${product.serial} handed on`, 0, { conveyor: 'STOPPED', unit: '—' }, {
      onEnd: () => {
        this.finished = null;
        this.items.delete(product);
        this.ports.output.put(product);
        this.status.completed += 1;
      },
    });
  }

  /** Moves the product's root along the belt from `from` to `to` (station x), scrolling the belt. */
  ride(product, from, to, state, label, status) {
    const { speed, ramp } = this.definition.belt;
    const distance = to - from;
    const duration = trapezoidDuration(distance, speed, ramp);
    this.queue(state, label, duration, status, {
      onUpdate: (progress, previous) => {
        const now = trapezoidTravel(progress * duration, distance, speed, ramp);
        const before = trapezoidTravel(previous * duration, distance, speed, ramp);
        product.root.position.x = from + now;
        this.parts.conveyor.advance(now - before);
      },
    });
  }

  /** The magazine lifts its stack by one pitch so the next item is at pick height. */
  queueFeed(magazine, def, label) {
    let moving = false;
    this.queue(S.BOXING, label, this.definition.timing.feed, {}, {
      onStart: () => { moving = !magazine.top.visible; },
      onUpdate: (progress) => { if (moving) magazine.stack.position.y = def.pitch * smoother(progress); },
      onEnd: () => {
        // The lifted stack is full again (refilling isn't modelled): every copy in its slot.
        magazine.stack.position.y = 0;
        magazine.copies.forEach((copy) => { copy.visible = true; });
      },
    });
  }

  planBox(product) {
    const def = this.definition;
    const { root, robot, baseMagazine, coverMagazine, checkCamera } = this.parts;
    const { ports, pickX, timing, robot: robotDef } = def;
    const { base: baseDef, car: carDef, cover: coverDef } = def.parts;
    const unit = `MIU-${String(product.serial).padStart(3, '0')}`;
    const work = vec(def.work);
    const grip = { gap: 0, openGap: robotDef.openGap };
    let carBody = null;
    let base = null;
    let cover = null;

    // In: the car joins the station at the input point and rides to the pick-up spot.
    this.queue(S.INFEED, `Car ${product.serial} in`, 0, { unit }, {
      onEnd: () => {
        root.attach(product.root);
        product.root.position.set(...ports.input.at);
        product.root.rotation.set(0, 0, 0);
        this.items.add(product);
      },
    });
    this.ride(product, ports.input.at[0], pickX, S.INFEED, 'Car travelling to pick-up spot', { conveyor: 'RUNNING', fitted: 0, snap: 'OPEN', unit });
    this.queue(S.INFEED, 'Car stopped at pick-up spot', timing.stop, { conveyor: 'STOPPED' });

    // The car is set loose on the belt; the box frame (the product's root) moves to the work position.
    this.queue(S.BOXING, 'Base lifted to pick position', 0, {}, {
      onEnd: () => {
        carBody = product.root.getObjectByName('CarBody');
        root.attach(carBody);
        this.loose.add(carBody);
        product.root.position.copy(work);
      },
    });
    this.queueFeed(baseMagazine, def.magazines.base, 'Base lifted to pick position');

    const placeOf = (partDef) => work.clone().add(vec(partDef.end)).add(vec(partDef.grasp));
    const carryAs = (get, partDef) => (point, yaw) => {
      const part = get();
      part.position.copy(point).sub(vec(partDef.grasp));
      part.rotation.set(0, yaw, 0);
    };
    const fitted = () => { this.status.fitted += 1; };

    // 1. The black base, from the top of the base stack onto the belt.
    queuePickPlace(this, {
      robot,
      state: S.BOXING,
      name: baseDef.name,
      from: { point: vec(baseDef.start).add(vec(baseDef.grasp)), yaw: 0, swing: 0 },
      to: { point: placeOf(baseDef), yaw: 0, swing: 0 },
      clearY: work.y + baseDef.travelHeight,
      ...grip,
      gap: baseDef.gripWidth,
      timing: timing.pickPlace,
      carry: carryAs(() => base, baseDef),
      onPick: () => {
        base = createBlackBase();
        base.position.set(...baseDef.start);
        root.add(base);
        this.loose.add(base);
        baseMagazine.top.visible = false;
      },
      onPlace: () => {
        product.root.attach(base);
        this.loose.delete(base);
        fitted();
      },
    });

    // 2. The car, from the pick-up spot onto the base.
    queuePickPlace(this, {
      robot,
      state: S.BOXING,
      name: carDef.name,
      from: { point: vec(carDef.start).add(vec(carDef.grasp)), yaw: 0, swing: 0 },
      to: { point: placeOf(carDef), yaw: 0, swing: 0 },
      clearY: work.y + carDef.travelHeight,
      ...grip,
      gap: carDef.gripWidth,
      timing: timing.pickPlace,
      carry: carryAs(() => carBody, carDef),
      onPlace: () => {
        product.root.attach(carBody);
        this.loose.delete(carBody);
        fitted();
      },
    });

    // 3. The clear cover, from the cover stack down over the car (lowered, then slid 12 mm home).
    this.queueFeed(coverMagazine, def.magazines.cover, 'Cover lifted to pick position');
    const coverPlace = placeOf(coverDef);
    queuePickPlace(this, {
      robot,
      state: S.BOXING,
      name: coverDef.name,
      from: { point: vec(coverDef.start).add(vec(coverDef.grasp)), yaw: 0, swing: 0 },
      to: { point: coverPlace, yaw: 0, swing: 0 },
      clearY: work.y + coverDef.travelHeight,
      ...grip,
      gap: coverDef.gripWidth,
      insert: vec(coverDef.insert),
      timing: timing.pickPlace,
      carry: carryAs(() => cover, coverDef),
      onPick: () => {
        cover = createClearCover();
        cover.position.set(...coverDef.start);
        root.add(cover);
        this.loose.add(cover);
        coverMagazine.top.visible = false;
      },
      onPlace: () => {
        product.root.attach(cover);
        this.loose.delete(cover);
        fitted();
      },
    });

    // Snap: the gripper closes on the cover's walls and presses it onto the base's rim.
    const snap = 'Cover pressed shut · snap';
    const { snap: snapTime } = timing;
    const press = 0.003;
    this.queue(S.CLOSING, snap, snapTime.close, { robot: 'PLACE', gripper: 'CLOSING' }, {
      onUpdate: (progress) => robot.setGrip(THREE.MathUtils.lerp(robotDef.openGap, coverDef.gripWidth, smoother(progress))),
      onEnd: () => robot.gripper.setHolding(true),
    });
    this.queue(S.CLOSING, snap, snapTime.press, { gripper: 'HOLDING' }, {
      onUpdate: (progress) => robot.setTool({ y: coverPlace.y - press * smoother(progress) }),
    });
    this.queue(S.CLOSING, snap, snapTime.hold, { snap: 'SNAPPED' });
    this.queue(S.CLOSING, snap, snapTime.up, {}, {
      onUpdate: (progress) => robot.setTool({ y: coverPlace.y - press * (1 - smoother(progress)) }),
    });
    this.queue(S.CLOSING, snap, snapTime.open, { gripper: 'OPENING' }, {
      onStart: () => robot.gripper.setHolding(false),
      onUpdate: (progress) => robot.setGrip(THREE.MathUtils.lerp(coverDef.gripWidth, robotDef.openGap, smoother(progress))),
      onEnd: () => setStage(product, 'boxed'),
    });

    // Box check: the camera's light ring is on while it looks at the closed box.
    this.queue(S.CLOSING, 'Box check · car and writing visible', timing.check, { gripper: 'OPEN' }, {
      onStart: () => setLamp(checkCamera.lamp, true),
      onEnd: () => setLamp(checkCamera.lamp, false),
    });

    // Home: straight up out of the box first, then across.
    const homeLabel = 'Robot returning home';
    queueToolMove(this, robot, { y: work.y + coverDef.travelHeight }, S.BOXING, homeLabel, timing.home / 2, { robot: 'HOME', gripper: 'OPEN' });
    queueToolMove(this, robot, robotDef.home, S.BOXING, homeLabel, timing.home / 2, { robot: 'HOME', gripper: 'OPEN' });

    // Out: the belt starts and carries the boxed car to the output point.
    this.queue(S.OUTPUT, 'Releasing boxed car', timing.release, { conveyor: 'STARTING' });
    this.ride(product, work.x, ports.output.at[0], S.OUTPUT, 'Boxed car travelling to output', { conveyor: 'RUNNING' });
    this.queue(S.OUTPUT, `Boxed car ${product.serial} at the output`, 0, { conveyor: 'STOPPED' }, {
      onEnd: () => {
        this.finished = product;
        this.status.cycles += 1;
      },
    });
  }
}
