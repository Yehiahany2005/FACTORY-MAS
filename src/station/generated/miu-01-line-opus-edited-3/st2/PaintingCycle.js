// src/station/generated/miu-01-line-opus-edited-3/st2/PaintingCycle.js
import * as THREE from 'three';
import { StepSequencer } from '../../../kit/StepSequencer.js';
import { smoother, trapezoidDuration, trapezoidTravel } from '../../../kit/Motion.js';
import { standAlonePorts } from '../../../kit/Ports.js';
import { CAR_PARTS, createCarPart, createProduct, setStage } from '../product/index.js';
import { PAINTING, PAINT_STATES } from './PaintingDefinition.js';

const S = PAINT_STATES;
const lerp = (a, b, t) => a + (b - a) * t;

/** Point at distance d along a polyline of [x, z] points: { x, z, segment, along } (along: metres into that segment). */
function alongPath(points, d) {
  let rest = Math.max(0, d);
  for (let i = 0; i + 1 < points.length; i += 1) {
    const [x0, z0] = points[i];
    const [x1, z1] = points[i + 1];
    const length = Math.hypot(x1 - x0, z1 - z0);
    if (rest <= length || i + 2 === points.length) {
      const t = Math.min(1, rest / length);
      return { x: lerp(x0, x1, t), z: lerp(z0, z1, t), segment: i, along: Math.min(rest, length) };
    }
    rest -= length;
  }
  return { x: points[0][0], z: points[0][1], segment: 0, along: 0 };
}

/** A pusher's offset for a car that is `along` metres into the move it pushes: push, then return. */
function pushOffset(ready, contact, sign, along) {
  const { push, back } = PAINTING.pusher;
  if (along <= push) return lerp(ready, contact + sign * along, smoother(along / 0.04));
  return lerp(contact + sign * push, ready, smoother((along - push) / back));
}

/**
 * One of the two booths, working by itself: it has its own steps (its own kit StepSequencer), so
 * both booths paint at the same time. What they share, they take in turn: the diverter while a body
 * goes in, the merge section and the output port while one goes out.
 */
class Booth {
  constructor(station, index) {
    this.station = station;
    this.index = index;
    this.key = `booth${index + 1}`;
    this.name = `booth ${index + 1}`;
    this.booth = station.parts.booths[index];
    this.materials = station.parts.materials.paint[index];
    this.z = station.definition.boothZ[index];
    this.sequencer = new StepSequencer({ plan: () => this.plan(), onStepStart: (step) => this.stepStarted(step) });
    this.reset();
  }

  reset() {
    this.sequencer.clear();
    this.product = null; // the body in this booth
    this.painted = false; // … ready to leave it
    this.finished = null; // … standing at the output port
    this.completed = 0;
    this.status = { state: S.IDLE, step: 'Ready', unit: '—', layers: 0 };
    this.booth.setGantry(0, 0, 0, 0);
    this.booth.setDoors(0);
    this.booth.setLamp(false);
  }

  get working() {
    return ![S.IDLE, S.WAITING, S.HOLDING].includes(this.status.state);
  }

  queue(state, label, duration, status = {}, callbacks = {}) {
    this.sequencer.queue(state, label, duration, status, callbacks);
  }

  stepStarted(step) {
    Object.assign(this.status, { state: step.state, step: step.label }, step.status);
    this.station.lead(this);
  }

  /** What the panel says about this booth. */
  show(text, step) {
    Object.assign(this.station.status, { [this.key]: text, [`${this.key}Step`]: step });
  }

  wait(state, label) {
    this.queue(state, label, this.station.definition.timing.wait);
  }

  plan() {
    const { station } = this;
    if (this.finished) return this.planHandOn();
    if (this.painted) {
      if (station.merging && station.merging !== this) return this.wait(S.HOLDING, 'Holding: the other booth is sending its body out');
      return this.planOut(this.product);
    }
    if (station.diverting) return this.wait(S.WAITING, 'Waiting for the diverter');
    const other = station.booths[1 - this.index];
    // Both free: they take turns.
    if (!other.product && station.nextBooth !== this.index) return this.wait(S.WAITING, station.ports.input.waiting);
    const product = station.ports.input.take();
    if (!product) return this.wait(S.WAITING, station.ports.input.waiting);
    station.nextBooth = 1 - this.index;
    station.diverting = this;
    this.product = product;
    return this.planBody(product);
  }

