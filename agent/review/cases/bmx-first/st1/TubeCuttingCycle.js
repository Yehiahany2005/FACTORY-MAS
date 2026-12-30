import * as THREE from 'three';
import { StepSequencer } from '../../../kit/StepSequencer.js';
import {
  queueToolMove, smoother, trapezoidDuration, trapezoidTravel,
} from '../../../kit/Motion.js';
import { queuePickPlace } from '../../../kit/PickPlace.js';
import { standAlonePorts } from '../../../kit/Ports.js';
import { disposeTree } from '../../../kit/Geometry.js';
import {
  CUT_TUBES, createCutTube, createProduct, createTubeTray, removePart, setStage,
} from '../product/index.js';
import { setStock } from './TubeCuttingEquipment.js';
import { ST1, ST1_STATES as S } from './TubeCuttingDefinition.js';

const lerp = (a, b, t) => a + (b - a) * t;
const seg = (p, a, b) => smoother((p - a) / (b - a));
const LENGTH = Object.fromEntries(CUT_TUBES.map((t) => [t.id, t.length]));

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
    // Rack: tube 1 on the feed, tubes 2 and 3 spare on the rear rail.
    this.stock = rack.feed.map((mesh, index) => ({ mesh, rear: ST1.rack.rearStart, length: ST1.rack.stockLength, slot: index - 1 }));
    this.feed = this.stock[0];
    this.feed.rear = ST1.rack.frontStart - ST1.rack.stockLength;
    this.stock.forEach((t) => { t.used = false; });
    this.spares = [this.stock[1], this.stock[2]];
    this.placeStock(this.feed, ST1.rack.axisY, ST1.rack.axisZ);
    this.spares.forEach((t, i) => {
      t.slot = i;
      t.rear = ST1.rack.rearStart;
      t.mesh.visible = true;
      this.placeStock(t, ST1.rack.spareSlots[i].y, ST1.rack.spareSlots[i].z);
    });
    this.feed.mesh.visible = true;
    saw.head.position.y = 0;
    saw.spin.rotation.z = 0;
    saw.clamp.position.y = ST1.saw.clampDrop;
    table.bar.position.z = ST1.table.barRestZ;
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

  moveCarriage() {
    this.parts.rack.carriage.position.x = Math.min(this.feed.rear - 0.05, ST1.rack.frontStart);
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
    const track = { first: true };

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
        magazine.trays[this.lowest].visible = false;
      },
      onUpdate: (progress) => {
        const pushed = seg(progress, 0, 0.65);
        const back = seg(progress, 0.65, 1);
        product.root.position.x = ST1.ports.inputAt[0] + ST1.trayPushDistance * pushed;
        magazine.setPlate(ST1.magazine.plateRestX + ST1.trayPushDistance * pushed * (1 - back));
        void back;
        // Hold the rest of the stack clear above the tray while it slides out (underside >= 1.0).
        const lift = 0.06 * seg(progress, 0, 0.12);
        this.magOrder.forEach((index, slot) => {
          magazine.trays[index].position.y = 0.9 + ST1.magazine.stackStep * (slot + 1) + lift;
        });
      },
      onEnd: () => {
        this.magOrder.forEach((index, slot) => { magazine.trays[index].position.y = 0.9 + ST1.magazine.stackStep * (slot + 1) + 0.06; });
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
          magazine.trays[index].position.y = 0.9 + ST1.magazine.stackStep * (slot + 1 - drop) + 0.06 * (1 - drop);
        });
      },
      onEnd: () => {
        const top = magazine.trays[this.lowest];
        this.magOrder.push(this.lowest);
        top.visible = true;
        this.magOrder.forEach((index, slot) => { magazine.trays[index].position.y = 0.9 + ST1.magazine.stackStep * slot; });
      },
    });
    this.queue(S.INFEED, 'Tray stopped at work position', st.stop, { belt: 'STOPPED' }, {
      onEnd: () => { product.root.position.set(ST1.ports.workX, ST1.ports.inputAt[1], 0); },
    });

    // Work: two long tubes, ten cuts.
    ST1.parts.forEach((part, index) => {
      if (index === 0 || index === 5) this.queueLoad(index === 0, track);
      this.queueCut(part, index, pieces);
      if (index === 4 || index === 9) { /* the stock of this long tube is spent after this cut */ }
    });
    this.queue(S.CUTTING, 'Counting and measuring the set', st.check, { saw: 'IDLE' });

    ST1.parts.forEach((part) => {
      queuePickPlace(this, {
        robot: arm,
        state: S.PLACING,
        name: part.name,
        from: { point: new THREE.Vector3(...part.start), yaw: 0, swing: 0 },
        to: { point: new THREE.Vector3(ST1.ports.workX + part.end[0], ST1.ports.inputAt[1] + part.end[1], part.end[2]), yaw: 0, swing: 0 },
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
          piece.position.set(part.end[0], part.end[1], part.end[2]);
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

  /** Loading a long tube into the feed: the spent stub drops into the scrap drawer, the next tube comes from the rail. */
  queueLoad(first, track) {
    const { rack } = this.parts;
    const reset = first ? { cuts: 0, placed: 0, robot: 'HOME', gripper: 'OPEN' } : {};
    const label = first ? 'Loading long tube 1 into the feed' : 'Loading long tube 2 into the feed';
    let old = null;
    let fresh = null;
    let freshFrom = null;
    this.queue(S.CUTTING, label, ST1.steps.load, { saw: 'FEEDING', ...reset }, {
      onStart: () => {
        old = this.feed.used ? this.feed : null;
        if (old) {
          fresh = this.spares.shift();
          freshFrom = { y: ST1.rack.spareSlots[fresh.slot].y, z: ST1.rack.spareSlots[fresh.slot].z };
          fresh.rear = ST1.rack.frontStart - ST1.rack.stockLength;
          fresh.length = ST1.rack.stockLength;
          fresh.used = false;
        }
        track.first = false;
      },
      onUpdate: (progress) => {
        const carriageHome = ST1.rack.rearStart - 0.05;
        if (!old) return;
        const drop = seg(progress, 0, 0.2);
        old.mesh.position.y = ST1.rack.axisY - 0.25 * drop;
        old.mesh.visible = drop < 1;
        rack.carriage.position.x = lerp(Math.min(old.rear - 0.05, ST1.rack.frontStart), carriageHome, seg(progress, 0.05, 0.4));
        const lift = seg(progress, 0.3, 0.55);
        const across = seg(progress, 0.55, 0.8);
        const down = seg(progress, 0.8, 1);
        const y = lerp(freshFrom.y, 1.06, lift) - 0.06 * down;
        const z = lerp(freshFrom.z, ST1.rack.axisZ, across);
        this.placeStock(fresh, y, z);
        rack.carriage.position.x = progress < 0.4 ? rack.carriage.position.x : lerp(carriageHome, Math.min(fresh.rear - 0.05, ST1.rack.frontStart), seg(progress, 0.85, 1));
      },
      onEnd: () => {
        if (!old) return;
        old.rear = ST1.rack.rearStart;
        old.length = ST1.rack.stockLength;
        old.slot = fresh.slot;
        old.mesh.visible = true;
        this.placeStock(old, ST1.rack.spareSlots[old.slot].y, ST1.rack.spareSlots[old.slot].z);
        this.spares.push(old);
        this.feed = fresh;
        this.placeStock(this.feed, ST1.rack.axisY, ST1.rack.axisZ);
        this.moveCarriage();
      },
    });
  }

  queueCut(part, index, pieces) {
    const { saw, table, rack } = this.parts;
    const pieceLength = LENGTH[part.id];
    const label = `Feed and cut ${part.name}`;
    let piece = null;
    let startLength = 0;
    let startFront = 0;
    let tubeStart = null;
    let pushed = [];
    let cutDone = false;
    this.queue(S.CUTTING, label, ST1.steps.cut, { saw: 'CUTTING' }, {
      onStart: () => {
        const t = this.feed;
        tubeStart = t;
        t.used = true;
        startLength = t.length;
        startFront = t.rear + t.length;
        cutDone = false;
        pushed = [...this.loose].filter((o) => o.userData.onTable).map((o) => ({ o, z0: o.position.z }));
        piece = createCutTube(part.id);
        piece.position.set(pieceLength / 2, ST1.saw.axisY, ST1.saw.z);
        piece.visible = false;
        this.parts.root.add(piece);
        this.loose.add(piece);
        pieces[part.id] = piece;
      },
      onUpdate: (progress) => {
        const t = tubeStart;
        // Row pusher moves the earlier pieces along +Z before the new one lands.
        const out = seg(progress, 0, 0.17);
        const back = seg(progress, 0.17, 0.26);
        const barZ = ST1.table.barRestZ + ST1.table.barPush * (out - back);
        table.bar.position.z = barZ;
        pushed.forEach(({ o, z0 }) => { o.position.z = Math.min(z0 + ST1.table.rowPitch, Math.max(z0, barZ + 0.024)); });
        // Feed: the tube slides forward until a piece length stands past the blade.
        if (!cutDone) {
          const feedP = seg(progress, 0.05, 0.28);
          const front = lerp(startFront, pieceLength, feedP);
          t.rear = front - startLength;
          this.placeStock(t, ST1.rack.axisY, ST1.rack.axisZ);
          rack.carriage.position.x = Math.min(t.rear - 0.05, ST1.rack.frontStart);
        }
        // Clamp and blade.
        const clampDown = seg(progress, 0.28, 0.36) - seg(progress, 0.66, 0.74);
        saw.clamp.position.y = ST1.saw.clampDrop * (1 - clampDown);
        const bladeDown = seg(progress, 0.36, 0.5) - seg(progress, 0.55, 0.65);
        saw.head.position.y = (ST1.saw.cutY - ST1.saw.restY) * bladeDown;
        const spinning = progress > 0.3 && progress < 0.7;
        if (spinning) saw.spin.rotation.z -= 0.9;
        if (progress >= 0.5 && !cutDone) {
          cutDone = true;
          t.length = startLength - pieceLength;
          t.rear = -t.length;
          this.placeStock(t, ST1.rack.axisY, ST1.rack.axisZ);
          rack.carriage.position.x = Math.min(t.rear - 0.05, ST1.rack.frontStart);
          piece.visible = true;
          piece.userData.onTable = true;
          this.status.cuts += 1;
        }
        // The piece rides the strip, slides down the ramp and stops against the rail.
        const slide = seg(progress, 0.66, 0.98);
        if (cutDone && piece) {
          const x = lerp(pieceLength / 2, part.start[0], slide);
          const y = x < 0.4 ? ST1.saw.axisY : x < 0.56 ? lerp(ST1.saw.axisY, part.start[1], (x - 0.4) / 0.16) : part.start[1];
          const z = ST1.saw.z;
          piece.position.set(x, y, z);
        }
      },
      onEnd: () => {
        pushed.forEach(({ o, z0 }) => { o.position.z = z0 + ST1.table.rowPitch; });
        table.bar.position.z = ST1.table.barRestZ;
        saw.head.position.y = 0;
        saw.clamp.position.y = ST1.saw.clampDrop;
        piece.position.set(part.start[0], part.start[1], ST1.saw.z);
        piece.position.z = ST1.table.firstZ;
        if (index === 9) {
          this.status.saw = 'IDLE';
          tubeStart.mesh.visible = false; // last stub drops into the scrap drawer
        }
      },
    });
  }
}
