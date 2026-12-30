import * as THREE from 'three';
import { addMesh, box, cylinder, cylinderBetween, group, hose, roundedBox } from '../../../kit/Geometry.js';
import { createKitMaterials, createLampMaterial, setLamp } from '../../../kit/Materials.js';
import { createStationBase } from '../../../kit/StationBase.js';
import { createStackLight, createStationSign } from '../../../kit/Equipment.js';
import { createControlPanel } from '../../../kit/ControlPanel.js';
import { TEST } from './BrakeTestDefinition.js';

const lerp = (a, b, t) => a + (b - a) * t;

function createMaterials() {
  return { ...createKitMaterials(), lamp: createLampMaterial(0x39c46a) };
}

function describe(status) {
  return {
    rows: [
      ['Unit', status.unit],
      ['Hoist', status.hoist],
      ['Wheel speed', `${status.wheelRpm} rpm`],
      ['Brakes tested', `${status.brakes} / ${status.brakeTotal}`],
      ['Bikes tested', status.completed],
    ],
    bar: { fraction: status.brakes / status.brakeTotal, label: `Brakes ${status.brakes}/${status.brakeTotal}   ·   Speed ${status.speed}×` },
  };
}

/** HookConveyor: the last 3.1 m of the overhead rail on two portal frames. */
function buildHookConveyor(materials) {
  const root = group(null, 'HookConveyor');
  const { rail } = TEST;
  const length = rail.x1 - rail.x0;
  const cx = (rail.x0 + rail.x1) / 2;
  const beam = group(root, 'Rail I-beam');
  box(beam, [length, 0.015, rail.width], [cx, rail.y + 0.0525, 0], materials.aluminium, 'Rail top flange');
  box(beam, [length, 0.015, rail.width], [cx, rail.y - 0.0525, 0], materials.aluminium, 'Rail bottom flange');
  box(beam, [length, 0.09, 0.02], [cx, rail.y, 0], materials.aluminium, 'Rail web');
  roundedBox(root, [0.1, 0.12, 0.12], [0.7, rail.y, 0], materials.safetyYellow, 'End stop block', 0.006, 1);
  [-2.1, 0.65].forEach((x, index) => {
    const frame = group(root, `Portal frame ${index + 1}`);
    [-0.85, 0.85].forEach((z) => {
      box(frame, [0.1, 2.12, 0.1], [x, 1.06, z], materials.frameDark, 'Portal column');
      box(frame, [0.2, 0.01, 0.2], [x, 0.005, z], materials.frameDark, 'Column base plate');
      [[-0.07, -0.07], [0.07, 0.07], [-0.07, 0.07], [0.07, -0.07]].forEach(([dx, dz]) => {
        cylinder(frame, 0.008, 0.012, [x + dx, 0.016, z + dz], materials.chrome, 'Anchor bolt', { segments: 6 });
      });
    });
    roundedBox(frame, [0.12, 0.12, 1.8], [x, 2.18, 0], materials.frameDark, 'Portal cross beam', 0.004, 1);
  });
  return root;
}

