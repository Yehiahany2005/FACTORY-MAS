import { StepSequencer } from '../../../kit/StepSequencer.js';
import { queueToolMove, smoother, trapezoidDuration, trapezoidTravel } from '../../../kit/Motion.js';
import { standAlonePorts as makePorts } from '../../../kit/Ports.js';
import { createProduct, setRimFinish, setStage } from '../product/index.js';
import { MACHINING, MACHINING_STATES as S } from './MachiningDefinition.js';

const HOLES = 5;
const lerp = (a, b, t) => a + (b - a) * t;
const ramp = (t, from, to) => smoother((t - from) / (to - from));

/**
 * The station's process. plan() queues one rim's whole path when a rim is offered: every visible
 * change is a function of a step's progress, so it looks the same at any speed.
 */
export class MachiningCycle {
  constructor({ parts, onUpdate, definition = MACHINING }) {
    this.parts = parts;
    this.definition = definition;
    this.onUpdate = onUpdate;
    this.speed = 1;
    this.running = false;
    this.items = new Set();
    this.ports = makePorts({
      make: (serial) => createProduct({ stage: 'cast', serial }),
      waiting: 'Waiting for a cast rim',
    });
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
    const { arm, rimGripper, cnc, setPin } = this.parts;
    this.running = false;
    this.sequencer.clear();
    this.items.forEach((product) => product.dispose());
    this.items.clear();
    this.finished = null;
    this.held = null;
    this.next = null;
    this.fetched = false;
    this.ports.reset?.();
    arm.setTool(this.definition.home);
    rimGripper.setGap(this.definition.gripper.closed);
    rimGripper.setHolding(false);
    setPin(0);
    cnc.setDoor(1);
    cnc.setLamp(false);
    cnc.setJaws(0);
    cnc.setTable(0);
    cnc.setHead(this.definition.cnc.head.park);
    cnc.setCutter(0);
    cnc.setDrill(0);
    cnc.setChips(false, 0);
    this.status = {
      state: S.IDLE, step: 'Ready', unit: '—', conveyor: 'STOPPED', arm: 'HOME', gripper: 'OPEN', door: 'OPEN', cnc: 'IDLE',
      surface: 'ROUGH', holes: 0, holesTotal: HOLES, completed: 0, cycles: 0, rejects: 0, speed: this.speed,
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
      if (!this.ports.output.ready()) {
        this.queue(S.HOLDING, 'Machined rim waiting for the belt', 0.25, { arm: 'HOME', gripper: 'OPEN' });
        return;
      }
      const product = this.finished;
      this.queue(S.OUTFEED, 'Rim handed on', 0, {}, {
        onEnd: () => {
          this.finished = null;
          this.items.delete(product);
          this.ports.output.put(product);
          this.status.completed += 1;
          this.status.unit = '—';
        },
      });
      return;
    }
    const product = this.next ?? this.ports.input.take();
    const preloaded = Boolean(this.next);
    this.next = null;
    if (!product) {
      this.queue(S.WAITING, this.ports.input.waiting, 0.5, { unit: '—', conveyor: 'STOPPED' });
      return;
    }
    this.planRim(product, preloaded);
  }

  /** A move of the arm's tool; the held rim follows it (its origin is 0.1 below the tool point). */
  move(state, label, to, duration, status = {}) {
    queueToolMove(this, this.parts.arm, { ...to, yaw: 0 }, state, label, duration, status, () => this.carry());
  }

  carry() {
    if (!this.held) return;
    const p = this.parts.arm.toolPoint();
    this.held.root.position.set(p.x, p.y - this.definition.rimMiddle, p.z);
  }

  /** A step with no robot motion: just a function of its progress. */
  step(state, label, duration, status, onUpdate, extra = {}) {
    this.queue(state, label, duration, status, { onUpdate: (p, prev) => onUpdate?.(p, prev), ...extra });
  }

