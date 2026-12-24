import * as THREE from 'three';
import { StepSequencer } from '../../../kit/StepSequencer.js';
import { smoother, trapezoidDuration, trapezoidTravel } from '../../../kit/Motion.js';
import { standAlonePorts } from '../../../kit/Ports.js';
import { setLamp } from '../../../kit/Materials.js';
import { createProduct, OAK, setStage, WALNUT } from '../product/index.js';
import { ST3, ST3_STATES } from './St3Definition.js';

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const OAK_COLOR = new THREE.Color(OAK);
const WALNUT_COLOR = new THREE.Color(WALNUT);
const serialText = (serial) => `T-${String(serial).padStart(4, '0')}`;

/** One gun's path over the 40 s spray step: segments { d, from, to, spray, ease } in (x, z) of the front arm. */
function sprayPath() {
  const { rows, xEnd, corner, homeZ } = ST3.spray;
  const segments = [];
  let at = [0, homeZ];
  const go = (d, to, spray, ease = false) => {
    segments.push({ d, from: at, to, spray, ease });
    at = to;
  };
  const coat = (startX) => {
    let x = startX;
    rows.forEach((z, k) => {
      go(2.7, [-x, z], true);
      x = -x;
      go(0.3, k + 1 < rows.length ? [x, rows[k + 1]] : [x, z], true);
    });
  };
  go(1.5, [-xEnd, rows[0]], false, true);
  coat(-xEnd);
  go(2, [-corner.x, corner.z], false, true);
  go(2.5, [-corner.x, corner.z], true);
  go(1, [0, 0.4], false, true);
  go(1, [corner.x, corner.z], false, true);
  go(2.5, [corner.x, corner.z], true);
  go(2, [xEnd, rows[0]], false, true);
  coat(xEnd);
  go(2, at, false);
  go(1.5, [0, homeZ], false, true);
  return segments;
}
const PATH = sprayPath();

function pathAt(t) {
  let start = 0;
  for (const s of PATH) {
    if (t <= start + s.d + 1e-9) {
      const u = clamp01((t - start) / s.d);
      const k = s.ease ? smoother(u) : u;
      return { x: s.from[0] + (s.to[0] - s.from[0]) * k, z: s.from[1] + (s.to[1] - s.from[1]) * k, spray: s.spray };
    }
    start += s.d;
  }
  return { x: 0, z: ST3.spray.homeZ, spray: false };
}

/** The finish colour (0 = oak, 1 = walnut) after t seconds of the spray step. */
function paintAmount(t) {
  if (t < 13.5) return 0.6 * clamp01((t - 1.5) / 12);
  if (t < 24.5) return 0.6 + 0.15 * clamp01((t - 13.5) / 9);
  return 0.75 + 0.25 * clamp01((t - 24.5) / 12);
}

/**
 * ST3's process, one table at a time. One machine cycle of 60 s brings a table into the booth,
 * sprays it, carries it through the drying tunnel to the camera, checks it and sends it to
 * accumulation or to the reject lane; the next table comes in only then. (It used to hold a
 * pipeline of tables, five of its own at Start: the line's simulation, whose stations hold one unit
 * each, couldn't match that.) Tables of the line come in through ports.input; passed ones go out
 * through ports.output when they reach the accumulation conveyor (a resting copy is drawn there);
 * rejected ones never reach the output and are counted in status.rejects.
 */
