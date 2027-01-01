import { StepSequencer } from '../../../kit/StepSequencer.js';
import { queueToolMove, smoother, trapezoidTravel } from '../../../kit/Motion.js';
import { standAlonePorts } from '../../../kit/Ports.js';
import { createProduct, setRimFinish, setStage } from '../product/index.js';
import { PAINTING, PAINTING_STATES as S } from './RimPaintingDefinition.js';

const TAU = Math.PI * 2;

/**
 * The station's process, written around its ports: plan() hands on a finished rim (or holds),
 * then takes the next one (or waits) and queues the whole work of that rim: the steps of the spec.
 */
export class RimPaintingCycle {
  constructor({ parts, onUpdate, definition = PAINTING }) {
    this.parts = parts;
    this.definition = definition;
    this.onUpdate = onUpdate;
    this.speed = 1;
    this.running = false;
    this.items = new Set();
    this.rejected = [];
    this.finished = null;
    this.ports = standAlonePorts({ make: (serial) => createProduct({ stage: 'machined', serial }) });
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
    const { robot, turntable, entryDoor, exitDoor, gun, camera, pusher } = this.parts;
    this.running = false;
    this.sequencer.clear();
    this.items.forEach((product) => product.dispose());
    this.items.clear();
    this.rejected.forEach((product) => product.dispose());
    this.rejected = [];
    this.finished = null;
    this.ports.reset?.();
    robot.setTool(this.definition.robot.home);
    robot.gripper.setHolding(false);
    gun.cone.visible = false;
    turntable.top.rotation.y = 0;
    turntable.setClamp(0);
    entryDoor.set(0);
    exitDoor.set(0);
    camera.setCheck(false);
    pusher.set(this.definition.pusher.restFace);
    this.status = {
      state: S.IDLE,
      step: 'Ready',
      unit: '—',
      conveyor: 'STOPPED',
      door: 'CLOSED',
      turntable: 'STOPPED',
      robot: 'HOME',
      spray: 'OFF',
      camera: 'IDLE',
      passes: 0,
      passTotal: 2,
      completed: 0,
      rejects: 0,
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
    this.queue(S.OUTPUT, `Rim ${this.label(product)} handed on`, 0, {}, {
      onEnd: () => {
        this.finished = null;
        this.items.delete(product);
        this.ports.output.put(product);
        this.status.completed += 1;
        this.status.unit = '—';
      },
    });
  }

  label(product) {
    return `R-${String(product.serial).padStart(4, '0')}`;
  }

  isReject(product) {
    if (typeof product.data?.reject === 'boolean') return product.data.reject;
    const { second, every } = this.definition.rejectRule;
    return product.serial === second || product.serial % every === 0;
  }

  planRim(product) {
    const d = this.definition;
    const t = d.timing;
    const { robot, turntable, entryDoor, exitDoor, gun, camera, pusher, belts, root } = this.parts;
    const [inX, inY, inZ] = d.ports.input.at;
    const reject = this.isReject(product);
    const unit = this.label(product);
    const belt = d.belt;
    const rim = () => product.root;
    const spin = (progress) => {
      const angle = TAU * smoother(progress);
      turntable.top.rotation.y = angle;
      rim().rotation.y = angle;
    };
    const ride = (from, to, state, label, duration, status, onEnd) => {
      const distance = to - from;
      this.queue(state, label, duration, status, {
        onUpdate: (progress, previous) => {
          const now = trapezoidTravel(progress * duration, distance, belt.speed, belt.ramp);
          const before = trapezoidTravel(previous * duration, distance, belt.speed, belt.ramp);
          rim().position.x = from + now;
          belts.advance(now - before);
        },
        onEnd,
      });
    };
    const slide = (door, open, label, status) => this.queue(S.INFEED, label, t.door, status, {
      onUpdate: (progress) => door.set(open ? smoother(progress) : 1 - smoother(progress)),
    });
    const arm = (to, state, label, duration, status, extra = {}) => queueToolMove(this, robot, to, state, label, duration, status, extra.onUpdate ?? null);

    // Intake
    this.queue(S.INFEED, 'Entry door opening', t.door, { door: 'OPEN', conveyor: 'STOPPED', passes: 0, camera: 'IDLE', spray: 'OFF', turntable: 'STOPPED', robot: 'HOME', unit }, {
      onStart: () => {
        root.attach(product.root);
        product.root.position.set(inX, inY, inZ);
        product.root.rotation.set(0, 0, 0);
        this.items.add(product);
      },
      onUpdate: (progress) => entryDoor.set(smoother(progress)),
    });
    ride(inX, 0, S.INFEED, 'Rim carried into booth', t.rimIn, { conveyor: 'RUNNING' });
    slide(entryDoor, false, 'Entry door closing', { door: 'CLOSED', conveyor: 'STOPPED' });

    // Work
    this.queue(S.PAINTING, 'Rim clamped on turntable', t.clamp, { turntable: 'CLAMPED' }, { onUpdate: (progress) => turntable.setClamp(smoother(progress)) });
    const { sprayY, home } = d.robot;
    const [z0, z1, z2] = d.sprayZ;
    arm({ x: 0, y: sprayY, z: z0, yaw: 0 }, S.PAINTING, 'Painting robot moving to start', t.armStart, { robot: 'MOVING' });
    const pass = (label, zTo, status, hubOrBarrel) => {
      let painted = false;
      arm({ x: 0, y: sprayY, z: zTo, yaw: 0 }, S.PAINTING, label, t.spray, status, {
        onUpdate: (progress) => {
          spin(progress);
          gun.cone.visible = true;
          if (progress >= 0.5 && !painted) {
            painted = true;
            setRimFinish(product, 'painted', hubOrBarrel);
          }
        },
      });
    };
    pass('Spraying hub and spokes', z1, { robot: 'SPRAYING', spray: 'SPRAYING', turntable: 'TURNING', passes: 0 }, 'hub');
    pass('Spraying rim face and lip', z2, { robot: 'SPRAYING', spray: 'SPRAYING', turntable: 'TURNING', passes: 1 }, 'barrel');
    this.queue(S.PAINTING, 'Spray off', 0, { spray: 'OFF', passes: 2 }, { onEnd: () => { gun.cone.visible = false; setStage(product, 'painted'); } });
    arm(home, S.PAINTING, 'Painting robot returning home', t.armHome, { robot: 'HOME', spray: 'OFF', passes: 2 });
    this.queue(S.DRYING, 'Paint drying', t.dry, { turntable: 'TURNING' }, { onUpdate: (progress) => spin(progress) });
    this.queue(S.DRYING, 'Rim released from turntable', t.unclamp, { turntable: 'STOPPED' }, {
      onStart: () => { turntable.top.rotation.y = 0; rim().rotation.y = 0; },
      onUpdate: (progress) => turntable.setClamp(1 - smoother(progress)),
    });

    // Output
    this.queue(S.OUTPUT, 'Exit door opening', t.door, { door: 'OPEN' }, { onUpdate: (progress) => exitDoor.set(smoother(progress)) });
    ride(0, d.cameraX, S.OUTPUT, 'Rim carried to camera', t.toCamera, { conveyor: 'RUNNING' });
    this.queue(S.OUTPUT, 'Exit door closing', t.door, { door: 'CLOSED', conveyor: 'STOPPED' }, { onUpdate: (progress) => exitDoor.set(1 - smoother(progress)) });
    this.queue(S.INSPECTING, 'Camera checking paint', t.camera, { camera: 'CHECKING' }, {
      onStart: () => camera.setCheck(true),
      onUpdate: (progress) => camera.setCheck(true, 1.2 + 0.8 * Math.sin(progress * TAU * 3)),
      onEnd: () => camera.setCheck(false),
    });

    if (!reject) {
      ride(d.cameraX, d.ports.output.at[0], S.OUTPUT, 'Rim leaving on conveyor', t.out, { camera: 'PASS', conveyor: 'RUNNING' }, () => { this.finished = product; });
      return;
    }
    // Reject: the pusher slides the rim sideways onto the reject table, which keeps the last few.
    const p = d.pusher;
    const tableY = d.beltHeight;
    const stack = d.rejectTable;
    let older = [];
    this.queue(S.REJECTING, 'Pusher pushing rim onto reject table', t.push, { camera: 'FAIL', conveyor: 'STOPPED' }, {
      onStart: () => {
        if (this.rejected.length >= stack.keep) this.rejected.shift().dispose();
        older = this.rejected.map((r) => ({ r, y: r.root.position.y }));
      },
      onUpdate: (progress) => {
        const stroke = Math.min(progress / (t.pushOut / t.push), 1);
        const back = progress <= t.pushOut / t.push ? 0 : (progress - t.pushOut / t.push) / (1 - t.pushOut / t.push);
        const face = p.restFace + p.stroke * smoother(stroke) * (1 - smoother(back));
        pusher.set(face);
        rim().position.z = Math.min(Math.max(face + p.rimRadius, 0), p.rimZ);
        // The rims already on the table are lifted clear first, so the new one slides under them.
        const lift = smoother(Math.min(progress / 0.15, 1));
        older.forEach((o) => { o.r.root.position.y = o.y + stack.stackStep * lift; });
      },
      onEnd: () => {
        pusher.set(p.restFace);
        rim().position.set(stack.center[0], tableY, p.rimZ);
        this.items.delete(product);
        this.rejected.forEach((r, index) => { r.root.position.y = tableY + stack.stackStep * (this.rejected.length - index); });
        this.rejected.push(product);
        this.status.rejects += 1;
        this.status.unit = '—';
      },
    });
  }
}
