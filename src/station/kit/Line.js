import * as THREE from 'three';
import { group } from './Geometry.js';
import { createBeltMaterial, createKitMaterials } from './Materials.js';
import { smoother, trapezoidDuration } from './Motion.js';
import { createLineConveyor } from './LineConveyor.js';
import { createLineOverhead, createLineRollers, createLineShuttle } from './LineJoins.js';
import { paceOf } from './StepPace.js';
import { sequencersOf } from './StepSequencer.js';
import { joinNumbers } from '../../spec/lineJoins.js';
import { chainOf, linkProblems } from '../../spec/lineLinks.js';
import { groupLayout, laneKind, withGate } from './GroupLayout.js';
import { layoutLine } from './LineLayout.js';
import { MachineGroup } from './MachineGroup.js';
import { RejectGate, gatesOf } from './RejectGate.js';
import { StationEnvironment } from './StationEnvironment.js';
import { words } from './StationManifest.js';
import { simLogFromAddress } from '../../sim/address.js';

export const LINE_STATES = Object.freeze({ IDLE: 'IDLE', RUNNING: 'RUNNING', FINISHED: 'FINISHED' });

const NO_CAMERA = { frameObject() {} };


/** An angle as the shortest turn, −180° to 180°. */
const shortTurn = (angle) => Math.atan2(Math.sin(angle), Math.cos(angle));

/**
 * A production line built from its stations (D40): the same station classes that run alone,
 * placed by a layout template, joined by belt conveyors, and connected through their ports
 * (Ports.js). Nothing here is specific to one line; a generated line's manifest only fills in the
 * numbers.
 *
 *   new ProductionLine({
 *     scene, renderer,
 *     name: 'Pizza line',
 *     stations: [{ id, name, Station, ports: { input: { at, edge }, output: { at, edge } }, footprint }],
 *     layout: { template: 'L', gap: 1.2, radius: 0.8, aisle: 1.5, turnAfter },   (LineLayout.js)
 *     product: { create({ stage, serial }) → product, stage },   the first station's stage
 *     runSize: 8,              products released at the first station per run
 *     belt: { width: 0.4, speed: 0.3, pitch: 0.5 },   pitch = belt length one product needs;
 *                              looks: { belt: '#rrggbb', frame: '#rrggbb' } colours them (optional)
 *   })
 *
 * Between two stations a product rides from one's output point to the next's input point. The
 * belt holds a queue: products move at `belt.speed` and stop `pitch` behind the one in front; the
 * first one waits at the end until the next station takes it. A station's output port is ready
 * while the start of the belt is clear, so a full belt holds the station upstream (back-pressure)
 * and the belt's capacity is the buffer between the two (D11). `buffers` gives each belt's
 * length, capacity and empty travel time, for the simulation model.
 *
 * A station that keeps the units it has taken standing in a row on the belt (one that collects 16
 * cartons before it starts) says how many in `ports.input.standing`: the units behind queue up
 * after them. `ports.input.places` is how many may stand there.
 *
 * Four things a line may say (agent/server/versions.mjs), all optional:
 *   belt.capacities  one entry per belt: the most products it holds, when that is less than fit
 *   joins            one entry per place between two stations, null for the line's belt, else
 *                    { kind: 'rollers' | 'overhead' | 'direct' | 'carried', height, width, speed, pitch }
 *                    (src/spec/lineJoins.js, LineJoins.js). A product keeps the height it was
 *                    handed on at, unless a shuttle carries it to the next station's.
 *   links            [{ from, to }]: the belts by station id, checked against the stations' order
 *   stations[].group { machines, packs, feed, places: [{ in, out }] }: the line has this station that many
 *                    times side by side (MachineGroup.js); `places`: the units each copy's lanes hold
 *   stations[].gate  { start, length, depth, width, room, share }: a reject gate behind it, for a station built
 *                    without a way out for bad units (RejectGate.js, gateSize)
 *   stations[].pace  [{ state, factor } | { state, visits }]: steps that take `factor` times as long as the
 *                    station's own code says, its machine was made faster or slower (StepPace.js)
 *
 * The line has the runtime interface of a scene (show, hide, start, reset, setSpeed, update,
 * status, onUpdate); `lineRuntime()` turns it into a manifest's runtime.
 */
