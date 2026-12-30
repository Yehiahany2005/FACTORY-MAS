/*
 * A camera inspection station for any line, made by plain code: what "Add a station" uses on Mock,
 * so adding one can be tried without a model. The team wrote it, no agent did. It takes a unit in on
 * the belt, stops it under a camera, looks at it and hands it on at the stage it came at; it never
 * rejects one. Everything is sized from the line's belt and product.
 *
 *   isInspection(request)                      whether this template is what was asked for
 *   inspectionEntry({ line, index, code, request })  → its entry in the line spec
 *   inspectionSpec({ line, index, like })      → its document. `like`: a neighbour's document, for how
 *                                                it describes the same product
 *   writeInspection(folder, { slug, spec })    writes its code (src/station/…/<line>/<code>/)
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { trapezoidDuration } from '../../src/station/kit/Motion.js';

const round = (value, digits = 3) => Number(value.toFixed(digits));
const RAMP = 0.2;
const CHECK = { stop: 0.3, imaging: 2, result: 0.5, release: 0.3 };
const COLOR = '#3a7d8c';

export const isInspection = (request) => /\b(inspect\w*|check\w*|camera|scan\w*|vision|quality|look\w*\s+at|measur\w*|test\w*)\b/i.test(String(request ?? ''));

/** Where everything stands, from the belt and the product. */
function sizes(line) {
  const { belt, product: { size: [length, height, width] } } = line;
  const side = Math.max(belt.width, width) / 2;
  const ride = round(Math.max(0.45, length / 2 + 0.35), 2);
  const half = round(Math.max(1.5, ride + length / 2 + 0.3), 2);
  const lens = round(belt.height + height + 0.35, 2);
  return {
    ride, half, lens, side: round(side), post: round(side + 0.14),
    minZ: round(-(side + 1.05), 2), maxZ: round(side + 1.45, 2), walkwayZ: round(side + 0.95, 2),
    beam: round(lens + 0.2, 2),
    rideSeconds: round(trapezoidDuration(ride, belt.speed, RAMP), 2),
  };
}

export function inspectionEntry({ line, index, code }) {
  const stage = index < line.stations.length ? line.stations[index].takes : line.stations.at(-1).gives;
  const taken = new Set(line.stations.map(({ id }) => id));
  let id = `${line.meta.id}-inspect`;
  for (let n = 2; taken.has(id); n += 1) id = `${line.meta.id}-inspect-${n}`;
  return { id, code, name: 'Camera inspection', does: `A camera looks at every ${line.product.name.toLowerCase()} and records it; the unit goes on as it came.`, takes: stage, gives: stage };
}

/** The line's product as a neighbour describes it, with nothing done to it here. */
function productOf(line, entry, like) {
  const same = (like?.products ?? []).find((product) => product.id === line.product.id);
  const stage = { stage: entry.takes, description: line.product.stages.find((item) => item.stage === entry.takes)?.description ?? entry.takes };
  const parts = (same?.parts ?? []).map(({ start: _start, end: _end, ...part }) => ({ ...part, handledHere: false }));
  return {
    id: line.product.id, name: line.product.name, description: line.product.description, size: line.product.size, madeHere: false, arrives: stage, leaves: stage,
    frame: { description: 'Unit space: origin at the bottom centre of the unit on the belt top, +X the flow, +Y up, +Z the operator side. It does not turn.', originAtWork: [0, line.belt.height, 0] },
    ...(parts.length ? { parts } : {}),
  };
}