/** BikeHoist: trolley and chain hoist on the rail; the chain follows the hook. */
function buildHoist(materials) {
  const root = group(null, 'BikeHoist');
  const { rail, hoist } = TEST;
  [-0.07, 0.07].forEach((z) => roundedBox(root, [0.2, 0.14, 0.02], [0, rail.y - 0.01, z], materials.machineGrey, 'Trolley plate', 0.004, 1));
  roundedBox(root, [0.22, 0.02, 0.16], [0, 2.23, 0], materials.machineGrey, 'Trolley bridge', 0.004, 1);
  [-0.07, 0.07].forEach((dx) => [-0.059, 0.059].forEach((z) => cylinder(root, 0.022, 0.012, [dx, rail.y - 0.0525 + 0.0, z], materials.plasticBlack, 'Trolley wheel', { axis: 'z', segments: 12 })));
  roundedBox(root, [0.3, 0.24, 0.22], [0, 2.12, 0], materials.machineBlue, 'Hoist body', 0.02, 2);
  cylinder(root, 0.05, 0.1, [0.0, 2.12, 0.16], materials.motor, 'Hoist motor', { axis: 'z', segments: 16 });
  roundedBox(root, [0.12, 0.08, 0.05], [0, 2.07, -0.135], materials.plasticBlack, 'Chain bucket', 0.006, 1);
  cylinder(root, 0.012, 0.03, [0, 2.0 - 0.015, 0.03], materials.chrome, 'Chain exit', { segments: 8 });
  const chain = addMesh(root, new THREE.CylinderGeometry(0.008, 0.008, 1, 8), materials.chrome, 'Load chain', [0, 1.5, 0.03]);

  const hook = group(root, 'Hoist hook');
  const centreY = 0; // the ring's centre; the hook's origin
  const ringGeometry = new THREE.TorusGeometry(0.03, 0.006, 6, 16, Math.PI);
  ringGeometry.rotateZ(Math.PI);
  ringGeometry.rotateY(Math.PI / 2);
  addMesh(hook, ringGeometry, materials.chrome, 'Hook bend', [0, centreY, 0]);
  cylinderBetween(hook, [0, centreY, 0.03], [0, centreY + 0.12, 0.03], 0.006, materials.chrome, 'Hook shank', 8);
  cylinderBetween(hook, [0, centreY, -0.03], [0, centreY + 0.03, -0.03], 0.006, materials.chrome, 'Hook tip', 8);
  roundedBox(hook, [0.04, 0.04, 0.04], [0, centreY + 0.14, 0.03], materials.machineGrey, 'Link block', 0.004, 1);

  const result = {
    root,
    /** carriage x, hook bend's inner bottom height, sideways slide of the hook. */
    set(x, hookRef, z = 0) {
      root.position.x = x;
      hook.position.set(0, hookRef + 0.024, z);
      const top = hookRef + 0.024 + 0.16;
      const length = hoist.bodyBottom - top;
      chain.scale.y = Math.max(0.01, length);
      chain.position.set(0, top + length / 2, 0.03 + z);
    },
  };
  result.set(hoist.startX, TEST.bike.hangY + hoist.hookToBike);
  return result;
}

/** One pneumatic/clamp pad group: cylinder body fixed on a post, a rod and a pad that move. */
function createPusher(parent, materials, { name, sign, x, y, bodyFrom, bodyTo, padSize, padMaterial, rodRadius }) {
  const root = group(parent, name);
  const bodyLength = Math.abs(bodyTo - bodyFrom);
  cylinder(root, 0.02, bodyLength, [x, y, sign * (bodyFrom + bodyTo) / 2], materials.aluminium, `${name} cylinder`, { axis: 'z', segments: 14 });
  const rod = addMesh(root, new THREE.CylinderGeometry(rodRadius, rodRadius, 1, 8).rotateX(Math.PI / 2), materials.chrome, `${name} rod`);
  const pad = roundedBox(root, padSize, [x, y, 0], padMaterial, `${name} pad`, 0.002, 1);
  return {
    root,
    /** `inner` is the distance of the pad's inner face from the middle plane. */
    set(inner) {
      const thick = padSize[2];
      pad.position.set(x, y, sign * (inner + thick / 2));
      const end = inner + thick;
      const length = Math.max(0.001, bodyTo - end);
      rod.scale.z = length;
      rod.position.set(x, y, sign * (end + length / 2));
    },
  };
}

