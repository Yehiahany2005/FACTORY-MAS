/*
 * The check of a full change (docs/planning/Scene and Review Plan.md, part 5c): the product and several
 * stations changed together, by an approved plan. Runs in the locked-down process of check-edit.mjs.
 * What it holds the change to:
 *
 *   the plan        nothing outside the stations and the product on it changed;
 *   no half change  a part never jumps: not when its stage changes, not when a robot lets go of it (the
 *                   station's loose part and the product's own must be in one place), and a unit keeps
 *                   its colour at every later station; a removed part is gone from the scene and the code; an
 *                   added one is on the product, stays there, and a station brings it;
 *   the documents   each changed station meets its own criteria (that the whole 3D line says what they say is
 *                   compared by who asked, from `scene`: this process can't load the documents' rules);
 *   the line        still finishes its run with as many units, and the other stations do the same work.
 *
 *   checkLine(input) → { problems, facts, scene, known, ms }     known: what it found out about the old line
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import * as THREE from 'three';
import { productDocProblems, productProblems } from '../../src/station/productRules.js';
import { runAcceptance } from '../../src/verify/SpecChecks.js';
import { sceneOf } from '../sim/scene-of.mjs';
import { Run, STEP, openStation } from './run-line.mjs';
import { compare } from './scene-diff.mjs';
import { mentions } from './words.mjs';

const LONGEST = 1800; // seconds of line time: a line that takes longer is compared as far as this
const HANDED = 2; // units watched as they leave a changed station
const WATCH = 200; // seconds of a station alone, at most, until two units have left
const JUMP = 0.012; // metres a part may be off when one drawing of it takes over from another
const FAR = 0.45; // further apart than this they are two things, not one that jumped
const SUDDEN = 0.06; // metres in one frame, out of nowhere: a quick robot gets there over several frames
const MAX_LISTED = 6;
const mm = (metres) => `${(metres * 1000).toFixed(0)} mm`;
const listed = (names) => {
  const unique = [...new Set(names)];
  return unique.slice(0, MAX_LISTED).join('; ') + (unique.length > MAX_LISTED ? `; and ${unique.length - MAX_LISTED} more` : '');
};
const withoutComments = (source) => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
const work = (steps) => steps.map(({ step }) => String(step)).filter((step) => !/^(waiting|holding)\b/i.test(step)).filter((step, i, all) => step !== all[i - 1]);

// ---- Parts that jump ----------------------------------------------------------------------------------

const boxSize = new WeakMap();
/** A mesh's own measures, smallest first: the same however it is turned. */
function sizeOf(mesh) {
  if (!boxSize.has(mesh.geometry)) {
    mesh.geometry.computeBoundingBox();
    boxSize.set(mesh.geometry, mesh.geometry.boundingBox.getSize(new THREE.Vector3()).toArray());
  }
  const scale = mesh.getWorldScale(new THREE.Vector3()).toArray();
  return boxSize.get(mesh.geometry).map((value, axis) => value * Math.abs(scale[axis])).sort((a, b) => a - b);
}
const alike = (a, b) => a.every((value, i) => Math.abs(value - b[i]) <= Math.max(0.004, value * 0.12));

/** Of things of about its size, the one closest to where it is. */
const nearest = (item, others) => others.filter((other) => alike(item.size, other.size)).map((other) => ({ ...other, distance: item.at.distanceTo(other.at) })).sort((a, b) => a.distance - b.distance)[0] ?? null;

/** Every shown mesh of the product in a station: { mesh → { name, at, size } }. */
function shownParts(root, products) {
  root.updateMatrixWorld(true);
  const found = new Map();
  const visit = (object, part) => {
    if (!object.visible) return;
    const own = products.has(object.name) ? object.name : part;
    if (own && object.isMesh && object.geometry?.attributes.position) {
      sizeOf(object);
      const at = object.geometry.boundingBox.getCenter(new THREE.Vector3()).applyMatrix4(object.matrixWorld);
      found.set(object, { name: object.name || own, part: own, at, size: sizeOf(object) });
    }
    object.children.forEach((child) => visit(child, own));
  };
  visit(root, null);
  return found;
}

