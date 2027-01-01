import * as THREE from 'three';
import { StepSequencer } from '../../../kit/StepSequencer.js';
import {
  queueToolMove, smoother, trapezoidDuration, trapezoidTravel,
} from '../../../kit/Motion.js';
import { queuePickPlace } from '../../../kit/PickPlace.js';
import { standAlonePorts } from '../../../kit/Ports.js';
import { disposeTree } from '../../../kit/Geometry.js';
import {
  CUT_TUBES, TUBE_RADIUS, createCutTube, createProduct, createTubeTray, removePart, setStage,
} from '../product/index.js';
import { setStock } from './TubeCuttingEquipment.js';
import { ST1, ST1_STATES as S } from './TubeCuttingDefinition.js';

const lerp = (a, b, t) => a + (b - a) * t;
const seg = (p, a, b) => smoother((p - a) / (b - a));
const TUBE = Object.fromEntries(CUT_TUBES.map((t) => [t.id, t]));
const LENGTH = Object.fromEntries(CUT_TUBES.map((t) => [t.id, t.length]));
const LAST = ST1.parts.length - 1;
const isFirstOfTube = (index) => index === 0 || ST1.parts[index].tube !== ST1.parts[index - 1].tube;
/** Where a piece lies on the table: against the stop rail, in the row's place `row` (0 = where it lands). */
const onTable = (id, row) => new THREE.Vector3(ST1.table.stopX - LENGTH[id] / 2 - TUBE_RADIUS * Math.tan(Math.PI / 6), ST1.slide.tableY + TUBE_RADIUS, ST1.table.firstZ + row * ST1.table.rowPitch);

/** What a sliding piece lies on, along x. */
function floorAt(x) {
  const { stripY, stripEnd, rampEnd, tableY } = ST1.slide;
  return x <= stripEnd ? stripY : x >= rampEnd ? tableY : lerp(stripY, tableY, (x - stripEnd) / (rampEnd - stripEnd));
}

/**
 * How a straight piece whose middle is at `x` lies on that: its own weight takes it as low as the edges under
 * it allow, so it stays level until its middle passes the strip's end, then tips onto the ramp and slides down.
 */
function lying(x, length) {
  const { stripEnd, rampEnd } = ST1.slide;
  const ends = [x - length / 2, x + length / 2];
  const points = [...ends, stripEnd, rampEnd].filter((at) => at >= ends[0] - 1e-9 && at <= ends[1] + 1e-9).map((at) => [at, floorAt(at)]);
  let best = { y: -Infinity, tilt: 0 };
  points.filter(([at]) => at <= x + 1e-9).forEach(([x0, y0]) => points.filter(([at]) => at > x + 1e-9).forEach(([x1, y1]) => {
    const slope = (y1 - y0) / (x1 - x0);
    const y = y0 + slope * (x - x0);
    if (y > best.y) best = { y, tilt: Math.atan(slope) };
  }));
  return best;
}

/** The same with the tipping spread over a few centimetres, as a real piece takes a moment to tip. */
function lyingSoftly(x, length) {
  const reach = [-0.03, -0.02, -0.01, 0, 0.01, 0.02, 0.03].map((d) => lying(x + d, length));
  const tilt = reach.reduce((sum, r) => sum + r.tilt, 0) / reach.length;
  return { tilt, y: Math.max(lying(x, length).y, reach.reduce((sum, r) => sum + r.y, 0) / reach.length) + TUBE_RADIUS / Math.cos(tilt) };
}

/**
 * The station's process, written around its ports. plan() hands on a finished tray (or holds), or takes
 * the next empty tray and queues the whole work of one tray: intake, ten cuts, ten placements, release.
 */