/** TestStand: deck, four rollers with motors, and the frame clamp. */
function buildTestStand(materials) {
  const root = group(null, 'TestStand');
  const { stand, clamp } = TEST;
  roundedBox(root, stand.deck, [0, 0.03, 0], materials.frameDark, 'Stand deck', 0.004, 1);
  [-1, 1].forEach((side) => {
    box(root, [1.6, 0.003, 0.03], [0, 0.0615, side * 0.52], materials.safetyYellow, 'Deck edge strip');
    box(root, [0.03, 0.003, 1.0], [side * 0.785, 0.0615, 0], materials.safetyYellow, 'Deck end strip');
  });
  [-0.7, 0.7].forEach((x) => [-0.45, 0.45].forEach((z) => cylinder(root, 0.03, 0.02, [x, 0.01, z], materials.rubber, 'Stand foot', { segments: 10 })));

  const wheelRollers = group(root, 'WheelRollers');
  const rollers = { front: [], rear: [] };
  stand.rollerX.forEach((x, index) => {
    const roller = group(wheelRollers, `Roller ${index + 1}`, [x, stand.rollerRadius, 0]);
    cylinder(roller, stand.rollerRadius, 0.14, [0, 0, 0], materials.stainless, 'Roller drum', { axis: 'z', segments: 20 });
    [-1, 1].forEach((side) => cylinder(roller, 0.03, 0.012, [0, 0, side * 0.076], materials.plasticBlack, 'Roller end cap', { axis: 'z', segments: 10 }));
    // Only the yellow stripes turn (the drum looks the same turning or not).
    const spinner = group(roller, 'Roller stripes');
    [0, Math.PI].forEach((angle) => {
      const stripe = box(spinner, [0.006, 0.012, 0.14], [Math.cos(angle) * 0.044, Math.sin(angle) * 0.044, 0], materials.safetyYellow, 'Roller stripe');
      stripe.rotation.z = angle;
    });
    rollers[x > 0 ? 'front' : 'rear'].push(spinner);
  });
  box(wheelRollers, [0.16, 0.12, 0.06], [0, 0.12, -0.5], materials.darkPanel, 'Motor junction box');
  stand.wheelX.forEach((wx) => {
    const motor = group(wheelRollers, 'Roller motor', [wx, 0.11, -0.21]);
    cylinder(motor, 0.05, 0.14, [0, 0, 0], materials.motor, 'Motor body', { axis: 'z', segments: 16 });
    cylinder(motor, 0.035, 0.03, [0, 0, -0.085], materials.plasticBlack, 'Motor fan cover', { axis: 'z', segments: 12 });
    roundedBox(wheelRollers, [0.34, 0.1, 0.03], [wx, 0.095, -0.11], materials.machineGrey, 'Belt cover', 0.004, 1);
    hose(wheelRollers, [[wx, 0.11, -0.3], [wx * 0.8, 0.09, -0.4], [wx * 0.1, 0.11, -0.47]], 0.008, materials.hose, 'Motor cable');
  });

  const frameClamp = group(root, 'Frame clamp');
  const pushers = [-1, 1].map((sign) => {
    box(frameClamp, [0.05, 0.52, 0.05], [clamp.x, 0.32, sign * clamp.z], materials.machineGrey, 'Clamp post');
    return createPusher(frameClamp, materials, {
      name: sign > 0 ? 'Clamp front' : 'Clamp rear', sign, x: clamp.x, y: clamp.y, bodyFrom: clamp.z - 0.025, bodyTo: clamp.z - 0.125,
      padSize: [0.03, 0.06, 0.012], padMaterial: materials.rubber, rodRadius: 0.006,
    });
  });
  const clampApi = {
    /** 0 open … 1 closed on the seat tube. */
    set(t) { pushers.forEach((pusher) => pusher.set(lerp(clamp.open, clamp.closed, t))); },
  };
  clampApi.set(0);
  const rollerApi = {
    set(angles) {
      rollers.front.forEach((roller) => { roller.rotation.z = angles.front; });
      rollers.rear.forEach((roller) => { roller.rotation.z = angles.rear; });
    },
  };
  return { root, clamp: clampApi, rollers: rollerApi };
}

/** BrakeActuator: four posts with a cylinder squeezing each brake caliper. */
function buildBrakeActuator(materials) {
  const root = group(null, 'BrakeActuator');
  root.position.set(0, 0.06, 0);
  const { squeezer } = TEST;
  const sides = { front: [], rear: [] };
  const blocks = {};
  squeezer.x.forEach((x) => [-1, 1].forEach((sign) => {
    const wheel = x > 0 ? 'front' : 'rear';
    const z = sign * squeezer.z;
    box(root, [0.06, 0.66, 0.06], [x, 0.33, z], materials.machineGrey, 'Squeezer post');
    box(root, [0.12, 0.01, 0.12], [x, 0.005, z], materials.frameDark, 'Squeezer base plate');
    const block = roundedBox(root, [0.06, 0.05, 0.06], [x, 0.685, z], materials.machineBlue, 'Valve block', 0.004, 1);
    blocks[`${wheel}${sign}`] = block;
    const pusher = createPusher(root, materials, {
      name: `Squeezer ${wheel} ${sign > 0 ? 'front' : 'rear'}`, sign, x, y: squeezer.y, bodyFrom: squeezer.z - 0.03, bodyTo: squeezer.z - 0.15,
      padSize: [0.025, 0.035, 0.01], padMaterial: materials.plasticBlack, rodRadius: 0.006,
    });
    pusher.set(squeezer.retracted);
    sides[wheel].push(pusher);
    // Air line from the cylinder's rear port up to the valve block.
    hose(root, [[x + 0.012, squeezer.y + 0.018, sign * 0.41], [x + 0.025, 0.63, sign * 0.43], [x + 0.025, 0.66, z - sign * 0.02], [x + 0.02, 0.685, z]], 0.004, materials.airLine, 'Air line');
    cylinder(root, 0.007, 0.012, [x + 0.012, squeezer.y + 0.02, sign * 0.41], materials.brushed, 'Port fitting', { segments: 8 });
  }));
  [-1, 1].forEach((sign) => {
    const z = sign * squeezer.z;
    hose(root, [[-0.47, 0.71, z], [-0.3, 0.8, z], [0.3, 0.8, z], [0.47, 0.71, z]], 0.004, materials.airLine, 'Air line between blocks');
  });
  cylinder(root, 0.01, 0.04, [-0.5, 0.685, -squeezer.z - 0.05], materials.brushed, 'Supply fitting', { axis: 'z', segments: 8 });
  return {
    root,
    set(front, rear) {
      const place = (list, t) => list.forEach((pusher) => pusher.set(lerp(squeezer.retracted, squeezer.touch, t)));
      place(sides.front, front);
      place(sides.rear, rear);
    },
  };
}