export class St3Cycle {
  constructor({ parts, onUpdate }) {
    this.parts = parts;
    this.onUpdate = onUpdate;
    this.speed = 1;
    this.running = false;
    this.items = new Set();
    this.ports = standAlonePorts({ make: (serial) => createProduct({ stage: 'upright', serial }), waiting: 'Waiting for a table from ST2' });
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

  /** A table the station holds: `real` ones came through the input port, the others are the station's. */
  place(entry, x, z = 0) {
    entry.product.root.position.set(x, ST3.beltHeight, z);
  }

  makeEntry(product, real, x) {
    const entry = { product, real };
    this.items.add(product);
    this.parts.root.add(product.root);
    this.place(entry, x);
    return entry;
  }

  drop(entry) {
    if (!entry) return;
    this.items.delete(entry.product);
    entry.product.dispose();
  }

  reset() {
    this.running = false;
    this.sequencer.clear();
    this.items.forEach((product) => product.dispose());
    this.items.clear();
    this.ports.reset?.();
    this.slots = { booth: null, tunnel: [null, null, null, null, null], camera: null, accum: [null, null], lane: null };
    this.cameraCount = 0;
    this.setArms({ x: 0, z: ST3.spray.homeZ });
    this.parts.diverter.setPusher(0);
    this.lamps('IDLE');
    this.status = {
      state: ST3_STATES.IDLE,
      step: 'Ready',
      unit: '—',
      conveyor: 'STOPPED',
      robot: 'HOME',
      sprayGuns: 'OFF',
      gunsDone: 0,
      gunTotal: 2,
      camera: 'IDLE',
      checked: 0,
      diverter: 'PASS',
      inTunnel: 0,
      tunnelCapacity: 5,
      painted: 0,
      passed: 0,
      rejected: 0,
      rejects: 0,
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
    const { state, diverter } = this.status;
    const alarm = state === ST3_STATES.OUTPUT && diverter === 'REJECT';
    this.parts.stackLight.set(!this.running ? 'off' : alarm ? 'alarm' : state === ST3_STATES.WAITING ? 'wait' : 'run');
    this.emit();
  }

  emit() {
    this.onUpdate?.(this.status, this.running);
  }

  /** Both guns to (x, z) of the front arm; the rear arm mirrors it. */
  setArms({ x, z }, spray = false) {
    const { front, rear } = this.parts;
    front.arm.setTool({ x, y: ST3.spray.y, z, yaw: 0 });
    rear.arm.setTool({ x, y: ST3.spray.y, z: -z, yaw: 0 });
    [front, rear].forEach(({ arm, gun }) => {
      gun.root.position.copy(arm.toolPoint());
      gun.cone.visible = spray;
    });
  }

  /** Camera lamps: 'IDLE', 'CHECKING' (ring flashing handled by the caller), 'PASS' or 'DEFECT'. */
  lamps(camera) {
    const { inspection, diverter, setLamp: lamp } = this.parts;
    lamp(inspection.green, camera === 'PASS');
    lamp(inspection.red, camera === 'DEFECT');
    lamp(inspection.ringMaterial, false);
    lamp(diverter.lamp, false);
  }

  plan() {
    const product = this.ports.input.take();
    if (!product) {
      this.queue(ST3_STATES.WAITING, this.ports.input.waiting, ST3.timing.wait, { conveyor: 'STOPPED', robot: 'HOME', sprayGuns: 'OFF' });
      return;
    }
    this.planCycle(product);
  }

  planCycle(product) {
    const { timing, conveyor, spray: sprayDef, gate } = ST3;
    const { root } = this.parts;
    const slots = this.slots;
    const advanceDuration = trapezoidDuration(conveyor.advanceDistance, conveyor.speed, conveyor.ramp);
    const leaveDuration = trapezoidDuration(conveyor.leaveDistance, conveyor.speed, conveyor.ramp);
    const entry = { product, real: true };
    // Whether it is a defect: decided once, now (the 2nd table, then every rejectEvery-th, unless the product says).
    this.cameraCount += 1;
    const defect = typeof product.data.reject === 'boolean' ? product.data.reject : this.cameraCount === 2 || this.cameraCount % ST3.rejectEvery === 0;

    // 1. The table comes in and moves into the booth.
    let moves = [];
    this.queue(ST3_STATES.INFEED, 'Tables advancing one position', advanceDuration, { conveyor: 'RUNNING', robot: 'HOME', sprayGuns: 'OFF', gunsDone: 0, camera: 'IDLE', checked: 0, diverter: 'PASS' }, {
      onStart: () => {
        this.drop(slots.lane);
        slots.lane = null;
        root.attach(product.root);
        product.root.position.set(...ST3.ports.input.at);
        product.root.rotation.set(0, 0, 0);
        this.items.add(product);
        slots.booth = entry;
        moves = [{ entry, from: ST3.ports.input.at[0], to: ST3.slots.booth }];
        this.status.unit = serialText(product.serial);
      },
      onUpdate: (progress) => {
        const frac = trapezoidTravel(progress * advanceDuration, conveyor.advanceDistance, conveyor.speed, conveyor.ramp) / conveyor.advanceDistance;
        moves.forEach(({ entry: e, from, to }) => this.place(e, from + (to - from) * frac));
      },
      onEnd: () => moves.forEach(({ entry: e, to }) => this.place(e, to)),
    });

    // 2. Both guns spray the table in the booth.
    this.queue(ST3_STATES.SPRAYING, 'Spraying walnut finish · both guns', timing.spray, { conveyor: 'STOPPED', robot: 'SPRAYING', sprayGuns: 'ON', gunsDone: 0 }, {
      onUpdate: (progress) => {
        const t = progress * timing.spray;
        const pose = pathAt(t);
        this.setArms(pose, pose.spray);
        const finish = product.data.materials?.finish;
        finish?.color.copy(OAK_COLOR).lerp(WALNUT_COLOR, paintAmount(t));
        if (t >= timing.spray - 0.6) this.status.gunsDone = 1;
      },
      onEnd: () => {
        this.setArms({ x: 0, z: sprayDef.homeZ }, false);
        setStage(product, 'finished');
        this.status.gunsDone = 2;
        this.status.sprayGuns = 'OFF';
        this.status.robot = 'HOME';
        this.status.painted += 1;
      },
    });

    // 3. Camera inspection (the table first glides through the drying tunnel to the camera), then
    // 4. the gate, then 5. the table leaves.
    const { inspection, diverter } = this.parts;
    const GLIDE = 0.45; // the share of the inspection step the table spends travelling to the camera
    this.queue(ST3_STATES.INSPECTING, 'Camera inspection', timing.inspect, { conveyor: 'STOPPED', robot: 'HOME', sprayGuns: 'OFF', camera: 'CHECKING' }, {
      onStart: () => {
        this.lamps('CHECKING');
        slots.booth = null;
        this.status.inTunnel = 1;
      },
      onUpdate: (progress) => {
        const along = smoother(clamp01(progress / GLIDE));
        this.place(entry, ST3.slots.booth + (ST3.slots.camera - ST3.slots.booth) * along);
        if (progress >= GLIDE && !slots.camera) {
          slots.camera = entry;
          this.status.inTunnel = 0;
        }
        setLamp(inspection.ringMaterial, progress > GLIDE && Math.sin(progress * timing.inspect * Math.PI * 2) > -0.3 && progress < 1);
      },
      onEnd: () => {
        this.place(entry, ST3.slots.camera);
        slots.camera = entry;
        this.status.inTunnel = 0;
        this.lamps(defect ? 'DEFECT' : 'PASS');
        this.status.camera = defect ? 'DEFECT' : 'PASS';
        this.status.checked = 1;
      },
    });
    this.queue(ST3_STATES.OUTPUT, 'Diverter gate setting', timing.gate, { diverter: defect ? 'REJECT' : 'PASS' }, {
      onUpdate: (progress) => setLamp(diverter.lamp, defect && progress > 0.3),
    });

    if (!defect) {
      let moving = [];
      this.queue(ST3_STATES.OUTPUT, 'Table to accumulation conveyor', leaveDuration, { conveyor: 'RUNNING', diverter: 'PASS' }, {
        onStart: () => {
          if (slots.accum[0] && slots.accum[1]) {
            this.drop(slots.accum[0]);
            this.drop(slots.accum[1]);
            slots.accum = [null, null];
          }
          moving = [{ entry, from: ST3.slots.camera, to: ST3.slots.accum[0] }];
          if (slots.accum[0]) moving.push({ entry: slots.accum[0], from: ST3.slots.accum[0], to: ST3.slots.accum[1] });
          if (slots.accum[0]) slots.accum[1] = slots.accum[0];
          slots.accum[0] = entry;
          slots.camera = null;
        },
        onUpdate: (progress) => {
          const frac = trapezoidTravel(progress * leaveDuration, conveyor.leaveDistance, conveyor.speed, conveyor.ramp) / conveyor.leaveDistance;
          moving.forEach(({ entry: e, from, to }) => this.place(e, from + (to - from) * frac));
        },
        onEnd: () => {
          moving.forEach(({ entry: e, to }) => this.place(e, to));
          if (entry.real) {
            // Handed on: the product leaves ST3's care; a resting copy shows the table on the conveyor.
            this.items.delete(entry.product);
            this.ports.output.put(entry.product);
            const copy = createProduct({ stage: 'finished', serial: entry.product.serial });
            slots.accum[0] = this.makeEntry(copy, false, ST3.slots.accum[0]);
          }
          this.status.passed += 1;
          this.status.completed += 1;
        },
      });
    } else {
      const lane = ST3.lane;
      this.queue(ST3_STATES.OUTPUT, 'Diverter pushing table to reject lane, not to accumulation', leaveDuration, { conveyor: 'STOPPED', diverter: 'REJECT' }, {
        onStart: () => { slots.camera = null; },
        onUpdate: (progress) => {
          const out = progress < 0.5 ? smoother(progress / 0.5) * gate.travel : (1 - smoother((progress - 0.5) / 0.5)) * gate.travel;
          diverter.setPusher(out);
          const z = progress < 0.5 ? clamp01((out - 0.15) / lane.z) * lane.z : lane.z;
          this.place(entry, ST3.slots.camera, z);
        },
        onEnd: () => {
          diverter.setPusher(0);
          this.place(entry, lane.x, lane.z);
          slots.lane = entry;
          this.status.rejected += 1;
          this.status.completed += 1;
          if (entry.real) this.status.rejects += 1;
        },
      });
    }
    this.queue(ST3_STATES.OUTPUT, 'Cycle complete', 0, { diverter: 'PASS' }, { onEnd: () => { this.status.cycles += 1; this.lamps('IDLE'); } });
  }
}
