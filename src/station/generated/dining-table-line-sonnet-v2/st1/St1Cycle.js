import * as THREE from 'three';
import { StepSequencer } from '../../../kit/StepSequencer.js';
import { smoother, trapezoidDuration, trapezoidTravel } from '../../../kit/Motion.js';
import { standAlonePorts } from '../../../kit/Ports.js';
import { createProduct, HOLE_POINT, setStage } from '../product/index.js';
import { ST1, ST1_STATES } from './St1Definition.js';

const lerp = (a, b, t) => a + (b - a) * t;
const unitName = (serial) => `T1-${String(serial).padStart(4, '0')}`;

/**
 * The station's process (spec steps): stop raised, table in, locate, the hole, gantry home,
 * release, table out. `plan()` first hands a finished table on, then takes the next one.
 */
export class St1Cycle {
  constructor({ parts, onUpdate, definition = ST1 }) {
    this.parts = parts;
    this.definition = definition;
    this.onUpdate = onUpdate;
    this.speed = 1;
    this.running = false;
    this.items = new Set();
    this.finished = null;
    this.ports = standAlonePorts({ make: (serial) => createProduct({ stage: 'bare-top', serial }) });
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
    const { parts, definition } = this;
    this.running = false;
    this.sequencer.clear();
    this.items.forEach((product) => product.dispose());
    this.items.clear();
    this.finished = null;
    this.ports.reset?.();
    parts.stop.set(0);
    parts.clamps.set(0);
    parts.gantry.setTool(definition.gantry.home);
    parts.drill.bit.rotation.y = 0;
    this.status = {
      state: ST1_STATES.IDLE,
      step: 'Ready',
      unit: '—',
      conveyor: 'STOPPED',
      clamp: 'OPEN',
      drill: 'OFF',
      holes: 0,
      holeTotal: definition.holeCount,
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
    const waiting = this.status.state === ST1_STATES.WAITING || this.status.state === ST1_STATES.HOLDING;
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
      this.queue(ST1_STATES.WAITING, this.ports.input.waiting, this.definition.timing.wait, { conveyor: 'STOPPED' });
      return;
    }
    this.planTable(product);
  }

  planHandOn() {
    if (!this.ports.output.ready()) {
      this.queue(ST1_STATES.HOLDING, 'Holding: the next belt is full', this.definition.timing.wait, { conveyor: 'STOPPED' });
      return;
    }
    const product = this.finished;
    this.queue(ST1_STATES.OUTFEED, `Table ${unitName(product.serial)} handed on`, 0, { unit: '—' }, {
      onEnd: () => {
        this.finished = null;
        this.items.delete(product);
        this.ports.output.put(product);
        this.status.completed += 1;
      },
    });
  }

