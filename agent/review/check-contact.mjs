/*
 * The contact check (docs/planning/Scene and Review Plan.md, step 1): plays a station's whole cycle
 * without drawing and measures what no picture shows for certain. Plain code, no AI, free.
 *
 *   node agent/review/check-contact.mjs <station folder> [--seconds 900] [--json <file>]
 *
 * It finds (each finding: { kind, where, with, what, time, from, to, mm, at, confirmed }):
 *   through   one thing passes through another
 *   floating  a part, a hook or a piece of equipment touches nothing that stands on the floor
 *   jump      a part is somewhere else from one frame to the next
 *   pop       a part appears on, or disappears from, the product or thin air
 *   idle      a robot stands still for more than 15 s while another one works. Code can't tell whether
 *             there was work for it, so this is only a hint for the reviewer, never confirmed
 * and against the document (timetable-watch.mjs):
 *   time      a step takes longer or shorter than the document says
 *   place     the product isn't where the document puts it when a step starts or ends
 *   held      what should hold it then doesn't touch it
 *   size      the product, a part or a machine isn't as big as the document says
 * Below the floor, out of reach and arm flips are already in src/verify/StationChecks.js.
 *
 * Right as they are, and not reported: parts of one machine in each other (a rod in its cylinder),
 * things that always touch (a trolley on its rail, a gun on its wrist), parts of the finished
 * product in each other (an axle in its fork), a cutting tool in its work, fingers on the part they
 * hold, what the document itself says goes into or presses on the product (a piece's `enters`, `holds`), and what bends or is only an effect (curtains, hoses, sparks).
 *
 * Every contact is looked at twice a second, and what moves (a part, a robot) at every 25 mm of its
 * way in between, so that nothing passes through something unseen between two looks.
 *
 * Every finding is measured again in finer steps (0.0125 s) before it is reported as confirmed: more
 * than 4 mm deep in at least two steps running. However short it is, it is settled there.
 *
 * The generated code runs in this process, so on a build this script only runs inside the sandbox
 * (scripts/verify-station.mjs --review starts it).
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as THREE from 'three';
import { robotOf } from '../../src/station/kit/Robots.js';
import { between, isClosed, joined, solid } from '../editor/contact.mjs';
import { openStation } from '../editor/run-line.mjs';
import { TimetableWatch } from './timetable-watch.mjs';

export const LIMITS = Object.freeze({
  step: 0.05, // seconds an update moves the station
  look: 0.5, // seconds between two looks at every contact
  stride: 0.025, // metres something moves before it is looked at again, between two of those looks
  fine: 0.0125, // seconds between two looks when a finding is measured again; the station moves in these steps too
  found: 6, // mm deep: looked at again
  confirmed: 4, // mm deep in the finer look: real
  held: 12, // mm a finger may close into the part it holds (a shaped jaw)
  fit: 10, // mm two parts of the product that end up joined may be in each other
  touch: 8, // mm: a part nearer than this to something touches it
  joined: 35, // mm: two pieces of equipment nearer than this count as joined
  joints: 2.5, // seconds between two looks at what the equipment hangs together with
  support: 0.2, // seconds between two looks at what holds each part
  floats: 0.35, // seconds a part floats before it is reported
  tips: 0.12, // how far past its last support a part's middle may be, of its length
  jump: 0.25, // metres in one update
  idle: 15, // seconds a robot stands still
  units: 2, // units to see leave
});

// Effects and markings have no body, and curtains and hoses bend out of the way.
const NO_BODY = /\b(weld|bead|glow|arc|spark|flame|spray cone|cone|mist|light|beam ray|laser|led|lamp|marking|outline|label|sticker|decal|stripes?|curtain|hose|cable|brush|film|foil|smoke|steam|chips?|swarf|shavings?|sawdust|droplets?|drops?|drip|solution|liquid|water|fluid|bath|granulate|powder|fitting)s?\b/i;
// Put on the product by a step, not brought from somewhere.
const APPLIED = /text|print|tape|film|label|sticker|wrap|seal|glue|coat|paint|stripe|tag|logo|mask|weld|bead|hole|mark/i;
const CUTS = /\b(blade|saw|drill|mill|cutter|reamer|needle|punch|knife|bit)\b/i;
const DRIVES = /driver|screw|torque|nutrunner|socket/i;
const HOLDS = /finger|jaw|pad|grip|cup|clamp|suction|vacuum|magnet|claw|prong|hook|hanger|chuck|vice|collet|pin|fork|cradle|strap|sling/i;
const FINGER = /finger|jaw|pad|grip|cup|clamp|suction|magnet|claw|prong/i;
const RIDES = /trolley|carriage|shuttle|slider|carrier/i;
const TRACKS = /rail|beam|track|guide/i;
const FLOOR = 0.02; // metres: standing on the floor

const seconds = (value) => Number(value.toFixed(1));
/** ShippingLabel → Shipping Label: each word of a name counts by itself. */
const apart = (name) => name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ');
const spoken = (name) => name.replace(/_/g, ' ');

/** The names the spec gives the product, its parts and what carries them. */
export function productNames(spec) {
  return new Set((spec?.products ?? []).flatMap((product) => [product.id, product.carrier?.id, ...(product.containers ?? []).map(({ id }) => id), ...(product.parts ?? []).map(({ id }) => id)]).filter(Boolean));
}