  planHandOn() {
    const { station } = this;
    if (!station.ports.output.ready()) {
      this.wait(S.HOLDING, 'Holding: the next station is not ready');
      return;
    }
    const product = this.finished;
    this.queue(S.OUTPUT, `Body ${product.serial} handed on`, 0, {}, {
      onEnd: () => {
        this.finished = null;
        this.product = null;
        station.merging = null;
        station.items.delete(product);
        station.ports.output.put(product);
        this.completed += 1;
        station.status.completed += 1;
      },
    });
  }

  /** Sets the reveal uniforms of every paint material to this car's frame, with `cuts` per material. */
  reveal(product, cuts) {
    const { materials } = this;
    product.root.updateMatrixWorld(true);
    const origin = product.root.getWorldPosition(new THREE.Vector3());
    const quaternion = product.root.getWorldQuaternion(new THREE.Quaternion());
    const dir = new THREE.Vector3(1, 0, 0).applyQuaternion(quaternion);
    Object.entries(cuts).forEach(([key, cut]) => {
      const uniforms = materials[key].userData.reveal;
      uniforms.uRevealOrigin.value.copy(origin);
      uniforms.uRevealDir.value.copy(dir).multiplyScalar(key === 'paintText' ? -1 : 1);
      uniforms.uRevealCut.value = cut;
    });
  }

  /** A ride along `points` ([x, z]) at the belts' speed, with the pushers that move the car round the corners. */
  ride(product, points, state, label, belts, pushers, status, after) {
    const def = this.station.definition;
    const total = points.slice(1).reduce((sum, p, i) => sum + Math.hypot(p[0] - points[i][0], p[1] - points[i][1]), 0);
    const duration = trapezoidDuration(total, def.travel.speed, def.travel.ramp);
    this.queue(state, label, duration, status, {
      onUpdate: (progress, previous) => {
        const now = trapezoidTravel(progress * duration, total, def.travel.speed, def.travel.ramp);
        const before = trapezoidTravel(previous * duration, total, def.travel.speed, def.travel.ramp);
        const at = alongPath(points, now);
        product.root.position.set(at.x, def.beltHeight, at.z);
        belts[at.segment]?.advance(now - before);
        pushers.forEach((pusher) => pusher(at));
        after?.(at, progress);
      },
    });
  }