  planTable(product) {
    const { definition, parts } = this;
    const { conveyor: belt, timing, ports, drill: drillDef } = definition;
    const { stop, clamps, gantry, drill } = parts;
    const unit = unitName(product.serial);
    const hole = (i) => product.root.getObjectByName(`Hole ${i + 1}`);

    // Stop pin up; the table joins the station at its input point.
    this.queue(ST1_STATES.INFEED, 'Stop raised · table indexing', timing.stop, { conveyor: 'STARTING', clamp: 'OPEN', drill: 'OFF', holes: 0, unit }, {
      onStart: () => {
        parts.root.attach(product.root);
        product.root.position.set(...ports.input.at);
        product.root.rotation.set(0, 0, 0);
        this.items.add(product);
      },
      onUpdate: (progress) => stop.set(smoother(progress)),
    });

    const ride = (from, to, label, state) => {
      const distance = to - from;
      const duration = trapezoidDuration(distance, belt.speed, belt.ramp);
      this.queue(state, label, duration, { conveyor: 'RUNNING' }, {
        onUpdate: (progress, previous) => {
          const now = trapezoidTravel(progress * duration, distance, belt.speed, belt.ramp);
          const before = trapezoidTravel(previous * duration, distance, belt.speed, belt.ramp);
          product.root.position.x = from + now;
          parts.conveyor.advance(now - before);
        },
        onEnd: () => { product.root.position.x = to; },
      });
    };
    ride(ports.input.at[0], 0, 'Table transport to drill position', ST1_STATES.INFEED);

    this.queue(ST1_STATES.INFEED, 'Locating table against stop', timing.locate, { conveyor: 'STOPPED', clamp: 'CLOSED' }, {
      onUpdate: (progress) => clamps.set(smoother(progress)),
      onEnd: () => clamps.set(1),
    });

    // The mounting hole in the middle of the tabletop.
    const [tMove, tLower, tDrill, tRise, tRest] = drillDef.phases;
    const total = tMove + tLower + tDrill + tRise + tRest;
    for (let i = 0; i < definition.holeCount; i += 1) {
      const target = HOLE_POINT;
      const x = target[0];
      const z = target[2];
      const start = new THREE.Vector3();
      let shown = false;
      this.queue(ST1_STATES.DRILLING, `Drilling hole ${i + 1}`, total, { drill: 'POSITIONING' }, {
        onStart: () => {
          start.copy(gantry.toolPoint());
          shown = false;
        },
        onUpdate: (progress) => {
          const t = progress * total;
          let px = x;
          let py;
          let pz = z;
          if (t < tMove) {
            const e = smoother(t / tMove);
            px = lerp(start.x, x, e);
            pz = lerp(start.z, z, e);
            py = lerp(start.y, drillDef.travelY, e);
          } else if (t < tMove + tLower) py = lerp(drillDef.travelY, drillDef.surfaceY, smoother((t - tMove) / tLower));
          else if (t < tMove + tLower + tDrill) py = lerp(drillDef.surfaceY, drillDef.bottomY, (t - tMove - tLower) / tDrill);
          else py = lerp(drillDef.bottomY, drillDef.travelY, smoother(Math.min(1, (t - tMove - tLower - tDrill) / tRise)));
          gantry.setTool({ x: px, y: py, z: pz, yaw: 0 });
          const spinning = t >= tMove && t < tMove + tLower + tDrill + tRise;
          if (spinning) {
            drill.bit.rotation.y = t * drillDef.spinRate;
            this.status.drill = 'SPINNING';
          } else this.status.drill = 'POSITIONING';
          if (!shown && t >= tMove + tLower + tDrill + tRise) {
            shown = true;
            hole(i).visible = true;
            this.status.holes = i + 1;
          }
        },
        onEnd: () => {
          hole(i).visible = true;
          this.status.holes = i + 1;
          this.status.drill = 'POSITIONING';
        },
      });
    }

    const home = definition.gantry.home;
    let from = null;
    this.queue(ST1_STATES.DRILLING, 'Gantry returning home', timing.home, { drill: 'OFF' }, {
      onStart: () => { from = gantry.toolPoint(); },
      onUpdate: (progress) => {
        const e = smoother(progress);
        gantry.setTool({ x: lerp(from.x, home.x, e), y: lerp(from.y, home.y, e), z: lerp(from.z, home.z, e), yaw: 0 });
      },
    });

    this.queue(ST1_STATES.OUTFEED, 'Releasing table', timing.release, { conveyor: 'STOPPED', clamp: 'OPEN' }, {
      onUpdate: (progress) => {
        clamps.set(1 - smoother(progress));
        stop.set(1 - smoother(progress));
      },
      onEnd: () => { clamps.set(0); stop.set(0); },
    });
    ride(0, ports.output.at[0], 'Transport to output port', ST1_STATES.OUTFEED);
    this.queue(ST1_STATES.OUTFEED, 'Table at the output', 0, { conveyor: 'STOPPED' }, {
      onEnd: () => {
        setStage(product, 'drilled');
        this.finished = product;
      },
    });
  }
}
