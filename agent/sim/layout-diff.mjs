/*
 * The four pictures of one line, compared (steps 2.8 and 5): what its documents say, what SimPy is
 * told (params.json), what the SimPy run really did, and what the 3D scene built and did. Plain
 * code; a mismatch is a mistake of the program or of a builder, never a matter of taste.
 *
 *   layoutDiff({ lineSpec, stationSpecs, params, line | scene, log, twin })
 *                                       → { rows, mismatches, checked, scene }
 *     line   the built ProductionLine (src/sim/headless.js openLine), or `scene`, what sceneOf()
 *            gave for it earlier; neither leaves the 3D out
 *     log    SimPy's nominal run (every phase at its typical time, nothing breaks), or null
 *     twin   the 3D line's own recorded run of the same units, or null
 *     rows   [{ group, what, document, params, simpy, scene, ok }], undefined where that picture
 *            doesn't say
 *   sceneOf(line)   → what the scene built, as plain numbers measured from its objects
 *   seenIn(log)     → what a run did: the route its units took, how much stood where, its times
 *
 * The groups: IDs (stations, stops), Links (belts, and the neighbours each station's document
 * names), Capacities (places on a belt, units at a station), Units (seconds, metres: a value in
 * another unit shows as another number), Counts (stations, belts, products), Floor (3D only).
 */
import * as THREE from 'three';
import { lineLayout } from '../line-builder/line-files.mjs';
import { joinAt } from '../../src/spec/lineJoins.js';
import { packing } from './params.mjs';

/** Metres and degrees within which two numbers of the pictures are the same. */
const NEAR = { m: 0.01, deg: 0.5 };
const PHASES = ['intake', 'work', 'output'];
const round = (value, digits = 3) => Number(value.toFixed(digits));

function sceneOfStation(station, spec) {
  station.root.updateWorldMatrix(true, false);
  const at = new THREE.Vector3();
  station.root.getWorldPosition(at);
  const facing = new THREE.Vector3(1, 0, 0).transformDirection(station.root.matrixWorld);
  const world = (point) => { const v = new THREE.Vector3(...point).applyMatrix4(station.root.matrixWorld); return [round(v.x), round(v.z)]; };
  return { code: spec.id, takes: spec.takes, gives: spec.gives, position: [round(at.x), round(at.z)], height: round(at.y + spec.ports.input.at[1]), heading: round((Math.atan2(-facing.z, facing.x) * 180) / Math.PI, 1), input: world(spec.ports.input.at), output: world(spec.ports.output.at) };
}

export function sceneOf(line) {
  const stations = line.stations.map((station, i) => sceneOfStation(station, line.specs[i]));
  const near = (point, key) => stations.find((station) => Math.hypot(station[key][0] - point.x, station[key][1] - point.z) <= 0.05)?.code ?? null;
  return {
    stations,
    runSize: line.runSize,
    // Which stations a belt joins is read from where it lies, not from the list it came from.
    belts: line.belts.map((belt) => ({ from: near(belt.path.pointAt(0), 'output'), to: near(belt.path.pointAt(belt.length), 'input'), length: round(belt.length), capacity: belt.capacity, ...(belt.kind === 'belt' ? {} : { kind: belt.kind }) })),
  };
}

/** The pictures a row can hold, in the order a line is made. */
const PICTURES = ['document', 'params', 'simpy', 'scene'];
export const PICTURE_NAMES = { document: 'documents', params: 'params', simpy: 'SimPy run', scene: '3D' };
/** How far a measured time of a run may be from the document's: SimPy's is exact, the 3D's within a frame or two (src/sim/conformance.js). */
const timeNear = (seconds) => ({ params: 0.001, simpy: 0.01, scene: Math.max(0.6, 0.02 * seconds) });

export function seenIn(log) {
  const at = new Map();
  const left = new Map();
  const route = [];
  const joins = new Map();
  const phases = {};
  const open = new Map();
  const [here, most, onBelt, mostOn, ride] = [{}, {}, {}, {}, {}];
  let [released, out] = [0, 0];
  const sizes = new Map(); // a pack counts as the released units in it
  log.events.forEach(({ kind, t, unit, into, station, belt, source, phase }) => {
    if (kind === 'pack') {
      sizes.set(into, (sizes.get(into) ?? 1) + (sizes.get(unit) ?? 1));
      here[station] -= 1;
    }
    if (kind === 'release') released += 1;
    if (kind === 'arrive') {
      if (!route.includes(station)) route.push(station);
      if (at.has(unit)) joins.set(source, { from: at.get(unit), to: station });
      if (left.has(unit)) { ride[source] ??= t - left.get(unit); onBelt[source] -= 1; }
      at.set(unit, station);
      here[station] = (here[station] ?? 0) + 1;
      most[station] = Math.max(most[station] ?? 0, here[station]);
    }
    if (kind === 'start') open.set(`${station} ${unit} ${phase}`, t);
    if (kind === 'finish') ((phases[station] ??= {})[phase] ??= []).push(t - open.get(`${station} ${unit} ${phase}`));
    if (kind === 'leave') {
      left.set(unit, t);
      onBelt[belt] = (onBelt[belt] ?? 0) + 1;
      mostOn[belt] = Math.max(mostOn[belt] ?? 0, onBelt[belt]);
    }
    if (['leave', 'exit', 'reject'].includes(kind)) here[station] -= 1;
    if (kind === 'exit' || kind === 'reject') out += sizes.get(unit) ?? 1;
  });
  // The middle time of each phase: one odd unit (the last, which nothing follows) doesn't move it.
  const middle = (times) => [...times].sort((a, b) => a - b)[Math.floor(times.length / 2)];
  Object.values(phases).forEach((own) => Object.keys(own).forEach((name) => { own[name] = round(middle(own[name])); }));
  return { route, joins: Object.fromEntries(joins), released, out, most, mostOn, ride, phases };
}