export function inspectionSpec({ line, index, like = null }) {
  const entry = line.stations[index];
  const s = sizes(line);
  const { belt } = line;
  const work = round(CHECK.imaging + CHECK.result);
  const move = round(s.rideSeconds + CHECK.stop);
  const cycle = round(2 * move + work, 2);
  const stop = [0, belt.height, 0];
  const [first, last] = [[-s.ride, belt.height, 0], [s.ride, belt.height, 0]];
  const way = (id) => ({ 'ride-in': { from: first, to: stop, movedBy: ['BeltTop'] }, 'ride-out': { to: last, movedBy: ['BeltTop'] } })[id] ?? {};
  const waits = { movement: { what: line.product.id, from: stop, heldBy: { start: ['BeltTop'] } } };
  const belts = (id, name, action, duration, phase, conveyor, extra = {}) => ({ id, phase, state: phase === 'intake' ? 'INFEED' : 'OUTPUT', name, action, ...extra, duration, equipment: ['LineBelt'], movement: { what: line.product.id, from: stop, ...way(id), heldBy: { start: ['BeltTop'] } }, status: { conveyor } });
  return {
    $schema: '../../../spec/station-spec.schema.json',
    format: 'twingen-station-spec',
    formatVersion: 1,
    meta: {
      id: entry.id, code: entry.code, name: entry.name, status: 'draft', revision: 1, color: COLOR,
      summary: `A camera over the belt looks at every ${line.product.name.toLowerCase()} for ${work} s and records it. No unit is rejected.`,
      line: { id: line.meta.id, name: line.meta.name, order: index + 1 },
      units: { length: 'm', time: 's', angle: 'deg' },
      notes: ['Made from the team\'s inspection template (agent/line-builder/inspection-station.mjs), not written by a model.'],
    },
    layout: {
      footprint: { shape: 'rectangle', center: [0, round((s.minZ + s.maxZ) / 2)], size: [round(2 * s.half), round(s.maxZ - s.minZ)] },
      maxHeight: round(Math.max(3.34, s.beam + 0.1), 2), flowDirection: '+X', operatorSide: '+Z', workPosition: stop,
      ports: { input: { at: [-s.ride, belt.height, 0], edge: [-s.half, belt.height, 0] }, output: { at: [s.ride, belt.height, 0], edge: [s.half, belt.height, 0] } },
      zones: [{ id: 'Walkway', name: 'Operator walkway', x: [-s.half, s.half], z: [s.walkwayZ, s.maxZ] }],
      details: ['The belt runs along z = 0; a unit stops at x = 0 under the camera.'],
    },
    products: [productOf(line, entry, like)],
    equipment: [
      { id: 'StationBase', name: 'Floor slab', kind: 'floor', kit: 'createStationBase', position: [0, 0, round((s.minZ + s.maxZ) / 2)], size: [round(2 * s.half), 0.02, round(s.maxZ - s.minZ)], options: { bounds: { minX: -s.half, maxX: s.half, minZ: s.minZ, maxZ: s.maxZ }, walkwayZ: s.walkwayZ } },
      { id: 'LineBelt', name: 'Belt conveyor', kind: 'beltConveyor', kit: 'createLineConveyor', position: [0, 0, 0], size: [round(2 * s.half), belt.height, round(belt.width + 0.06)], options: { beltHeight: belt.height, width: belt.width }, pieces: [{ id: 'BeltTop', name: 'Belt top', shape: 'box', size: [round(2 * s.half), 0.05, belt.width], at: [0, round(belt.height - 0.025), 0], holds: 'rests', carries: { how: 'over', along: ['x'] } }], details: ['It stops while a unit is looked at.'] },
      { id: 'StationSign', name: 'Station sign', kind: 'sign', kit: 'createStationSign', position: [0, 0, round(s.minZ + 0.45)], size: [2, 3.33, 0.08], options: { code: entry.code, title: entry.name, color: COLOR } },
      { id: 'ControlPanel', name: 'Operator panel (HMI)', kind: 'controlPanel', kit: 'createControlPanel', position: [round(0.5 - s.half), 0, round(s.side + 0.6)], size: [0.62, 1.44, 0.46] },
      { id: 'StackLight', name: 'Stack light', kind: 'stackLight', kit: 'createStackLight', position: [round(s.half - 0.25), 0, round(-(s.side + 0.35))], size: [0.12, 2.11, 0.12] },
      {
        id: 'CameraGate', name: 'Camera on a gate', kind: 'custom', position: [0, 0, 0], size: [0.2, round(s.beam + 0.03), round(2 * s.post + 0.2)],
        tools: [{ id: 'InspectionCamera', name: 'Inspection camera with ring light', kind: 'custom', details: ['Hangs under the middle of the beam, looking straight down; its ring light is on while it looks.'] }],
        pieces: [
          ...[-1, 1].map((side) => ({ id: side < 0 ? 'GatePostRear' : 'GatePostFront', name: 'Gate post', shape: 'box', size: [0.06, s.beam, 0.06], at: [0, round(s.beam / 2), round(side * s.post)] })),
          { id: 'GateBeam', name: 'Gate beam', shape: 'box', size: [0.06, 0.06, round(2 * s.post + 0.06)], at: [0, s.beam, 0] },
          { id: 'CameraBody', name: 'Camera with its ring light', shape: 'box', size: [0.12, 0.15, 0.12], at: [0, round(s.beam - 0.105), 0] },
        ],
        details: [`Two grey posts either side of the belt carry a beam ${s.beam} m up; the camera is ${round(s.lens - belt.height - line.product.size[1], 2)} m above the unit.`],
      },
    ],
    connections: {
      upstream: null, downstream: null,
      interface: { kind: 'beltConveyor', height: belt.height, options: { width: belt.width, speed: belt.speed } },
      handshake: 'One unit at a time. The station takes a unit only when one is offered (else WAITING) and keeps it until the belt out has room (HOLDING).',
      standAlone: 'Alone, a new unit appears at the input port each cycle and the unit that leaves is removed.',
    },
    process: {
      summary: 'A unit rides in and stops under the camera. The camera looks at it and its result is recorded. The unit rides out.',
      recipes: { conveyorTravel: { kit: 'trapezoidTravel', speed: belt.speed, ramp: RAMP } },
      steps: [
        belts('ride-in', 'Unit rides in', 'conveyorTravel', s.rideSeconds, 'intake', 'RUNNING', { distance: s.ride }),
        belts('stop', 'Belt stopped, unit in place', 'stop', CHECK.stop, 'intake', 'STOPPED'),
        { id: 'look', phase: 'work', state: 'CHECKING', name: 'Camera looks at the unit', action: 'inspect', duration: CHECK.imaging, equipment: ['CameraGate'], tool: 'InspectionCamera', ...waits, status: { camera: 'IMAGING' } },
        { id: 'record', phase: 'work', state: 'CHECKING', name: 'Result recorded', action: 'inspect', duration: CHECK.result, equipment: ['CameraGate'], tool: 'InspectionCamera', ...waits, status: { camera: 'RESULT' } },
        belts('release', 'Belt restarts', 'release', CHECK.release, 'output', 'STARTING'),
        belts('ride-out', 'Unit rides out', 'conveyorTravel', s.rideSeconds, 'output', 'RUNNING', { distance: s.ride }),
      ],
    },
    states: {
      list: [
        { id: 'IDLE', meaning: 'Stopped, waiting for Start.', color: '#f2a516' },
        { id: 'INFEED', meaning: 'A unit is coming in and stopping under the camera.', color: '#4fb3e8' },
        { id: 'CHECKING', meaning: 'The camera is looking at the unit.', color: '#5d8de0' },
        { id: 'OUTPUT', meaning: 'The unit is leaving.', color: '#39c46a' },
        { id: 'WAITING', meaning: 'No unit is offered yet.', color: '#f2a516', lineOnly: true },
        { id: 'HOLDING', meaning: 'Finished, but the belt out is full.', color: '#f2a516', lineOnly: true },
      ],
      status: [
        { key: 'state', name: 'Process State', type: 'state' }, { key: 'step', name: 'Current Step', type: 'text' },
        { key: 'unit', name: 'Unit', type: 'text', meaning: 'Number of the unit here, or — when empty.' },
        { key: 'conveyor', name: 'Belt', type: 'text', values: ['STOPPED', 'STARTING', 'RUNNING'] },
        { key: 'camera', name: 'Camera', type: 'text', values: ['OFF', 'IMAGING', 'RESULT'] },
        { key: 'checked', name: 'Units checked', type: 'count' }, { key: 'completed', name: 'Units completed', type: 'count' }, { key: 'cycles', name: 'Machine cycles', type: 'count' },
        { key: 'speed', name: 'Speed', type: 'number' },
      ],
      panel: { title: `${entry.code} · CAMERA INSPECTION`, rows: [{ label: 'Unit', show: '{unit}' }, { label: 'Camera', show: '{camera}' }, { label: 'Units checked', show: '{checked}' }] },
      sidebar: [{ label: 'Process State', show: '{state}' }, { label: 'Current Step', show: '{step}' }, { label: 'Unit', show: '{unit}' }, { label: 'Camera', show: '{camera}' }, { label: 'Units Checked', show: '{checked}' }],
      stackLight: { off: 'Stopped', run: 'Running', wait: 'WAITING or HOLDING', alarm: 'Not used' },
    },
    simulation: {
      resources: [{ id: 'cell', equipment: ['LineBelt', 'CameraGate'], capacity: 1 }],
      phases: [['intake', move, 'fixed', move], ['work', work, 'triangular', round(work * 1.05)], ['output', move, 'fixed', move]].map(([phase, typical, distribution, max]) => ({ phase, resource: 'cell', distribution, min: typical, typical, max })),
      breakdowns: [{ resource: 'cell', name: 'Camera lens needs cleaning', mtbf: 14400, mttr: 60 }],
      scrapRate: 0,
    },
    kpis: [
      { id: 'throughput', name: 'Units per hour (alone)', unit: '1/h', target: round(3600 / cycle, 1), headline: true, how: `3600 ÷ the unit-to-unit time of ${cycle} s.` },
      { id: 'unitInterval', name: 'Unit-to-unit time (alone)', unit: 's', target: cycle, how: 'Time between two units leaving the station.' },
      { id: 'checkTime', name: 'Check time per unit', unit: 's', target: work, headline: true, how: 'Time per unit in CHECKING.' },
    ],
    acceptance: [
      { id: 'AC-interval', text: `Alone, a unit leaves the station every ${cycle} s ±10%.`, checkedBy: 'code', check: { kind: 'unitInterval', counter: 'completed', target: cycle, tolerance: 0.1 } },
      { id: 'AC-check-time', text: `The camera looks at a unit for ${work} s ±10%.`, checkedBy: 'code', check: { kind: 'stateTime', states: ['CHECKING'], counter: 'completed', target: work, tolerance: 0.1 } },
      { id: 'AC-order', text: 'Each unit rides in, is looked at, and rides out.', checkedBy: 'code', check: { kind: 'stepOrder', contains: ['Unit rides in', 'Camera looks at the unit', 'Unit rides out'] } },
      { id: 'AC-states', text: 'The station shows its working states.', checkedBy: 'code', check: { kind: 'statesSeen', states: ['INFEED', 'CHECKING', 'OUTPUT'] } },
      { id: 'AC-automatic', text: 'The automatic checks pass.', checkedBy: 'code', check: { kind: 'automaticChecks' } },
      { id: 'AC-names', text: 'Every machine, tool, product and part in this document is an object of the same name in the scene.', checkedBy: 'code', check: { kind: 'objectNames' } },
      { id: 'AC-budget', text: 'At most 60,000 triangles and 600 meshes.', checkedBy: 'code', check: { kind: 'budget', triangles: 60000, meshes: 600 } },
      { id: 'AC-look', text: 'The camera hangs over the stopped unit with its ring light on.', checkedBy: 'reviewer', views: ['focus:CameraGate', 'iso'], times: [round(move + 1, 1)] },
    ],
    assumptions: [
      { id: 'A-passes', text: 'The camera records every unit but takes none out: no scrap here.', refs: ['/simulation/scrapRate'], confirmed: false },
      { id: 'A-time', text: `It looks at a unit for ${work} s; the rides in and out follow from the belt's ${belt.speed} m/s.`, refs: ['/process/steps/2/duration', '/process/steps/3/duration'], confirmed: false },
      { id: 'A-stop', text: 'The lens is cleaned about every 4 hours of work, taking 1 minute.', refs: ['/simulation/breakdowns/0'], confirmed: false },
    ],
  };
}

