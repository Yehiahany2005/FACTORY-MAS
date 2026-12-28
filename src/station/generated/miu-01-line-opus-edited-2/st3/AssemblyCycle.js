// src/station/generated/miu-01-line-opus-edited-2/st3/AssemblyCycle.js
import * as THREE from 'three';
import { disposeTree } from '../../../kit/Geometry.js';
import { StepSequencer } from '../../../kit/StepSequencer.js';
import { queueToolMove, smoother, trapezoidDuration, trapezoidTravel } from '../../../kit/Motion.js';
import { queuePickPlace } from '../../../kit/PickPlace.js';
import { standAlonePorts } from '../../../kit/Ports.js';
import { CAR_PARTS, createCarPart, createProduct, setStage } from '../product/index.js';
import { ASSEMBLY, ASSEMBLY_STATES as S } from './AssemblyDefinition.js';

const TAKES = 'painted';
const GIVES = 'assembled';

/**
 * The station's process, written around its ports (kit Ports.js). `plan()` first hands on a
 * finished car (or holds while the belt downstream is full), then takes the next painted car (or
 * waits while none is offered), and queues the car's whole work at once: intake to the fixture,
 * vision check, ten pick-place-press cycles, home, final check, release and output. Alone, the
 * ports make a new painted car at the input and remove the finished one at the output.
 */
export class AssemblyCycle {
  constructor({ parts, onUpdate, definition = ASSEMBLY }) {
    this.parts = parts;
    this.definition = definition;
    this.onUpdate = onUpdate;
    this.speed = 1;
    this.running = false;
    this.items = new Set();
    this.loose = new Set();
    this.finished = null;
    this.ports = standAlonePorts({ make: (serial) => createProduct({ stage: TAKES, serial }), waiting: 'Waiting for a painted car' });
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
    const { scara, fixture, camera, copies } = this.parts;
    this.running = false;
    this.sequencer.clear();
    // Cars still in the station go; a car already handed on belongs to the line.
    this.items.forEach((product) => product.dispose());
    this.items.clear();
    this.loose.forEach((part) => disposeTree(part));
    this.loose.clear();
    this.finished = null;
    this.ports.reset?.();
    scara.setTool(this.definition.scara.home);
    scara.setGrip(this.definition.openGap);
    scara.gripper.setHolding(false);
    fixture.setPin(0);
    camera.setLight(false);
    Object.values(copies).forEach((copy) => { copy.visible = true; });
    this.status = {
      state: S.IDLE,
      step: 'Ready',
      unit: '—',
      conveyor: 'STOPPED',
      robot: 'HOME',
      gripper: 'OPEN',
      placed: 0,
      total: this.definition.parts.length,
      wheels: 0,
      lights: 0,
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
    if (this.status.state !== 'DOWN') this.parts.stackLight.set(!this.running ? 'off' : waiting ? 'wait' : 'run');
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
      this.queue(S.WAITING, this.ports.input.waiting, this.definition.timing.wait, { conveyor: 'STOPPED' });
      return;
    }
    this.planCar(product);
  }

  /** Hands the finished car on, or holds it at the output point while the next belt is full. */
  planHandOn() {
    if (!this.ports.output.ready()) {
      this.queue(S.HOLDING, 'Holding: the belt to ST4 is full', this.definition.timing.wait, { conveyor: 'STOPPED' });
      return;
    }
    const product = this.finished;
    this.queue(S.OUTPUT, `Car ${product.serial} handed on`, 0, {}, {
      onEnd: () => {
        this.finished = null;
        this.items.delete(product);
        this.ports.output.put(product);
        this.status.completed += 1;
        this.status.unit = '—';
      },
    });
  }

  /** The belt carries the car from x `from` to x `to` (trapezoid move). */
  ride(product, from, to, state, label) {
    const { speed, ramp } = this.definition.belt;
    const distance = to - from;
    const duration = trapezoidDuration(Math.abs(distance), speed, ramp);
    this.queue(state, label, duration, { conveyor: 'RUNNING' }, {
      onUpdate: (progress, previous) => {
        const now = trapezoidTravel(progress * duration, distance, speed, ramp);
        const before = trapezoidTravel(previous * duration, distance, speed, ramp);
        product.root.position.x = from + now;
        this.parts.conveyor.advance(now - before);
      },
    });
  }

