/*
 * Follows the document while the station runs (docs/planning/Documents and ReviewFixer
 * Improvements.md, 2.1): does each step take the time the document gives it, is the product where
 * the document says when a step starts and ends, does what should hold it touch it then, and are the
 * product and the machines as big as the document says? Part of check-contact.mjs. Plain code, no AI.
 *
 *   const watch = new TimetableWatch(root, spec);
 *   watch.look(time, status);            after every update
 *   watch.finish() → { findings, steps, unchecked, timeline }
 *
 * Its findings: { kind: time | place | held | size, where, with, what, time, from, to, step, … }.
 * `time` is kept apart from the others: a late step is a matter of timing, and its product is still
 * looked for at the start and the end the station itself shows, never at a fixed second.
 * `steps`: how long each step lasted, by the name the station shows, so that a fix that changes the
 * station's rhythm is seen (problems.mjs). `timeline`: the steps with their moments, which say when to
 * take a picture (src/verify/Moments.js). `unchecked`: the steps the station shows under other names.
 *
 * Older documents don't say where the product is (`movement`): for those only times and sizes are looked at.
 */
import * as THREE from 'three';
import { movesOf, tracksMovement } from '../../src/spec/checkMovement.js';
import { between, solid } from '../editor/contact.mjs';

export const TIMES = Object.freeze({
  late: 0.5, // seconds a step may differ from the document…
  share: 0.15, // …or this share of it, whichever is more
  place: 0.03, // metres the product may be from where the document puts it
  hold: 0.015, // metres between the product and what holds it
  sizes: 10, // seconds between two looks at the sizes
  pieceShare: 0.1, // a solid piece: how far each side may be off…
  pieceSize: 0.02, // …and at least this many metres
  rough: 1.8, // everything else, whose size is only its envelope: how many times too long or too short
});

const WAITS = /^(WAITING|HOLDING|IDLE|BLOCKED|STARVED)/;
const ROBOT = /robot|arm|scara|gantry/i;
const round = (value, digits = 2) => Number(value.toFixed(digits));
const seconds = (value) => `${round(value, 1)} s`;
const shown = (object, root) => { for (let node = object; node; node = node.parent) { if (!node.visible) return false; if (node === root) return true; } return false; };
const spoken = (name) => String(name).replace(/_/g, ' ');

function meshesOf(object) {
  const list = [];
  object.traverseVisible((mesh) => {
    if (!mesh.isMesh || !mesh.geometry?.attributes.position?.count) return;
    if (!mesh.isInstancedMesh) { list.push(mesh); return; }
    for (let at = 0; at < Math.min(mesh.count, 300); at += 1) {
      const matrixWorld = new THREE.Matrix4();
      mesh.getMatrixAt(at, matrixWorld);
      list.push({ id: `${mesh.id}#${at}`, geometry: mesh.geometry, matrixWorld: matrixWorld.premultiply(mesh.matrixWorld) });
    }
  });
  return list;
}

/** How big an object is along its own axes, whichever way it is turned. */
function sizeOf(object) {
  const back = object.matrixWorld.clone().invert();
  const box = new THREE.Box3();
  const one = new THREE.Box3();
  meshesOf(object).forEach((mesh) => {
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    box.union(one.copy(mesh.geometry.boundingBox).applyMatrix4(back.clone().multiply(mesh.matrixWorld)));
  });
  const scale = new THREE.Vector3().setFromMatrixScale(object.matrixWorld);
  return box.isEmpty() ? null : box.getSize(new THREE.Vector3()).multiply(scale).toArray();
}

const sortedSides = (size) => [...size].sort((a, b) => b - a);
const metres = (size) => `${size.map((value) => round(value)).join(' × ')} m`;

export class TimetableWatch {
  constructor(root, spec) {
    this.root = root;
    this.spec = spec;
    this.on = Array.isArray(spec?.process?.steps) && Array.isArray(spec?.products);
    this.spells = []; // { label, from, to, waits }: what the station showed, one after the other
    this.found = new Map();
    this.nextSizes = 0;
    this.nearest = new Map(); // product, part or machine → the look at which it came nearest to its size
    if (!this.on) return;
    // A name may come back in a document ('Gripper rising' after each part): the steps are followed in order.
    this.steps = new Map();
    spec.process.steps.forEach((step, i) => this.steps.set(step.name, [...(this.steps.get(step.name) ?? []), { step, i }]));
    this.at = -1;
    this.moves = tracksMovement(spec) ? movesOf(spec).moves : null;
    this.holders = new Map((spec.equipment ?? []).flatMap((item) => [...(item.pieces ?? []).map(({ id }) => [id, item.id]), ...(item.tools ?? []).map(({ id }) => [id, item.id])]));
    this.last = null;
  }