export class ProductionLine {
  constructor({ scene, renderer, name = 'Line', stations, layout = {}, product, runSize = 8, belt = {}, joins = [], links = null }) {
    this.scene = scene;
    this.name = name;
    this.specs = stations;
    this.layoutOptions = layout;
    this.product = product;
    this.runSize = runSize;
    this.links = links;
    this.joins = joins;
    this.belt = { width: 0.4, speed: 0.3, pitch: 0.5, ramp: 0.3, ...belt };
    this.environment = new StationEnvironment({ scene, renderer });
    this.root = null;
    this.speed = 1;
    this.state = LINE_STATES.IDLE;
    this.released = 0;
    this.completed = 0;
    this.time = 0; // seconds of line time since this run started
    this.onUpdate = null;
    // What paces the line: 'Self-timed' (each station's own steps) or a SimPy log being played
    // (src/sim/SimLineDriver.js sets it).
    this.timeline = 'Self-timed';
  }

  get visible() {
    return Boolean(this.root?.visible);
  }

  /** The lanes of the station at `index` when the line has it several times, else null (GroupLayout.js). */
  groupAt(index) {
    const { group: several, footprint, ports, gate } = this.specs[index];
    if (!several) return null;
    const lane = (join) => laneKind(this.joins[join] ?? null, this.belt);
    const before = index > 0 ? lane(index - 1) : null;
    const after = index < this.specs.length - 1 ? lane(index) : null;
    return { ...several, before, after, layout: groupLayout({ footprint, input: ports.input, output: ports.output }, { machines: several.machines, aisle: this.layoutOptions.aisle, before, after, gate: gate?.room ?? 0, feed: several.feed }) };
  }

  /** What the layout needs of each station: its footprint and its two ports. */
  get places() {
    return this.specs.map(({ footprint, ports, gate }, index) => {
      const place = { footprint, input: ports.input, output: ports.output };
      return this.groupAt(index)?.layout ?? (gate && index === this.specs.length - 1 ? withGate(place, gate) : place);
    });
  }

  /** What is wrong with the line's numbers before it is built (empty when it can be built). */
  get problems() {
    const layout = layoutLine(this.places, this.layoutOptions);
    const heights = this.specs.flatMap((station) => [station.ports.input.at[1], station.ports.output.at[1]]);
    const problems = [...layout.problems];
    if (Math.max(...heights) - Math.min(...heights) > 0.005) problems.push(`the stations' belts are not at one height (${[...new Set(heights)].join(', ')} m)`);
    problems.push(...linkProblems({ stations: this.specs, links: this.links ?? chainOf(this.specs) }).map(({ message }) => message));
    return problems;
  }

  build() {
    const problems = this.problems;
    if (problems.length) throw new Error(`${this.name} can't be built: ${problems.join('; ')}`);
    this.layout = layoutLine(this.places, this.layoutOptions);
    this.beltHeight = this.specs[0].ports.output.at[1];
    const root = group(null, this.name.replace(/\s+/g, ''));
    root.visible = false;
    this.scene.add(root);
    this.root = root;
    this.materials = createKitMaterials();

    const beltMaterials = this.beltMaterials();
    this.stations = this.specs.map(({ Station, pace }, index) => {
      const several = this.groupAt(index);
      const station = several
        ? new MachineGroup({ ...several, scene: root, Station, code: this.specs[index].id, edges: { in: this.specs[index].ports.input.edge[0], out: this.specs[index].ports.output.edge[0] }, height: this.beltHeight, materials: this.materials, beltMaterials })
        : new Station({ scene: root, renderer: null, cameraManager: NO_CAMERA, controls: null });
      station.build();
      const { position, heading } = this.layout.stations[index];
      station.root.position.set(position[0], 0, position[1]);
      station.root.rotation.y = heading;
      station.root.visible = true;
      if (pace?.length) sequencersOf(station.cycle).forEach((sequencer) => { sequencer.pace = paceOf(pace); });
      return station;
    });

    this.belts = this.layout.joins.map((join, index) => {
      const said = this.joins[index] ?? null;
      const { length } = join.travel;
      const { kind, speed, pitch, most, travelSeconds } = joinNumbers(said, this.belt, length);
      const conveyor = this.buildJoin({ kind, said, join, index, beltMaterials });
      if (conveyor) root.add(conveyor.root);
      return {
        index, kind, conveyor, path: join.travel, length, items: [], speed, pitch,
        capacity: Math.min(most, this.belt.capacities?.[index] ?? most),
        height: said?.height ?? this.beltHeight,
        lead: 0, // how far a product goes inside the first station before what stands between the two begins
        travelSeconds: kind === 'belt' ? trapezoidDuration(length, this.belt.speed, this.belt.ramp) : travelSeconds,
      };
    });
    this.belts.forEach((belt, index) => {
      const { edge, at } = this.places[index].output;
      belt.lead = Math.hypot(edge[0] - at[0], edge[2] - at[2]);
      if (belt.kind === 'carried') belt.conveyor.set(belt.length, belt.height);
    });
    // The line's footprint, for the automatic checks: every station's and every belt's.
    root.userData.stationBounds = this.footprint();

    this.connectPorts();
    this.buildGates();
    this.reset();
  }