  /** In through the diverter, then the whole paint job. */
  planBody(product) {
    const def = this.station.definition;
    const { index, booth, name: boothName } = this;
    const { root, diverter, infeed, signalLamps } = this.station.parts;
    const { materials, z: zb } = this;
    const side = Math.sign(zb);
    const unit = `B-${String(product.serial).padStart(3, '0')}`;
    const t = def.timing;
    const b = def.booth;

    // Intake: the diverter is set to the booth whose turn it is; the body joins at the input port.
    const centre = diverter.pushers.centre;
    const ready = -side * 0.1; // the centre paddle waits on the far side of the car from the booth
    let from = 0;
    this.queue(S.INFEED, `Diverter set to booth ${index + 1} · body ${product.serial}`, t.divert, { unit, layers: 0 }, {
      onStart: () => {
        root.attach(product.root);
        product.root.position.set(...def.ports.input.at);
        product.root.rotation.set(0, 0, 0);
        this.station.items.add(product);
        from = centre.root.position.z;
        signalLamps.forEach((lamp, i) => this.station.setSignal(lamp, i === index));
      },
      onUpdate: (progress) => centre.set(lerp(from, ready, smoother(progress))),
    });
    const inPath = [[def.ports.input.at[0], 0], [def.diverterX, 0], [def.diverterX, zb], [def.paintX, zb]];
    const endPusher = diverter.pushers.ends[index];
    this.ride(product, inPath, S.INFEED, `Body ${product.serial} transport to ${boothName}`, [infeed, null, booth.belt], [
      (at) => { if (at.segment === 1) centre.set(pushOffset(ready, -side * 0.03, side, at.along)); },
      (at) => { if (at.segment === 2) endPusher.set(pushOffset(endPusher.ready, -0.065, 1, at.along)); },
    ], {}, () => this.show('FREE', `Body ${product.serial} coming in`));
    this.queue(S.PAINTING, `Body ${product.serial} in ${boothName}`, 0, {}, {
      // The way in is free for the other booth's next body.
      onStart: () => { this.station.diverting = null; },
    });

    // Work in the booth.
    this.queue(S.PAINTING, `Booth ${index + 1} doors closing`, t.doors, {}, {
      onStart: () => { booth.setLamp(true); this.show('DOORS', 'Doors closing'); },
      onUpdate: (progress) => booth.setDoors(smoother(progress)),
    });

    const originals = new Map();
    const body = () => product.root.getObjectByName('Body');
    this.queue(S.PAINTING, `Spraying red base coat · ${boothName}`, t.redCoat, { layers: 0 }, {
      onStart: () => {
        this.show('RED COAT', 'Spraying red base coat');
        body().traverse((mesh) => {
          if (!mesh.isMesh) return;
          originals.set(mesh, mesh.material);
          mesh.material = materials.paintBody;
        });
        this.reveal(product, { paintBody: 1 });
      },
      onUpdate: (progress) => {
        const half = def.car.halfLength;
        let sx; let sz; let down; let cut = half + 0.01;
        if (progress < 0.08) {
          const k = smoother(progress / 0.08);
          sx = lerp(-b.headGap / 2, b.reach.x, k); sz = lerp(0, -b.reach.z, k); down = k;
        } else if (progress <= 0.92) {
          const q = (progress - 0.08) / 0.84;
          sx = b.reach.x - 2 * b.reach.x * q;
          sz = -b.reach.z * Math.cos(q * Math.PI * 16);
          down = 1;
          cut = half + 0.01 - (2 * half + 0.02) * q;
        } else {
          const k = smoother((progress - 0.92) / 0.08);
          sx = lerp(-b.reach.x, -b.headGap / 2, k); sz = lerp(-b.reach.z * Math.cos(Math.PI * 16), 0, k); down = 1 - k;
          cut = -half - 0.01;
        }
        booth.setGantry(sx + b.headGap / 2, sz, down, 0);
        this.reveal(product, { paintBody: cut });
      },
      onEnd: () => { this.status.layers = 1; },
    });

    this.queue(S.DRYING, `Red coat drying · ${boothName}`, t.redDry, {}, {
      onStart: () => { this.show('DRYING', 'Red coat drying'); booth.setGantry(0, 0, 0, 0); },
    });

    let stripes = null;
    this.queue(S.STRIPING, `Masking and spraying white stripes · ${boothName}`, t.stripes, { layers: 1 }, {
      onStart: () => {
        this.show('STRIPES', 'Spraying white stripes');
        stripes = createCarPart('Stripes');
        product.root.add(stripes);
        stripes.position.set(...CAR_PARTS.Stripes.at);
        stripes.children.forEach((mesh) => {
          if (!mesh.isMesh) return;
          originals.set(mesh, mesh.material);
          mesh.material = mesh.name.includes('far') ? materials.paintStripeFar : materials.paintStripeNear;
        });
        this.reveal(product, { paintStripeNear: 1, paintStripeFar: 1 });
      },
      onUpdate: (progress) => {
        // Near stripe in the first half, far stripe in the second; each: approach, sweep, leave.
        const pass = progress < 0.5 ? 0 : 1;
        const p = (progress - pass * 0.5) * 2;
        const z = pass === 0 ? 0.017 : -0.017;
        const reach = 0.06;
        let sx; let sz = z; let down = 1; let cut = reach;
        if (p < 0.12) {
          const k = smoother(p / 0.12);
          sx = lerp(pass === 0 ? -b.headGap / 2 : -reach, reach, k); sz = lerp(pass === 0 ? 0 : -z, z, k); down = pass === 0 ? k : 1;
        } else if (p <= 0.88) {
          const q = (p - 0.12) / 0.76;
          sx = reach - 2 * reach * q;
          cut = reach - 2 * reach * q;
        } else {
          const k = smoother((p - 0.88) / 0.12);
          sx = -reach; cut = -reach;
          if (pass === 1) { sx = lerp(-reach, -b.headGap / 2, k); sz = lerp(z, 0, k); down = 1 - k; }
        }
        booth.setGantry(sx + b.headGap / 2, sz, down, 0);
        const near = pass === 0 ? cut : -1;
        const far = pass === 1 ? cut : 1;
        this.reveal(product, { paintStripeNear: near, paintStripeFar: far });
      },
      onEnd: () => { this.status.layers = 2; },
    });

    let text = null;
    this.queue(S.PRINTING, `Printing MIU 01 on the roof · ${boothName}`, t.roofText, { layers: 2 }, {
      onStart: () => {
        this.show('WRITING', 'Printing MIU 01');
        text = createCarPart('RoofText');
        product.root.add(text);
        text.position.set(...CAR_PARTS.RoofText.at);
        originals.set(text, text.material);
        text.material = materials.paintText;
        this.reveal(product, { paintText: 1 });
      },
      onUpdate: (progress) => {
        const cx = CAR_PARTS.RoofText.at[0];
        const half = def.car.textHalf + 0.005;
        let px; let down = 1; let cut = 1;
        if (progress < 0.15) {
          const k = smoother(progress / 0.15);
          px = lerp(b.headGap / 2, cx - half, k); down = k;
        } else if (progress <= 0.85) {
          const q = (progress - 0.15) / 0.7;
          px = cx - half + 2 * half * q;
          cut = -px; // shown behind the head (x < px): the text is printed rear to front
        } else {
          const k = smoother((progress - 0.85) / 0.15);
          px = lerp(cx + half, b.headGap / 2, k); down = 1 - k; cut = -1;
        }
        booth.setGantry(px - b.headGap / 2, 0, 0, down);
        this.reveal(product, { paintText: cut });
      },
      onEnd: () => { this.status.layers = 3; },
    });

    this.queue(S.DRYING, `Finish check · ${boothName} doors opening`, t.finishCheck, { layers: 3 }, {
      onStart: () => {
        this.show('UNLOADING', 'Finish check');
        booth.setGantry(0, 0, 0, 0);
        // The product's own finishes back, then its painted stage (snaps parts to their places).
        originals.forEach((material, mesh) => { mesh.material = material; });
        originals.clear();
        setStage(product, 'painted');
      },
      onUpdate: (progress) => booth.setDoors(1 - smoother(progress)),
    });
    this.queue(S.DRYING, `Body ${product.serial} ready to leave ${boothName}`, 0, {}, { onEnd: () => { this.painted = true; } });
  }