/** Runs a station alone for two units and lists the parts that are suddenly somewhere else. */
export async function jumpsOf(folder, station, { products, counter }) {
  const { runtime, read } = await openStation(folder, station);
  const jumps = new Map();
  const note = (name, distance, step, how) => {
    if (distance > (jumps.get(name)?.distance ?? 0)) jumps.set(name, { distance, step, how });
  };
  runtime.start();
  let last = shownParts(runtime.root, products);
  const steps = new Set();
  let units = 0;
  let count = Number(read()[counter]) || 0;
  for (let time = 0; time < WATCH && units < 2; time += STEP) {
    const step = String(read().step ?? '');
    steps.add(step);
    runtime.update(STEP);
    const now = shownParts(runtime.root, products);
    const gone = [...last].filter(([mesh]) => !now.has(mesh)).map(([, item]) => item);
    now.forEach((item, mesh) => {
      const was = last.get(mesh);
      if (was) {
        const distance = item.at.distanceTo(was.at);
        item.moved = distance;
        if (distance > SUDDEN + 2 * (was.moved ?? 0) && distance < FAR) note(item.name, distance, step, 'moves in one frame');
        return;
      }
      // Drawn anew: when something just like it went away beside it, it must be in the same place.
      const near = nearest(item, gone);
      if (near && near.distance > JUMP && near.distance < FAR) note(item.name, near.distance, step, near.name === item.name ? 'is shown again' : `takes over from ${near.name}`);
    });
    last = now;
    const left = Number(read()[counter]) || 0;
    if (left > count) units += 1;
    count = left;
  }
  return { jumps: [...jumps], steps: [...steps] };
}

// ---- Units on the way ---------------------------------------------------------------------------------

const coloursOf = (unit) => {
  const found = {};
  unit.traverseVisible((mesh) => { if (mesh.isMesh) found[mesh.name] = [mesh.material].flat()[0].color?.getHexString() ?? null; });
  return found;
};

/**
 * Plays a line to its end, noting each unit's colours whenever it comes onto a belt, and, for the changed
 * stations, whether it still is where the station had it: a station on its own never shows what it hands on.
 */
function play(run, { id, products, stations }) {
  const units = new Map();
  const jumps = {};
  const watched = stations.map((station, index) => ({ ...station, index, left: station.open ? HANDED : 0, last: null }));
  let riding = new Set(run.runtime.root.children.filter((child) => child.name === id));
  while (!run.finished && run.time < LONGEST) {
    const looking = watched.filter(({ left }) => left > 0);
    looking.forEach((one) => { one.last = shownParts(run.runtime.stationRoots[one.index], products); one.step = String(run.steps[one.index].at(-1)?.step ?? ''); });
    run.advance();
    const now = new Set(run.runtime.root.children.filter((child) => child.name === id));
    now.forEach((unit) => {
      if (riding.has(unit)) return;
      units.set(unit, [...(units.get(unit) ?? []), coloursOf(unit)]);
      const own = new Set();
      unit.traverse((object) => own.add(object));
      const from = looking.find(({ last }) => [...last.keys()].some((mesh) => own.has(mesh)));
      if (!from) return;
      from.left -= 1;
      const was = [...from.last].filter(([mesh]) => own.has(mesh));
      shownParts(unit, products).forEach((item, mesh) => {
        const same = from.last.get(mesh);
        const other = same ? { ...same, distance: item.at.distanceTo(same.at) } : nearest(item, was.map(([, one]) => one));
        // It may have ridden on for a frame.
        if (!other || other.distance <= JUMP + 0.02 || other.distance >= FAR) return;
        const mine = jumps[from.folder] ??= new Map();
        if (other.distance > (mine.get(item.name)?.distance ?? 0)) mine.set(item.name, { distance: other.distance, step: from.step, how: other.name === item.name ? 'moves as it is handed on' : `takes over from ${other.name} as it is handed on` });
      });
    });
    riding = now;
  }
  return { units: [...units.values()], jumps };
}