  look(time, status) {
    if (!this.on) return;
    const own = 'machine1_state' in status ? 'machine1_' : '';
    const label = String(status[`${own}step`] ?? status.step ?? '');
    const waits = WAITS.test(status[`${own}state`] ?? status.state ?? '');
    const spell = this.spells.at(-1);
    if (!spell || spell.label !== label || spell.waits !== waits) {
      if (spell) this.boundary('end', spell, time);
      const next = { label, waits, from: spell ? spell.to : 0, to: time, known: this.stepAfter(this.at, label) };
      if (next.known) this.at = next.known.i;
      this.spells.push(next);
      this.boundary('start', next, time);
    } else spell.to = time;
    if (this.moves) this.last = this.places();
    if (time >= this.nextSizes) { this.nextSizes = time + TIMES.sizes; this.lookAtSizes(); }
  }

  /** The document's step of that name: the next one after step `at`, else the first (a new unit). */
  stepAfter(at, label) {
    const those = this.steps.get(label);
    return those && (those.find(({ i }) => i > at) ?? those[0]);
  }

  named(name) {
    const list = [];
    this.root.traverse((object) => { if (object.name === name && shown(object, this.root)) list.push(object); });
    return list;
  }

  /** Where everything that moves in the document stood after an update, in the station's own space. */
  places() {
    this.root.updateMatrixWorld(true);
    const back = this.root.matrixWorld.clone().invert();
    const names = new Set(this.moves.filter(Boolean).map(({ what }) => what));
    const places = new Map([...names].map((name) => [name, []]));
    this.root.traverse((object) => { if (names.has(object.name) && shown(object, this.root)) places.get(object.name).push({ object, at: new THREE.Vector3().setFromMatrixPosition(object.matrixWorld).applyMatrix4(back) }); });
    return places;
  }

  /** A step starts or ends: is the product where the document puts it, and does what holds it touch it? */
  boundary(side, spell, time) {
    const { known } = spell;
    const move = known && this.moves?.[known.i];
    if (!move) return;
    const wanted = new THREE.Vector3(...(side === 'start' ? move.from : move.to));
    // One update earlier counts as well: the step changes somewhere between the two.
    const near = [this.last, this.places()].flatMap((places) => places?.get(move.what) ?? [])
      .map((one) => ({ ...one, gap: one.at.distanceTo(wanted) })).sort((a, b) => a.gap - b.gap)[0];
    const when = side === 'start' ? 'when it starts' : 'when it ends';
    const note = (kind, other, what, more = {}) => {
      const key = `${kind}|${known.step.id}|${side}|${other ?? ''}`;
      const before = this.found.get(key);
      if (before) { before.to = round(time, 1); before.times += 1; return; }
      this.found.set(key, { kind, where: move.what, with: other, what, time: round(time, 1), from: round(time, 1), to: round(time, 1), step: spell.label, stepId: known.step.id, times: 1, ...more });
    };
    if (!near) { note('place', null, `${spoken(move.what)} isn't there ${when}: “${spell.label}”`); return; }
    if (near.gap > TIMES.place) {
      const [x, y, z] = near.at.toArray().map((value) => round(value));
      note('place', null, `${spoken(move.what)} is ${near.gap < 1 ? `${Math.round(near.gap * 1000)} mm` : `${round(near.gap)} m`} from where the document puts it ${when}: “${spell.label}”`, { mm: Math.round(near.gap * 1000), at: [x, y, z], wanted: wanted.toArray().map((value) => round(value)) });
      return;
    }
    const product = meshesOf(near.object).map(solid);
    (side === 'start' ? move.heldBy.start : move.heldBy.end).forEach((id) => {
      if (['worker', 'gravity'].includes(id)) return;
      // The piece itself when it is drawn under its own name, else the machine it belongs to.
      const things = this.named(id).length ? this.named(id) : this.named(this.holders.get(id));
      if (!things.length) return;
      const others = things.flatMap(meshesOf).map(solid);
      const around = product.reduce((box, one) => box.union(one.box), new THREE.Box3()).expandByScalar(TIMES.hold);
      const holds = others.some((other) => other.box.intersectsBox(around) && product.some((one) => { const { gap, depth } = between(one, other, TIMES.hold); return depth > 0 || gap < TIMES.hold; }));
      if (!holds) note('held', id, `${spoken(id)} should hold ${spoken(move.what)} ${when}, but doesn't touch it: “${spell.label}”`, { at: near.at.toArray().map((value) => round(value, 3)) });
    });
  }