/** Everything the checks need to know of the scene, moment by moment. */
class Scene {
  constructor(root, spec) {
    this.root = root;
    this.products = productNames(spec);
    this.whole = new Set((spec?.products ?? []).map(({ id }) => id));
    this.fits = new Map((spec?.equipment ?? []).flatMap(({ pieces = [] }) => pieces).filter(({ enters, holds }) => enters || holds === 'clamps' || holds === 'nests').map((piece) => [piece.id, piece]));
    this.steps = new Map(); // a part → how far it moved in the last update
    this.known = new Map();
  }

  /** What a mesh belongs to: { kind: part | hand | robot | machine, body, name, piece, instance }. */
  of(mesh) {
    let chain = this.known.get(mesh);
    if (chain && chain.parents.every((parent, at) => (chain.nodes[at].parent === parent))) return chain;
    const nodes = [];
    for (let node = mesh; node && node !== this.root; node = node.parent) nodes.push(node);
    const top = nodes.at(-1);
    const piece = nodes.find((node) => this.products.has(node.name)) ?? null;
    const instance = nodes.findLast((node) => this.whole.has(node.name)) ?? piece;
    const arm = nodes.find((node) => robotOf(node)) ?? null;
    const robot = arm && robotOf(arm);
    const inHand = Boolean(robot?.tool && nodes.includes(robot.tool));
    const names = nodes.map((node) => node.name).filter(Boolean);
    chain = {
      nodes,
      parents: nodes.map((node) => node.parent),
      top,
      piece,
      instance,
      arm,
      inHand,
      kind: piece ? 'part' : inHand ? 'hand' : arm ? 'robot' : 'machine',
      body: piece ?? arm ?? top,
      name: names[0] ?? '?',
      path: names.slice(0, 3).reverse().join(' › '),
      hollow: Array.isArray(mesh.material) && mesh.material.some((one) => !one.visible || one.opacity === 0),
      noBody: names.slice(0, 2).some((name) => NO_BODY.test(apart(name))) || Boolean(mesh.userData.floor),
    };
    this.known.set(mesh, chain);
    return chain;
  }

  /**
   * A contact the document asks for: a jaw on the part it clamps, a spigot in its hole. A piece that
   * enters may only do so along the way the document gives: a rim pushed sideways through its spigot is a fault.
   */
  isFit(a, b, depth) {
    const [part, other] = a.kind === 'part' ? [a, b] : [b, a];
    if (!this.fits.size || part.kind !== 'part' || other.kind === 'part') return false;
    const piece = other.nodes.map((node) => this.fits.get(node.name)).find(Boolean);
    if (!piece) return false;
    if (piece.enters && part.nodes.some((node) => node.name === piece.enters.what)) {
      const step = part.nodes.map((node) => this.steps.get(node)).find(Boolean) ?? [0, 0, 0];
      const across = Math.hypot(...step.filter((_, axis) => axis !== { x: 0, y: 1, z: 2 }[piece.enters.along]));
      return across <= Math.max(0.001, Math.hypot(...step) * 0.2);
    }
    return Boolean(piece.holds) && depth <= LIMITS.held;
  }

  instance(object, at) {
    const key = `${object.id}#${at}`;
    this.instances ??= new Map();
    if (!this.instances.has(key)) this.instances.set(key, { id: key, geometry: object.geometry, matrixWorld: new THREE.Matrix4(), of: object });
    const one = this.instances.get(key);
    object.getMatrixAt(at, one.matrixWorld);
    one.matrixWorld.premultiply(object.matrixWorld);
    return one;
  }

  /** The meshes there are to see; `all` with effects and glass, which hold nothing but do join things. */
  meshes({ all = false } = {}) {
    this.root.updateMatrixWorld(true);
    const list = [];
    const visit = (object) => {
      if (!object.visible) return;
      if (all && object.isInstancedMesh && object.geometry?.attributes.position?.count) {
        // Many of one thing drawn at once (rollers, bolts): each is something others can hang on.
        for (let at = 0; at < Math.min(object.count, 300); at += 1) list.push(this.instance(object, at));
      } else if (object.isMesh && !object.isInstancedMesh && object.geometry?.attributes.position?.count) {
        const material = Array.isArray(object.material) ? object.material[0] : object.material;
        if (all || (!(material?.transparent && material.opacity < 0.6) && !this.of(object).noBody)) list.push(object);
      }
      object.children.forEach(visit);
    };
    visit(this.root);
    return list;
  }
}

const shownIn = (object, root) => { for (let node = object; node; node = node.parent) { if (!node.visible) return false; if (node === root) return true; } return false; };

function middleOf(mesh) {
  if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
  return mesh.geometry.boundingBox.getCenter(new THREE.Vector3()).applyMatrix4(mesh.matrixWorld);
}

const poseOf = (mesh) => mesh.matrixWorld.elements.map((value) => Math.round(value * 1e4)).join();

/** Meshes whose boxes come near each other: a sweep along X instead of every pair. */
function nearPairs(solids, near, visit) {
  const order = [...solids].sort((a, b) => a.box.min.x - b.box.min.x);
  for (let i = 0; i < order.length; i += 1) {
    const a = order[i];
    for (let j = i + 1; j < order.length && order[j].box.min.x <= a.box.max.x + near; j += 1) {
      const b = order[j];
      if (a.box.min.y > b.box.max.y + near || b.box.min.y > a.box.max.y + near || a.box.min.z > b.box.max.z + near || b.box.min.z > a.box.max.z + near) continue;
      visit(a, b);
    }
  }
}