/** Belts of the line before, by the stations there are now: a new one leaves a unit as it took it. */
export const alignBelts = (belts, stations) => {
  let at = 0;
  const now = [];
  stations.forEach(({ fresh }) => now.push(fresh ? now.at(-1) : belts[at++]));
  return now;
};

/** The first unit that loses the colour it was given, although nothing recoloured it before the change. A new station (`fresh`: its places) may. */
export function lostColour(before, after, fresh = []) {
  for (const [serial, belts] of after.entries()) {
    const old = before[Math.min(serial, before.length - 1)] ?? [];
    for (let at = 1; at < belts.length; at += 1) {
      if (fresh.includes(at)) continue;
      const mesh = Object.keys(belts[at]).find((name) => name in belts[at - 1] && belts[at][name] !== belts[at - 1][name] && old[at]?.[name] !== undefined && old[at][name] === old[at - 1]?.[name]);
      if (mesh) return { unit: serial + 1, belt: at, mesh, from: belts[at - 1][mesh], to: belts[at][mesh] };
    }
  }
  return null;
}

// ---- The check ----------------------------------------------------------------------------------------

const read = (...parts) => readFileSync(path.join(...parts), 'utf8').replace(/\r\n/g, '\n');
const load = (folder) => import(pathToFileURL(path.join(folder, 'product/index.js')).href);
const counterOf = (spec) => spec.acceptance.map((criterion) => criterion.check?.counter).find(Boolean) ?? 'completed';
const specAt = (folder, station) => JSON.parse(read(folder, station, 'spec.json'));

async function failures(folder, station) {
  const spec = specAt(folder, station);
  const { runtime, read: status } = await openStation(folder, station);
  return runAcceptance(runtime, spec, { readStatus: status }).filter((result) => result.result === 'fail').map(({ id, text, detail }) => ({ id, text, detail }));
}

/** The parts seen on the product at each stage: { stage → names of its meshes }. */
function drawnAt(module, stages) {
  return stages.map((stage) => {
    const names = [];
    const { root } = module.createProduct({ stage, serial: 1 });
    root.traverseVisible((object) => { if (object !== root && object.name) names.push(object.name); });
    return { stage, names };
  });
}

/** Whether each added part is on the product, and stays there as long as what it sits on is seen. */
function addedProblems(module, stages, added) {
  const drawn = drawnAt(module, stages);
  return added.flatMap(({ name, words }) => {
    const on = drawn.map(({ names }) => names.some((one) => mentions(one, words)));
    const first = on.indexOf(true);
    if (first < 0) return [`Product: ${name} is new, but the product has nothing of that name at any stage`];
    const others = drawn[first].names.filter((one) => !mentions(one, words));
    const lost = drawn.findIndex(({ names }, i) => i > first && !on[i] && others.filter((one) => names.includes(one)).length > others.length / 2);
    return lost < 0 ? [] : [`Product: ${name} is on it at stage "${drawn[first].stage}" and gone again at "${drawn[lost].stage}"`];
  });
}

async function knowOld(folder, { stations, products, id }) {
  const run = new Run(folder, { stations, products });
  await run.build();
  run.look();
  const { units, jumps: handed } = play(run, { id, products, stations });
  run.look();
  const open = [];
  for (const { folder: station, open: mine } of stations) {
    if (mine) open.push([station, { jumps: [...(await jumpsOf(folder, station, { products, counter: counterOf(specAt(folder, station)) })).jumps, ...(handed[station] ?? [])], failed: (await failures(folder, station)).map((one) => one.id) }]);
  }
  return { units, finished: run.finished, released: run.status.released, steps: run.steps.map(work), found: [...run.found.keys()], open, seconds: Math.round(run.time) };
}

/**
 * `stations`: [{ folder, code, open, fresh }], open: on the plan; fresh: the line before didn't have it.
 * `added`: [{ name, words }], parts that came. `productOnly`: stop after the product: its new stations aren't built yet. `product`: { id, stages, was } (`was`: the stages
 * before). `removed`: [{ name, words }]. `about`: words of the plan: a part it speaks of may not jump, even
 * when it did before.
 */