  /**
   * A machine's solid pieces are measurements: one that is off is a fault. The size of anything else is
   * only its envelope, loosely written, so there a big difference is a hint for the reviewer.
   */
  lookAtSizes() {
    this.root.updateMatrixWorld(true);
    const note = (key, more) => { const before = this.nearest.get(key); if (!before || more.off < before.off) this.nearest.set(key, more); };
    const longest = (size) => Math.max(...size);
    const { equipment = [], products } = this.spec;
    equipment.flatMap((item) => item.pieces ?? []).forEach((piece) => this.named(piece.id).forEach((object) => {
      const wanted = sortedSides(piece.size);
      // The piece may have small things on it under the same name: one of its meshes is enough.
      const meshes = [];
      object.traverseVisible((mesh) => { if (mesh.isMesh && !mesh.isInstancedMesh) meshes.push(mesh); });
      [object, ...meshes].map(sizeOf).filter(Boolean).forEach((size) => note(`piece|${piece.id}`, { off: Math.max(...sortedSides(size).map((side, i) => Math.max(0, Math.abs(side - wanted[i]) - Math.max(TIMES.pieceSize, wanted[i] * TIMES.pieceShare)))), id: piece.id, size, wanted: piece.size, sure: true }));
    }));
    [...equipment.filter(({ kind, id }) => !ROBOT.test(`${kind} ${id}`)), ...products.flatMap(({ parts }) => parts)].filter(({ size }) => size).forEach((item) => {
      const size = this.named(item.id).slice(0, 1).map(sizeOf)[0];
      if (!size) return;
      const ratio = longest(size) / longest(item.size);
      note(`rough|${item.id}`, { off: Math.max(ratio, 1 / ratio) > TIMES.rough ? 1 : 0, id: item.id, size, wanted: item.size, sure: false });
    });
  }

  /** How long the steps took, against the document. A run of steps the station names differently is judged as one. */
  times() {
    // The first and the last spell may be cut off; a wait is nobody's step.
    const spells = this.spells.slice(0, -1).filter(({ waits }) => !waits).map((one) => ({ ...one, length: one.to - one.from }));
    const steps = this.spec.process.steps;
    const list = [];
    const judge = (names, wanted, taken, first) => {
      if (Math.abs(taken - wanted) <= Math.max(TIMES.late, wanted * TIMES.share) && !(wanted >= 0.3 && taken < wanted / 2)) return;
      list.push({ key: names.map(({ id }) => id).join('+'), names, wanted, taken, first });
    };
    let before = null; // the last step seen under its own name
    spells.forEach((spell, at) => {
      const { known } = spell;
      if (!known) return;
      judge([known.step], known.step.duration, spell.length, spell);
      if (before && known.i > before.i + 1) {
        const missing = steps.slice(before.i + 1, known.i);
        const others = spells.slice(before.at + 1, at);
        if (others.length && !missing.some(({ onlyFor, standAloneOnly }) => onlyFor || standAloneOnly)) judge(missing, missing.reduce((sum, { duration }) => sum + duration, 0), others.reduce((sum, { length }) => sum + length, 0), others[0]);
      }
      before = { i: known.i, at };
    });
    return list;
  }

  finish() {
    if (!this.on) return { findings: [], steps: {}, unchecked: [], timeline: [] };
    const findings = [...this.found.values()];
    const late = new Map();
    this.times().forEach((one) => { const known = late.get(one.key); if (!known || Math.abs(one.taken - one.wanted) > Math.abs(known.taken - known.wanted)) late.set(one.key, one); });
    late.forEach(({ key, names, wanted, taken, first }) => {
      const label = names.length > 1 ? `“${names[0].name}” to “${names.at(-1).name}”` : `“${names[0].name}”`;
      findings.push({ kind: 'time', where: key, with: null, what: `${label} takes ${seconds(taken)}, the document says ${seconds(wanted)}`, time: round(first.from, 1), from: round(first.from, 1), to: round(first.to, 1), step: first.label, off: round(taken - wanted) });
    });
    this.nearest.forEach(({ off, id, size, wanted, sure }) => { if (off > 0) findings.push({ kind: 'size', where: id, with: null, what: `${spoken(id)} is ${metres(size)}, the document says ${metres(wanted)}`, time: 5, from: 0, to: 0, step: null, confirmed: sure }); });
    const steps = {};
    this.spells.slice(0, -1).filter(({ waits }) => !waits).forEach(({ label, from, to }) => { (steps[label] ??= []).push(round(to - from)); });
    return { findings: findings.map((one) => ({ confirmed: true, ...one })), steps, unchecked: this.spec.process.steps.filter(({ name }) => !(name in steps)).map(({ id }) => id), timeline: this.spells.filter(({ waits, label }) => label && !waits).slice(0, 400).map(({ label, from, to, known }) => ({ id: known?.step.id ?? null, label, from: round(from), to: round(to) })) };
  }
}