/** StatusLamp: a mast with a green lamp. */
function buildStatusLamp(materials) {
  const root = group(null, 'StatusLamp');
  root.position.set(-0.2, 0.06, 0.5);
  cylinder(root, 0.045, 0.02, [0, 0.01, 0], materials.plasticBlack, 'Lamp base ring', { segments: 14 });
  cylinder(root, 0.02, 0.56, [0, 0.28, 0], materials.machineGrey, 'Lamp mast', { segments: 12 });
  cylinder(root, 0.075, 0.02, [0, 0.57, 0], materials.plasticBlack, 'Lamp holder', { segments: 16 });
  cylinder(root, 0.07, 0.16, [0, 0.66, 0], materials.lamp, 'Green lamp', { segments: 20 });
  return { root, set: (on) => setLamp(materials.lamp, on) };
}

/** ExitRamp: a wedge from the deck edge down to the floor. */
function buildExitRamp(materials) {
  const root = group(null, 'ExitRamp');
  const shape = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(0.2, 0), new THREE.Vector2(0, 0.06)]);
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: 0.5, bevelEnabled: false });
  geometry.translate(0.8, 0, -0.25);
  addMesh(root, geometry, materials.frameDark, 'Ramp wedge');
  const slope = Math.atan2(0.06, 0.2);
  [-1, 1].forEach((side) => {
    const strip = box(root, [0.21, 0.004, 0.025], [0.9, 0.031, side * 0.2375], materials.safetyYellow, 'Ramp edge strip');
    strip.rotation.z = -slope;
  });
  return root;
}

/**
 * ST5 Brake Testing
 * ├── StationBase · StationSign · ControlPanel · StackLight
 * ├── HookConveyor (rail, portal frames) · BikeHoist (trolley, body, chain, hook)
 * ├── TestStand › WheelRollers, Frame clamp
 * ├── BrakeActuator (4 posts with cylinders) · StatusLamp · ExitRamp · WorkerSpot
 */
export function buildBrakeTest() {
  const materials = createMaterials();
  const root = group(null, `${TEST.code} ${TEST.title}`);
  const base = createStationBase({ materials, bounds: TEST.bounds, walkwayZ: 1.05 });
  base.root.name = 'StationBase';
  root.add(base.root);

  root.add(buildHookConveyor(materials));
  const hoist = buildHoist(materials);
  root.add(hoist.root);
  const stand = buildTestStand(materials);
  root.add(stand.root);
  const squeezers = buildBrakeActuator(materials);
  root.add(squeezers.root);
  const lamp = buildStatusLamp(materials);
  root.add(lamp.root);
  root.add(buildExitRamp(materials));
  const spot = group(root, 'WorkerSpot', [0, 0, 0.85]);
  box(spot, [0.6, 0.004, 0.4], [0, 0.002, 0], materials.safetyYellow, 'Worker floor marking');

  const sign = createStationSign(materials, { code: TEST.code, title: TEST.title, color: TEST.color });
  sign.root.name = 'StationSign';
  sign.root.position.set(0, 0, -1.25);
  root.add(sign.root);
  const controlPanel = createControlPanel({
    materials,
    title: 'ST5 · BRAKE TESTING',
    describe,
    stateColors: { INFEED: '#4fb3e8', LOWERING: '#e3a52b', SPINNING: '#5d8de0', BRAKING: '#e07a5f', APPROVED: '#39c46a', OUTPUT: '#2f9e5a', WAITING: '#f2a516' },
  });
  controlPanel.root.name = 'ControlPanel';
  controlPanel.root.position.set(-1.55, 0, 0.95);
  controlPanel.root.rotation.y = THREE.MathUtils.degToRad(17.2);
  root.add(controlPanel.root);
  const stackLight = createStackLight(materials);
  stackLight.root.name = 'StackLight';
  stackLight.root.position.set(1.95, 0, -0.55);
  root.add(stackLight.root);

  return { root, materials, hoist, stand, clamp: stand.clamp, rollers: stand.rollers, squeezers, lamp, controlPanel, stackLight };
}