/** The same, only for the pairs with one of `movers` in them: few things move, and many stand still. */
function nearMovers(solids, movers, visit) {
  const meets = (a, b) => a.min.x <= b.max.x && b.min.x <= a.max.x && a.min.y <= b.max.y && b.min.y <= a.max.y && a.min.z <= b.max.z && b.min.z <= a.max.z;
  // First what comes near them all together, then one by one.
  const around = new THREE.Box3();
  movers.forEach(({ box }) => around.union(box));
  const near = solids.filter(({ box }) => meets(box, around));
  const list = [...movers];
  list.forEach((a, i) => near.forEach((b) => { if (a.info.body !== b.info.body && meets(a.box, b.box) && !(movers.has(b) && list.indexOf(b) < i)) visit(a, b); }));
}

/** The name findings are kept under: the same fault on machine A, B and C, or 1, 2 and 3, is one. */
const family = (name) => name.replace(/(?<=[a-z_ ])[A-H]$|\d+/g, '#');

const nameOf = (info) => (info.kind === 'part' ? info.piece.name : info.body.name || info.name);

const isCutting = (info) => { const names = [info.name, ...info.nodes.slice(0, 3).map((node) => node.name)].join(' '); return CUTS.test(names) && !DRIVES.test(names) && !/hood|guard|cabinet|frame|stand|body|motor|housing/i.test(info.name); };

/** Why two overlapping meshes are right as they are, or null. `held`: the part is in this hand. */
function rightAsItIs(a, b, depth) {
  // An open carton is drawn as a box without a lid: what is in it isn't in its cardboard.
  if ((a.hollow || b.hollow) && a.kind !== 'robot' && b.kind !== 'robot') return 'in an open box';
  // One machine, or one robot, in itself: rods in cylinders, slides on guides.
  if (a.kind !== 'part' && b.kind !== 'part' && a.body === b.body) return 'one machine';
  if (a.kind === 'machine' && b.kind === 'machine' && [[a, b], [b, a]].some(([ride, track]) => RIDES.test(ride.path) && TRACKS.test(track.path) && !/post|column|bracket/i.test(track.path))) return 'on its rail';
  if (a.kind === 'part' && b.kind === 'part') return a.piece === b.piece ? 'one part' : null;
  if ([[a, b], [b, a]].some(([tool, work]) => work.kind !== 'robot' && work.kind !== 'hand' && tool.kind !== 'part' && isCutting(tool))) return 'a tool in its work';
  const [part, other] = a.kind === 'part' ? [a, b] : [b, a];
  if (part.kind === 'part' && other.kind === 'hand' && FINGER.test(other.path) && !/body|flange|rail/i.test(other.name) && depth <= LIMITS.held) return 'fingers';
  return null;
}

class ContactRun {
  constructor(scene) {
    this.scene = scene;
    this.poses = new Map();
    this.pairs = new Map(); // mesh pair → its last measured gap/depth, kept while neither moves against the other
    this.through = new Map();
    this.together = new Map(); // two bodies → how often both were there, and touching
    this.seen = new Map(); // a body → how often it was there
    this.floating = new Map();
    this.joinedParts = new Set(); // names of two parts that touch each other at a regular look, neither in a hand
    this.looks = 0;
    this.kept = new Map(); // mesh → where it stood at the last look, and its solid: most things never move
    this.lookedAt = new Map(); // a part or a robot → where its points were when it was last looked at
  }

  /** How deep two meshes are in each other. Measured again only when one moved against the other. */
  depth(a, b) {
    const [m, n] = a.mesh.id < b.mesh.id ? [a, b] : [b, a];
    const key = `${m.mesh.id}|${n.mesh.id}`;
    const known = this.pairs.get(key);
    if (known && known.a === m.pose && known.b === n.pose) return known;
    m.inverse ??= m.mesh.matrixWorld.clone().invert();
    const relative = m.inverse.clone().multiply(n.mesh.matrixWorld).elements.map((value) => Math.round(value * 1000)).join();
    if (known?.relative === relative) return Object.assign(known, { a: m.pose, b: n.pose });
    const { into, at } = between(a, b, 0);
    // Only into something with an inside: a cup may stand in an open tube.
    const depth = Math.max(isClosed(b.mesh) ? into[0] : 0, isClosed(a.mesh) ? into[1] : 0);
    const result = { depth: depth * 1000, at, relative, a: m.pose, b: n.pose };
    this.pairs.set(key, result);
    return result;
  }

  solids(options) {
    return this.scene.meshes(options).map((mesh) => {
      const { elements } = mesh.matrixWorld;
      let known = this.kept.get(mesh);
      if (!known || known.geometry !== mesh.geometry || !known.at.every((value, i) => value === elements[i])) {
        known = { at: [...elements], geometry: mesh.geometry, one: Object.assign(solid(mesh), { pose: poseOf(mesh) }) };
        this.kept.set(mesh, known);
      }
      known.one.info = this.scene.of(mesh.of ?? mesh);
      return known.one;
    });
  }