  /** Out of the booth: a good body over the merge section to the output port, a reject off the belt. */
  planOut(product) {
    this.painted = false;
    const def = this.station.definition;
    const { index, booth, z: zb } = this;
    const { merger, outfeed } = this.station.parts;
    const side = Math.sign(zb);
    const t = def.timing;
    const b = def.booth;
    this.queue(S.OUTPUT, `Body ${product.serial} released to merge section`, t.release, {}, {
      onStart: () => this.show('UNLOADING', 'Body released'),
    });

    if (product.data?.reject === true) {
      const start = new THREE.Vector3();
      this.queue(S.OUTPUT, `Rejected body ${product.serial} lifted off belt`, t.rejectTakeoff, {}, {
        onStart: () => { start.copy(product.root.position); this.show('UNLOADING', 'Reject taken off'); },
        onUpdate: (progress) => {
          const k = smoother(progress);
          product.root.position.set(start.x + 0.8 * Math.min(1, k * 2), start.y + 0.25 * Math.max(0, k * 2 - 1), start.z - side * 0.3 * Math.max(0, k * 2 - 1));
        },
        onEnd: () => {
          this.station.items.delete(product);
          product.dispose();
          this.station.status.rejects += 1;
          this.station.status.cycles += 1;
          this.product = null;
          booth.setLamp(false);
          this.show('FREE', '—');
        },
      });
      return;
    }

    this.station.merging = this;
    const outPath = [[def.paintX, zb], [def.mergerX, zb], [def.mergerX, 0], [def.ports.output.at[0], 0]];
    const mergeEnd = merger.pushers.ends[index];
    const mergeCentre = merger.pushers.centre;
    this.ride(product, outPath, S.OUTPUT, `Painted body ${product.serial} transport to output port`, [booth.belt, null, outfeed], [
      (at) => { if (at.segment === 1) mergeEnd.set(pushOffset(mergeEnd.ready, side * 0.03, -side, at.along)); },
      (at) => { if (at.segment === 2) mergeCentre.set(pushOffset(mergeCentre.ready, -0.065, 1, at.along)); },
    ], {}, (at) => {
      if (at.segment > 0 || at.x > b.postX + 0.1) {
        if (this.station.status[this.key] !== 'FREE') { booth.setLamp(false); this.show('FREE', '—'); }
      }
    });
    this.queue(S.OUTPUT, `Body ${product.serial} at the output`, 0, {}, {
      onEnd: () => {
        this.finished = product;
        this.station.status.cycles += 1;
      },
    });
  }
}