  planRim(product, preloaded = false) {
    const d = this.definition;
    const { rimGripper, cnc, setPin, infeed, outfeed } = this.parts;
    const t = d.timing;
    const Y = d.travelY;
    const { belt: wBelt, left: wLeft, door: wDoor } = d.waypoints;
    const [inX, , inZ] = d.ports.inputAt;
    const rim = () => product.root;
    const grip = (f) => rimGripper.setGap(lerp(d.gripper.closed, d.gripper.open, f));
    const chuck = d.chuck;

    // ---- INFEED (a rim fetched while the last one was machined already waits at `waitX`)
    const waitX = -1.3;
    const startX = preloaded ? waitX : inX;
    this.step(S.INFEED, 'Stop pin raised', preloaded ? 0.1 : t.pin, {
      conveyor: 'STARTING', holes: 0, surface: 'ROUGH', door: 'OPEN', cnc: 'IDLE', arm: 'HOME', gripper: 'OPEN', unit: `#${product.serial}`,
    }, (p) => setPin(preloaded ? 1 : smoother(p)), {
      onStart: () => {
        if (preloaded) return;
        this.parts.root.attach(product.root);
        product.root.position.set(...d.ports.inputAt);
        product.root.rotation.set(0, 0, 0);
        this.items.add(product);
      },
    });
    const dist = d.pickX - startX;
    const dur = trapezoidDuration(dist, d.belt.speed, d.belt.ramp);
    this.step(S.INFEED, 'Rim travelling to stop pin', dur, { conveyor: 'RUNNING' }, (p, prev) => {
      const now = trapezoidTravel(p * dur, dist, d.belt.speed, d.belt.ramp);
      const before = trapezoidTravel(prev * dur, dist, d.belt.speed, d.belt.ramp);
      rim().position.set(startX + now, d.belt.height, inZ);
      infeed.advance(now - before);
    });

    // ---- LOADING: pick the rim by its bore
    this.move(S.LOADING, 'Arm picking rim: moving above the rim', { x: d.pickX, y: Y, z: 0 }, t.pickAbove, { conveyor: 'STOPPED', arm: 'PICK', gripper: 'OPENING' });
    this.move(S.LOADING, 'Arm picking rim: fingers into the bore', { x: d.pickX, y: d.downY, z: 0 }, t.pickDown);
    this.step(S.LOADING, 'Arm picking rim: expanding the fingers', t.pickGrip, { gripper: 'HOLDING' }, (p) => {
      grip(smoother(p));
      setPin(1 - ramp(p, 0.6, 1));
    }, { onEnd: () => { this.held = product; rimGripper.setHolding(true); } });
    this.move(S.LOADING, 'Arm picking rim: lifting the rim', { x: d.pickX, y: Y, z: 0 }, t.pickLift);
    this.move(S.LOADING, 'Arm carrying rim to the left waypoint', { x: wLeft.x, y: Y, z: wLeft.z }, t.carryInLeft, { arm: 'TRANSFER', gripper: 'HOLDING' });
    this.move(S.LOADING, 'Arm carrying rim in through the door', { x: wDoor.x, y: Y, z: wDoor.z }, t.carryInDoor);
    this.move(S.LOADING, 'Arm carrying rim above the table', { x: chuck.x, y: Y, z: chuck.z }, t.carryInTable);
    this.move(S.LOADING, 'Arm setting rim: lowering onto the chuck', { x: chuck.x, y: d.downY, z: chuck.z }, t.setDown, { arm: 'PLACE', gripper: 'HOLDING' });
    this.step(S.LOADING, 'Arm setting rim: jaws clamp the bore', t.setRelease, { gripper: 'OPENING' }, (p) => {
      cnc.setJaws(smoother(p));
      grip(1 - smoother(p));
    }, { onEnd: () => { this.held = null; rimGripper.setHolding(false); } });
    this.move(S.LOADING, 'Arm setting rim: rising', { x: chuck.x, y: Y, z: chuck.z }, t.setRise, { gripper: 'OPEN' });
    const out = t.setOut / 4;
    this.move(S.LOADING, 'Arm setting rim: out through the door', { x: wDoor.x, y: Y, z: wDoor.z }, out);
    this.move(S.LOADING, 'Arm setting rim: left waypoint', { x: wLeft.x, y: Y, z: wLeft.z }, out);
    this.move(S.LOADING, 'Arm setting rim: over the belt gap', { x: wBelt.x, y: Y, z: wBelt.z }, out);
    this.move(S.LOADING, 'Arm setting rim: home', d.home, out, { arm: 'HOME' });

    // ---- MACHINING
    this.step(S.MACHINING, 'Closing CNC door', t.doorClose, { arm: 'HOME', door: 'CLOSING', cnc: 'IDLE' }, (p) => cnc.setDoor(1 - smoother(p)), {
      onEnd: () => cnc.setLamp(true),
    });
    const h = d.cnc.head;
    const cutAngle = (d.cnc.cutTurns * 2 + 0.5) * Math.PI; // ends at -90 deg: the first hole (hole 5, 18 deg) is one index from the bit
    this.step(S.MACHINING, 'Cutting rim surface smooth', t.cut, { door: 'CLOSED', cnc: 'CUTTING' }, (p, prev) => {
      // Meanwhile the next cast rim rides in and waits on the infeed belt.
      if (!this.next && prev === 0 && !this.fetched) {
        this.fetched = true;
        const more = this.ports.input.take();
        if (more) {
          this.parts.root.attach(more.root);
          more.root.position.set(...d.ports.inputAt);
          more.root.rotation.set(0, 0, 0);
          this.items.add(more);
          this.next = more;
        }
      }
      if (this.next) {
        const f = smoother(Math.min(1, p / 0.5));
        const before = smoother(Math.min(1, prev / 0.5));
        this.next.root.position.set(inX + (waitX - inX) * f, d.belt.height, inZ);
        infeed.advance((waitX - inX) * (f - before));
      }
      const headX = p < 0.1 ? lerp(h.park, h.cutFrom, smoother(p / 0.1)) : lerp(h.cutFrom, h.cutTo, ramp(p, 0.1, 0.92));
      cnc.setHead(p > 0.94 ? lerp(h.cutTo, h.drill, smoother((p - 0.94) / 0.06)) : headX);
      cnc.setCutter(p < 0.1 ? smoother(p / 0.1) : 1 - ramp(p, 0.92, 0.98));
      const turn = -cutAngle * smoother(p);
      cnc.setTable(turn);
      rim().rotation.y = turn;
      cnc.setChips(p > 0.1 && p < 0.92, p * t.cut);
    }, {
      onEnd: () => {
        this.fetched = false;
        cnc.setChips(false, 0);
        setRimFinish(product, 'machined');
        this.status.surface = 'SMOOTH';
      },
    });
    const holes = rim().getObjectByName('BoltHoles');
    this.step(S.MACHINING, 'Drilling 5 bolt holes', t.drill, { cnc: 'DRILLING' }, (p) => {
      const each = 1 / HOLES;
      const k = Math.min(HOLES - 1, Math.floor(p / each));
      const q = (p - k * each) / each;
      const done = Math.min(HOLES, k + (q > 0.55 ? 1 : 0));
      const turn = -cutAngle - ((k + ramp(q, 0, 0.25)) * 2 * Math.PI) / HOLES;
      cnc.setTable(turn);
      rim().rotation.y = turn;
      cnc.setDrill(q < 0.25 ? 0 : q < 0.55 ? ramp(q, 0.25, 0.55) : 1 - ramp(q, 0.55, 0.85));
      cnc.setHead(p > 0.94 ? lerp(h.drill, h.park, smoother((p - 0.94) / 0.06)) : h.drill);
      cnc.setCutter(0);
      for (let i = 0; i < HOLES; i += 1) holes.children[d.cnc.holeOrder[i]].visible = i < done;
      this.status.holes = done;
    }, {
      onEnd: () => {
        setStage(product, 'machined');
        cnc.setHead(h.park);
        cnc.setDrill(0);
        this.status.holes = HOLES;
        this.status.cycles += 1;
      },
    });

    // ---- UNLOADING
    this.step(S.UNLOADING, 'Opening CNC door', t.doorOpen, { door: 'OPENING', cnc: 'IDLE' }, (p) => {
      cnc.setDoor(smoother(p));
      cnc.setJaws(1 - ramp(p, 0.6, 1));
      if (p > 0.05) cnc.setLamp(false);
    }, { onEnd: () => { this.status.door = 'OPEN'; } });
    const inSteps = t.takeIn / 4;
    this.move(S.UNLOADING, 'Arm taking rim: moving over the belt gap', { x: wBelt.x, y: Y, z: wBelt.z }, inSteps, { door: 'OPEN', arm: 'PICK', gripper: 'OPENING' });
    this.move(S.UNLOADING, 'Arm taking rim: left waypoint', { x: wLeft.x, y: Y, z: wLeft.z }, inSteps);
    this.move(S.UNLOADING, 'Arm taking rim: in through the door', { x: wDoor.x, y: Y, z: wDoor.z }, inSteps);
    this.move(S.UNLOADING, 'Arm taking rim: above the table', { x: chuck.x, y: Y, z: chuck.z }, inSteps);
    this.move(S.UNLOADING, 'Arm taking rim: fingers into the bore', { x: chuck.x, y: d.downY, z: chuck.z }, t.takeDown);
    this.step(S.UNLOADING, 'Arm taking rim: expanding the fingers', t.takeRelease, { gripper: 'HOLDING' }, (p) => grip(smoother(p)), {
      onEnd: () => { this.held = product; rimGripper.setHolding(true); },
    });
    this.move(S.UNLOADING, 'Arm taking rim: lifting the rim', { x: chuck.x, y: Y, z: chuck.z }, t.takeLift);
    this.move(S.UNLOADING, 'Arm carrying rim out through the door', { x: wDoor.x, y: Y, z: wDoor.z }, t.carryOutDoor, { arm: 'TRANSFER', gripper: 'HOLDING' });
    this.move(S.UNLOADING, 'Arm carrying rim to the left waypoint', { x: wLeft.x, y: Y, z: wLeft.z }, t.carryOutLeft);
    this.move(S.UNLOADING, 'Arm carrying rim over the belt gap', { x: wBelt.x, y: Y, z: wBelt.z }, t.carryOutBelt);
    this.move(S.UNLOADING, 'Arm carrying rim above the outfeed belt', { x: d.placeX, y: Y, z: 0 }, t.carryOutPlace);
    this.move(S.UNLOADING, 'Arm placing rim: lowering onto the belt', { x: d.placeX, y: d.downY, z: 0 }, t.placeDown, { arm: 'PLACE', gripper: 'HOLDING' });
    this.step(S.UNLOADING, 'Arm placing rim: fingers contract', t.placeRelease, { gripper: 'OPENING' }, (p) => grip(1 - smoother(p)), {
      onEnd: () => { this.held = null; rimGripper.setHolding(false); },
    });
    this.move(S.UNLOADING, 'Arm placing rim: rising', { x: d.placeX, y: Y, z: 0 }, t.placeRise, { gripper: 'OPEN' });
    this.move(S.UNLOADING, 'Arm placing rim: back home', d.home, t.placeHome, { arm: 'HOME' });

    // ---- OUTFEED
    const outDist = d.ports.outputAt[0] - d.placeX;
    const outDur = trapezoidDuration(outDist, d.belt.speed, d.belt.ramp);
    this.step(S.OUTFEED, 'Rim travelling out', outDur, { conveyor: 'RUNNING', arm: 'HOME', gripper: 'OPEN' }, (p, prev) => {
      const now = trapezoidTravel(p * outDur, outDist, d.belt.speed, d.belt.ramp);
      const before = trapezoidTravel(prev * outDur, outDist, d.belt.speed, d.belt.ramp);
      rim().position.set(d.placeX + now, d.belt.height, 0);
      outfeed.advance(now - before);
    }, { onEnd: () => { this.finished = product; this.status.conveyor = 'STOPPED'; } });
  }
}