  /** What stands between two stations: the line's belt, rollers, an overhead rail, a shuttle, or nothing. */
  buildJoin({ kind, said, join, index, beltMaterials }) {
    const place = `${index + 1}→${index + 2}`;
    const width = said?.width ?? this.belt.width;
    if (kind === 'direct') return null;
    if (kind === 'rollers') return createLineRollers({ materials: this.materials, path: join.belt, height: said.height ?? this.beltHeight, width, name: `Rollers ${place}` });
    if (kind === 'overhead') return createLineOverhead({ materials: this.materials, path: join.belt, height: said.height, width: said.width, name: `Overhead ${place}` });
    if (kind === 'carried') return createLineShuttle({ materials: this.materials, path: join.belt, width, name: `Shuttle ${place}` });
    return createLineConveyor({ materials: beltMaterials, path: join.belt, beltHeight: this.beltHeight, width: this.belt.width, name: `Belt ${place}` });
  }

  /** The kit's materials, with the colours this line's belts have of their own. */
  beltMaterials() {
    const { belt, frame } = this.belt.looks ?? {};
    const materials = { ...this.materials };
    if (belt) materials.belt = createBeltMaterial(belt);
    if (frame) {
      materials.aluminium = this.materials.aluminium.clone();
      materials.aluminium.color.set(frame);
      // Bare metal takes little colour; a coloured frame is painted.
      Object.assign(materials.aluminium, { metalness: 0.3, roughness: 0.45 });
    }
    return materials;
  }

  connectPorts() {
    const first = this.stations[0];
    first.cycle.ports = {
      input: {
        waiting: 'Run complete: every unit released',
        take: () => {
          if (this.released >= this.runSize) return null;
          this.released += 1;
          return this.product.create({ stage: this.product.stage, serial: this.released });
        },
      },
      output: first.cycle.ports.output,
    };
    this.belts.forEach((belt) => {
      const upstream = this.stations[belt.index];
      const downstream = this.stations[belt.index + 1];
      upstream.cycle.ports = {
        input: upstream.cycle.ports.input,
        output: {
          // Room for one more product: the belt isn't full and its start is clear.
          ready: () => belt.items.length < belt.capacity && (['direct', 'carried'].includes(belt.kind) || belt.items.every((item) => item.s >= belt.pitch)),
          put: (product) => this.onBelt(belt, product),
        },
      };
      downstream.cycle.ports = {
        input: {
          waiting: `Waiting for ${this.specs[belt.index].name}`,
          take: () => this.offBelt(belt),
          standing: 0,
          places: belt.kind === 'belt' ? belt.capacity : 0,
        },
        output: downstream.cycle.ports.output,
      };
    });
    const last = this.stations.at(-1);
    last.cycle.ports = {
      input: last.cycle.ports.input,
      output: {
        ready: () => true,
        put: (product) => {
          this.completed += 1;
          product.dispose();
        },
      },
    };
  }