  /** What moved a stride since it was last looked at: the parts that stand by themselves, and each robot's joints. */
  moved(objects) {
    const found = new Set();
    objects.forEach((object) => {
      const e = object.matrixWorld.elements;
      // Its origin, and a point 0.3 m out along two of its axes: a turn counts too.
      const now = [e[12], e[13], e[14], e[12] + e[0] * 0.3, e[13] + e[1] * 0.3, e[14] + e[2] * 0.3, e[12] + e[8] * 0.3, e[13] + e[9] * 0.3, e[14] + e[10] * 0.3];
      const before = this.lookedAt.get(object);
      if (before && ![0, 3, 6].some((i) => Math.hypot(now[i] - before[i], now[i + 1] - before[i + 1], now[i + 2] - before[i + 2]) >= LIMITS.stride)) return;
      this.lookedAt.set(object, now);
      if (before) found.add(object);
    });
    return found;
  }

  /** A look in between, only at what moved. */
  lookAtMoving(time, step, objects) {
    const movers = this.moved(objects);
    if (movers.size) this.look(time, step, null, movers);
  }

  /** `only`: the names of the pairs to measure, in the finer run; all of them otherwise. `movers`: a look in between, at these only. */
  look(time, step, only = null, movers = null) {
    if (!movers) this.looks += 1;
    // In the finer run only what is to be measured again; the rest needn't be looked at.
    const names = only && new Set([...only].flatMap((pair) => pair.split('|')));
    const solids = names ? this.solids().filter(({ info }) => names.has(family(nameOf(info)))) : this.solids();
    const touching = new Set();
    const pairs = movers
      ? (visit) => nearMovers(solids, new Set(solids.filter(({ info }) => info.nodes.some((node) => movers.has(node)))), visit)
      : (visit) => nearPairs(solids, 0, visit);
    pairs((a, b) => {
      if (a.info.body === b.info.body) return;
      if (only && !only.has(sorted(`${family(nameOf(a.info))}|${family(nameOf(b.info))}`))) return;
      const contact = this.depth(a, b);
      if (!movers && a.info.kind === 'part' && b.info.kind === 'part' && !a.info.inHand && !b.info.inHand) {
        const names = sorted(`${family(nameOf(a.info))}|${family(nameOf(b.info))}`);
        if (!this.joinedParts.has(names) && (contact.depth > 0 || this.gap(a, b, LIMITS.touch / 1000).gap < LIMITS.touch / 1000)) this.joinedParts.add(names);
      }
      if (contact.depth < 1) return;
      touching.add(bodyKey(a.info.body, b.info.body));
      if (contact.depth < LIMITS.found || rightAsItIs(a.info, b.info, contact.depth) || this.scene.isFit(a.info, b.info, contact.depth)) return;
      this.noteThrough(a.info, b.info, contact, time, step, !movers);
    });
    if (movers) return;
    touching.forEach((key) => { this.together.set(key, (this.together.get(key) ?? 0) + 1); });
    new Set(solids.map(({ info }) => info.body)).forEach((body) => { this.seen.set(body, (this.seen.get(body) ?? 0) + 1); });
  }

  /** Equipment that isn't joined, piece by piece, to something standing on the floor hangs in the air. */
  lookAtEquipment(time, step) {
    const solids = this.solids({ all: true }).filter(({ info }) => info.kind !== 'part');
    const up = new Map(solids.map((one) => [one, one]));
    const root = (one) => { let at = one; while (up.get(at) !== at) at = up.get(at); up.set(one, at); return at; };
    const near = LIMITS.joined / 1000;
    nearPairs(solids, near, (a, b) => {
      if (root(a) === root(b)) return;
      const key = `j${a.mesh.id}|${b.mesh.id}`;
      let known = this.pairs.get(key);
      if (!known || known.a !== a.pose || known.b !== b.pose) {
        // A robot's own joints are the kit's: joined, whatever the arm does.
        known = { a: a.pose, b: b.pose, joined: Boolean(a.info.arm && a.info.arm === b.info.arm && !a.info.inHand && !b.info.inHand) || joined(a, b, near) };
        this.pairs.set(key, known);
      }
      if (known.joined) up.set(root(a), root(b));
    });
    const grouped = () => { const groups = new Map(); solids.forEach((one) => { const at = root(one); if (!groups.has(at)) groups.set(at, []); groups.get(at).push(one); }); return groups; };
    // What seems to hang in the air is tried again with every point: the first try may miss a small joint.
    grouped().forEach((members) => {
      if (members.some((one) => one.box.min.y < FLOOR)) return;
      members.forEach((one) => solids.forEach((other) => {
        if (root(one) === root(other)) return;
        const key = `x${one.mesh.id}|${other.mesh.id}`;
        let known = this.pairs.get(key);
        if (!known || known.a !== one.pose || known.b !== other.pose) { known = { a: one.pose, b: other.pose, joined: joined(one, other, near, { all: true }) }; this.pairs.set(key, known); }
        if (known.joined) up.set(root(one), root(other));
      }));
    });
    grouped().forEach((members) => {
      if (members.some((one) => one.box.min.y < FLOOR) || members.every(({ info }) => info.noBody)) return;
      const lead = members.find(({ info }) => !info.noBody);
      const names = [...new Set(members.map(({ info }) => info.path))];
      this.noteFloating(`m${lead.mesh.id}`, lead.info, lead.info.path, names, members.reduce((all, one) => all.union(one.box), new THREE.Box3()), time, step, LIMITS.joints, 'in the air');
    });
  }

