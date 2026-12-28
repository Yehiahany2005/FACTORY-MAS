// src/station/generated/miu-01-line-opus-edited-2/st5/CartonPackingCycle.js
import * as THREE from 'three';
import { StepSequencer } from '../../../kit/StepSequencer.js';
import { queueToolMove, smoother, trapezoidTravel } from '../../../kit/Motion.js';
import { queuePickPlace } from '../../../kit/PickPlace.js';
import { standAlonePorts } from '../../../kit/Ports.js';
import { box, disposeTree } from '../../../kit/Geometry.js';
import { CARTON, createCarton, createEmptyUnit, createProduct, createTape, setCartonFlaps, setStage, toBoxedCar } from '../product/index.js';
import { CARTON_PACKING, CARTON_STATES } from './CartonPackingDefinition.js';

const S = CARTON_STATES;
const lerp = (a, b, t) => a + (b - a) * t;

/**
 * The station's process, written around its ports (kit Ports.js). Per carton, `plan()`:
 * 1. hands the finished carton on (or holds while the belt towards ST6 is full);
 * 2. erects a new carton and pushes it onto the belt at x = 0;
 * 3. takes boxed cars one at a time until four have gathered on the infeed (waits while none
 *    is there; alone, the ports make them and the station paces their arrival so a carton takes
 *    180 s, as the spec's WAITING_BOXES step says);
 * 4. queues the whole work on the carton: index, pack 4 boxes, fold, tape, out to x = 2.0.
 * Four boxed products go in and one carton unit comes out: the three products merged away per
 * carton are counted in `merged`, so the line's count of units in process stays right.
 */