  /** A reject gate behind each station (and each copy of it) that the line gives one. */
  buildGates() {
    this.specs.forEach(({ gate, ports }, index) => {
      if (!gate) return;
      const { share, ...size } = gate;
      const said = this.joins[index] ?? this.joins[index - 1] ?? null;
      const height = said?.kind === 'direct' ? this.beltHeight : said?.height ?? this.beltHeight;
      (this.stations[index].copies?.map((copy) => copy.station) ?? [this.stations[index]]).forEach((station) => {
        station.gate = new RejectGate({ station, root: station.root, edge: ports.output.edge[0], at: ports.output.at, size, share, height, materials: this.materials });
      });
    });
  }

  /** The floor the line covers: the stations' footprints and the belts between them, in the line's frame. */
  footprint() {
    const bounds = { ...this.layout.bounds };
    this.layout.joins.forEach(({ belt }, index) => {
      const said = this.joins[index];
      if (said?.kind === 'direct') return;
      const reach = (said?.width ?? this.belt.width) / 2 + ({ carried: 0.15, overhead: 0.42 }[said?.kind] ?? 0.05);
      for (let s = 0; s <= belt.length; s += 0.05) {
        const { x, z } = belt.pointAt(s);
        bounds.minX = Math.min(bounds.minX, x - reach);
        bounds.maxX = Math.max(bounds.maxX, x + reach);
        bounds.minZ = Math.min(bounds.minZ, z - reach);
        bounds.maxZ = Math.max(bounds.maxZ, z + reach);
      }
    });
    return bounds;
  }

  /** A product leaves a station: it now rides the belt, in the line's frame. */
  onBelt(belt, product) {
    const { root } = product;
    const before = root.getWorldPosition(new THREE.Vector3());
    this.root.attach(root);
    const item = { product, s: 0, shown: 0 };
    belt.items.push(item);
    if (belt.kind === 'direct') item.s = belt.length;
    else if (belt.kind !== 'belt') {
      // Its own height and the way it faces, which it keeps: `bottom` is how far its origin stands over its underside.
      const bottom = new THREE.Box3().setFromObject(root).min.y;
      Object.assign(item, { way: 0, y: root.position.y, bottom: Number.isFinite(bottom) ? bottom : root.position.y, turn: shortTurn(root.rotation.y - belt.path.pointAt(0).heading) });
    }
    this.placeOnBelt(belt, item);
    this.moved(`${this.specs[belt.index].id} to ${this.specs[belt.index + 1].id}, handed on`, before, root);
  }

  /** The next station takes the product waiting at the end of the belt, if there is one. */
  offBelt(belt) {
    const first = belt.items[0];
    if (!first || first.s < belt.length - 1e-6) return null;
    belt.items.shift();
    if (belt.kind === 'overhead') this.hangOnRail(belt); // its hook is the next station's from here
    this.taken.push({ where: `${this.specs[belt.index].id} to ${this.specs[belt.index + 1].id}, taken`, root: first.product.root, at: first.product.root.getWorldPosition(new THREE.Vector3()) });
    return first.product;
  }

  /** Keeps the furthest a product was set from where it stood as it was handed on or taken (`jumps`). */
  moved(where, from, root) {
    const metres = root.getWorldPosition(new THREE.Vector3()).distanceTo(from);
    if (metres > (this.jumps[where] ?? 0)) this.jumps[where] = Number(metres.toFixed(3));
  }

  placeOnBelt(belt, item) {
    if (belt.kind === 'direct') return;
    const { root } = item.product;
    const at = belt.path.pointAt(item.shown);
    if (belt.kind === 'belt') {
      root.position.set(at.x, this.beltHeight, at.z);
      root.rotation.set(0, at.heading, 0);
      return;
    }
    if (belt.kind === 'rollers' || belt.kind === 'overhead') {
      root.position.set(at.x, item.y, at.z);
      root.rotation.set(0, at.heading + item.turn, 0);
      if (belt.kind === 'overhead') this.hangOnRail(belt);
      return;
    }
    // The shuttle fetches it, takes it across and changes its height (and turns it) on the way.
    const [from, to] = belt.conveyor.reach;
    const across = smoother((item.shown - belt.lead - from) / (to - from));
    const lift = (belt.height - item.bottom) * across;
    root.position.set(at.x, item.y + lift, at.z);
    root.rotation.set(0, at.heading + item.turn * (1 - across), 0);
    const fetching = item.way < belt.length ? smoother(item.way / belt.length) : null;
    if (fetching === null) belt.conveyor.set(item.shown - belt.lead, item.bottom + lift);
    else belt.conveyor.set(to + (from - to) * fetching, belt.height + (item.bottom - belt.height) * fetching);
  }