  /**
   * What holds each part: it must touch something, and unless a hand, a clamp or a hook holds it,
   * have it under its middle. Parts that touch each other count as one thing: a bike with its
   * pedals, tubes in their tray.
   */
  lookAtParts(time, step) {
    const solids = this.solids({ all: true });
    const near = LIMITS.touch / 1000;
    const units = new Map();
    const others = [];
    solids.forEach((one) => {
      if (one.info.kind !== 'part' || one.info.noBody) { if (one.info.kind !== 'part') others.push(one); return; }
      const node = one.info.nodes.findLast((each) => this.scene.products.has(each.name));
      if (!units.has(node)) units.set(node, { node, members: [], box: new THREE.Box3() });
      units.get(node).members.push(one);
      units.get(node).box.union(one.box);
    });
    const list = [...units.values()];
    const up = new Map(list.map((unit) => [unit, unit]));
    const root = (unit) => { let at = unit; while (up.get(at) !== at) at = up.get(at); return at; };
    list.forEach((a, i) => list.slice(i + 1).forEach((b) => {
      if (root(a) === root(b) || !a.box.clone().expandByScalar(near).intersectsBox(b.box)) return;
      if (a.members.some((one) => b.members.some((other) => { const { gap, depth } = this.gap(one, other, near); return depth > 0 || gap < near; }))) up.set(root(a), root(b));
    }));
    const clusters = new Map();
    list.forEach((unit) => { const at = root(unit); if (!clusters.has(at)) clusters.set(at, []); clusters.get(at).push(unit); });
    clusters.forEach((cluster) => {
      const members = cluster.flatMap((unit) => unit.members);
      const box = cluster.reduce((all, unit) => all.union(unit.box), new THREE.Box3());
      const around = box.clone().expandByScalar(near);
      const under = new THREE.Box3();
      let held = false;
      let touched = false;
      for (const other of others) {
        if (held) break;
        if (!other.box.intersectsBox(around)) continue;
        for (const one of members) {
          const { gap, depth, where } = this.gap(one, other, near);
          if (!depth && gap >= near) continue;
          touched = true;
          under.union(where);
          if (other.info.kind === 'hand' || HOLDS.test(other.info.path)) { held = true; break; }
        }
      }
      if (held) return;
      let fault = null;
      const lead = cluster.reduce((most, unit) => (unit.members.length > most.members.length ? unit : most));
      if (!touched) {
        let nearest = { gap: 0.06, name: null };
        const wide = box.clone().expandByScalar(0.06);
        others.filter(({ info, box: its }) => !info.noBody && its.intersectsBox(wide)).forEach((other) => members.forEach((one) => { const { gap } = between(one, other, nearest.gap); if (gap < nearest.gap) nearest = { gap, name: other.info.path }; }));
        fault = nearest.name ? `the nearest thing, ${spoken(nearest.name)}, is ${Math.round(nearest.gap * 1000)} mm away` : 'nothing is within 60 mm of it';
      } else if (!under.isEmpty()) {
        const middle = box.getCenter(new THREE.Vector3());
        const size = box.getSize(new THREE.Vector3());
        const past = ['x', 'z'].map((axis) => Math.max(under.min[axis] - middle[axis], middle[axis] - under.max[axis]) / Math.max(size[axis], 0.05));
        if (Math.max(...past) > LIMITS.tips) fault = 'only one end lies on something';
      }
      if (fault) this.noteFloating(`p${lead.node.id}`, lead.members[0].info, lead.node.name, cluster.map(({ node }) => node.name), box, time, step, LIMITS.support, fault);
    });
  }

  /** The gap between two meshes and where they touch, measured again only when one of them moved. */
  gap(a, b, near) {
    const key = `g${a.mesh.id}|${b.mesh.id}`;
    const known = this.pairs.get(key);
    if (known && known.a === a.pose && known.b === b.pose) return known;
    const where = new THREE.Box3();
    const { gap, depth } = between(a, b, near, where);
    const result = { a: a.pose, b: b.pose, gap, depth, where };
    this.pairs.set(key, result);
    return result;
  }

  noteThrough(a, b, contact, time, step, regular) {
    const [first, second] = [a, b].sort((x, y) => rank(x) - rank(y) || nameOf(x).localeCompare(nameOf(y)));
    const key = `${first.body.id}|${second.body.id}`;
    const known = this.through.get(key) ?? { first, second, from: time, mm: 0, pairs: new Set(), meshes: new Set(), looks: 0, regular: 0, last: null, lastRegular: null };
    known.to = time;
    if (known.last !== time) known.looks += 1;
    known.last = time;
    if (regular && known.lastRegular !== time) { known.regular += 1; known.lastRegular = time; }
    known.meshes.add(sorted(`${family(first.name)}|${family(second.name)}`));
    known.pairs.add(`${first.path} × ${second.path}`);
    if (contact.depth > known.mm) Object.assign(known, { mm: contact.depth, at: contact.at, time, step, parts: [first.path, second.path], first, second });
    this.through.set(key, known);
  }

  noteFloating(key, info, name, names, box, time, step, every, fault) {
    const known = this.floating.get(key) ?? { info, name, spells: [] };
    const spell = known.spells.at(-1);
    if (spell && time - spell.to <= every * 1.5) spell.to = time;
    else known.spells.push({ from: time, to: time, step, names, fault, every, at: box.getCenter(new THREE.Vector3()).toArray() });
    this.floating.set(key, known);
  }