export class CartonPackingCycle {
  constructor({ parts, onUpdate, definition = CARTON_PACKING }) {
    this.parts = parts;
    this.definition = definition;
    this.onUpdate = onUpdate;
    this.speed = 1;
    this.running = false;
    this.products = new Set();
    this.loose = new Set();
    this.ownPorts = standAlonePorts({ make: (serial) => createProduct({ stage: 'boxed', serial }), waiting: 'Waiting for boxed cars' });
    this.ports = this.ownPorts;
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
    const { gantry, erector, folder, sealer } = this.parts;
    this.running = false;
    this.sequencer.clear();
    this.products.forEach((product) => product.dispose());
    this.products.clear();
    this.loose.forEach((object) => disposeTree(object));
    this.loose.clear();
    this.unit = null;
    this.finished = null;
    this.gathered = [];
    this.cartons = 0;
    this.arrivedAt = 0;
    this.ports.reset?.();
    gantry.setTool(this.definition.gantry.home);
    gantry.setGrip(this.definition.grip.open);
    gantry.gripper.setHolding(false);
    erector.arm.rotation.set(0, 0, 0);
    erector.arm.position.y = this.definition.erector.arm.pivot[1];
    erector.setPusher(erector.pusherRestZ);
    erector.topBlank.visible = true;
    folder.set(0, 0);
    sealer.head.position.set(this.definition.sealer.x, this.definition.sealer.rollY, 0);
    sealer.cutter.position.y = -0.02;
    this.status = {
      state: S.IDLE,
      step: 'Ready',
      unit: '—',
      robot: 'HOME',
      gripper: 'OPEN',
      infeed: 'STOPPED',
      cartonBelt: 'STOPPED',
      boxes: 0,
      boxTotal: this.definition.boxesPerCarton,
      sealed: 0,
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
    const { state } = this.status;
    const waiting = state === S.WAITING_BOXES || state === S.HOLDING;
    this.parts.stackLight.set(!this.running ? 'off' : state === 'DOWN' ? 'alarm' : waiting ? 'wait' : 'run');
    this.emit();
  }

  emit() {
    this.onUpdate?.(this.status, this.running);
  }

  get standAlone() {
    return this.ports === this.ownPorts;
  }

  plan() {
    if (this.finished) {
      this.planHandOn();
      return;
    }
    if (!this.unit) {
      this.planErect();
      return;
    }
    if (this.gathered.length < this.definition.boxesPerCarton) {
      this.planGather();
      return;
    }
    this.planWork();
  }

  /** Hands the sealed carton on, or holds it at the output point while the next belt is full. */
  planHandOn() {
    if (!this.ports.output.ready()) {
      this.queue(S.HOLDING, 'Holding: the belt towards ST6 is full', this.definition.timing.wait, { cartonBelt: 'STOPPED' });
      return;
    }
    const product = this.finished;
    this.queue(S.OUTPUT, `Carton ${product.serial} handed on`, 0, {}, {
      onEnd: () => {
        this.finished = null;
        this.products.delete(product);
        this.ports.output.put(product);
        this.status.completed += 1;
        // Four boxed cars went in, one carton came out: three units were merged away.
        this.status.merged += this.definition.boxesPerCarton - 1;
        this.status.unit = '—';
      },
    });
  }

  // ------------------------------------------------------------------ erecting
  planErect() {
    const { erector: def, carton: cartonDef, timing } = this.definition;
    const { erector, root } = this.parts;
    const t = timing.erect;
    this.cartons += 1;
    const serial = this.cartons;
    const unit = createEmptyUnit({ serial, stage: 'boxed' });
    this.unit = unit;
    const label = (text) => `Erecting carton from magazine · ${text}`;
    const status = { boxes: 0, sealed: 0, robot: 'HOME', gripper: 'OPEN', unit: `C-${String(serial).padStart(3, '0')}` };
    const pivotY = def.arm.pivot[1];
    let blank = null;
    let carton = null;

    this.queue(S.ERECTING, label('taking a blank'), t.take, status, {
      onStart: () => {
        const top = erector.topBlank;
        blank = box(null, [def.magazine.size[0], 0.006, def.magazine.size[2]], [0, 0, 0], this.parts.materials.cardboard, 'Carton blank');
        blank.position.copy(top.position);
        blank.position.y += top.geometry.parameters.height / 2 - 0.003;
        root.add(blank);
        this.loose.add(blank);
      },
      onUpdate: (p) => {
        // Down onto the blank, then up with it.
        const dip = def.arm.dip * (p < 0.5 ? smoother(p * 2) : 1 - smoother(p * 2 - 1));
        erector.arm.position.y = pivotY - dip;
        if (p >= 0.5 && blank.parent !== erector.arm) {
          erector.topBlank.visible = false;
          erector.arm.attach(blank);
        }
      },
    });
    this.queue(S.ERECTING, label('carrying the blank to the forming frame'), t.carry, {}, {
      onUpdate: (p) => { erector.arm.rotation.y = def.arm.swing * smoother(p); },
    });
    this.queue(S.ERECTING, label('opening the carton'), t.open, {}, {
      onStart: () => {
        this.loose.delete(blank);
        disposeTree(blank);
        blank = null;
        erector.topBlank.visible = true; // the magazine counts as always full
        unit.root.position.set(0, this.definition.beltHeight, cartonDef.formZ);
        unit.root.rotation.set(0, 0, 0);
        root.add(unit.root);
        this.products.add(unit);
        carton = createCarton();
        carton.position.set(...CARTON.at);
        unit.root.add(carton);
      },
      onUpdate: (p) => {
        const k = smoother(p);
        carton.scale.set(lerp(def.magazine.size[0] / CARTON.size[0], 1, k), lerp(0.06, 1, k), lerp(0.04, 1, k));
        erector.arm.rotation.y = def.arm.swing * (1 - smoother(p));
      },
      onEnd: () => carton.scale.set(1, 1, 1),
    });
    this.queue(S.ERECTING, label('folding and locking the bottom'), t.fold, {}, {
      onUpdate: (p) => {
        // The bottom flaps are tucked: the carton is pressed down onto the folder plate.
        const press = Math.sin(Math.min(1, p * 2) * Math.PI) * 0.006;
        unit.root.position.y = this.definition.beltHeight + press;
        erector.setPusher(erector.pusherRestZ - 0.004 * Math.sin(p * Math.PI));
      },
    });
    const pushTo = (z) => z - CARTON.size[2] / 2 - def.pusher.size[2] / 2 - 0.001;
    this.queue(S.ERECTING, label('pushing the carton onto the belt'), t.push, {}, {
      onUpdate: (p) => {
        const z = lerp(cartonDef.formZ, 0, smoother(p));
        unit.root.position.z = z;
        erector.setPusher(Math.max(erector.pusherRestZ, pushTo(z)));
      },
      onEnd: () => { unit.root.position.set(cartonDef.workX, this.definition.beltHeight, 0); },
    });
    this.queue(S.ERECTING, label('pusher back'), t.retract, {}, {
      onUpdate: (p) => erector.setPusher(lerp(pushTo(0), erector.pusherRestZ, smoother(p))),
    });
    this.queue(S.ERECTING, 'Carton erected', 0, {}, { onEnd: () => { this.arrivedAt = 0; } });
  }

  // ------------------------------------------------------------------ gathering boxed cars
  /** Belt travel with the kit's trapezoid, over a set duration (speed chosen to fit). */
  belt(distance, duration) {
    const { ramp } = this.definition.belt;
    const speed = Math.abs(distance) / Math.max(0.01, duration - ramp);
    return (progress) => trapezoidTravel(progress * duration, distance, speed, ramp);
  }

  planGather() {
    const { infeed: def, timing } = this.definition;
    const product = this.ports.input.take();
    if (!product) {
      this.queue(S.WAITING_BOXES, this.ports.input.waiting, timing.wait, { infeed: 'STOPPED' });
      return;
    }
    const index = this.gathered.length; // 0…3
    this.gathered.push(product);
    const from = def.entryX;
    const to = def.pickX[index] - def.gather;
    const distance = to - from;
    const { speed, ramp } = this.definition.belt;
    const duration = Math.abs(distance) / speed + ramp;
    const label = `Waiting for 4 boxed cars · box ${index + 1} arriving`;
    if (this.standAlone) {
      // Alone, the four boxes arrive evenly over the spec's 113.5 s wait.
      const arrive = (timing.boxWait * (index + 1)) / this.definition.boxesPerCarton;
      const pad = arrive - this.arrivedAt - duration;
      this.arrivedAt = arrive;
      if (pad > 0) this.queue(S.WAITING_BOXES, 'Waiting for 4 boxed cars', pad, { infeed: 'STOPPED' });
    }
    const travel = (p) => trapezoidTravel(p * duration, distance, speed, ramp);
    this.queue(S.WAITING_BOXES, label, duration, { infeed: 'RUNNING' }, {
      onStart: () => {
        this.parts.root.attach(product.root);
        product.root.position.set(from, this.definition.beltHeight, 0);
        product.root.rotation.set(0, 0, 0);
        this.products.add(product);
      },
      onUpdate: (p, previous) => {
        const now = travel(p);
        product.root.position.x = from + now;
        this.parts.infeed.advance(now - travel(previous));
      },
      onEnd: () => { product.root.position.x = to; this.status.infeed = 'STOPPED'; },
    });
  }

  // ------------------------------------------------------------------ the work on one carton
  planWork() {
    const def = this.definition;
    const { timing, carton: cartonDef } = def;
    const { gantry, infeed, cartonBelt, folder, sealer, root } = this.parts;
    const unit = this.unit;
    const boxes = this.gathered;
    this.gathered = [];
    const carton = unit.root.getObjectByName('Carton');

    // Index: the four boxes move together to their pick places against the stop bar.
    const index = this.belt(def.infeed.gather, timing.index);
    this.queue(S.INFEED, 'Infeed belt indexing boxed cars', timing.index, { infeed: 'RUNNING' }, {
      onUpdate: (p, previous) => {
        const now = index(p);
        boxes.forEach((product, i) => { product.root.position.x = def.infeed.pickX[i] - def.infeed.gather + now; });
        infeed.advance(now - index(previous));
      },
      onEnd: () => {
        boxes.forEach((product, i) => { product.root.position.x = def.infeed.pickX[i]; });
        this.status.infeed = 'STOPPED';
      },
    });
    this.queue(S.INFEED, 'Carton settled at work position', timing.hold, { infeed: 'STOPPED', cartonBelt: 'STOPPED' });

    // Pack: one gantry, four boxes, 2 wide by 2 high.
    const clearY = def.beltHeight + def.travelHeight;
    boxes.forEach((product, i) => {
      const n = i + 1;
      let part = null;
      const [sx, sy, sz] = CARTON.slots[i];
      const placePoint = new THREE.Vector3(cartonDef.workX + sx, def.beltHeight + sy, sz);
      queuePickPlace(this, {
        robot: gantry,
        state: S.PACKING,
        name: `Boxed car ${n}`,
        from: { point: new THREE.Vector3(def.infeed.pickX[i], def.box.centerY, 0), yaw: def.box.pickYaw, swing: 0 },
        to: { point: placePoint, yaw: 0, swing: 0 },
        clearY,
        gap: def.grip.gap,
        openGap: def.grip.open,
        timing: timing.pick,
        carry: (point, yaw, swing) => {
          part.position.copy(point);
          part.rotation.set(0, yaw, swing, 'YZX');
        },
        onPick: () => {
          // The boxed product becomes the carton's part BoxedCar_n in its place; it is spent.
          part = toBoxedCar(product, n);
          this.loose.add(part);
          this.products.delete(product);
          product.dispose();
        },
        onPlace: () => {
          unit.root.attach(part);
          part.position.set(sx, sy, sz);
          part.rotation.set(0, 0, 0);
          this.loose.delete(part);
          this.status.boxes += 1;
        },
      });
    });
    // The open fingers are round the last box: rise straight up, then go home.
    queueToolMove(this, gantry, { y: clearY }, S.PACKING, 'Gantry returning home', timing.rise, { robot: 'HOME', gripper: 'OPEN' });
    queueToolMove(this, gantry, def.gantry.home, S.PACKING, 'Gantry returning home', timing.home, { robot: 'HOME', gripper: 'OPEN' });

    const ride = (fromX, toX, state, label, duration) => {
      const travel = this.belt(toX - fromX, duration);
      this.queue(state, label, duration, { cartonBelt: 'RUNNING' }, {
        onUpdate: (p, previous) => {
          const now = travel(p);
          unit.root.position.x = fromX + now;
          cartonBelt.advance(now - travel(previous));
        },
        onEnd: () => { unit.root.position.x = toX; this.status.cartonBelt = 'STOPPED'; },
      });
    };

    // Fold: paddles fold the short flaps, the side arms the long ones, then all open again.
    ride(cartonDef.workX, cartonDef.folderX, S.FOLDING, 'Carton moving to flap folder', timing.toFolder);
    const f = timing.fold;
    const foldTime = f.paddles + f.arms;
    this.queue(S.FOLDING, 'Folding carton flaps closed · end paddles in', f.paddles, { cartonBelt: 'STOPPED' }, {
      onUpdate: (p) => {
        folder.set(smoother(p), 0);
        setCartonFlaps(carton, (p * f.paddles) / foldTime);
      },
    });
    this.queue(S.FOLDING, 'Folding carton flaps closed · side arms in', f.arms, {}, {
      onUpdate: (p) => {
        folder.set(1, smoother(p));
        setCartonFlaps(carton, (f.paddles + p * f.arms) / foldTime);
      },
      onEnd: () => setCartonFlaps(carton, 1),
    });
    this.queue(S.FOLDING, 'Folding carton flaps closed · folder opening', f.open, {}, {
      onUpdate: (p) => folder.set(1 - smoother(p), 1 - smoother(p)),
    });

    // Tape: the head comes down, runs along the seam laying tape, snips, and goes back up.
    ride(cartonDef.folderX, cartonDef.sealerX, S.SEALING, 'Carton moving into sealer', timing.toSealer);
    const sd = def.sealer;
    const tp = timing.tape;
    const rollY = sd.rollY;
    let tape = null;
    const half = CARTON.size[0] / 2;
    this.queue(S.SEALING, 'Taping carton shut · head down', tp.down, { cartonBelt: 'STOPPED' }, {
      onUpdate: (p) => {
        const k = smoother(p);
        sealer.head.position.set(lerp(sd.x, sd.runFrom, k), rollY - sd.drop * k, 0);
      },
    });
    this.queue(S.SEALING, 'Taping carton shut · laying tape', tp.run, {}, {
      onStart: () => {
        tape = createTape();
        tape.scale.x = 0.001;
        tape.position.set(CARTON.tape.at[0] - half, CARTON.tape.at[1], CARTON.tape.at[2]);
        unit.root.add(tape);
      },
      onUpdate: (p) => {
        const x = lerp(sd.runFrom, sd.runTo, smoother(p));
        sealer.head.position.x = x;
        // The tape reaches from the carton's upstream end to the applicator roller.
        const end = Math.min(half, Math.max(-half, x + sd.applicatorX - unit.root.position.x));
        const length = Math.max(0.001, end + half);
        tape.scale.x = length / CARTON.size[0];
        tape.position.x = -half + length / 2;
      },
      onEnd: () => {
        tape.scale.x = 1;
        tape.position.set(...CARTON.tape.at);
      },
    });
    this.queue(S.SEALING, 'Taping carton shut · cutter snips', tp.cut, {}, {
      onUpdate: (p) => { sealer.cutter.position.y = -0.02 - 0.03 * Math.sin(p * Math.PI); },
    });
    this.queue(S.SEALING, 'Taping carton shut · head up and back', tp.back, { sealed: 1 }, {
      onStart: () => setStage(unit, 'cartoned'),
      onUpdate: (p) => {
        const up = smoother(Math.min(1, p * 2.5));
        const back = smoother(Math.max(0, p * 1.25 - 0.25));
        sealer.head.position.set(lerp(sd.runTo, sd.x, back), rollY - sd.drop * (1 - up), 0);
      },
    });

    // Out to the output point, where it waits to be handed on.
    ride(cartonDef.sealerX, cartonDef.outX, S.OUTPUT, 'Carton released to outfeed belt', timing.release);
    this.queue(S.OUTPUT, `Carton ${unit.serial} at the output`, 0, {}, {
      onEnd: () => {
        this.finished = unit;
        this.unit = null;
        root.updateMatrixWorld();
      },
    });
  }
}
