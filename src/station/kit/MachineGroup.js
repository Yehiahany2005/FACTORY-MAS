import * as THREE from 'three';
import { box, canvasTexture, cylinder, group, roundedBox } from './Geometry.js';
import { createLineConveyor } from './LineConveyor.js';
import { createLineOverhead, createLineRollers } from './LineJoins.js';
import { LinePath } from './LineLayout.js';
import { gatesOf } from './RejectGate.js';
import { OVERHEAD, createCarrier } from './Overhead.js';
import { sequencersOf } from './StepSequencer.js';

/**
 * A station that a line has several times side by side (`machines` in the line spec). It holds that many
 * copies of the unchanged station, brings each unit to one of them and back to the line, and looks like
 * one station to the line: `root`, `cycle` (ports, sequencers, status), update, reset…
 *
 *   new MachineGroup({ scene, Station, code, layout, before, after, places, packs, height, materials, beltMaterials })
 *     layout          groupLayout()'s answer (GroupLayout.js): where the copies stand, and the lanes
 *     edges           { in, out }: x of the station's own belt ends, where the lanes' belts stop
 *     before, after   what the lanes in and out are like: { kind, width, speed, pitch, height } (laneKind), or null
 *     places          [{ in, out }] how many units each copy's lanes hold
 *
 * The rules are the simulation's too (sim/twinsim/blocks.py, Station with `lanes`), so the two agree:
 * a unit goes to the copy with the least work in hand and on its way, the first one when that is equal,
 * and stays with it; a whole pack goes to one copy. What the copies have finished comes together a pitch apart.
 * While a SimPy log is played, SimLineDriver.js sets `route`, which says the copy of the next unit, and
 * `nextOut`, which says whether this unit is the next one back to the line.
 */
const LETTERS = 'ABCDEFGHIJKL';
const PIECE = 0.5;
/** A piece of rail this short hangs from its neighbours: a post there would stand in the way of the cross rail. */
const SHORT = 3;
const QUIET = new Set(['IDLE', 'WAITING', 'HOLDING']);
const COUNTERS = ['rejects', 'rejected', 'merged', 'cycles', 'completed'];

/** One way in or out: units in a row, each `s` metres along the points, never closer than a pitch. */
class Lane {
  constructor({ points, length }, { kind, speed, pitch, height }, places, holder) {
    Object.assign(this, { kind, speed, pitch, height, places, length, holder });
    this.path = new LinePath(points.slice(1).map((to, i) => ({ kind: 'line', from: points[i], to })));
    this.items = [];
    this.standing = () => 0;
  }

  get room() {
    return this.items.length < this.places && (!this.items.length || this.items.at(-1).s >= this.pitch - 1e-9);
  }

  get front() {
    const [first] = this.items;
    return first && first.s >= this.length - 1e-6 ? first : null;
  }

  add(product) {
    this.holder.attach(product.root);
    // It keeps the way it faces, and its height unless a belt carries it.
    const item = { product, s: 0, shown: 0, y: this.kind === 'belt' ? this.height : product.root.position.y };
    if (this.kind === 'belt') product.root.rotation.set(0, 0, 0);
    this.items.push(item);
    this.place(item);
  }

  place(item) {
    const { x, z } = this.path.pointAt(item.shown);
    item.product.root.position.set(x, item.y, z);
  }

  /** Moves everything on by `time` seconds; gives the metres the belt ran. */
  advance(time) {
    let limit = this.length;
    let moved = 0;
    const standing = this.standing() || 0;
    this.items.forEach((item, n) => {
      item.s = Math.max(item.s, Math.min(item.s + this.speed * time, limit));
      const shown = Math.max(item.shown, Math.min(item.s, Math.max(0, this.length - (standing + n) * this.pitch), item.shown + this.speed * time));
      moved = Math.max(moved, shown - item.shown);
      item.shown = shown;
      this.place(item);
      limit = item.s - this.pitch;
    });
    return moved;
  }

  clear() {
    this.items.splice(0).forEach(({ product }) => product.dispose());
  }
}