// ---- Its code ---------------------------------------------------------------------------------------

const definitionSource = (spec) => {
  const { layout, process, equipment } = spec;
  const place = (id) => equipment.find((item) => item.id === id).position;
  const gate = equipment.find((item) => item.id === 'CameraGate').size;
  const [width] = [spec.connections.interface.options.width];
  const value = {
    code: spec.meta.code, title: spec.meta.name, color: spec.meta.color,
    bounds: equipment[0].options.bounds, walkwayZ: equipment[0].options.walkwayZ,
    beltHeight: layout.workPosition[1], beltWidth: width, beltSpeed: process.recipes.conveyorTravel.speed, beltRamp: RAMP,
    ports: { input: layout.ports.input, output: layout.ports.output },
    gate: { height: gate[1], postZ: round((gate[2] - 0.2) / 2) },
    sign: place('StationSign'), panel: place('ControlPanel'), light: place('StackLight'),
    stage: spec.products[0].arrives.stage,
    timing: { stop: CHECK.stop, imaging: CHECK.imaging, result: CHECK.result, release: CHECK.release, wait: 0.5 },
  };
  return `// ${spec.meta.code} · ${spec.meta.name}. Numbers only, from its document (station frame: +X flow, z = 0 the belt's centre).
export const INSPECT = ${JSON.stringify(value, null, 2)};
`;
};

