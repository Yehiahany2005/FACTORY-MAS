// The product in the studio (docs/planning/Scene and Review Plan.md, part 3): one stage of it on the
// turntable, whole or with its parts spread, with a see-through ghost of the whole one, a thin line
// from every part to its seat, and its three sizes. Where the parts go is worked out in spread.js.
//
//   const scene = new ProductScene(stage, product)      product: { id, size, stages } of the line's document
//   await scene.open(address)    a version of the product (its folder's address); null: not there
//   await scene.setStage(name, { sweep })    · scene.spreadTo(0..1, { now })  · scene.parts
//   scene.update(seconds)        every frame
//   scene.runtime                what the Editor Agent works on (PartEditor.js): { root, … }
import * as THREE from 'three';
import { SelectionHighlight } from '../../../engine/scene/SelectionHighlight.js';
import { bestStage, boxIn, partsOf, spreadOf } from './spread.js';

const smooth = (t) => t * t * (3 - 2 * t);
const clamp = (t) => Math.min(1, Math.max(0, t));
/** A round dot: points are squares by themselves. */
function dot() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 32;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.arc(16, 16, 11, 0, Math.PI * 2);
  ctx.fill();
  return new THREE.CanvasTexture(canvas);
}

const MOST_EDGES = 60_000; // corners of a mesh whose edges are still drawn on the ghost

/** One version of the product: its module, and a holder its stages are put in. */
function versionOf(module) {
  const root = new THREE.Group();
  root.name = 'Product';
  return {
    module, root, stationRoots: [], time: 0, latest: { running: false, status: { speed: 1 } },
    listen() {}, start() {}, reset() {}, setSpeed() {}, update() {}, hide() {}, async show() {},
  };
}