  /** Every product on an overhead rail hangs on a hook of its own. */
  hangOnRail(belt) {
    belt.items.forEach((item, place) => belt.conveyor.hang(place, item.product, belt.path.pointAt(item.shown).heading));
    belt.conveyor.hide(belt.items.length);
  }

  advanceBelt(belt, time) {
    if (belt.kind === 'direct') return;
    if (belt.kind === 'carried') {
      belt.items.forEach((item) => {
        item.way = Math.min(2 * belt.length, item.way + belt.speed * time);
        item.s = Math.max(0, item.way - belt.length);
        item.shown = item.s;
        this.placeOnBelt(belt, item);
      });
      return;
    }
    let moved = 0;
    let limit = belt.length;
    // Units the next station has taken and keeps standing at the end of the belt: the others queue behind.
    const standing = this.stations[belt.index + 1].cycle.ports.input.standing || 0;
    belt.items.forEach((item, place) => {
      item.s = Math.max(item.s, Math.min(item.s + belt.speed * time, limit));
      const shown = Math.min(item.s, Math.max(0, belt.length - (standing + place) * belt.pitch), item.shown + belt.speed * time);
      if (shown > item.shown) moved = Math.max(moved, shown - item.shown);
      item.shown = Math.max(item.shown, shown);
      this.placeOnBelt(belt, item);
      limit = item.s - belt.pitch;
    });
    if (moved > 0) belt.conveyor.advance(moved);
  }

  async show() {
    if (!this.root) this.build();
    this.root.visible = true;
    this.environment.apply();
    this.reset();
  }

  hide() {
    if (!this.root) return;
    this.reset();
    this.root.visible = false;
    this.environment.restore();
  }

  start() {
    if (this.state === LINE_STATES.FINISHED) this.reset();
    this.state = LINE_STATES.RUNNING;
    this.stations.forEach((station) => station.startCycle());
    this.emit();
  }

  reset() {
    this.belts.forEach((belt) => {
      belt.items.forEach((item) => item.product.dispose());
      belt.items = [];
      if (belt.kind === 'carried') belt.conveyor.set(belt.length, belt.height);
      if (belt.kind === 'overhead') belt.conveyor.hide(0);
    });
    this.stations.forEach((station) => {
      station.resetCycle();
      station.gate?.reset();
    });
    this.jumps = {};
    this.taken = [];
    this.released = 0;
    this.completed = 0;
    this.time = 0;
    this.state = LINE_STATES.IDLE;
    this.step = 'Ready';
    this.lastSteps = this.stations.map((station) => station.cycle.status.step);
    this.emit();
  }

  setSpeed(speed) {
    this.speed = speed;
    this.stations?.forEach((station) => station.setCycleSpeed(speed));
  }

  update(delta) {
    if (!this.visible) return;
    this.stations.forEach((station) => station.update(delta));
    // The line's step is the latest step any of its stations started.
    this.stations.forEach((station, index) => {
      const { step } = station.cycle.status;
      if (step !== this.lastSteps[index]) {
        this.lastSteps[index] = step;
        this.step = `${this.specs[index].name}: ${step}`;
      }
    });
    if (this.state === LINE_STATES.RUNNING) {
      this.time += delta * this.speed;
      this.belts.forEach((belt) => this.advanceBelt(belt, delta * this.speed));
      this.stations.forEach((station) => station.gate?.advance(delta * this.speed));
      // Where the units taken in this frame stand now: a station moves a product from where it was.
      this.taken.splice(0).forEach(({ where, root, at }) => { if (root.parent) this.moved(where, at, root); });
      if (this.released >= this.runSize && this.completed + this.rejected + this.merged >= this.runSize) {
        this.state = LINE_STATES.FINISHED;
        this.stations.forEach((station) => { station.cycle.running = false; });
      }
    }
    this.emit();
  }