const EQUIPMENT = `// The inspection station's machines: the kit's floor, belt, sign, panel and light, and a camera on a gate.
import { box, cylinder, group, lathe, roundedBox } from '../../../kit/Geometry.js';
import { createKitMaterials, createLampMaterial } from '../../../kit/Materials.js';
import { createStationBase } from '../../../kit/StationBase.js';
import { createStackLight, createStationSign } from '../../../kit/Equipment.js';
import { createControlPanel } from '../../../kit/ControlPanel.js';
import { createLineConveyor } from '../../../kit/LineConveyor.js';
import { LinePath } from '../../../kit/LineLayout.js';
import { INSPECT } from './InspectionDefinition.js';

function createCameraGate(materials) {
  const { height, postZ } = INSPECT.gate;
  const root = group(null, 'CameraGate');
  [-1, 1].forEach((side) => {
    box(root, [0.2, 0.01, 0.2], [0, 0.005, side * postZ], materials.frameDark, 'Post base plate');
    roundedBox(root, [0.06, height - 0.07, 0.06], [0, 0.01 + (height - 0.07) / 2, side * postZ], materials.machineGrey, 'Gate post', 0.004, 1);
  });
  roundedBox(root, [0.06, 0.06, 2 * postZ + 0.06], [0, height - 0.03, 0], materials.machineGrey, 'Gate beam', 0.004, 1);
  const camera = group(root, 'InspectionCamera', [0, height - 0.06, 0]);
  roundedBox(camera, [0.08, 0.13, 0.08], [0, -0.065, 0], materials.plasticBlack, 'Camera body', 0.005, 1);
  cylinder(camera, 0.02, 0.025, [0, -0.1425, 0], materials.lens, 'Camera lens', { segments: 20 });
  lathe(camera, [[0.025, 0], [0.06, 0], [0.06, 0.012], [0.025, 0.012], [0.025, 0]], [0, -0.145, 0], materials.ringLight, 'Ring light', { segments: 28 });
  return root;
}

export function buildInspection() {
  const materials = { ...createKitMaterials(), ringLight: createLampMaterial(0xfff6e0) };
  const { bounds, beltHeight, beltWidth } = INSPECT;
  const root = group(null, \`\${INSPECT.code} \${INSPECT.title}\`);
  const base = createStationBase({ materials, bounds, walkwayZ: INSPECT.walkwayZ });
  base.root.name = 'StationBase';
  root.add(base.root);
  const conveyor = createLineConveyor({ materials, path: new LinePath([{ kind: 'line', from: [bounds.minX, 0], to: [bounds.maxX, 0] }]), beltHeight, width: beltWidth, name: 'LineBelt' });
  root.add(conveyor.root);
  root.add(createCameraGate(materials));
  const sign = createStationSign(materials, { code: INSPECT.code, title: INSPECT.title, color: INSPECT.color });
  sign.root.name = 'StationSign';
  sign.root.position.set(...INSPECT.sign);
  root.add(sign.root);
  const controlPanel = createControlPanel({
    materials,
    title: \`\${INSPECT.code} · CAMERA INSPECTION\`,
    describe: (status) => ({ rows: [['Unit', status.unit], ['Camera', status.camera], ['Units checked', status.checked]], bar: { fraction: status.looked, label: \`Speed \${status.speed}×\` } }),
    stateColors: { INFEED: '#4fb3e8', CHECKING: '#5d8de0', OUTPUT: '#39c46a', WAITING: '#f2a516', HOLDING: '#f2a516' },
  });
  controlPanel.root.name = 'ControlPanel';
  controlPanel.root.position.set(...INSPECT.panel);
  root.add(controlPanel.root);
  const stackLight = createStackLight(materials);
  stackLight.root.name = 'StackLight';
  stackLight.root.position.set(...INSPECT.light);
  root.add(stackLight.root);
  return { root, materials, conveyor, controlPanel, stackLight };
}
`;

