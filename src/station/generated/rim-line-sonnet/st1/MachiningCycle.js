import * as THREE from 'three';
import { StepSequencer } from '../../../kit/StepSequencer.js';
import { smoother, trapezoidDuration, trapezoidTravel } from '../../../kit/Motion.js';
import { standAlonePorts } from '../../../kit/Ports.js';
import { createProduct, setRimFinish, setStage } from '../product/index.js';
import { MACHINING, MACHINING_STATES as S } from './MachiningDefinition.js';

const HOLES = 5;
const clamp01 = (value) => Math.min(1, Math.max(0, value));
const lerp = (a, b, t) => a + (b - a) * t;

/** A point `u` (0–1) of the way along a polyline, by length. */
function alongPath(points, u) {
  const vectors = points.map((p) => new THREE.Vector3(...p));
  const lengths = vectors.slice(1).map((v, i) => v.distanceTo(vectors[i]));
  const total = lengths.reduce((a, b) => a + b, 0);
  if (total === 0) return vectors[0];
  let remaining = u * total;
  for (let i = 0; i < lengths.length; i += 1) {
    if (remaining <= lengths[i] || i === lengths.length - 1) return vectors[i].clone().lerp(vectors[i + 1], lengths[i] === 0 ? 1 : clamp01(remaining / lengths[i]));
    remaining -= lengths[i];
  }
  return vectors[vectors.length - 1];
}

/**
 * The process of ST1, written around its ports. `plan()` hands on a finished rim (or holds while
 * the next belt is full), takes the next cast rim (or waits) and queues its whole machining cycle.
 * Everything that moves is a function of a step's progress.
 */
export class MachiningCycle {
  constructor({ parts, onUpdate, definition = MACHINING }) {
    this.parts = parts;
    this.definition = definition;
    this.onUpdate = onUpdate;
    this.speed = 1;
    this.running = false;
    this.items = new Set();
    this.finished = null;
    this.carried = null;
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
    const { arm, gripper, cnc, pin } = this.parts;
    this.running = false;
    this.sequencer.clear();
    this.items.forEach((product) => product.dispose());
    this.items.clear();
    this.finished = null;
    this.carried = null;
    this.ports.reset?.();
    pin.set(0);
    cnc.setDoor(0);
    cnc.setLamps(false);
    cnc.setJaws(0);
    cnc.setHeadX(this.definition.cnc.parkX);
    cnc.setCutter(0);
    cnc.setDrill(0);
    cnc.table.rotation.y = 0;
    cnc.setChips(false, 0, 0);
    arm.setTool({ ...this.definition.arm.home, yaw: 0 });
    gripper.setGap(this.definition.rim.closedGap);
    arm.gripper.setHolding(false);
    this.status = {
      state: S.IDLE,
      step: 'Ready',
      unit: '—',
      conveyor: 'STOPPED',
      arm: 'HOME',
      gripper: 'OPEN',
      door: 'OPEN',
      cnc: 'IDLE',
      surface: 'ROUGH',
      holes: 0,
      holesTotal: HOLES,
      completed: 0,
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
      this.queue(S.WAITING, this.ports.input.waiting, this.definition.timing.wait, { conveyor: 'STOPPED' });
      return;
    }
    this.planRim(product);
  }

  planHandOn() {
    if (!this.ports.output.ready()) {
      this.queue(S.HOLDING, 'Holding: the next belt is full', this.definition.timing.wait, { conveyor: 'STOPPED' });
      return;
    }
    const product = this.finished;
    this.queue(S.OUTFEED, `Rim ${product.serial} handed on`, 0, {}, {
      onEnd: () => {
        this.finished = null;
        this.items.delete(product);
        this.ports.output.put(product);
        this.status.completed += 1;
        this.status.unit = '—';
      },
    });
  }

  /** Moves the arm's tool point and carries the rim hanging on it. */
  moveTool(p, gap) {
    this.parts.arm.setTool({ x: p.x, y: p.y, z: p.z, yaw: 0 });
    if (gap !== undefined) this.parts.gripper.setGap(gap);
    if (this.carried) this.carried.root.position.set(p.x, p.y - this.definition.rim.halfHeight, p.z);
  }

  /**
   * Plays a list of legs inside one step. A leg: { dur, path: [[x,y,z], …] (tool), gap: [from, to],
   * fn(u) }. Each leg is eased on its own; a finished leg is applied once more at u = 1, in order,
   * so nothing is skipped at any speed.
   */
  legs(list) {
    const total = list.reduce((sum, leg) => sum + leg.dur, 0);
    let finished = [];
    return {
      total,
      begin: () => { finished = list.map(() => false); },
      update: (progress) => {
        const t = progress * total;
        let start = 0;
        for (let i = 0; i < list.length; i += 1) {
          const leg = list[i];
          if (t < start && !(progress >= 1)) break;
          if (!finished[i]) {
            const u = leg.dur === 0 ? 1 : clamp01((t - start) / leg.dur);
            const e = smoother(u);
            if (leg.path) this.moveTool(alongPath(leg.path, e), leg.gap ? lerp(leg.gap[0], leg.gap[1], e) : undefined);
            else if (leg.gap) this.parts.gripper.setGap(lerp(leg.gap[0], leg.gap[1], e));
            leg.fn?.(e, u);
            if (u >= 1) finished[i] = true;
          }
          start += leg.dur;
        }
      },
    };
  }