export class ProductScene {
  constructor(stage, { id, size, stages }) {
    Object.assign(this, { stage, id, size, stages: stages.map((one) => one.stage) });
    this.versions = new Map();
    this.spread = { now: 0, to: 0 };
    this.parts = [];
    this.moves = [];
    this.box = new THREE.Box3();
    this.tint = new SelectionHighlight({ color: 0x7ff5ec, opacity: 0.34 });
    this.ghost = new THREE.Group();
    this.ghostFill = new THREE.MeshBasicMaterial({ color: '#4fded4', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    this.ghostEdge = new THREE.LineBasicMaterial({ color: '#8ff2ea', transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
    this.lines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#7ff5ec', transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
    this.seats = new THREE.Points(new THREE.BufferGeometry(), new THREE.PointsMaterial({ color: '#7ff5ec', size: 9, map: dot(), sizeAttenuation: false, transparent: true, opacity: 0, depthTest: false, toneMapped: false }));
    this.lines.frustumCulled = this.seats.frustumCulled = false;
    this.rule = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#c9d2d8', transparent: true, opacity: 0.55, depthWrite: false, toneMapped: false }));
    this.rule.frustumCulled = false;
    this.around = new THREE.Group();
    this.around.add(this.ghost, this.lines, this.seats, this.rule);
    stage.marks.add(this.around);
  }

  // ---- Versions and stages ----------------------------------------------------------------------

  /** `stamp`: added to the address when the files there may be newer than the ones the browser knows. */
  async open(address, stamp = '') {
    const key = `${address}${stamp}`;
    if (!this.versions.has(key)) this.versions.set(key, versionOf(await import(/* @vite-ignore */ `${address}/product/index.js${stamp}`)));
    return this.versions.get(key);
  }

  /** The stage the page opens on: the last one of the product's own size, with parts to spread if it has any. */
  firstStage(runtime) {
    const stages = this.stages.map((stage) => ({ stage, box: this.measure(runtime, stage) }));
    return bestStage(stages, this.size);
  }

  make(runtime, stage) {
    const product = runtime.module.createProduct({ stage, serial: 1 });
    product.root.traverse((mesh) => {
      if (!mesh.isMesh) return;
      const clear = [mesh.material].flat().some((material) => material.transparent && material.opacity < 0.7);
      mesh.castShadow = !clear;
      mesh.receiveShadow = !clear;
    });
    return product;
  }

  measure(runtime, stage) {
    const product = this.make(runtime, stage);
    const box = boxIn(product.root, product.root);
    product.dispose?.();
    return box;
  }

  /** The parts of every stage up to this one, for the cards. */
  history(upTo = this.stageName) {
    return this.stages.slice(0, this.stages.indexOf(upTo) + 1).map((stage) => {
      const product = this.make(this.runtime, stage);
      const parts = partsOf(product.root).map(({ name, box }) => ({ name, box }));
      product.dispose?.();
      return { stage, parts };
    });
  }

  /** A version put in place of the one shown, at the same stage and as far spread. */
  async use(runtime) {
    this.runtime = runtime;
    this.put(this.stageName ?? this.firstStage(runtime), { keep: true });
  }

  async setStage(name, { sweep = true } = {}) {
    if (name === this.stageName && this.product) return;
    const { stay, before } = this.put(name, { sweep: sweep && Boolean(this.product) });
    if (!stay) return;
    this.busy = true;
    await this.stage.sweep(stay, this.holder, this.whole);
    before?.dispose?.();
    this.busy = false;
  }

  /**
   * Builds this stage, its middle over the turntable's and its lowest point on it. `sweep`: the one
   * there now stays in the picture, in a group of its own, until the new one has grown through it.
   */
  put(name, { keep = false, sweep = false } = {}) {
    this.highlight([]);
    if (!keep) this.spread = { now: 0, to: 0 };
    const { root } = this.runtime;
    const before = this.product;
    const stay = sweep ? new THREE.Group() : null;
    if (stay) {
      stay.position.copy(this.holder.position);
      stay.add(...root.children);
    }
    this.stageName = name;
    this.product = this.make(this.runtime, name);
    this.parts = partsOf(this.product.root);
    this.moves = spreadOf(this.parts);
    this.seatsAt = this.parts.map(({ box }) => box.getCenter(new THREE.Vector3()));
    this.homes = this.parts.map(({ objects }) => objects.map((object) => {
      // A move in the product's own frame, as the part's parent sees it.
      this.product.root.updateMatrixWorld(true);
      const inverse = new THREE.Matrix4().copy(object.parent.matrixWorld).invert().multiply(this.product.root.matrixWorld);
      return { object, at: object.position.clone(), turn: new THREE.Matrix3().setFromMatrix4(inverse) };
    }));
    const whole = boxIn(this.product.root, this.product.root);
    const centre = whole.getCenter(new THREE.Vector3());
    this.offset = new THREE.Vector3(-centre.x, -whole.min.y, -centre.z);
    this.whole = whole.clone().translate(this.offset);
    this.closed = this.whole.clone();
    this.product.root.position.copy(this.offset);
    root.clear();
    root.add(this.product.root);
    const lift = new THREE.Group();
    lift.add(root);
    this.holder = lift;
    this.buildGhost();
    if (stay) this.stage.fit(this.whole);
    else this.stage.show(lift, this.whole);
    this.applySpread(true);
    this.onStage?.(name);
    return { stay, before };
  }

  buildGhost() {
    this.ghost.clear();
    if (this.parts.length < 2) return;
    const product = this.make(this.runtime, this.stageName);
    product.root.position.copy(this.offset);
    const edges = [];
    product.root.traverse((mesh) => {
      if (!mesh.isMesh) return;
      mesh.castShadow = mesh.receiveShadow = false;
      const corners = mesh.geometry.attributes.position.count;
      mesh.material = this.ghostFill;
      if (corners < MOST_EDGES) edges.push(mesh);
    });
    edges.forEach((mesh) => mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry, 32), this.ghostEdge)));
    this.ghost.add(product.root);
  }

  // ---- Spreading --------------------------------------------------------------------------------

  get canSpread() {
    return this.parts.length > 1;
  }

  spreadTo(amount, { now = false } = {}) {
    this.spread.to = this.canSpread ? clamp(amount) : 0;
    if (now) this.spread.now = this.spread.to;
    this.applySpread(true);
  }

  /** How far part `i` is at this moment: one after another, the outer ones last. */
  shareOf(i) {
    const late = 0.28 * (i / Math.max(1, this.parts.length - 1));
    return smooth(clamp(this.spread.now * 1.28 - late));
  }

  applySpread(force = false) {
    const amount = this.spread.now;
    const box = new THREE.Box3();
    const from = [];
    const seats = [];
    this.parts.forEach((part, i) => {
      const move = this.moves[i].clone().multiplyScalar(this.shareOf(i));
      this.homes[i].forEach(({ object, at, turn }) => object.position.copy(at).add(move.clone().applyMatrix3(turn)));
      box.union(part.box.clone().translate(move));
      if (this.moves[i].lengthSq() < 1e-10) return;
      const seat = this.seatsAt[i].clone().add(this.offset);
      const now = seat.clone().add(move);
      from.push(...seat.toArray(), ...now.toArray());
      seats.push(...seat.toArray());
    });
    if (box.isEmpty()) return;
    box.translate(this.offset);
    // What goes down needs room under it: the whole thing rises off the turntable.
    const lift = -Math.min(0, box.min.y) + smooth(clamp(amount)) * this.whole.getSize(new THREE.Vector3()).length() * 0.045;
    this.holder.position.y = lift;
    this.around.position.y = lift;
    this.closed.copy(box).translate(new THREE.Vector3(0, lift, 0));
    this.lines.geometry.setAttribute('position', new THREE.Float32BufferAttribute(from, 3));
    this.seats.geometry.setAttribute('position', new THREE.Float32BufferAttribute(seats, 3));
    const seen = smooth(clamp(amount * 1.4));
    this.ghostFill.opacity = 0.05 * seen;
    this.ghostEdge.opacity = 0.2 * seen;
    this.lines.material.opacity = 0.5 * seen;
    this.seats.material.opacity = 0.9 * seen;
    this.ghost.visible = this.lines.visible = this.seats.visible = seen > 0.002;
    if (force || this.spread.now !== this.spread.to) {
      this.stage.setPlace(this.closed);
      this.stage.follow(this.closed);
    }
  }

  // ---- Its three sizes --------------------------------------------------------------------------

  /** The size lines, always on the side the camera is on; → where each number stands. */
  sizes() {
    const { min, max } = this.whole;
    const size = this.whole.getSize(new THREE.Vector3());
    const gap = size.length() * 0.075;
    const tick = size.length() * 0.012;
    const view = this.stage.camera.position.clone().sub(this.stage.controls.target);
    const [sx, sz] = [view.x >= 0 ? 1 : -1, view.z >= 0 ? 1 : -1];
    const x = sx > 0 ? max.x + gap : min.x - gap;
    const z = sz > 0 ? max.z + gap : min.z - gap;
    const y = 0.002 * size.length();
    // The height stands at the corner that is seen at the edge of the picture.
    const side = Math.abs(view.x) > Math.abs(view.z) ? { x: sx > 0 ? min.x : max.x, z } : { x, z: sz > 0 ? min.z : max.z };
    const at = [
      { axis: 'x', from: new THREE.Vector3(min.x, y, z), to: new THREE.Vector3(max.x, y, z), tick: new THREE.Vector3(0, 0, tick), value: size.x },
      { axis: 'z', from: new THREE.Vector3(x, y, min.z), to: new THREE.Vector3(x, y, max.z), tick: new THREE.Vector3(tick, 0, 0), value: size.z },
      { axis: 'y', from: new THREE.Vector3(side.x, 0, side.z), to: new THREE.Vector3(side.x, max.y, side.z), tick: Math.abs(view.x) > Math.abs(view.z) ? new THREE.Vector3(0, 0, tick) : new THREE.Vector3(tick, 0, 0), value: size.y },
    ];
    const points = at.flatMap(({ from, to, tick: t }) => [from, to, from.clone().sub(t), from.clone().add(t), to.clone().sub(t), to.clone().add(t)]).flatMap((point) => point.toArray());
    this.rule.geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    const shown = this.busy ? 0 : 1 - clamp(this.spread.now * 5);
    this.rule.material.opacity = 0.5 * shown;
    this.rule.visible = shown > 0.01;
    return at.map(({ axis, from, to, value }) => ({ axis, value, shown, ...this.stage.onScreen(from.clone().lerp(to, 0.5)) }));
  }

  // ---- Pointing ---------------------------------------------------------------------------------

  /** The part an object belongs to (its place in `parts`), or -1. */
  partAt(object) {
    for (let node = object; node; node = node.parent) {
      const found = this.parts.findIndex(({ objects }) => objects.includes(node));
      if (found >= 0) return found;
    }
    return -1;
  }

  highlight(indices) {
    const key = indices.join();
    if (key === this.lit) return;
    this.lit = key;
    this.tint.set(indices.flatMap((i) => this.parts[i]?.objects ?? []));
  }

  update(seconds) {
    const { spread } = this;
    if (!this.product) return;
    if (spread.now !== spread.to) {
      const step = (spread.to - spread.now) * (1 - Math.exp(-seconds * 4.2));
      spread.now = Math.abs(spread.to - spread.now) < 0.002 ? spread.to : spread.now + step;
      this.applySpread(true);
    }
  }

  leave() {
    this.highlight([]);
    this.around.visible = false;
  }

  enter() {
    this.around.visible = true;
    if (this.product) this.stage.show(this.holder, this.closed);
  }
}