export async function checkLine({ before: beforeFolder, after: afterFolder, stations, products: ids, product, removed = [], added = [], about = [], productOnly = false, known = null }) {
  const started = Date.now();
  const products = new Set(ids);
  const problems = [];
  const notes = [];
  const end = (more = []) => ({ problems: [...problems, ...more], facts: null, known: old, ms: Date.now() - started });
  let old = known;

  // ---- The product by itself ----
  try {
    const was = productProblems(await load(beforeFolder), { id: product.id, stages: product.was });
    const module = await load(afterFolder);
    problems.push(...productProblems(module, product).filter((problem) => !was.includes(problem)).map((problem) => `Product: ${problem}`));
    if (!problems.length) problems.push(...addedProblems(module, product.stages, added));
  } catch (error) {
    return end([`The product can't be made any more: ${error.message}`]);
  }
  const doc = (folder) => (existsSync(path.join(folder, 'product/PRODUCT.md')) ? read(folder, 'product/PRODUCT.md') : null);
  // A product with stages added by the program keeps its own code in base.js.
  const wasWrong = productDocProblems(doc(beforeFolder), read(beforeFolder, 'product/index.js'), product.was);
  problems.push(...productDocProblems(doc(afterFolder), read(afterFolder, 'product/index.js'), product.stages).filter((problem) => !wasWrong.includes(problem)));

  // ---- What was removed is in no file ----
  const files = ['product', ...(productOnly ? [] : stations.map(({ folder }) => folder))].flatMap((folder) => readdirSync(path.join(afterFolder, folder)).filter((name) => /\.js$|^PRODUCT\.md$/.test(name)).map((name) => `${folder}/${name}`));
  removed.forEach(({ name, words }) => {
    const still = files.filter((file) => mentions(file.endsWith('.md') ? read(afterFolder, file) : withoutComments(read(afterFolder, file)), words));
    if (still.length) problems.push(`${name} is removed, but these files still have it: ${listed(still)}`);
  });

  if (productOnly) return end();

  // ---- The line at rest ----
  const stationsBefore = stations.filter(({ fresh }) => !fresh);
  old ??= await knowOld(beforeFolder, { stations: stationsBefore, products, id: product.id });
  const stepsBefore = new Map(stationsBefore.map(({ folder }, i) => [folder, old.steps[i]]));
  const wasOpen = new Map(old.open);
  const [first, after] = [[beforeFolder, stationsBefore], [afterFolder, stations]].map(([folder, own]) => new Run(folder, { stations: own, products }));
  await first.build();
  try {
    await after.build();
  } catch (error) {
    return end([`The line can't be built any more: ${error.message}`]);
  }
  const open = new Set(stations.filter((station) => station.open).map((station) => station.folder));
  const outside = compare(first.look(), after.look()).filter(({ where, what }) => where.station && !where.product && !open.has(where.station) && what.some((one) => one !== 'position'));
  if (outside.length) problems.push(`These changed too, and their stations are not on the plan: ${listed(outside.map(({ where, what }) => `${where.station} › ${where.path.map((step) => step.name).join(' › ')} (${what.join(', ')})`))}`);
  const named = new Set();
  const collect = () => after.runtime.root.traverse((object) => { if (object.name) named.add(object.name); });
  collect();

  const scene = sceneOf(after.runtime.line);

  // ---- Every changed station alone ----
  const facts = [];
  const judgeJumps = ({ code, folder }, jumps) => {
    const earlier = new Map(wasOpen.get(folder)?.jumps ?? []);
    [...jumps].forEach(([name, { distance, step, how }]) => {
      const text = `${code}: during "${step}" ${name} ${how}, ${mm(distance)} from where it was`;
      if (!earlier.has(name) || distance > earlier.get(name).distance + 0.003 || (!/in one frame/.test(how) && mentions(name, about))) problems.push(`${text}. Whatever draws, carries or places it must use one and the same place`);
      else notes.push(`${text} (it did before the change too)`);
    });
  };
  for (const { folder, code } of stations.filter((station) => station.open)) {
    const was = wasOpen.get(folder) ?? { failed: [] };
    try {
      const { jumps, steps } = await jumpsOf(afterFolder, folder, { products, counter: counterOf(specAt(afterFolder, folder)) });
      judgeJumps({ code, folder }, jumps);
      (await failures(afterFolder, folder)).filter(({ id }) => !was.failed.includes(id)).forEach(({ text, detail }) => problems.push(`${code} doesn't meet its document's "${text}": ${detail}`));
      facts.push({ station: code, steps });
    } catch (error) {
      return end([`${code} stops with an error on its own: ${error.message}`]);
    }
  }

  // ---- The whole run ----
  let units;
  try {
    const played = play(after, { id: product.id, products, stations });
    units = played.units;
    stations.forEach((station) => judgeJumps(station, played.jumps[station.folder] ?? []));
  } catch (error) {
    return end([`The line stops with an error after ${after.time.toFixed(0)} s: ${error.message}`]);
  }
  collect();
  const { completed, rejected, released } = after.status;
  if (old.finished && !after.finished) problems.push(`The line doesn't finish its run any more: after ${LONGEST} s it has ${completed} completed of ${released}`);
  // A long run is only seen in part: every station must have got as far as working on something.
  const idle = stations.filter(({ folder }, i) => (stepsBefore.get(folder)?.length ?? 3) > 2 && work(after.steps[i]).length < 3);
  if (idle.length) problems.push(`${idle.map(({ code }) => code).join(' and ')} no longer gets anything to do within ${Math.round(after.time)} s`);
  if (after.finished && (released !== old.released || completed + (rejected ?? 0) !== released)) problems.push(`The run ends with ${completed} completed and ${rejected} rejected of ${released} units; ${old.released} went in before the change`);
  stations.forEach(({ code, folder, open: mine }, i) => {
    if (mine) return;
    // (A unit's number in a step's name is not the work.)
    const [then, now] = [stepsBefore.get(folder), work(after.steps[i])].map((steps) => [...new Set(steps.map((step) => step.replace(/\d+/g, 'n')))].sort());
    const other = [...then.filter((step) => !now.includes(step)), ...now.filter((step) => !then.includes(step))];
    if (other.length && old.finished) problems.push(`${code} is not on the plan, but it no longer does the same work: "${other[0]}"`);
  });
  const lost = lostColour(old.units.map((belts) => alignBelts(belts, stations)), units, stations.flatMap(({ fresh }, i) => (fresh ? [i] : [])));
  if (lost) {
    const at = stations[lost.belt];
    problems.push(`Unit ${lost.unit} doesn't keep its colour: ${lost.mesh} is #${lost.from} before ${at?.code ?? 'a later station'} and #${lost.to} after it`);
  }
  removed.forEach(({ name, words }) => {
    const still = [...named].filter((object) => mentions(object, words));
    if (still.length) problems.push(`${name} is removed, but the 3D line still has ${listed(still)}`);
  });
  added.forEach(({ name, words }) => {
    if (![...named].some((object) => mentions(object, words))) problems.push(`${name} is new, but it is nowhere in the running 3D line`);
  });
  after.look();
  after.found.forEach((problem, key) => { if (!old.found.includes(key)) problems.push(`${problem.object ? `${problem.object} ` : ''}${problem.message}`); });

  const colours = [...new Set(units.map((belts) => JSON.stringify(belts.at(-1) ?? {})))].map((text) => [...new Set(Object.values(JSON.parse(text)))].map((hex) => `#${hex}`));
  return {
    problems,
    scene,
    facts: { stations: facts, lineSeconds: { before: old.seconds, after: Math.round(after.time) }, unitsInTheRun: released, coloursOfUnitsAtTheEnd: colours.slice(0, 6), notes },
    known: old,
    ms: Date.now() - started,
  };
}