export class MachineGroup {
  constructor({ scene, Station, code, layout, edges, before, after, places, packs = 1, height, materials, beltMaterials }) {
    Object.assign(this, { scene, Station, code, layout, edges, before, after, places, packs, height, materials, beltMaterials });
    this.root = group(null, `${code} side by side`);
    this.visible = true;
    this.route = null;
    this.nextOut = null;
  }

  build() {
    const { root, layout, before, after } = this;
    this.scene.add(root);
    this.copies = layout.copies.map(({ z }, n) => {
      const station = new this.Station({ scene: root, renderer: null, cameraManager: { frameObject() {} }, controls: null });
      station.build();
      station.root.position.z = z;
      station.root.visible = true;
      station.root.userData.copy = LETTERS[n];
      this.letter(station.root, LETTERS[n]);
      const lanes = layout.lanes[n];
      return {
        station,
        in: lanes.in && new Lane(lanes.in, { ...before, height: before.height ?? this.height }, this.places[n].in, root),
        out: lanes.out && Object.assign(new Lane({ ...lanes.out, length: lanes.out.length - lanes.out.merge }, { ...after, height: after.height ?? this.height }, this.places[n].out, root), { merge: lanes.out.merge }),
        working: 0,
      };
    });
    this.cycle = new GroupCycle(this);
    this.buildLanes();
    this.copies.forEach((copy) => this.join(copy));
    this.merging = [];
    this.pack = null;
  }

  // ---- what stands there ----------------------------------------------------------------------