  planCar(product) {
    const { ports, timing, workX } = this.definition;
    const { root, fixture, camera, scara } = this.parts;
    // The simulation may decide the reject; alone, every car takes the good path (no own rule).
    const reject = product.data?.reject === true;
    const unit = `MIU-${String(product.serial).padStart(3, '0')}`;
    const movePin = (from, to) => (progress) => fixture.setPin(from + (to - from) * smoother(progress));

    // Intake: the car joins at the input point, the pin rises, the belt carries it to the pin.
    this.queue(S.INFEED, 'Stop pin raised', timing.stop, { conveyor: 'RUNNING', placed: 0, wheels: 0, lights: 0, unit }, {
      onStart: () => {
        root.attach(product.root);
        product.root.position.set(...ports.input.at);
        product.root.rotation.set(0, 0, 0);
        this.items.add(product);
      },
      onUpdate: movePin(0, 1),
    });
    this.ride(product, ports.input.at[0], workX, S.INFEED, 'Car transport to fixture');
    this.queue(S.INFEED, 'Car located at stop pin', timing.locate, { conveyor: 'STOPPED' });

    // Work.
    this.queue(S.CHECKING, 'Vision check · painted body present', timing.vision, { placed: 0, wheels: 0, lights: 0 }, {
      onStart: () => camera.setLight(true),
      onEnd: () => camera.setLight(false),
    });
    this.definition.parts.forEach((part) => this.planPart(product, part));
    queueToolMove(this, scara, this.definition.scara.home, S.ASSEMBLING, 'Robot returning home', timing.home, { robot: 'HOME', gripper: 'OPEN' });
    this.queue(S.CHECKING, 'Final check · all 10 parts present', timing.finalCheck, { placed: this.definition.parts.length }, {
      onStart: () => {
        camera.setLight(true);
        // Every part is in: the car is now at the stage it leaves at.
        setStage(product, GIVES);
      },
      onEnd: () => {
        camera.setLight(false);
        // The trays are topped up for the next car.
        Object.values(this.parts.copies).forEach((copy) => { copy.visible = true; });
        this.status.cycles += 1;
      },
    });

    // Output.
    this.queue(S.OUTPUT, 'Stop pin lowered · car released', timing.release, { conveyor: 'RUNNING' }, { onUpdate: movePin(1, 0) });
    this.ride(product, workX, ports.output.at[0], S.OUTPUT, 'Car transport to output port');
    this.queue(S.OUTPUT, `Car ${product.serial} at the output`, 0, { conveyor: 'STOPPED' }, {
      onEnd: () => {
        if (reject) {
          // Kept back: never put out, counted and removed.
          this.items.delete(product);
          product.dispose();
          this.status.rejects += 1;
          this.status.unit = '—';
        } else {
          this.finished = product;
        }
      },
    });
  }

  /** One part: picked from its tray, set down just short of its seat, then pressed home. */
  planPart(product, part) {
    const { travelHeight, openGap, pressDepth, timing, ports } = this.definition;
    const { root, scara, copies } = this.parts;
    const seat = new THREE.Vector3(...CAR_PARTS[part.id].at);
    const dir = new THREE.Vector3(...part.press.dir);
    const short = seat.clone().addScaledVector(dir, -pressDepth);
    const carOrigin = new THREE.Vector3(this.definition.workX, ports.input.at[1], 0);
    const clearY = carOrigin.y + travelHeight;
    let object = null;

    this.queue(S.ASSEMBLING, `Install ${part.name.toLowerCase()}`, 0, {}, {
      onStart: () => {
        object = createCarPart(part.id);
        object.position.set(...part.start);
        root.add(object);
        this.loose.add(object);
      },
    });
    queuePickPlace(this, {
      robot: scara,
      state: S.ASSEMBLING,
      name: part.name,
      from: { point: new THREE.Vector3(...part.start), yaw: 0, swing: 0 },
      to: { point: carOrigin.clone().add(short), yaw: 0, swing: 0 },
      clearY,
      gap: part.gap,
      openGap,
      timing: timing.pick,
      carry: (point) => {
        object.position.copy(point);
        object.rotation.set(0, 0, 0);
      },
      onPick: () => { copies[part.id].visible = false; },
      onPlace: () => {
        product.root.attach(object);
        this.loose.delete(object);
        this.status.placed += 1;
        if (part.kind === 'wheel') this.status.wheels += 1;
        if (part.kind === 'light') this.status.lights += 1;
      },
    });

    // Press: the gripper closes on the part again, pushes it home, opens and rises straight up.
    const toolAt = (local) => carOrigin.clone().add(local);
    this.queue(S.PRESSING, part.press.label, part.press.duration, { robot: 'PLACE', gripper: 'CLOSING' }, {
      onUpdate: (progress) => {
        const local = short.clone();
        if (progress < 0.15) {
          scara.setGrip(openGap + (part.gap - openGap) * smoother(progress / 0.15));
        } else if (progress < 0.5) {
          if (this.status.gripper !== 'HOLDING') { this.status.gripper = 'HOLDING'; scara.gripper.setHolding(true); }
          local.addScaledVector(dir, pressDepth * smoother((progress - 0.15) / 0.35));
        } else {
          local.copy(seat);
          if (progress < 0.62) {
            if (this.status.gripper !== 'OPENING') { this.status.gripper = 'OPENING'; scara.gripper.setHolding(false); }
            scara.setGrip(part.gap + (openGap - part.gap) * smoother((progress - 0.5) / 0.12));
          } else if (this.status.gripper !== 'OPEN') {
            this.status.gripper = 'OPEN';
            this.status.robot = 'CLEAR';
            scara.setGrip(openGap);
          }
        }
        object.position.copy(local);
        const tool = toolAt(local);
        if (progress >= 0.62) tool.y += (clearY - tool.y) * smoother((progress - 0.62) / 0.38);
        scara.setTool({ x: tool.x, y: tool.y, z: tool.z, yaw: 0 });
      },
      onEnd: () => {
        object.position.copy(seat);
        scara.gripper.setHolding(false);
      },
    });
  }
}