export function layoutDiff({ lineSpec, stationSpecs, params, line = null, scene = line ? sceneOf(line) : null, log = null, twin = null }) {
  const layout = lineLayout(lineSpec, stationSpecs);
  const code = Object.fromEntries(lineSpec.stations.map((station) => [station.id, station.code]));
  const [ran, played] = [log && seenIn(log), twin && seenIn(twin)];
  const rows = [];
  let group = '';
  /** `values`: a value for each picture that says this; `near`: how far each may be from the document's. */
  const row = (what, values, near = 0) => {
    if (!scene) delete values.scene;
    if (!ran) delete values.simpy;
    const allowed = (picture) => (typeof near === 'number' ? near : near[picture] ?? 0);
    const same = (a, b, by) => {
      if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((value, i) => same(value, b[i], by));
      return typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) <= by + 1e-9 : a === b;
    };
    const own = Object.fromEntries(PICTURES.filter((picture) => picture in values).map((picture) => [picture, values[picture] ?? null]));
    rows.push({ group, what, ...own, ok: Object.entries(own).every(([picture, value]) => same(own.document, value, allowed(picture))) });
  };
  const named = (ids) => ids.map((id) => code[id] ?? id);
  const joinNames = lineSpec.stations.slice(1).map((station, i) => `${lineSpec.stations[i].code} → ${station.code}`);
  const paramsOf = Object.fromEntries(params.stations.map((station) => [station.id, station]));

  group = 'IDs';
  const ids = lineSpec.stations.map((station) => station.id);
  row('Station ids', { document: ids, params: params.stations.map((station) => station.id), ...(log ? { simpy: ran.route } : {}) });
  row('Stations, in order', { document: lineSpec.stations.map((station) => station.code), params: params.stations.map((station) => station.code), simpy: named(ran?.route ?? []), scene: scene?.stations.map((station) => station.code) });
  lineSpec.stations.forEach(({ id, code: name }) => {
    const stops = (list) => (list ?? []).map((stop) => stop.name);
    const said = stops(stationSpecs[id].simulation?.breakdowns);
    if (said.length || paramsOf[id]?.breakdowns.length) row(`${name}: what can stop it`, { document: said, params: stops(paramsOf[id]?.breakdowns) });
  });

  group = 'Links';
  const links = (joins) => params.belts.map((belt) => joins[belt.id]).filter(Boolean).map(({ from, to }) => `${code[from]} → ${code[to]}`);
  row('Belts, in order', { document: joinNames, params: params.belts.map((belt) => `${code[belt.from]} → ${code[belt.to]}`), simpy: ran && links(ran.joins), scene: scene?.belts.map((belt) => `${belt.from} → ${belt.to}`) });
  lineSpec.stations.forEach((station, i) => {
    const { upstream, downstream } = stationSpecs[station.id].connections ?? {};
    const [before, after] = [lineSpec.stations[i - 1], lineSpec.stations[i + 1]];
    const into = params.belts.find((belt) => belt.to === station.id);
    const outOf = params.belts.find((belt) => belt.from === station.id);
    const said = [code[upstream?.station] ?? 'start', code[downstream?.station] ?? 'end'];
    row(`${station.code}: its neighbours`, { document: said, params: [code[into?.from] ?? 'start', code[outOf?.to] ?? 'end'], ...(scene ? { scene: [before?.code ?? 'start', after?.code ?? 'end'].map((name, side) => (scene.belts.some((belt) => (side ? belt.from === station.code && belt.to === name : belt.to === station.code && belt.from === name)) ? name : side ? 'end' : 'start')) } : {}) });
    row(`${station.code}: takes and gives`, { document: [station.takes, station.gives], params: [paramsOf[station.id]?.takes, paramsOf[station.id]?.gives], scene: scene && [scene.stations[i]?.takes ?? station.takes, scene.stations[i]?.gives ?? station.gives] });
  });

  group = 'Capacities';
  const within = (limit, held) => (held === undefined || held <= limit ? limit : held);
  layout.joins.forEach((join, i) => {
    const { kind, places } = joinAt(lineSpec, i, join.travel.length);
    const belt = params.belts[i];
    // A run says it kept to the limit by never holding more; it shows what it held when it did.
    if (kind !== 'belt') row(`${joinNames[i]}: what joins them`, { document: kind, params: belt?.kind ?? 'belt', scene: scene && (scene.belts[i]?.kind ?? 'belt') });
    row(`${joinNames[i]}: places`, { document: places, params: belt?.capacity, simpy: ran && within(places, ran.mostOn[belt?.id]), scene: scene?.belts[i]?.capacity });
  });
  lineSpec.stations.forEach(({ id, code: name, packs = 1 }) => {
    const first = (phases) => PHASES.map((phase) => phases(phase)).find(Boolean);
    const { resources = [], phases = [] } = stationSpecs[id].simulation ?? {};
    const mine = first((phase) => phases.find((entry) => entry.phase === phase));
    const machines = resources.find((resource) => resource.id === mine?.resource)?.capacity;
    const told = paramsOf[id];
    row(`${name}: units at a time`, { document: machines, params: told?.resources[first((phase) => told.phases[phase])?.resource]?.capacity, simpy: ran && (ran.most[id] <= machines * packs ? machines : ran.most[id]) });
  });

  group = 'Units';
  row('Belt speed (m/s)', { document: lineSpec.belt.speed, params: params.belt.speed });
  row('Belt height (m)', { document: lineSpec.belt.height, params: params.belt.height, scene: scene && (scene.stations.find((station) => Math.abs(station.height - lineSpec.belt.height) > 0.005)?.height ?? lineSpec.belt.height) });
  layout.joins.forEach((join, i) => {
    const belt = params.belts[i];
    row(`${joinNames[i]}: length (m)`, { document: round(join.travel.length), params: belt?.length, scene: scene?.belts[i]?.length }, NEAR.m);
    const ride = round(joinAt(lineSpec, i, join.travel.length).travelSeconds);
    row(`${joinNames[i]}: ride (s)`, { document: ride, params: belt?.travelSeconds, simpy: ran && round(ran.ride[belt?.id] ?? 0), ...(played ? { scene: round(played.ride[belt?.id] ?? 0) } : {}) }, { ...timeNear(ride), params: NEAR.m / lineSpec.belt.speed, simpy: NEAR.m / lineSpec.belt.speed });
  });
  lineSpec.stations.forEach(({ id, code: name, packs = 1 }) => {
    const { phases = [], breakdowns = [], scrapRate = 0 } = stationSpecs[id].simulation ?? {};
    const told = paramsOf[id];
    // A station that packs waits for its units: the wait is the line's, not a time in its document.
    phases.map((entry) => (packs > 1 && entry.phase === 'intake' ? packing(stationSpecs[id], entry).intake : entry)).forEach(({ phase, typical }) => row(`${name}: ${phase} (s)`, { document: typical, params: told?.phases[phase]?.typical, simpy: ran && ran.phases[id]?.[phase], ...(played ? { scene: played.phases[id]?.[phase] } : {}) }, timeNear(typical)));
    breakdowns.forEach((stop, b) => row(`${name}: ${stop.name}, every and for (s)`, { document: [stop.mtbf, stop.mttr], params: [told?.breakdowns[b]?.mtbf, told?.breakdowns[b]?.mttr] }));
    row(`${name}: scrapped (share)`, { document: scrapRate, params: told?.scrapRate });
  });

  group = 'Counts';
  row('Stations', { document: lineSpec.stations.length, params: params.stations.length, simpy: ran?.route.length, scene: scene?.stations.length });
  row('Belts', { document: joinNames.length, params: params.belts.length, simpy: ran && Object.keys(ran.joins).length, scene: scene?.belts.length });
  row('Units in a run', { document: lineSpec.runSize, params: params.runSize, simpy: ran?.released, scene: scene?.runSize });
  if (ran) row('Units that came out', { document: lineSpec.runSize, simpy: ran.out, ...(played ? { scene: played.out } : {}) });

  group = 'Floor';
  if (scene) {
    lineSpec.stations.forEach((station, i) => {
      const built = scene.stations[i];
      const placed = layout.stations[i];
      row(`${station.code}: where it stands (m)`, { document: placed.position.map((value) => round(value)), scene: built?.position }, NEAR.m);
      const turn = (deg) => ((round(deg, 1) % 360) + 360) % 360;
      const [said, faces] = [turn((placed.heading * 180) / Math.PI), built && turn(built.heading)];
      row(`${station.code}: the way it faces (°)`, { document: said, scene: built && (Math.min(Math.abs(faces - said), 360 - Math.abs(faces - said)) <= NEAR.deg ? said : faces) });
    });
  }
  const looked = ['documents', 'params', ...(ran ? ['SimPy run'] : []), ...(scene ? ['3D'] : [])];
  return { rows, mismatches: rows.filter((item) => !item.ok).length, checked: `${looked.slice(0, -1).join(', ')} and ${looked.at(-1)}`, scene };
}