  /** Queues one spec step made of arm legs. */
  armStep(state, label, status, legsList, { onStart, onEnd } = {}) {
    const player = this.legs(legsList);
    this.queue(state, label, player.total, status, {
      onStart: () => { player.begin(); onStart?.(); },
      onUpdate: (progress) => player.update(progress),
      onEnd: () => { player.update(1); onEnd?.(); },
    });
  }

  planRim(product) {
    const { arm: A, belt, ports, pin: pinDef, cnc: cncDef, timing: T, rim } = this.definition;
    const { root, pin, cnc, infeed, outfeed, arm } = this.parts;
    const { openGap = rim.boreGap, closedGap } = { openGap: rim.boreGap, closedGap: rim.closedGap };
    const unit = `R-${String(product.serial).padStart(3, '0')}`;
    const up = A.travelY;
    const pickUp = [A.pick[0], up, A.pick[2]];
    const chuckUp = [A.chuck[0], up, A.chuck[2]];
    const placeUp = [A.place[0], up, A.place[2]];
    const home = [A.home.x, A.home.y, A.home.z];

    // --- intake -------------------------------------------------------------------------------
    this.queue(S.INFEED, 'Stop pin raised', T.pinRaise, { conveyor: 'STARTING', holes: 0, surface: 'ROUGH', door: 'OPEN', cnc: 'IDLE', arm: 'HOME', gripper: 'OPEN', unit }, {
      onStart: () => {
        root.attach(product.root);
        product.root.position.set(...ports.input.at);
        product.root.rotation.set(0, 0, 0);
        this.items.add(product);
      },
      onUpdate: (progress) => pin.set(smoother(progress)),
      onEnd: () => pin.set(1),
    });

    const ride = (from, to, belts, label, state, status) => {
      const distance = to - from;
      const duration = trapezoidDuration(distance, belt.speed, belt.ramp);
      this.queue(state, label, duration, status, {
        onUpdate: (progress, previous) => {
          const now = trapezoidTravel(progress * duration, distance, belt.speed, belt.ramp);
          const before = trapezoidTravel(previous * duration, distance, belt.speed, belt.ramp);
          product.root.position.x = from + now;
          belts.advance(now - before);
        },
        onEnd: () => { product.root.position.x = to; },
      });
    };
    ride(ports.input.at[0], pinDef.rimStopX, infeed, 'Rim travelling to stop pin', S.INFEED, { conveyor: 'RUNNING' });

    // --- loading ------------------------------------------------------------------------------
    this.armStep(S.LOADING, 'Arm picking rim from belt', { conveyor: 'STOPPED', arm: 'PICK', gripper: 'OPENING' }, [
      { dur: T.pick[0], path: [home, pickUp] },
      { dur: T.pick[1], path: [pickUp, A.pick] },
      { dur: T.pick[2], path: [A.pick, A.pick], gap: [closedGap, openGap], fn: (e) => pin.set(1 - e) },
      { dur: T.pick[3], path: [A.pick, pickUp], fn: (e, u) => { if (u > 0) { this.carried = product; arm.gripper.setHolding(true); } } },
    ]);
    this.armStep(S.LOADING, 'Arm carrying rim into CNC', { arm: 'TRANSFER', gripper: 'HOLDING' }, [
      { dur: T.carryIn, path: [pickUp, A.left, A.doorLeft, chuckUp] },
    ]);
    this.armStep(S.LOADING, 'Arm setting rim on chuck', { arm: 'PLACE', gripper: 'OPENING' }, [
      { dur: T.set[0], path: [chuckUp, A.chuck] },
      {
        dur: T.set[1], path: [A.chuck, A.chuck], gap: [openGap, closedGap],
        fn: (e, u) => { cnc.setJaws(e); if (u >= 1) { this.carried = null; arm.gripper.setHolding(false); } },
      },
      { dur: T.set[2], path: [A.chuck, chuckUp] },
      { dur: T.set[3], path: [chuckUp, A.doorLeft, A.left, home] },
    ]);

    // --- machining ----------------------------------------------------------------------------
    this.queue(S.MACHINING, 'Closing CNC door', T.door, { arm: 'HOME', gripper: 'OPEN', door: 'CLOSING', cnc: 'IDLE' }, {
      onStart: () => cnc.setLamps(false),
      onUpdate: (progress) => cnc.setDoor(smoother(progress)),
      onEnd: () => { cnc.setDoor(1); cnc.setLamps(true); this.status.door = 'CLOSED'; },
    });

    const turn = (angle) => { cnc.table.rotation.y = angle; product.root.rotation.y = angle; };
    this.queue(S.MACHINING, 'Cutting rim surface smooth', T.cut, { door: 'CLOSED', cnc: 'CUTTING' }, {
      onUpdate: (progress) => {
        const t = progress * T.cut;
        turn(Math.PI * 2 * cncDef.cutTurns * smoother(progress));
        const move = smoother(clamp01(t / 3));
        const cut = clamp01((t - 4.5) / 20);
        const x = t < 4.5 ? lerp(cncDef.parkX, cncDef.cutStartX, move) : lerp(cncDef.cutStartX, cncDef.cutEndX, smoother(cut));
        cnc.setHeadX(x);
        cnc.setCutter(t < 4.5 ? smoother(clamp01((t - 3) / 1.5)) : 1 - smoother(clamp01((t - 24.5) / 1.5)));
        cnc.setChips(t > 4.5 && t < 24.5, x - 0.1, t);
      },
      onEnd: () => {
        turn(0);
        cnc.setHeadX(cncDef.cutEndX);
        cnc.setCutter(0);
        cnc.setChips(false, 0, 0);
        setRimFinish(product, 'machined');
        this.status.surface = 'SMOOTH';
      },
    });

    const holes = product.root.getObjectByName('BoltHoles').children;
    const angle = (k) => -((90 + 72 * k) * Math.PI) / 180;
    this.queue(S.MACHINING, `Drilling ${HOLES} bolt holes`, T.drill, { cnc: 'DRILLING' }, {
      onUpdate: (progress) => {
        const t = progress * T.drill;
        const k = Math.min(HOLES - 1, Math.floor(t / T.holeEach));
        const lt = t - k * T.holeEach;
        const from = k === 0 ? 0 : angle(k - 1);
        let theta = lerp(from, angle(k), smoother(clamp01(lt / 0.9)));
        let headX = cncDef.drillX;
        if (k === 0 && lt < 0.9) headX = lerp(cncDef.cutEndX, cncDef.drillX, smoother(lt / 0.9));
        if (k === HOLES - 1 && lt > 2.5) {
          const back = smoother(clamp01((lt - 2.5) / 0.7));
          theta = lerp(angle(k), -Math.PI * 2, back);
          headX = lerp(cncDef.drillX, cncDef.parkX, back);
        }
        const bit = lt < 0.9 ? 0 : lt < 1.7 ? smoother((lt - 0.9) / 0.8) : lt < 2.5 ? 1 - smoother((lt - 1.7) / 0.8) : 0;
        turn(theta);
        cnc.setHeadX(headX);
        cnc.setDrill(bit);
        const drilled = k + (lt >= 1.7 ? 1 : 0);
        holes.forEach((hole, i) => { hole.visible = i < drilled; });
        this.status.holes = drilled;
      },
      onEnd: () => {
        turn(0);
        cnc.setHeadX(cncDef.parkX);
        cnc.setDrill(0);
        setStage(product, this.definition.gives);
        this.status.holes = HOLES;
      },
    });

    // --- unloading ----------------------------------------------------------------------------
    this.queue(S.UNLOADING, 'Opening CNC door', T.door, { door: 'OPENING', cnc: 'IDLE' }, {
      onStart: () => cnc.setLamps(false),
      onUpdate: (progress) => { cnc.setDoor(1 - smoother(progress)); cnc.setJaws(1 - smoother(progress)); },
      onEnd: () => { cnc.setDoor(0); cnc.setJaws(0); },
    });
    this.armStep(S.UNLOADING, 'Arm taking rim from chuck', { door: 'OPEN', arm: 'PICK', gripper: 'OPENING' }, [
      { dur: T.take[0], path: [home, A.right, A.doorRight, chuckUp] },
      { dur: T.take[1], path: [chuckUp, A.chuck] },
      { dur: T.take[2], path: [A.chuck, A.chuck], gap: [closedGap, openGap], fn: (e, u) => { if (u >= 1) arm.gripper.setHolding(true); } },
      { dur: T.take[3], path: [A.chuck, chuckUp], fn: (e, u) => { if (u > 0) this.carried = product; } },
    ]);
    this.armStep(S.UNLOADING, 'Arm carrying rim to outfeed belt', { arm: 'TRANSFER', gripper: 'HOLDING' }, [
      { dur: T.carryOut, path: [chuckUp, A.doorRight, A.right, placeUp] },
    ]);
    this.armStep(S.UNLOADING, 'Arm placing rim on outfeed belt', { arm: 'PLACE', gripper: 'OPENING' }, [
      { dur: T.placeOut[0], path: [placeUp, A.place] },
      { dur: T.placeOut[1], path: [A.place, A.place], gap: [openGap, closedGap], fn: (e, u) => { if (u >= 1) { this.carried = null; arm.gripper.setHolding(false); } } },
      { dur: T.placeOut[2], path: [A.place, placeUp] },
      { dur: T.placeOut[3], path: [placeUp, home] },
    ]);

    // --- output -------------------------------------------------------------------------------
    ride(A.place[0], ports.output.at[0], outfeed, 'Rim travelling out', S.OUTFEED, { conveyor: 'RUNNING', arm: 'HOME', gripper: 'OPEN' });
    this.queue(S.OUTFEED, 'Rim at the output', 0, {}, {
      onEnd: () => {
        this.finished = product;
        this.status.cycles += 1;
      },
    });
  }
}