export class TubeCuttingCycle {
  constructor({ parts, onUpdate }) {
    this.parts = parts;
    this.onUpdate = onUpdate;
    this.speed = 1;
    this.running = false;
    this.items = new Set();
    this.loose = new Set();
    this.pending = null;
    this.ports = standAlonePorts({ make: (serial) => createProduct({ stage: 'long-tubes', serial }), waiting: 'Waiting for a tray' });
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
    const { arm, rack, saw, table, magazine } = this.parts;
    this.running = false;
    this.sequencer.clear();
    this.items.forEach((product) => product.dispose());
    this.items.clear();
    this.loose.forEach((object) => disposeTree(object));
    this.loose.clear();
    this.pending = null;
    this.ports.reset?.();
    arm.setTool(ST1.arm.home);
    arm.setGrip(ST1.arm.open);
    arm.gripper.setHolding(false);
    // Rack: one tube on the feed line, the others on the sloping bars.
    this.stock = rack.stock.map((mesh) => ({ mesh, rear: ST1.rack.frontStart - ST1.rack.stockLength, length: ST1.rack.stockLength, used: false }));
    [this.feed, ...this.waiting] = this.stock;
    this.stock.forEach((t) => { t.mesh.visible = true; t.mesh.rotation.set(0, 0, 0); });
    this.placeStock(this.feed, ST1.rack.axisY, ST1.rack.axisZ);
    this.layWaiting(0);
    rack.gate.position.y = 0;
    saw.ejector.position.y = 0;
    saw.head.position.y = 0;
    saw.spin.rotation.z = 0;
    saw.clamp.position.y = ST1.saw.clampDrop;
    table.lugs.position.z = 0;
    magazine.setPlate(ST1.magazine.plateRestX);
    magazine.trays.forEach((tray, i) => {
      tray.visible = true;
      tray.position.set(-0.8, 0.9 + ST1.magazine.stackStep * i, 0);
    });
    this.magOrder = [0, 1, 2, 3];
    this.moveCarriage();
    this.status = {
      state: S.IDLE, step: 'Ready', unit: '—', belt: 'STOPPED', saw: 'IDLE', robot: 'HOME', gripper: 'OPEN',
      cuts: 0, setTotal: ST1.setTotal, placed: 0, completed: 0, cycles: 0, rejects: 0, speed: this.speed,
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
    this.parts.stackLight.set(!this.running ? 'off' : state === S.HOLDING ? 'wait' : 'run');
    this.emit();
  }

  emit() {
    this.onUpdate?.(this.status, this.running);
  }

  placeStock(t, y, z) {
    setStock(t.mesh, t.rear, t.length, y, z);
  }

  /** The waiting tubes on the sloping bars, `rolled` of a place (0 to 1) further down than their own. */
  layWaiting(rolled) {
    const { firstZ, firstY, stepZ, stepY } = ST1.rack;
    this.waiting.forEach((t, n) => {
      const place = n - rolled;
      if (place > -0.001) this.placeStock(t, firstY + stepY * place, firstZ + stepZ * place);
    });
  }

  moveCarriage() {
    this.parts.rack.carriage.position.x = this.feed.rear - 0.045;
  }

  plan() {
    if (this.pending) this.planOutput();
    else this.planTray();
  }

  /* ---------- output ---------- */
  planOutput() {
    const product = this.pending;
    if (!this.ports.output.ready()) {
      this.queue(S.HOLDING, 'Tray finished, belt to ST2 is full', 0.25, { belt: 'STOPPED' });
      return;
    }
    this.pending = null;
    const { belt } = this.parts;
    const { workX } = ST1.ports;
    const distance = ST1.ports.outputAt[0] - workX;
    const duration = trapezoidDuration(distance, ST1.belt.speed, ST1.belt.ramp);
    this.queue(S.OUTPUT, 'Releasing tray', ST1.steps.release, { belt: 'STOPPED' }, {
      onStart: () => setStage(product, 'cut-set'),
    });
    this.queue(S.OUTPUT, 'Tray transport to output port', duration, { belt: 'RUNNING' }, {
      onUpdate: (progress, previous) => {
        const now = trapezoidTravel(progress * duration, distance, ST1.belt.speed, ST1.belt.ramp);
        const before = trapezoidTravel(previous * duration, distance, ST1.belt.speed, ST1.belt.ramp);
        product.root.position.x = workX + now;
        belt.advance(now - before);
      },
    });
    this.queue(S.OUTPUT, 'Tray handed on', 0, { belt: 'STOPPED' }, {
      onEnd: () => {
        product.root.position.set(...ST1.ports.outputAt);
        this.items.delete(product);
        this.ports.output.put(product);
        this.status.completed += 1;
        this.status.unit = '—';
      },
    });
  }

  /* ---------- one tray ---------- */
  planTray() {
    const product = this.ports.input.take();
    if (!product) {
      this.queue(S.WAITING, this.ports.input.waiting, 0.5, { belt: 'STOPPED' });
      return;
    }
    this.pending = product;
    const { root, belt, magazine, arm } = this.parts;
    const pieces = {};
    const st = ST1.steps;

    // Intake: the pusher pushes the lowest tray out of the magazine.
    this.queue(S.INFEED, 'Tray pushed out of magazine', st.push, { belt: 'STOPPED' }, {
      onStart: () => {
        root.attach(product.root);
        product.root.position.set(...ST1.ports.inputAt);
        product.root.rotation.set(0, 0, 0);
        ['LongTube1', 'LongTube2'].forEach((name) => removePart(product, name));
        const tray = createTubeTray('TubeTray');
        product.root.add(tray);
        this.items.add(product);
        this.status.unit = `${product.serial}`;
        this.lowest = this.magOrder.shift();
        // The empty place goes to the top of the stack, inside the refill box.
        magazine.trays[this.lowest].position.y = 0.9 + ST1.magazine.stackStep * ST1.magazine.trays;
        this.magOrder.push(this.lowest);
      },
      onUpdate: (progress) => {
        const pushed = seg(progress, 0, 0.65);
        const back = seg(progress, 0.65, 1);
        product.root.position.x = ST1.ports.inputAt[0] + ST1.trayPushDistance * pushed;
        magazine.setPlate(ST1.magazine.plateRestX + ST1.trayPushDistance * pushed * (1 - back));
        // The latches on the posts hold the rest of the stack where it is while the lowest tray slides out.
      },
    });
    const inDistance = ST1.ports.workX - ST1.ports.inputAt[0];
    const inDuration = trapezoidDuration(inDistance, ST1.belt.speed, ST1.belt.ramp);
    const startX = ST1.ports.inputAt[0] + ST1.trayPushDistance;
    this.queue(S.INFEED, 'Tray transport to work position', inDuration, { belt: 'RUNNING' }, {
      onUpdate: (progress, previous) => {
        const f = (p) => trapezoidTravel(p * inDuration, inDistance, ST1.belt.speed, ST1.belt.ramp) / inDistance;
        product.root.position.x = lerp(startX, ST1.ports.workX, f(progress));
        belt.advance((f(progress) - f(previous)) * (ST1.ports.workX - startX));
        // Once the tray has left the magazine footprint, the stack settles onto the shelf.
        const drop = seg(product.root.position.x, 0.05, 0.3);
        this.magOrder.forEach((index, slot) => {
          magazine.trays[index].position.y = 0.9 + ST1.magazine.stackStep * (slot + 1 - drop);
        });
      },
      onEnd: () => {
        this.magOrder.forEach((index, slot) => { magazine.trays[index].position.y = 0.9 + ST1.magazine.stackStep * slot; });
      },
    });
    this.queue(S.INFEED, 'Tray stopped at work position', st.stop, { belt: 'STOPPED' }, {
      onEnd: () => { product.root.position.set(ST1.ports.workX, ST1.ports.inputAt[1], 0); },
    });

    // Work: three long tubes, ten cuts.
    ST1.parts.forEach((part, index) => {
      if (isFirstOfTube(index)) this.queueLoad(part.tube);
      this.queueCut(part, index, pieces);
    });
    this.queue(S.CUTTING, 'Counting and measuring the set', st.check, { saw: 'IDLE' });

    ST1.parts.forEach((part, index) => {
      const [tx, ty, tz] = TUBE[part.id].at;
      queuePickPlace(this, {
        robot: arm,
        state: S.PLACING,
        name: part.name,
        from: { point: onTable(part.id, LAST - index), yaw: 0, swing: 0 },
        to: { point: new THREE.Vector3(ST1.ports.workX + tx, ST1.ports.inputAt[1] + ty, tz), yaw: 0, swing: 0 },
        clearY: ST1.arm.clearY,
        gap: ST1.arm.grip,
        openGap: ST1.arm.open,
        timing: ST1.timing,
        carry: (point, yaw, swing) => {
          const piece = pieces[part.id];
          piece.position.copy(point);
          piece.rotation.set(0, yaw, swing, 'YZX');
        },
        onPlace: () => {
          const piece = pieces[part.id];
          product.root.attach(piece);
          piece.position.set(tx, ty, tz);
          piece.rotation.set(0, 0, 0);
          this.loose.delete(piece);
          this.status.placed += 1;
        },
      });
    });
    queueToolMove(this, arm, { y: ST1.arm.clearY }, S.PLACING, 'Arm returning home', st.homeRise, { robot: 'HOME', gripper: 'OPEN' });
    queueToolMove(this, arm, ST1.arm.home, S.PLACING, 'Arm returning home', st.homeMove, { robot: 'HOME', gripper: 'OPEN' });
    this.queue(S.PLACING, 'Cycle complete', 0, {}, { onEnd: () => { this.status.cycles += 1; } });
  }

  /** The next long tube: the spent stub is lifted out and rolls into the scrap bin, a tube rolls down to the feed line. */
  queueLoad(number) {
    const { rack, saw } = this.parts;
    const { rack: R, scrap } = ST1;
    const counts = number === 0 ? { cuts: 0, placed: 0, robot: 'HOME', gripper: 'OPEN' } : {};
    let stub = null;
    let fresh = null;
    let from = 0;
    this.queue(S.CUTTING, `Loading long tube ${number + 1} into the feed`, ST1.steps.load, { saw: 'FEEDING', ...counts }, {
      onStart: () => {
        stub = this.feed.used ? this.feed : null;
        fresh = stub ? this.waiting[0] : null;
        from = rack.carriage.position.x;
      },
      onUpdate: (progress) => {
        if (!stub) return;
        const t = progress * ST1.steps.load;
        rack.carriage.position.x = lerp(from, R.frontStart - R.stockLength - 0.045, seg(t, 0, 1.3));
        // The stub: up on the forks, down the bars, then it falls.
        const up = seg(t, 0.35, 0.75);
        saw.ejector.position.y = scrap.lift * (up - seg(t, 1.4, 1.8));
        const middle = stub.rear + stub.length / 2;
        const rolled = Math.max(0, t - 0.8);
        const down = Math.min(1, (rolled / 0.65) ** 2);
        if (down < 1) {
          const z = lerp(R.axisZ, scrap.edgeZ, down);
          this.placeStock(stub, z < -0.83 ? lerp(R.axisY, R.axisY + scrap.lift, up) - (z - R.axisZ) * 0.24 : lerp(1.018, scrap.edgeY, (z + 0.83) / (scrap.edgeZ + 0.83)), z);
        } else {
          const fall = rolled - 0.65;
          const y = scrap.edgeY - 0.24 * fall - 4.9 * fall * fall;
          this.placeStock(stub, Math.max(scrap.floorY - 0.08, y), Math.min(-0.42, scrap.edgeZ + 0.75 * fall));
          stub.mesh.position.x = middle + Math.max(0, -0.35 - middle) * Math.min(1, fall * 4);
          if (y < scrap.floorY - 0.06) stub.mesh.visible = false; // among the others at the bottom of the bin
        }
        // The next tube rolls past its gate onto the rollers; the others follow one place.
        const open = seg(t, 1.35, 1.6);
        rack.gate.position.y = -0.05 * (open - seg(t, 2.3, 2.6));
        const roll = seg(t, 1.6, 2.4);
        this.layWaiting(seg(t, 1.75, 2.6));
        this.placeStock(fresh, lerp(R.firstY, R.axisY, roll), lerp(R.firstZ, R.axisZ, roll));
      },
      onEnd: () => {
        if (!stub) return;
        this.waiting.shift();
        // The spent one is used again as the new tube at the top of the slope, under the hood.
        Object.assign(stub, { rear: R.frontStart - R.stockLength, length: R.stockLength, used: false });
        stub.mesh.visible = true;
        this.waiting.push(stub);
        this.feed = fresh;
        this.placeStock(fresh, R.axisY, R.axisZ);
        this.layWaiting(0);
        rack.gate.position.y = 0;
        saw.ejector.position.y = 0;
        this.moveCarriage();
      },
    });
  }

  queueCut(part, index, pieces) {
    const { saw, table } = this.parts;
    const { rollerSpeed, slope, stripEnd } = ST1.slide;
    const length = LENGTH[part.id];
    const goal = onTable(part.id, 0);
    let piece = null;
    let startLength = 0;
    let startFront = 0;
    let tube = null;
    let row = [];
    let cutDone = false;
    this.queue(S.CUTTING, `Feed and cut ${part.name}`, ST1.steps.cut, { saw: 'CUTTING' }, {
      onStart: () => {
        tube = this.feed;
        tube.used = true;
        startLength = tube.length;
        startFront = tube.rear + tube.length;
        cutDone = false;
        row = [...this.loose].filter((o) => o.userData.onTable).map((o) => ({ o, z0: o.position.z }));
        piece = createCutTube(part.id);
        piece.position.set(length / 2, ST1.saw.axisY, ST1.saw.z);
        piece.visible = false;
        this.parts.root.add(piece);
        this.loose.add(piece);
        pieces[part.id] = piece;
      },
      onUpdate: (progress) => {
        const t = progress * ST1.steps.cut;
        // The chains carry the row one place on before the new piece lands.
        const shift = index === 0 ? 0 : ST1.table.rowPitch * seg(t, 0, 0.7);
        table.lugs.position.z = shift % ST1.table.rowPitch;
        row.forEach(({ o, z0 }) => { o.position.z = z0 + shift; });
        // Feed: the carriage pushes the tube on until a piece's length stands past the blade.
        if (!cutDone) {
          tube.rear = lerp(startFront, length, seg(t, 0.15, 1.0)) - startLength;
          this.placeStock(tube, ST1.rack.axisY, ST1.rack.axisZ);
          this.moveCarriage();
        }
        saw.clamp.position.y = ST1.saw.clampDrop * (1 - seg(t, 1.0, 1.25) + seg(t, 2.35, 2.6));
        saw.head.position.y = (ST1.saw.cutY - ST1.saw.restY) * (seg(t, 1.25, 1.85) - seg(t, 1.95, 2.3));
        if (t > 1.0 && t < 2.4) saw.spin.rotation.z = -t * 21;
        if (t >= 1.85 && !cutDone) {
          cutDone = true;
          tube.length = startLength - length;
          tube.rear = -tube.length;
          this.placeStock(tube, ST1.rack.axisY, ST1.rack.axisZ);
          this.moveCarriage();
          piece.visible = true;
          this.status.cuts += 1;
        }
        // The piece: along on the rollers until its middle is past their end, then down by its own weight to the stop.
        if (cutDone) {
          const moving = Math.max(0, t - 2.3);
          const level = Math.max(0, (stripEnd - length / 2) / rollerSpeed);
          const free = Math.max(0, moving - level);
          const x = Math.min(goal.x, length / 2 + rollerSpeed * moving + (slope / 2) * free * free);
          const { y, tilt } = lyingSoftly(x, length);
          piece.position.set(x, y, ST1.saw.z);
          piece.rotation.z = tilt;
        }
      },
      onEnd: () => {
        table.lugs.position.z = 0;
        saw.head.position.y = 0;
        saw.clamp.position.y = ST1.saw.clampDrop;
        piece.position.copy(goal);
        piece.rotation.z = 0;
        piece.userData.onTable = true;
        if (index === LAST) this.status.saw = 'IDLE';
      },
    });
  }
}
