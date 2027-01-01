import * as THREE from 'three';
import { StepSequencer } from '../../../kit/StepSequencer.js';
import { smoother, trapezoidDuration, trapezoidTravel } from '../../../kit/Motion.js';
import { standAlonePorts } from '../../../kit/Ports.js';
import { createProduct, setColour, setPaint, setStage } from '../product/index.js';
import { PAINTING } from './PaintingDefinition.js';

const lerp = THREE.MathUtils.lerp;

/**
 * The booth's process. plan() first hands on a finished frame (or holds), then takes the next one
 * (or waits), and queues its whole stay: hook in, stop, fan, head to start, side 1, turn, side 2,
 * head park, dry. Everything visible happens in step callbacks, as a function of progress.
 */
export class PaintingCycle {
  constructor({ parts, onUpdate, definition = PAINTING }) {
    this.parts = parts;
    this.definition = definition;
    this.onUpdate = onUpdate;
    this.speed = 1;
    this.running = false;
    this.unit = null; // the frame on the hook
    this.finished = false;
    this.ports = standAlonePorts({
      make: (serial) => createProduct({ stage: 'welded', serial }),
      waiting: 'Waiting for ST2 · Frame welding',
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
    this.running = false;
    this.sequencer.clear();
    this.disposeUnit();
    this.finished = false;
    this.ports.reset?.();
    const { head } = this.definition;
    this.parts.booth.setHead(head.park.x, head.park.y);
    this.parts.booth.setSpray(false);
    this.parts.setLamp(false);
    this.parts.tank.needle.rotation.z = 2.0;
    this.status = {
      state: this.definition.states.IDLE,
      step: 'Ready',
      unit: '—',
      hook: 'STOPPED',
      head: 'PARKED',
      pass: 0,
      passes: this.definition.passes,
      paint: 0,
      completed: 0,
      cycles: 0,
      rejects: 0,
      speed: this.speed,
    };
    this.emit();
  }

  disposeUnit() {
    if (!this.unit) return;
    this.unit.product.dispose();
    this.parts.carrier.root.visible = false;
    this.unit = null;
  }

  /** This booth's paint: the line letters its copies after building them; the first (and a lone booth) is A. */
  paintColour() {
    const letter = this.parts.root.userData.copy ?? 'A';
    return this.definition.booths[letter] ?? this.definition.booths.A;
  }

  setSpeed(speed) {
    this.speed = speed;
    this.status.speed = speed;
  }

  update(delta) {
    this.parts.setPaintColour(this.paintColour());
    if (this.running) this.sequencer.advance(delta * this.speed);
    const s = this.status;
    const waiting = s.state === 'WAITING' || s.state === 'HOLDING';
    this.parts.stackLight.set(!this.running ? 'off' : waiting ? 'wait' : 'run');
    const spraying = this.running && s.head === 'SPRAYING';
    this.parts.setLamp(spraying);
    this.parts.booth.setSpray(spraying);
    this.emit();
  }

  emit() {
    this.onUpdate?.(this.status, this.running);
  }

  plan() {
    if (this.finished) this.planOutput();
    else this.planUnit();
  }

  planUnit() {
    const { states: S, timing: T, ports: P, head: H } = this.definition;
    const product = this.ports.input.take();
    if (!product) {
      this.queue(S.WAITING, this.ports.input.waiting, 0.5, { hook: 'STOPPED', head: 'PARKED', unit: '—' });
      return;
    }
    const unit = { product };
    setColour(product, this.paintColour());
    const { booth, tank, carrier } = this.parts;
    const root = product.root;
    const setPose = (yaw) => {
      root.rotation.set(0, yaw, 0);
      carrier.set({ turn: yaw });
    };
    const rowY = (r, q) => {
      const y = H.rows[r];
      if (r === 0) return y;
      const blend = Math.min(1, (q * H.rowSeconds) / H.rowBlend);
      return lerp(H.rows[r - 1], y, smoother(blend));
    };
    const spray = (label, side, paintFrom) => {
      const total = H.rows.length;
      this.queue(S.PAINTING, label, T.spray, { head: 'SPRAYING', pass: side }, {
        onUpdate: (progress) => {
          const t = Math.min(progress * total, total - 1e-6);
          const r = Math.floor(t);
          const q = t - r;
          const x = r % 2 === 0 ? lerp(H.xMin, H.xMax, smoother(q)) : lerp(H.xMax, H.xMin, smoother(q));
          booth.setHead(x, rowY(r, q));
          const amount = paintFrom + 50 * progress;
          this.status.paint = Math.round(amount);
          setPaint(product, amount / 100);
        },
        onEnd: () => {
          this.status.paint = paintFrom + 50;
          setPaint(product, (paintFrom + 50) / 100);
        },
      });
    };

    // Hook in
    let first = true;
    const start = () => {
      if (!first) return;
      first = false;
      const standalone = !root.parent;
      this.parts.root.attach(root);
      if (standalone) root.position.set(P.inputX, P.hookY, 0);
      root.rotation.set(0, 0, 0);
      carrier.set({ x: root.position.x, z: 0, hookY: P.hookY, turn: 0 });
      carrier.root.visible = true;
      this.unit = unit;
      this.status.unit = String(product.serial);
    };
    const { speed, ramp, distance } = this.definition.recipe;
    const dur = trapezoidDuration(distance, speed, ramp);
    let x0 = 0;
    this.queue(S.INFEED, 'Hook transport into booth', dur, { hook: 'RUNNING', head: 'PARKED', pass: 0, paint: 0 }, {
      onStart: () => { start(); x0 = root.position.x; },
      onUpdate: (progress) => {
        const x = x0 + trapezoidTravel(progress * dur, distance, speed, ramp);
        root.position.x = x;
        carrier.set({ x });
      },
    });
    this.queue(S.INFEED, 'Hook stopped · frame centred in booth', T.stop, { hook: 'STOPPED' });
    this.queue(S.PREPARING, 'Extraction fan starting · paint pressure up', T.prep, { head: 'PARKED' }, {
      onUpdate: (progress) => { tank.needle.rotation.z = lerp(2.0, -1.0, smoother(progress)); },
    });
    this.queue(S.PAINTING, 'Spray head moving to start', T.headStart, { head: 'MOVING' }, {
      onUpdate: (progress) => {
        const e = smoother(progress);
        booth.setHead(lerp(H.park.x, H.xMin, e), lerp(H.park.y, H.rows[0], e));
      },
    });
    spray('Spraying first side', 1, 0);
    this.queue(S.TURNING, 'Turning frame 180° on hook', T.turn, { head: 'MOVING' }, {
      onUpdate: (progress) => {
        const e = smoother(progress);
        setPose(Math.PI * e);
        booth.setHead(H.xMin, lerp(H.rows[H.rows.length - 1], H.rows[0], e));
      },
      onEnd: () => setPose(Math.PI),
    });
    spray('Spraying second side', 2, 50);
    this.queue(S.PAINTING, 'Spray head parking', T.headPark, { head: 'MOVING' }, {
      onUpdate: (progress) => {
        const e = smoother(progress);
        booth.setHead(lerp(H.xMin, H.park.x, e), lerp(H.rows[H.rows.length - 1], H.park.y, e));
      },
    });
    this.queue(S.DRYING, 'Drying in extracted air', T.dry, { head: 'PARKED' }, {
      // Dry to the touch: the hook turns the frame back, so it leaves facing the way it came.
      onUpdate: (progress) => {
        const [from, to] = T.turnBack;
        setPose(Math.PI * (1 + smoother(Math.min(1, Math.max(0, (progress * T.dry - from) / (to - from))))));
      },
      onEnd: () => {
        setPose(0);
        setStage(product, 'painted');
        this.status.paint = 100;
        this.finished = true;
      },
    });
  }

  planOutput() {
    const { states: S, timing: T } = this.definition;
    if (!this.ports.output.ready()) {
      this.queue(S.HOLDING, 'Holding · next station not ready', 0.25, { hook: 'STOPPED' });
      return;
    }
    const { product } = this.unit;
    const { speed, ramp, distance } = this.definition.recipe;
    const dur = trapezoidDuration(distance, speed, ramp);
    this.queue(S.OUTPUT, 'Hook released · frame leaving booth', T.release, { hook: 'STOPPED' });
    let x0 = 0;
    this.queue(S.OUTPUT, 'Hook transport to output port', dur, { hook: 'RUNNING' }, {
      onStart: () => { x0 = product.root.position.x; },
      onUpdate: (progress) => {
        product.root.position.x = x0 + trapezoidTravel(progress * dur, distance, speed, ramp);
        this.parts.carrier.set({ x: product.root.position.x });
      },
    });
    this.queue(S.OUTPUT, 'Frame handed on', 0, { hook: 'STOPPED' }, {
      onEnd: () => {
        this.unit = null;
        this.finished = false;
        this.parts.carrier.root.visible = false; // the line's own hook goes on from here
        this.ports.output.put(product);
        this.status.completed += 1;
        this.status.cycles += 1;
        this.status.unit = '—';
      },
    });
  }
}