  /**
   * Units a station kept back (a reject bin): each station's `rejects` counter, if it has one.
   * `rejected` is read too: builders name it either way, and a reject the line doesn't count
   * stays "in process" for ever, so the run never finishes (the first real line, D44).
   */
  get rejected() {
    return this.stations?.reduce((sum, station) => {
      const { rejects, rejected } = station.cycle.status;
      return sum + (Number(rejects ?? rejected) || 0) + gatesOf(station).reduce((more, gate) => more + gate.rejects, 0);
    }, 0) ?? 0;
  }

  /**
   * Units that became part of another one: a station that packs 4 into 1 adds 3 to its `merged`
   * counter for each one it hands on. They are neither rejects nor still in process.
   */
  get merged() {
    return this.stations?.reduce((sum, station) => sum + (Number(station.cycle.status.merged) || 0), 0) ?? 0;
  }

  get running() {
    return this.state === LINE_STATES.RUNNING;
  }

  /** Each belt between two stations, as the simulation model needs it (D11): metres, units, seconds. */
  get buffers() {
    return (this.belts ?? []).map((belt) => ({
      from: this.specs[belt.index].id,
      to: this.specs[belt.index + 1].id,
      length: Number(belt.length.toFixed(3)),
      capacity: belt.capacity,
      travelSeconds: Number(belt.travelSeconds.toFixed(2)),
    }));
  }

  get status() {
    const { rejected, merged } = this;
    return {
      state: this.state,
      step: this.step ?? 'Ready',
      timeline: this.timeline,
      speed: this.speed,
      released: this.released,
      runSize: this.runSize,
      completed: this.completed,
      rejected,
      merged,
      inProcess: this.released - this.completed - rejected - merged,
      belts: (this.belts ?? []).map((belt) => `${belt.items.length}/${belt.capacity}`).join(' · ') || '—',
      // One read-out per station: station1, station2… (status values stay plain strings and numbers).
      ...Object.fromEntries((this.stations ?? []).map((station, index) => [`station${index + 1}`, `${words(station.cycle.status.state)} · ${station.cycle.status.step}`])),
    };
  }

  emit() {
    this.onUpdate?.({ status: this.status, running: this.running });
  }
}

/** The status read-out of a line, for its manifest's `fields`: the line's counts, then one row per station. */
export function lineFields(stationNames) {
  return [
    ['Line State', (s) => words(s.state)],
    ['Latest Step', (s) => s.step],
    ['Units Released', (s) => `${s.released} / ${s.runSize}`],
    ...stationNames.map((name, index) => [name, (s) => s[`station${index + 1}`]]),
    ['Belts (units / room)', (s) => s.belts],
    ['In Process', (s) => s.inProcess],
    ['Completed / Rejected', (s) => `${s.completed} / ${s.rejected}${s.merged ? ` (${s.merged} packed into others)` : ''}`],
    ['Timeline', (s) => s.timeline],
  ];
}

/** The runtime a manifest's create() returns for a ProductionLine (StationManifest.js). */
export function lineRuntime(line, { cameraManager = null, controls = null } = {}) {
  return {
    get root() { return line.root; },
    // The ProductionLine itself, for the simulation's log player and recorder (src/sim/).
    get line() { return line; },
    // The automatic checks allow a line the triangle budget of a station for each of its stations.
    stationCount: line.specs.reduce((sum, { group: several }) => sum + (several?.machines ?? 1), 0),
    // Each station's object in the scene, in line order (the part editor finds a part's station by it).
    get stationRoots() { return (line.stations ?? []).map((station) => station.root); },
    // Where its run is, so another version of the line can be shown at the same moment.
    get time() { return line.time; },
    async show() {
      await line.show();
      cameraManager?.frameObject(line.root, controls);
      // ?simlog=<url> in the page address: the line plays that SimPy run (sim/README.md).
      await simLogFromAddress(line);
    },
    hide: () => line.hide(),
    start: () => line.start(),
    reset: () => line.reset(),
    setSpeed: (speed) => line.setSpeed(speed),
    update: (delta) => line.update(delta),
    listen: (report) => { line.onUpdate = ({ status, running }) => report(status, running); },
  };
}