const CYCLE = `import { StepSequencer } from '../../../kit/StepSequencer.js';
import { setLamp } from '../../../kit/Materials.js';
import { trapezoidDuration, trapezoidTravel } from '../../../kit/Motion.js';
import { standAlonePorts } from '../../../kit/Ports.js';
import { createProduct } from '../product/index.js';
import { INSPECT } from './InspectionDefinition.js';

/** A unit rides in, stops under the camera, is looked at and rides out at the stage it came at. */
export class InspectionCycle {
  constructor({ parts, onUpdate }) {
    this.parts = parts;
    this.onUpdate = onUpdate;
    this.speed = 1;
    this.running = false;
    this.product = null; // the unit at the station
    this.finished = false;
    this.ports = standAlonePorts({ make: (serial) => createProduct({ stage: INSPECT.stage, serial }) });
    this.sequencer = new StepSequencer({
      plan: () => this.plan(),
      onStepStart: (step) => Object.assign(this.status, { state: step.state, step: step.label }, step.status),
    });
    this.reset();
  }

  start() {
    this.running = true;
    this.emit();
  }

  reset() {
    this.running = false;
    this.sequencer.clear();
    this.product?.dispose();
    this.product = null;
    this.finished = false;
    this.ports.reset?.();
    setLamp(this.parts.materials.ringLight, false);
    this.status = { state: 'IDLE', step: 'Ready', unit: '—', conveyor: 'STOPPED', camera: 'OFF', looked: 0, checked: 0, completed: 0, cycles: 0, speed: this.speed };
    this.emit();
  }

  setSpeed(speed) {
    this.speed = speed;
    this.status.speed = speed;
  }

  update(delta) {
    if (this.running) this.sequencer.advance(delta * this.speed);
    const waiting = ['WAITING', 'HOLDING'].includes(this.status.state);
    this.parts.stackLight.set(!this.running ? 'off' : waiting ? 'wait' : 'run');
    this.emit();
  }

  emit() {
    this.onUpdate?.(this.status, this.running);
  }

  plan() {
    const { timing, ports } = INSPECT;
    if (this.finished) {
      if (!this.ports.output.ready()) {
        this.sequencer.queue('HOLDING', 'Holding: the belt out is full', timing.wait, { conveyor: 'STOPPED' });
        return;
      }
      this.sequencer.queue('OUTPUT', 'Unit handed on', 0, {}, {
        onEnd: () => {
          const { product } = this;
          this.product = null;
          this.finished = false;
          this.ports.output.put(product);
          this.status.completed += 1;
          this.status.cycles += 1;
        },
      });
      return;
    }
    const product = this.ports.input.take();
    if (!product) {
      this.sequencer.queue('WAITING', this.ports.input.waiting, timing.wait, { conveyor: 'STOPPED' });
      return;
    }
    this.product = product;
    const lamp = this.parts.materials.ringLight;
    this.ride(product, ports.input.at[0], 0, 'INFEED', 'Unit rides in', { unit: String(product.serial).padStart(4, '0'), conveyor: 'RUNNING', camera: 'OFF', looked: 0 }, () => {
      this.parts.root.attach(product.root);
      product.root.position.set(...ports.input.at);
      product.root.rotation.set(0, 0, 0);
    });
    this.sequencer.queue('INFEED', 'Belt stopped, unit in place', timing.stop, { conveyor: 'STOPPED' });
    this.sequencer.queue('CHECKING', 'Camera looks at the unit', timing.imaging, { camera: 'IMAGING' }, {
      onStart: () => setLamp(lamp, true),
      onUpdate: (progress) => { this.status.looked = progress; },
      onEnd: () => setLamp(lamp, false),
    });
    this.sequencer.queue('CHECKING', 'Result recorded', timing.result, { camera: 'RESULT' }, { onEnd: () => { this.status.checked += 1; } });
    this.sequencer.queue('OUTPUT', 'Belt restarts', timing.release, { conveyor: 'STARTING', camera: 'OFF' });
    this.ride(product, 0, ports.output.at[0], 'OUTPUT', 'Unit rides out', { conveyor: 'RUNNING' }, null, () => { this.finished = true; });
  }

  ride(product, from, to, state, label, status, onStart, onEnd) {
    const { beltSpeed, beltRamp } = INSPECT;
    const distance = to - from;
    // To the hundredth, as the document's steps say it.
    const duration = Number(trapezoidDuration(distance, beltSpeed, beltRamp).toFixed(2));
    const travelled = (progress) => (progress >= 1 ? distance : trapezoidTravel(progress * trapezoidDuration(distance, beltSpeed, beltRamp), distance, beltSpeed, beltRamp));
    this.sequencer.queue(state, label, duration, status, {
      onStart,
      onUpdate: (progress, previous) => {
        product.root.position.x = from + travelled(progress);
        this.parts.conveyor.advance(travelled(progress) - travelled(previous));
      },
      onEnd,
    });
  }
}
`;