  /** The copy's letter at the end of its station sign. */
  letter(root, text) {
    const sign = root.getObjectByName('StationSign');
    const panel = sign?.getObjectByName('Sign panel');
    if (!panel) return;
    const texture = canvasTexture(128, 128, (context, w, h) => {
      context.fillStyle = '#15212b';
      context.fillRect(0, 0, w, h);
      context.fillStyle = '#ffffff';
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.font = 'bold 92px Arial, sans-serif';
      context.fillText(text, w / 2, h / 2 + 4);
    });
    const face = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.6 });
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.46, 0.04), face);
    plate.name = `Machine ${text}`;
    plate.position.set(1.25, panel.position.y, 0);
    sign.add(plate);
  }

  buildLanes() {
    this.strips = [];
    this.cars = [];
    this.hooks = [];
    const { layout, before, after } = this;
    if (before) this.buildSide('in', before, layout.input);
    if (after) this.buildSide('out', after, layout.output);
  }

  /** The belts, cross belts and transfer tables of one side, each built once however many lanes use it. */
  buildSide(side, like, port) {
    if (like.kind === 'car') return; // each unit has its own car (carry)
    const known = new Map();
    const turn = this.layout.turn[side];
    const half = Math.max(like.width, like.pitch) / 2;
    // Rails meet at the corner itself; belts end at the edge of a transfer table.
    const gap = like.kind === 'overhead' ? 0 : half;
    const key = (a, b) => [a, b].map((point) => point.map((value) => value.toFixed(3)).join()).sort().join('|');
    const tables = new Map();
    this.copies.forEach((copy, n) => {
      // The stretch from the line to the first table is one for all (below).
      const points = this.layout.lanes[n][side].points.filter(([x]) => (side === 'in' ? x >= turn - 1e-9 : x <= turn + 1e-9));
      const own = copy.station.parts?.root ? this.layout.copies[n].z : 0;
      copy[side].strips = [];
      points.slice(1).forEach((to, i) => {
        const from = points[i];
        const cross = Math.abs(to[1] - from[1]) > 1e-9;
        // A belt ends where the station's own begins, and at the edge of a transfer table.
        const ends = [from, to].map((point, at) => {
          const atStation = !cross && Math.abs(point[1] - own) < 1e-9 && (side === 'in' ? i === points.length - 2 && at === 1 : i === 0 && at === 0);
          if (atStation) return [this.edges[side], point[1]];
          tables.set(point.map((value) => value.toFixed(3)).join(), point);
          const way = Math.sign(at ? from[cross ? 1 : 0] - to[cross ? 1 : 0] : to[cross ? 1 : 0] - from[cross ? 1 : 0]);
          const reach = like.kind === 'overhead' ? 0 : cross ? like.width / 2 : half;
          return cross ? [point[0], point[1] + way * reach] : [point[0] + way * reach, point[1]];
        });
        const id = key(...ends);
        if (!known.has(id)) known.set(id, this.strip(ends, { ...like, width: cross ? half * 2 : like.width }, `${this.code} ${side} ${known.size + 1}`));
        if (known.get(id)) copy[side].strips.push(known.get(id));
      });
    });
    // From the line's belt to the first table.
    this.strips.push(this.strip([[port.edge[0], port.edge[2]], [turn + (side === 'in' ? -gap : gap), port.edge[2]]].sort((a, b) => a[0] - b[0]), like, `${this.code} ${side}`));
    if (like.kind !== 'overhead') tables.forEach((point) => this.table(point, half, like));
  }

  strip([from, to], { kind, width, height }, name) {
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    if (length < 0.03) return null;
    const path = new LinePath([{ kind: 'line', from, to }]);
    const made = kind === 'rollers' ? createLineRollers({ materials: this.materials, path, height: height ?? this.height, width, name: `Rollers ${name}` })
      : kind === 'overhead' ? createLineOverhead({ materials: this.materials, path, height, width, posts: length > SHORT, name: `Overhead ${name}` })
        : createLineConveyor({ materials: this.beltMaterials, path, beltHeight: this.height, width, name: `Belt ${name}` });
    this.root.add(made.root);
    return made;
  }

  /** A right-angle transfer: a roller deck that hands a unit on straight or sideways. */
  table([x, z], half, { width, height }) {
    const top = height ?? this.height;
    const table = group(this.root, `${this.code} transfer table`, [x, 0, z]);
    const { materials } = this;
    roundedBox(table, [half * 2 - 0.01, 0.07, width + 0.06], [0, top - 0.05, 0], materials.frameDark, 'Table frame', 0.008, 1);
    const count = Math.max(3, Math.floor((half * 2) / 0.1));
    for (let n = 0; n < count; n += 1) cylinder(table, 0.018, width - 0.02, [-half + ((n + 0.5) * half * 2) / count, top - 0.018, 0], materials.stainless, 'Table roller', { axis: 'z', segments: 10 });
    [-1, 1].forEach((sx) => [-1, 1].forEach((sz) => box(table, [0.05, Math.max(0.02, top - 0.08), 0.05], [sx * (half - 0.05), Math.max(0.02, top - 0.08) / 2, sz * (width / 2 - 0.03)], materials.aluminium, 'Leg')));
  }

  /** Hooks over hanging units, cars under those nothing else carries. */
  carry() {
    this.hung = 0;
    let used = 0;
    const place = (item, kind, path, s) => {
      if (kind === 'overhead') { this.hang(item.product, path.pointAt(s).heading); return; }
      if (kind !== 'car') return;
      const car = this.cars[used] ?? (this.cars[used] = this.car());
      used += 1;
      const { root } = item.product;
      item.bottom ??= new THREE.Box3().setFromObject(root).min.y - this.root.getWorldPosition(new THREE.Vector3()).y;
      car.root.visible = true;
      car.set(root.position.x, root.position.z, Math.max(0.05, item.bottom));
    };
    this.copies.forEach((copy) => ['in', 'out'].forEach((side) => copy[side]?.items.forEach((item) => place(item, copy[side].kind, copy[side].path, item.shown))));
    this.merging.forEach((item) => place(item, this.after.kind, item.lane.path, item.lane.path.length - item.left));
    this.cars.slice(used).forEach((car) => { car.root.visible = false; });
    this.hooks.slice(this.hung).forEach((hook) => { hook.root.visible = false; });
  }

  /** The trolley and hook of a hanging unit, as the line's own rail has them (LineJoins.js). */
  hang(product, heading) {
    const height = (this.before ?? this.after).height ?? OVERHEAD.hookY;
    const hook = this.hooks[this.hung] ?? (this.hooks[this.hung] = createCarrier({ materials: this.materials, railY: height + OVERHEAD.railY - OVERHEAD.hookY, name: `${this.code} hook` }));
    if (!hook.root.parent) this.root.add(hook.root);
    this.hung += 1;
    const at = new THREE.Vector3(...(product.data?.hook ?? [0, 0, 0])).applyEuler(product.root.rotation).add(product.root.position);
    hook.root.visible = true;
    hook.set({ x: at.x, z: at.z, heading, hookY: at.y, turn: product.root.rotation.y - heading });
  }

  car() {
    const width = Math.max(this.before?.width ?? 0, this.after?.width ?? 0);
    const root = group(this.root, `${this.code} transfer car`);
    const length = Math.min(1.1, width * 1.2);
    roundedBox(root, [length, 0.1, width], [0, 0.1, 0], this.materials.frameDark, 'Car', 0.01, 1);
    [-1, 1].forEach((sx) => [-1, 1].forEach((sz) => cylinder(root, 0.045, 0.04, [sx * length * 0.36, 0.045, sz * width * 0.42], this.materials.rubber, 'Wheel', { axis: 'z', segments: 14 })));
    const lift = box(root, [length * 0.5, 1, width * 0.5], [0, 0.5, 0], this.materials.brushed, 'Lift');
    const deck = box(root, [length, 0.03, width], [0, 0, 0], this.materials.brushed, 'Deck');
    return {
      root,
      set(x, z, top) {
        root.position.set(x, 0, z);
        deck.position.y = top - 0.015;
        const tall = Math.max(0.01, top - 0.18);
        lift.scale.y = tall;
        lift.position.y = 0.15 + tall / 2;
      },
    };
  }

  // ---- the ports of the copies ------------------------------------------------------------------

  join(copy) {
    const { cycle } = copy.station;
    const mine = () => this.cycle.ports;
    const taken = (product) => {
      if (!product) return product;
      copy.held = product;
      copy.count = (copy.count ?? 0) + 1;
      // In hand once the whole pack is there, until its work is done or it went into the reject bin.
      if (copy.count >= this.packs) {
        copy.count = 0;
        copy.working += 1;
        if (this.packs === 1) {
          const { dispose } = product;
          product.dispose = () => { this.finished(copy, product); dispose.call(product); };
        }
      }
      return product;
    };
    cycle.ports = {
      input: {
        get waiting() { return mine().input.waiting; },
        take: () => taken(copy.in ? copy.in.front && copy.in.items.shift().product : mine().input.take()),
        standing: 0,
        places: copy.in?.kind === 'belt' ? copy.in.places : 0,
      },
      output: {
        ready: (...given) => {
          this.finished(copy);
          return copy.out ? copy.out.room : mine().output.ready(...given);
        },
        put: (product) => {
          this.finished(copy);
          if (copy.out) copy.out.add(product);
          else mine().output.put(product);
        },
        reject: () => this.finished(copy),
      },
    };
    if (copy.in) copy.in.standing = () => cycle.ports.input.standing;
  }

  /** The phases of the unit in hand are over: that machine has no work left but to hand it on. */
  finished(copy, product = null) {
    if (product && product !== copy.held) return;
    if (copy.working && copy.held) copy.working = Math.max(0, copy.working - 1);
    copy.held = null;
  }

  // ---- the units between the line and the copies --------------------------------------------------

  /** The copy the next unit goes to, or null while none has room for it. */
  choose() {
    if (this.pack) return this.pack.copy.in.room ? this.pack.copy : null;
    if (this.route) {
      const copy = this.copies[this.route()] ?? null;
      return copy?.in.room ? copy : null;
    }
    const load = (copy) => copy.in.items.length / this.packs + copy.working;
    return this.copies.filter((copy) => copy.in.room).sort((a, b) => load(a) - load(b))[0] ?? null;
  }

  split() {
    if (!this.before) return;
    for (let copy = this.choose(); copy; copy = this.choose()) {
      const product = this.cycle.ports.input.take();
      if (!product) return;
      copy.in.add(product);
      this.sent(product, this.copies.indexOf(copy));
      if (this.packs > 1) {
        this.pack ??= { copy, left: this.packs };
        this.pack.left -= 1;
        if (!this.pack.left) this.pack = null;
      }
    }
  }

  /** A unit has gone down the lane of a copy (the recorder listens here). */
  sent() {}

  /** A unit has driven in where the lanes come together. */
  back() {}

  /** What the copies have finished comes together: each drives in when it will be a pitch behind the one before it. */
  merge(time) {
    if (!this.after) return;
    const { speed, pitch } = this.after;
    let limit = 0;
    this.merging.forEach((item) => {
      item.left = Math.min(item.left, Math.max(item.left - speed * time, limit));
      limit = item.left + pitch;
      this.placeMerging(item);
    });
    const waiting = this.copies.filter((copy) => copy.out.front && (!this.nextOut || this.nextOut(copy.out.front.product))).sort((a, b) => a.out.front.since - b.out.front.since);
    // First come, first in: the copy with the longer way would else always be first when the line is full.
    for (const copy of waiting) {
      let last = null;
      this.merging.forEach((item) => { last = last === null ? item.left : Math.max(item.left, last + pitch); });
      if (last !== null && copy.out.merge < last + pitch - 1e-9) break;
      const { product, y } = copy.out.items.shift();
      this.merging.push({ product, y, left: copy.out.merge, lane: copy.out });
      this.back(product);
    }
    const [first] = this.merging;
    if (first && first.left <= 1e-6 && this.cycle.ports.output.ready(first.product)) {
      this.merging.shift();
      this.cycle.ports.output.put(first.product);
    }
  }

  placeMerging({ product, y, left, lane }) {
    const { x, z } = lane.path.pointAt(lane.path.length - left);
    product.root.position.set(x, y, z);
  }

  /** In pieces of at most PIECE seconds: fast play sends long frames, and a unit goes from lane to lane within one. */
  advance(time) {
    for (let left = time; left > 1e-9; left -= PIECE) this.move(Math.min(PIECE, left));
    gatesOf(this).forEach((gate) => gate.advance(time));
    this.carry();
  }

  move(time) {
    this.copies.forEach((copy) => {
      [copy.in, copy.out].forEach((lane) => {
        if (!lane) return;
        const moved = lane.advance(time);
        if (moved > 0) lane.strips?.forEach((strip) => strip.advance(moved));
      });
      if (copy.out?.front) copy.out.front.since ??= (this.turn = (this.turn ?? 0) + 1);
    });
    this.merge(time);
    this.split();
  }

  // ---- what the line asks of a station -----------------------------------------------------------

  startCycle() { this.cycle.running = true; this.copies.forEach(({ station }) => station.startCycle()); }

  setCycleSpeed(speed) { this.speed = speed; this.copies.forEach(({ station }) => station.setCycleSpeed(speed)); }

  resetCycle() {
    this.copies.forEach((copy) => {
      copy.in?.clear();
      copy.out?.clear();
      copy.working = 0;
      copy.held = null;
      copy.count = 0;
      copy.station.resetCycle();
      copy.station.gate?.reset();
    });
    this.merging.splice(0).forEach(({ product }) => product.dispose());
    Object.assign(this, { pack: null, turn: 0 });
    this.carry();
  }

  update(delta) {
    this.cycle.update(delta);
  }
}

/** The copies' cycles as one: their steps, their counts added up, and the line's ports. */
class GroupCycle {
  constructor(owner) {
    this.owner = owner;
    this.ports = { input: { waiting: 'Waiting', take: () => null }, output: { ready: () => false, put() {} } };
    this.on = false;
  }

  get sequencers() { return this.owner.copies.flatMap(({ station }) => sequencersOf(station.cycle)); }

  get running() { return this.on; }

  set running(on) {
    this.on = on;
    this.owner.copies.forEach(({ station }) => { station.cycle.running = on; });
  }

  get status() {
    const all = this.owner.copies.map(({ station }) => station.cycle.status);
    const lead = all.find(({ state }) => !QUIET.has(state)) ?? all[0];
    const sums = Object.fromEntries(COUNTERS.filter((key) => all.some((status) => status[key] !== undefined)).map((key) => [key, all.reduce((sum, status) => sum + (Number(status[key]) || 0), 0)]));
    return { ...lead, ...sums, step: all.map(({ step }, n) => `${LETTERS[n]}: ${step}`).join(' · ') };
  }

  update(delta) {
    this.owner.copies.forEach(({ station }) => station.update(delta));
    if (this.on) this.owner.advance(delta * (this.owner.speed ?? 1));
  }
}