  /** Two bodies that touch nearly whenever both are there are mounted on each other. */
  mounted(a, b) {
    const both = Math.min(this.seen.get(a.body) ?? 0, this.seen.get(b.body) ?? 0);
    return both >= 4 && (this.together.get(bodyKey(a.body, b.body)) ?? 0) >= both * 0.9;
  }
}

const bodyKey = (a, b) => (a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`);
const rank = ({ kind }) => ['part', 'hand', 'robot', 'machine'].indexOf(kind);

export async function openForCheck(folder) {
  const full = path.resolve(folder);
  const { runtime, read } = await openStation(path.dirname(full), path.basename(full));
  const file = path.join(full, 'spec.json');
  const spec = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
  return { runtime, read, spec };
}

const boxOf = (object) => {
  const box = new THREE.Box3();
  const one = new THREE.Box3();
  object.traverseVisible((mesh) => {
    if (!mesh.isMesh || !mesh.geometry?.attributes.position) return;
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    box.union(one.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld));
  });
  return box;
};

function overlap(a, b) {
  const shared = a.clone().intersect(b);
  if (shared.isEmpty()) return 0;
  const size = (box) => { const s = box.getSize(new THREE.Vector3()); return Math.max(s.x, 0.005) * Math.max(s.y, 0.005) * Math.max(s.z, 0.005); };
  return size(shared) / Math.max(1e-9, Math.min(size(a), size(b)));
}

/** Follows every part of the product from one update to the next: jumps, and parts that pop in or out. */
class PartWatch {
  constructor(scene, spec) {
    this.scene = scene;
    this.last = null;
    this.gone = [];
    this.standing = [];
    this.came = [];
    this.jumps = new Map();
    this.pops = [];
    const ports = spec?.layout?.ports ?? {};
    this.ports = [ports.input, ports.output].filter(Boolean).flatMap(({ at, edge }) => [at, edge]).filter(Boolean).map((at) => new THREE.Vector3(at[0], 0, at[2]));
  }

  pieces() {
    const found = new Map();
    const visit = (object, whole) => {
      if (!object.visible) return;
      const isWhole = this.scene.whole.has(object.name);
      if (this.scene.products.has(object.name) && !NO_BODY.test(object.name)) found.set(object, { whole: isWhole ? null : whole });
      // Other pieces of the product (a frame under another name) only say what takes whose place.
      else if (whole && object.parent === whole) found.set(object, { whole: null, other: true });
      object.children.forEach((child) => visit(child, isWhole ? object : whole));
    };
    visit(this.scene.root, null);
    return found;
  }

  atPort(at) {
    return this.ports.some((port) => Math.hypot(port.x - at.x, port.z - at.z) < 0.9);
  }

  look(time, step) {
    this.scene.root.updateMatrixWorld(true);
    const now = this.pieces();
    now.forEach((info, object) => {
      info.at = new THREE.Vector3().setFromMatrixPosition(object.matrixWorld);
      const before = this.last?.get(object);
      this.scene.steps.set(object, before ? info.at.clone().sub(before.at).toArray() : [0, 0, 0]);
      if (before) {
        info.box = before.box;
        // Judged on a mesh that is still there: the origin, or the content, may change unseen.
        const probe = before.probe && shownIn(before.probe, object) ? before.probe : null;
        const moved = probe ? before.probeAt.distanceTo(middleOf(probe)) : 0;
        info.moved = moved;
        // Through the ports the line, or the station's own supply, sets the product down.
        if (moved > LIMITS.jump && !info.other && !info.whole && !this.atPort(before.at) && !this.atPort(info.at)) {
          const known = this.jumps.get(object.name) ?? { mm: 0, from: time };
          if (moved * 1000 > known.mm) Object.assign(known, { mm: moved * 1000, time, step, at: info.at.toArray(), races: (before.moved ?? 0) > moved / 2 });
          known.to = time;
          this.jumps.set(object.name, known);
        }
      }
      // A box is only needed to compare what comes with what goes; refreshed when the part moved.
      if (!info.box || !before || before.at.distanceTo(info.at) > 0.01) info.box = boxOf(object);
      object.traverseVisible((mesh) => { if (!info.probe && mesh.isMesh) info.probe = mesh; });
      if (info.probe) info.probeAt = middleOf(info.probe);
    });
    if (this.last) {
      this.last.forEach((info, object) => { if (!now.has(object)) this.gone.push({ ...info, name: object.name, time, step, there: info.whole && now.has(info.whole) }); });
      now.forEach((info, object) => { if (!this.last.has(object)) this.came.push({ ...info, name: object.name, time, step, there: info.whole && this.last.has(info.whole) }); });
    }
    this.last = now;
    // The parts nothing else of the product carries: what moves them moves them alone.
    this.standing = [...now.keys()].filter((object) => { for (let up = object.parent; up; up = up.parent) if (now.has(up)) return false; return true; });
  }

  /** What came with nothing there before, on a product that was there already; and the other way round. */
  finish() {
    const swapped = (one, others) => others.some((other) => Math.abs(other.time - one.time) <= 0.11 && (other.box && one.box && (overlap(one.box, other.box) > 0.3 || (family(one.name) === family(other.name) && one.at.distanceTo(other.at) < 0.06))));
    this.came.filter((one) => one.there && !APPLIED.test(one.name) && !swapped(one, this.gone)).forEach((one) => this.pops.push({ ...one, way: 'in' }));
    this.gone.filter((one) => one.there && !APPLIED.test(one.name) && !swapped(one, this.came)).forEach((one) => this.pops.push({ ...one, way: 'out' }));
  }
}

/** Follows the robots: how long each stands still, and whether another one works meanwhile. */
class RobotWatch {
  constructor(root) {
    this.robots = [];
    root.traverse((object) => { const robot = robotOf(object); if (robot?.state) this.robots.push({ name: object.name, robot, pose: '', since: 0, busy: 0, spells: [] }); });
    // The last joints say enough: they move whenever the arm does.
    this.joints = this.robots.map(({ robot }) => robot.tool).filter(Boolean);
  }

  look(time, status) {
    const working = [];
    this.robots.forEach((one) => {
      const { x, y, z, yaw = 0 } = one.robot.state;
      const pose = [x, y, z, yaw].map((value) => Number(value).toFixed(3)).join();
      if (pose !== one.pose) {
        if (time - one.since > LIMITS.idle) one.spells.push({ from: one.since, to: time, busy: one.busy });
        Object.assign(one, { pose, since: time, busy: 0 });
        working.push(one);
      }
    });
    if (working.length && !/^(WAITING|HOLDING|IDLE)/.test(status.state ?? '')) this.robots.forEach((one) => { if (!working.includes(one)) one.busy += LIMITS.step; });
  }
}

const machinesOf = (status) => { let count = 0; while (`machine${count + 1}_state` in status) count += 1; return Math.max(1, count); };

/** Runs the station once and looks; `windows` ([from, to] each) limits the looks, for the second, finer run. */
async function play(folder, { limit, windows = null, near = null, only = null, look = LIMITS.look, onLook = null }) {
  const { runtime, read, spec } = await openForCheck(folder);
  const scene = new Scene(runtime.root, spec);
  const contacts = new ContactRun(scene);
  const parts = new PartWatch(scene, spec);
  const robots = new RobotWatch(runtime.root);
  const timetable = new TimetableWatch(runtime.root, spec);
  runtime.start();
  let time = 0;
  let next = 0;
  let nextParts = 0;
  let nextJoints = 0;
  let left = 0;
  while (time < limit) {
    // Near a finding the station itself moves in the finer steps, so that a short contact has many of them.
    const inside = windows?.some(([from, to]) => time >= from && time <= to);
    const by = inside ? LIMITS.fine : LIMITS.step;
    runtime.update(by);
    time += by;
    const status = read();
    if (near && !near.some(([from, to]) => time >= from && time <= to)) {
      parts.last = null;
      continue;
    }
    if (!windows || scene.fits.size) parts.look(time, status.step);
    if (!windows) {
      robots.look(time, status);
      if (!near) timetable.look(time, status);
    }
    if (time >= next - 1e-9) {
      next = time + look;
      if (!windows || windows.some(([from, to]) => time >= from && time <= to)) {
        contacts.look(time, status.step, only);
        onLook?.(contacts);
      }
    } else if (!windows) contacts.lookAtMoving(time, status.step, [...parts.standing, ...robots.joints]);
    if (!windows && time >= nextParts - 1e-9) { nextParts = time + LIMITS.support; contacts.lookAtParts(time, status.step); }
    if (!windows && time >= nextJoints - 1e-9) { nextJoints = time + LIMITS.joints; contacts.lookAtEquipment(time, status.step); }
    left = Math.max(left, Number(status.completed) || 0);
    if (!windows && left >= Math.max(LIMITS.units, machinesOf(status)) && time >= 20) break;
  }
  parts.finish();
  return { contacts, parts, robots, timetable, time, left, spec };
}

const sorted = (names) => names.split('|').sort().join('|');
const mm = (value) => Math.round(value);
const place = (at) => at?.map((value) => Number(value.toFixed(3)));

/**
 * The check. `near` ([from, to] each, in seconds) looks only then: the fixer's quick proof of one fix
 * (prove.mjs). Only the check of the whole cycle can say that nothing else touches.
 */
export async function checkContact(folder, { limit = 900, near = null } = {}) {
  const started = Date.now();
  const first = await play(folder, { limit: near ? Math.max(...near.map(([, to]) => to)) : limit, near });
  const { contacts, parts, robots } = first;
  const pairName = (one) => [one.first, one.second].map((info) => family(nameOf(info))).join('|');
  // Parts that stay in each other in the product are its design (an axle in its fork).
  const fits = new Set();
  contacts.through.forEach((one) => { if (one.first.kind === 'part' && one.second.kind === 'part' && one.regular >= 4) { fits.add(sorted(pairName(one))); one.meshes.forEach((pair) => fits.add(pair)); } });
  const found = [];
  const merged = new Map();
  contacts.through.forEach((one) => {
    const pair = [one.first, one.second];
    const key = pairName(one);
    if (pair.every(({ kind }) => kind === 'part') && (fits.has(sorted(key)) || [...one.meshes].every((names) => fits.has(names)))) return;
    if (pair.every(({ kind }) => kind !== 'part') && contacts.mounted(...pair)) return;
    const known = merged.get(key);
    if (!known) merged.set(key, { ...one, others: [] });
    else {
      const [keep, other] = known.mm >= one.mm ? [known, one] : [one, known];
      merged.set(key, { ...keep, from: Math.min(known.from, one.from), to: Math.max(known.to, one.to), others: [...known.others, `${nameOf(other.first)} × ${nameOf(other.second)}`] });
    }
  });

  // Two parts that end up joined: the one being set down may brush the other's edge.
  merged.forEach((one, key) => { if (one.mm <= LIMITS.fit && one.first.kind === 'part' && one.second.kind === 'part' && contacts.joinedParts.has(sorted(key))) merged.delete(key); });

  // The finer look, around each finding's worst moment: it has to be there in two steps running.
  const windows = [...merged.values()].map(({ time }) => [time - 0.6, time + 0.6]);
  const running = new Map();
  if (windows.length) {
    await play(folder, {
      limit: Math.max(...windows.map(([, to]) => to)) + LIMITS.fine,
      windows,
      only: new Set([...merged.keys()].map(sorted)),
      look: LIMITS.fine,
      onLook: (run) => run.through.forEach((one) => { running.set(pairName(one), Math.max(running.get(pairName(one)) ?? 0, one.looks)); }),
    });
  }
  merged.forEach((one, key) => found.push({
    kind: 'through',
    where: nameOf(one.first),
    with: nameOf(one.second),
    what: `${spoken(one.parts[0])} passes ${mm(one.mm)} mm into ${spoken(one.parts[1])}`,
    time: seconds(one.time),
    from: seconds(one.from),
    to: seconds(one.to),
    step: one.step,
    mm: mm(one.mm),
    at: place(one.at),
    pairs: one.pairs.size,
    others: [...new Set(one.others)],
    confirmed: (running.get(key) ?? 0) >= 2,
  }));

  const floats = new Map();
  contacts.floating.forEach(({ info, name, spells }) => {
    const long = spells.filter(({ from, to }) => to - from >= LIMITS.floats - 1e-6);
    if (!long.length) return;
    const known = floats.get(family(name)) ?? { info, name, spells: [] };
    known.spells.push(...long);
    floats.set(family(name), known);
  });
  floats.forEach(({ info, name, spells }) => {
    const worst = spells.reduce((most, one) => (one.to - one.from > most.to - most.from ? one : most));
    const others = worst.names.filter((other) => other !== name).slice(0, 3).map(spoken);
    found.push({ kind: 'floating', where: name, with: null, what: `${spoken(name)}${others.length ? ` (with ${others.join(', ')})` : ''} hangs in the air for ${seconds(worst.to - worst.from)} s: ${worst.fault}`, time: seconds((worst.from + worst.to) / 2), from: seconds(worst.from), to: seconds(worst.to), step: worst.step, at: place(worst.at), part: info.kind === 'part', confirmed: true });
  });

  parts.jumps.forEach((one, name) => found.push({ kind: 'jump', where: name, with: null, what: one.races ? `${spoken(name)} races along at ${(one.mm / 1000 / LIMITS.step).toFixed(1)} m/s` : `${spoken(name)} jumps ${(one.mm / 1000).toFixed(2)} m from one frame to the next`, time: seconds(one.time), from: seconds(one.from), to: seconds(one.to), step: one.step, mm: mm(one.mm), at: place(one.at), confirmed: true }));
  const pops = new Map();
  parts.pops.forEach((one) => { const key = `${one.way}|${family(one.name)}`; if (!pops.has(key)) pops.set(key, one); });
  pops.forEach((one) => found.push({ kind: 'pop', where: one.name, with: null, what: one.way === 'in' ? `${spoken(one.name)} appears on the product out of nothing` : `${spoken(one.name)} disappears from the product, and nothing takes its place`, time: seconds(one.time), from: seconds(one.time), to: seconds(one.time), step: one.step, at: place(one.at.toArray()), confirmed: true }));
  robots.robots.forEach(({ name, spells }) => {
    const idle = spells.filter(({ from, busy }) => from > 1 && busy > LIMITS.idle);
    if (!idle.length) return;
    const worst = idle.reduce((most, one) => (one.busy > most.busy ? one : most));
    found.push({ kind: 'idle', where: name, with: null, what: `${spoken(name)} stands still for ${mm(worst.to - worst.from)} s while another robot works`, time: seconds((worst.from + worst.to) / 2), from: seconds(worst.from), to: seconds(worst.to), step: null, confirmed: false });
  });
  const { findings: against, steps, unchecked, timeline } = first.timetable.finish();
  found.push(...against);
  return { steps, unchecked, timeline, seconds: seconds(first.time), units: first.left, looks: contacts.looks, tookSeconds: seconds((Date.now() - started) / 1000), findings: found };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const option = (name) => { const at = args.indexOf(name); return at >= 0 ? args.splice(at, 2)[1] : null; };
  const limit = Number(option('--seconds')) || undefined;
  const file = option('--json');
  if (args.length !== 1) {
    console.error('usage: node agent/review/check-contact.mjs <station folder> [--seconds 900] [--json <file>]');
    process.exit(2);
  }
  const result = await checkContact(args[0], limit ? { limit } : {});
  if (file) writeFileSync(file, `${JSON.stringify(result, null, 2)}\n`);
  const real = result.findings.filter(({ confirmed }) => confirmed).length;
  console.log(`check-contact: ${real} real, ${result.findings.length - real} not confirmed, in ${result.seconds} s of the station (${result.tookSeconds} s)`);
  result.findings.forEach((one) => console.log(`  ${one.confirmed ? '✗' : '·'} ${one.kind.padEnd(8)} ${one.time} s  ${one.what}${one.others?.length ? ` (also ${one.others.slice(0, 3).join(', ')})` : ''}${one.step ? `  [${one.step}]` : ''}`));
  process.exit(0);
}