const STATION = `import { StationController } from '../../../kit/StationController.js';
import { buildInspection } from './InspectionEquipment.js';
import { InspectionCycle } from './InspectionCycle.js';

export class InspectionStation extends StationController {
  constructor(options) {
    super({
      ...options,
      buildParts: () => buildInspection(),
      createCycle: (parts, onUpdate) => new InspectionCycle({ parts, onUpdate }),
    });
  }
}
`;

const manifestSource = (id, spec) => `import { cycleStation, defineStation, words } from '../../../kit/StationManifest.js';

export default defineStation({
  id: '${id}',
  name: ${JSON.stringify(`${spec.meta.code} · ${spec.meta.name} (${id})`)},
  type: 'Camera inspection (the team\\'s template)',
  description: ${JSON.stringify(spec.meta.summary)},
  async create({ scene, renderer, cameraManager, controls }) {
    const { InspectionStation } = await import('./InspectionStation.js');
    return cycleStation(new InspectionStation({ scene, renderer, cameraManager, controls }));
  },
  fields: [
    ['Process State', (s) => words(s.state)],
    ['Current Step', (s) => s.step],
    ['Unit', (s) => s.unit],
    ['Camera', (s) => s.camera],
    ['Units Checked', (s) => s.checked],
  ],
});
`;

/** `slug`: the line's folder name; `folder`: the station's own folder inside it. */
export function writeInspection(folder, { slug, spec }) {
  const id = `${slug}-${path.basename(folder)}`;
  const own = structuredClone(spec);
  own.meta.id = id;
  const files = {
    'InspectionDefinition.js': definitionSource(spec), 'InspectionEquipment.js': EQUIPMENT, 'InspectionCycle.js': CYCLE, 'InspectionStation.js': STATION,
    'manifest.js': manifestSource(id, spec), 'spec.json': `${JSON.stringify(own, null, 2)}\n`,
    'NOTES.md': '# Notes\n\nWritten by the program from the team\'s inspection template (agent/line-builder/inspection-station.mjs). No agent built it.\n',
  };
  mkdirSync(folder, { recursive: true });
  Object.entries(files).forEach(([name, text]) => writeFileSync(path.join(folder, name), text));
  return Object.keys(files);
}