/**
 * The station's process: two booths side by side, each painting one body (red coat, drying, stripes,
 * roof writing, finish check) in 120 s, so a body leaves every 60 s. The kit finds the booths' step
 * lists in `sequencers`. The station's own state is that of the booth that began a step last; each
 * booth's own stands beside it (`machine1_state`, …), for the checks that follow one body.
 */
export class PaintingCycle {
  constructor({ parts, onUpdate, definition = PAINTING }) {
    this.parts = parts;
    this.definition = definition;
    this.onUpdate = onUpdate;
    this.speed = 1;
    this.running = false;
    this.items = new Set();
    this.ports = this.alonePorts();
    this.booths = [0, 1].map((index) => new Booth(this, index));
    this.sequencers = this.booths.map((booth) => booth.sequencer);
    [this.sequencer] = this.sequencers;
    this.reset();
  }

  /** Alone, a new gray body comes every 60 s. */
  alonePorts() {
    const ports = standAlonePorts({ make: (serial) => createProduct({ stage: 'body', serial }), waiting: 'Waiting for a gray body' });
    const { take } = ports.input;
    let next = 0;
    ports.input.take = () => {
      if (this.sequencer.now < next - 1e-6) return null;
      next += this.definition.timing.supply;
      return take();
    };
    const { reset } = ports;
    ports.reset = () => { next = 0; reset(); };
    return ports;
  }

  start() {
    this.running = true;
    this.emit();
  }

  reset() {
    this.running = false;
    this.items.forEach((product) => product.dispose());
    this.items.clear();
    this.ports.reset?.();
    this.nextBooth = 0; // whose turn it is when both are free
    this.diverting = null; // the booth whose body is on its way in
    this.merging = null; // the booth whose body is on its way out
    this.leading = null;
    const { diverter, merger, signalLamps } = this.parts;
    diverter.pushers.centre.set(0.1);
    diverter.pushers.ends.forEach((pusher) => pusher.set(pusher.ready));
    merger.pushers.centre.set(merger.pushers.centre.ready);
    merger.pushers.ends.forEach((pusher) => pusher.set(pusher.ready));
    signalLamps.forEach((lamp) => this.setSignal(lamp, false));
    this.status = {
      state: S.IDLE,
      step: 'Ready',
      unit: '—',
      booth: '—',
      booth1: 'FREE',
      booth1Step: '—',
      booth2: 'FREE',
      booth2Step: '—',
      layers: 0,
      layerTotal: this.definition.layerTotal,
      completed: 0,
      rejects: 0,
      cycles: 0,
      speed: this.speed,
    };
    this.booths.forEach((booth) => booth.reset());
    this.emit();
  }

  setSignal(material, on) {
    material.emissiveIntensity = on ? 1.6 : 0;
    material.color.copy(material.userData.baseColor).multiplyScalar(on ? 1 : 0.35);
  }

  setSpeed(speed) {
    this.speed = speed;
    this.status.speed = speed;
  }

  /** A booth began a step: the station shows it, unless that booth only waits while the other works. */
  lead(booth) {
    const other = this.booths[1 - booth.index];
    if (booth.working || !other.working) this.leading = booth;
    else if (this.leading === booth) this.leading = other;
    const { state, step, unit, layers } = this.leading.status;
    Object.assign(this.status, { state, step, unit, layers, booth: `BOOTH ${this.leading.index + 1}` });
  }

  update(delta) {
    if (this.running) this.sequencers.forEach((sequencer) => sequencer.advance(delta * this.speed));
    if (!this.diverting) this.parts.signalLamps.forEach((lamp) => this.setSignal(lamp, false));
    this.booths.forEach((booth) => {
      Object.entries({ ...booth.status, completed: booth.completed }).forEach(([key, value]) => { this.status[`machine${booth.index + 1}_${key}`] = value; });
    });
    const waiting = this.booths.every((booth) => !booth.working);
    this.parts.stackLight.set(!this.running ? 'off' : waiting ? 'wait' : 'run');
    this.emit();
  }

  emit() {
    this.onUpdate?.(this.status, this.running);
  }
}
