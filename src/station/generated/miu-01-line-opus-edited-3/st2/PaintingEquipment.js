// src/station/generated/miu-01-line-opus-edited-3/st2/PaintingEquipment.js
import * as THREE from 'three';
import { addMesh, box, cylinder, disposeTree, group, hose, roundedBox } from '../../../kit/Geometry.js';
import { createKitMaterials, createLampMaterial, setLamp } from '../../../kit/Materials.js';
import { createStationBase } from '../../../kit/StationBase.js';
import { createStackLight, createStationSign } from '../../../kit/Equipment.js';
import { createControlPanel } from '../../../kit/ControlPanel.js';
import { createLineConveyor } from '../../../kit/LineConveyor.js';
import { LinePath } from '../../../kit/LineLayout.js';
import { CAR, createCarBody } from '../product/index.js';
import { PAINTING, STATE_COLORS } from './PaintingDefinition.js';

/**
 * A copy of a product material whose look is cut by a moving line along the car's X axis, so
 * paint can spread over the body and stripes and letters can appear stroke by stroke.
 * mode 'paint': gray (matte) behind the line, the material's own colour in front of it.
 * mode 'reveal': nothing behind the line (discarded), the material in front of it.
 * The uniforms live in material.userData.reveal (origin, dir: the car frame in world space; cut).
 */
function revealMaterial(base, mode, name) {
  const material = base.clone();
  material.name = name;
  const uniforms = {
    uRevealOrigin: { value: new THREE.Vector3() },
    uRevealDir: { value: new THREE.Vector3(1, 0, 0) },
    uRevealCut: { value: 1 },
    uRevealBase: { value: new THREE.Color(CAR.colors.gray) },
  };
  material.userData.reveal = uniforms;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = `varying vec3 vRevealWorld;\n${shader.vertexShader.replace(
      '#include <project_vertex>',
      '#include <project_vertex>\n  vRevealWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;',
    )}`;
    let fragment = `varying vec3 vRevealWorld;\nuniform vec3 uRevealOrigin;\nuniform vec3 uRevealDir;\nuniform float uRevealCut;\nuniform vec3 uRevealBase;\n${shader.fragmentShader}`;
    if (mode === 'paint') {
      fragment = fragment
        .replace('#include <color_fragment>', '#include <color_fragment>\n  bool revealOn = dot(vRevealWorld - uRevealOrigin, uRevealDir) > uRevealCut;\n  if (!revealOn) diffuseColor.rgb = uRevealBase;')
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  if (!revealOn) roughnessFactor = 0.92;')
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n  if (!revealOn) metalnessFactor = 0.0;');
    } else {
      fragment = fragment.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n  if (dot(vRevealWorld - uRevealOrigin, uRevealDir) < uRevealCut) discard;');
    }
    shader.fragmentShader = fragment;
  };
  material.customProgramCacheKey = () => `st2-reveal-${mode}`;
  return material;
}

/** Kit materials plus this station's own finishes and the paint-reveal copies of the car's finishes. */
function createPaintingMaterials() {
  const standard = (parameters) => new THREE.MeshStandardMaterial(parameters);
  const kit = createKitMaterials();
  // The product's finished look, read from a painted CarBody that is never added to the scene.
  const sample = createCarBody('painted');
  const red = sample.getObjectByName('Body').material;
  const white = sample.getObjectByName('Stripes').children.find((child) => child.isMesh).material;
  const text = sample.getObjectByName('RoofText').material;
  disposeTree(sample);
  return {
    ...kit,
    beltCross: kit.belt,
    redTank: standard({ color: 0x9a4a46, metalness: 0.2, roughness: 0.5 }),
    whiteTank: standard({ color: 0xeeeeea, metalness: 0.1, roughness: 0.45 }),
    redHose: standard({ color: 0xa8231c, metalness: 0, roughness: 0.6 }),
    whiteHose: standard({ color: 0xe4e4e0, metalness: 0, roughness: 0.6 }),
    printBar: standard({ color: 0xffffff, metalness: 0, roughness: 0.4 }),
    // One set for each booth: both paint at the same time, each its own car.
    paint: [1, 2].map((booth) => ({
      paintBody: revealMaterial(red, 'paint', `Paint reveal body ${booth}`),
      paintStripeNear: revealMaterial(white, 'reveal', `Paint reveal stripe near ${booth}`),
      paintStripeFar: revealMaterial(white, 'reveal', `Paint reveal stripe far ${booth}`),
      paintText: revealMaterial(text, 'reveal', `Paint reveal roof text ${booth}`),
    })),
  };
}

const lineBelt = (materials, name, from, to, beltHeight, width) => createLineConveyor({
  materials, name, beltHeight, width, path: new LinePath([{ kind: 'line', from, to }]),
});

/**
 * One pusher: a paddle on a rod that slides in an air cylinder body. `axis` 'x' or 'z' is the push
 * direction, `sign` ±1 the way it pushes. Returns { root, paddle, set(offset) } where offset is the
 * paddle's position along the axis in the module frame.
 */
function createPusher(parent, materials, name, { axis, sign, at, ready }) {
  const root = group(parent, name, at);
  const along = (value) => (axis === 'x' ? [value, 0, 0] : [0, 0, value]);
  const size = axis === 'x' ? [0.01, 0.04, 0.14] : [0.14, 0.04, 0.01];
  // Cylinder body behind the ready position, on a post down to the floor.
  const bodyCentre = ready - sign * 0.18;
  const bodyPos = along(bodyCentre);
  cylinder(root, 0.016, 0.2, [bodyPos[0], 0.925, bodyPos[2]], materials.machineBlue, `${name} cylinder`, { axis, segments: 12 });
  box(root, [0.03, 0.91, 0.03], [bodyPos[0], 0.455, bodyPos[2]], materials.frameDark, `${name} post`);
  box(root, [0.08, 0.01, 0.08], [bodyPos[0], 0.005, bodyPos[2]], materials.rubber, `${name} foot`);
  const paddle = group(root, `${name} paddle`);
  roundedBox(paddle, size, [0, 0.925, 0], materials.machineBlue, `${name} paddle plate`, 0.003, 1);
  const rod = along(-sign * 0.13);
  cylinder(paddle, 0.006, 0.26, [rod[0], 0.925, rod[2]], materials.chrome, `${name} rod`, { axis, segments: 8 });
  const set = (offset) => { paddle.position.set(...along(offset)); };
  set(ready);
  return { root, paddle, set, ready };
}

/**
 * The diverter (x = -1.2) or the merge section (x = +1.2): a belt module along z from -1.0 to
 * +1.0 on a dark frame, two cross belts, and its pushers. `merge` mirrors it.
 */
function createTransferModule(materials, { name, x, merge }) {
  const root = group(null, name, [x, 0, 0]);
  const { beltHeight, beltWidth } = PAINTING;
  const label = merge ? 'Merge' : 'Diverter';
  roundedBox(root, [0.26, 0.06, 2.22], [0, beltHeight - 0.045, 0], materials.frameDark, `${label} frame`, 0.006, 1);
  [-1, 1].forEach((side) => {
    box(root, [beltWidth, 0.012, 1.05], [0, beltHeight - 0.006, side * 0.555], materials.beltCross, `${label} cross belt ${side < 0 ? 'rear' : 'front'}`);
    cylinder(root, 0.025, beltWidth, [0, beltHeight - 0.025, side * 1.085], materials.beltReturn, `${label} end roller ${side < 0 ? 'rear' : 'front'}`, { axis: 'x', segments: 12 });
    [-0.1, 0.1].forEach((lx) => {
      box(root, [0.04, beltHeight - 0.075, 0.04], [lx, (beltHeight - 0.075) / 2, side * 0.98], materials.aluminium, `${label} leg`);
      box(root, [0.06, 0.012, 0.06], [lx, 0.006, side * 0.98], materials.rubber, `${label} foot`);
    });
    // Side rails: open where the cars come in and go out.
    const openSide = merge ? 1 : -1; // the side whose rails leave the centre open
    roundedBox(root, [0.01, 0.03, 0.74], [openSide * (beltWidth / 2 + 0.005), beltHeight + 0.015, side * 0.53], materials.aluminium, `${label} side rail`, 0.003, 1);
  });
  if (merge) {
    [-1, 1].forEach((side) => roundedBox(root, [0.01, 0.03, 0.69], [-(beltWidth / 2 + 0.005), beltHeight + 0.015, side * 0.505], materials.aluminium, `${label} side rail`, 0.003, 1));
  } else {
    roundedBox(root, [0.01, 0.03, 1.7], [beltWidth / 2 + 0.005, beltHeight + 0.015, 0], materials.aluminium, `${label} side rail long`, 0.003, 1);
  }

  const pushers = {};
  if (!merge) {
    // Overhead centre pusher on a small air cylinder beside the infeed belt (z = ±0.14).
    [-0.14, 0.14].forEach((z) => box(root, [0.03, 0.17, 0.03], [-0.13, beltHeight + 0.035, z], materials.aluminium, 'Pusher post'));
    cylinder(root, 0.012, 0.28, [-0.13, 1.01, 0], materials.machineBlue, 'Pusher air cylinder', { axis: 'z', segments: 12 });
    const slider = group(root, 'Diverter pusher');
    box(slider, [0.035, 0.03, 0.03], [-0.13, 1.01, 0], materials.machineGrey, 'Pusher slider');
    box(slider, [0.13, 0.01, 0.012], [-0.065, 0.995, 0], materials.aluminium, 'Pusher arm');
    box(slider, [0.01, 0.05, 0.01], [0, 0.97, 0], materials.aluminium, 'Pusher hanger');
    roundedBox(slider, [0.14, 0.04, 0.01], [0, 0.925, 0], materials.machineBlue, 'Pusher paddle', 0.003, 1);
    pushers.centre = { root: slider, set: (z) => slider.position.set(0, 0, z) };
    pushers.ends = [-1, 1].map((side) => createPusher(root, materials, `Diverter end pusher ${side < 0 ? 'rear' : 'front'}`, { axis: 'x', sign: 1, at: [0, 0, side], ready: -0.1 }));
  } else {
    pushers.centre = createPusher(root, materials, 'Merge centre pusher', { axis: 'x', sign: 1, at: [0, 0, 0], ready: -0.1 });
    pushers.ends = [-1, 1].map((side) => createPusher(root, materials, `Merge end pusher ${side < 0 ? 'rear' : 'front'}`, { axis: 'z', sign: -side, at: [0, 0, side], ready: side * 0.1 }));
  }
  return { root, pushers };
}

/**
 * One paint booth at z = ±1 (`side` -1 rear booth 1, +1 front booth 2), in its own frame (origin
 * on the floor under the paint position).
 */
function createPaintBooth(materials, index, side) {
  const b = PAINTING.booth;
  const { beltHeight, beltWidth } = PAINTING;
  const root = group(null, `PaintBooth${index}`, [0, 0, PAINTING.boothZ[index - 1]]);
  const belt = lineBelt(materials, `Booth belt ${index}`, [PAINTING.boothBelt.from, 0], [PAINTING.boothBelt.to, 0], beltHeight, beltWidth);
  root.add(belt.root);

  [-1, 1].forEach((sx) => [-1, 1].forEach((sz) => {
    roundedBox(root, [0.05, b.height, 0.05], [sx * b.postX, b.height / 2, sz * b.postZ], materials.safetyYellow, 'Booth post', 0.006, 1);
  }));
  roundedBox(root, [1.3, 0.04, 1.0], [0, b.roofY, 0], materials.frameDark, 'Booth roof plate', 0.008, 1);
  [-1, 1].forEach((sz) => {
    box(root, [1.25, b.wallTop - b.wallBottom, 0.01], [0, (b.wallTop + b.wallBottom) / 2, sz * 0.495], materials.guard, sz === side ? 'Booth feed wall' : 'Booth wall');
  });
  [-1, 1].forEach((sx) => {
    box(root, [0.01, b.wallTop - b.endWallBottom, 0.9], [sx * b.postX, (b.wallTop + b.endWallBottom) / 2, 0], materials.guard, 'Booth end wall');
    // Door guides at the end walls.
    [-1, 1].forEach((sz) => box(root, [0.012, 0.52, 0.012], [sx * (b.door.x + 0.004), beltHeight + 0.26, sz * 0.14], materials.aluminium, 'Door guide'));
  });
  box(root, [1.2, 0.02, 0.8], [0, 0.72, 0], materials.stainless, 'Drip tray');
  const doors = [-1, 1].map((sx) => {
    const door = group(root, `Tunnel door ${sx < 0 ? 'in' : 'out'} ${index}`, [sx * b.door.x, b.door.open, 0]);
    box(door, b.door.size, [0, 0, 0], materials.guard, 'Door plate');
    box(door, [0.014, 0.015, b.door.size[2]], [0, b.door.size[1] / 2 - 0.0075, 0], materials.aluminium, 'Door top bar');
    return door;
  });

  // Gantry: rails hung from the roof, a cross beam moving in x, a carriage moving in z.
  [-1, 1].forEach((sz) => {
    box(root, [2 * b.railX, 0.03, 0.03], [0, b.railY, sz * b.railZ], materials.aluminium, 'Gantry rail');
    [-1, 1].forEach((sx) => box(root, [0.03, b.roofY - 0.02 - b.railY, 0.03], [sx * (b.railX - 0.05), (b.roofY - 0.02 + b.railY) / 2, sz * b.railZ], materials.aluminium, 'Rail hanger'));
  });
  const beam = group(root, `Gantry beam ${index}`);
  roundedBox(beam, [0.04, 0.04, 2 * b.railZ + 0.04], [0, b.railY - 0.035, 0], materials.machineGrey, 'Cross beam', 0.004, 1);
  [-1, 1].forEach((sz) => box(beam, [0.07, 0.025, 0.05], [0, b.railY - 0.025, sz * b.railZ], materials.frameDark, 'Beam truck'));
  box(beam, [0.05, 0.012, 2 * b.railZ], [0, b.railY - 0.009, 0], materials.plasticBlack, 'Beam cable track');
  box(beam, [0.02, b.roofY - 0.04 - b.railY, 0.03], [0, (b.roofY - 0.04 + b.railY) / 2, side * 0.3], materials.aluminium, 'Chain bracket');
  const carriage = group(beam, `Gantry carriage ${index}`);
  roundedBox(carriage, [0.1, 0.08, 0.08], [0, 1.45, 0], materials.machineGrey, 'Carriage body', 0.006, 1);
  cylinder(carriage, 0.018, 0.04, [0, 1.42, side * 0.05], materials.motor, 'Carriage motor', { axis: 'z', segments: 12 });

  const sprayRam = group(carriage, `Spray ram ${index}`, [-b.headGap / 2, 0, 0]);
  cylinder(sprayRam, 0.01, 0.25, [0, 1.295, 0], materials.chrome, 'Spray ram rod', { segments: 10 });
  const spray = group(sprayRam, `SprayHead${index}`);
  cylinder(spray, 0.02, 0.06, [0, 1.14, 0], materials.machineGrey, 'Spray head body', { segments: 14 });
  cylinder(spray, 0.015, 0.06, [0, 1.08, 0], materials.stainless, 'Spray nozzle cone', { radiusBottom: 0.002, segments: 14 });

  const printRam = group(carriage, `Print ram ${index}`, [b.headGap / 2, 0, 0]);
  cylinder(printRam, 0.01, 0.27, [0, 1.268, 0], materials.chrome, 'Print ram rod', { segments: 10 });
  const print = group(printRam, `PrintHead${index}`);
  roundedBox(print, [0.1, 0.08, 0.06], [0, 1.053 + 0.04, 0], materials.plasticBlack, 'Print head block', 0.005, 1);
  box(print, [0.08, 0.003, 0.012], [0, 1.0515, 0], materials.printBar, 'Print bar');

  // Feed fittings through the feed wall, hoses to the energy chain under the roof.
  const wallZ = side * 0.5;
  box(root, [1.1, 0.02, 0.07], [0, b.roofY - 0.03, side * 0.3], materials.aluminium, 'Energy chain trough');
  const chainEnd = box(root, [0.05, 0.04, 0.05], [-b.railX - 0.03, b.roofY - 0.05, side * 0.3], materials.frameDark, 'Energy chain fixed end');
  const chainGeometry = new THREE.BoxGeometry(1, 0.025, 0.05).translate(0.5, 0, 0);
  const chain = addMesh(root, chainGeometry, materials.plasticBlack, 'Energy chain', [-b.railX, b.roofY - 0.06, side * 0.3]);
  b.fittingX.forEach((fx, i) => {
    cylinder(root, 0.012, 0.07, [fx, b.fittingY, wallZ], materials.brushed, `Feed fitting ${i === 0 ? 'red' : 'white'}`, { axis: 'z', segments: 12 });
    hose(root, [
      [fx, b.fittingY, wallZ - side * 0.035],
      [fx, b.fittingY, wallZ - side * 0.08],
      [fx * 0.6, b.roofY - 0.06, side * 0.36],
      [-b.railX + 0.02, b.roofY - 0.05, side * (0.3 + (i - 0.5) * 0.03)],
      [chainEnd.position.x + 0.02, b.roofY - 0.05, side * (0.3 + (i - 0.5) * 0.03)],
    ], 0.007, i === 0 ? materials.redHose : materials.whiteHose, `Booth hose ${i === 0 ? 'red' : 'white'}`, { segments: 16, radialSegments: 6 });
  });

  const lampMaterial = createLampMaterial(0x39d353);
  cylinder(root, 0.035, 0.02, [0, b.roofY + 0.03, 0], materials.plasticBlack, 'Booth lamp base', { segments: 14 });
  cylinder(root, 0.03, 0.05, [0, b.roofY + 0.065, 0], lampMaterial, 'Booth lamp', { segments: 14 });

  const booth = {
    root, belt, doors, beam, carriage, sprayRam, printRam, lampMaterial, chain,
    /** Beam x and carriage z (booth frame), and how far each head is lowered (0 raised, 1 down). */
    setGantry(bx, bz, sprayDown, printDown) {
      beam.position.x = bx;
      carriage.position.z = bz;
      sprayRam.position.y = b.raise * (1 - sprayDown);
      printRam.position.y = b.raise * (1 - printDown);
      chain.scale.x = Math.max(0.02, bx + b.railX);
    },
    setDoors(closed) {
      doors.forEach((door) => { door.position.y = b.door.open + (b.door.closed - b.door.open) * closed; });
    },
    setLamp(on) { setLamp(lampMaterial, on); },
  };
  booth.setGantry(0, 0, 0, 0);
  return booth;
}

/** Red and white tank for one booth, on a base plate; hoses to that booth's feed fittings. */
function createPaintTanks(materials, index) {
  const z = PAINTING.tanks.z[index - 1];
  const s = Math.sign(z);
  const root = group(null, `PaintTanks${index}`, [0, 0, z]);
  const [w, h, d] = PAINTING.tanks.size;
  roundedBox(root, [0.7, 0.04, 0.2], [0, 0.02, 0], materials.frameDark, 'Tank base plate', 0.005, 1);
  const wallLocal = PAINTING.boothZ[index - 1] + s * 0.5 - z; // booth feed wall in this frame
  PAINTING.tanks.x.forEach((x, i) => {
    const colour = i === 0 ? 'red' : 'white';
    roundedBox(root, [w, h, d], [x, 0.04 + h / 2, 0], i === 0 ? materials.redTank : materials.whiteTank, `Paint tank ${colour}`, 0.02, 2);
    cylinder(root, 0.04, 0.03, [x, 0.04 + h + 0.015, 0], materials.plasticBlack, `Tank cap ${colour}`, { segments: 14 });
    cylinder(root, 0.012, 0.03, [x + 0.07, 0.04 + h + 0.015, 0], materials.brushed, `Tank outlet ${colour}`, { segments: 10 });
    const endZ = wallLocal + s * 0.035;
    hose(root, [
      [x + 0.07, 0.04 + h + 0.03, 0],
      [x + 0.07, 1.1, 0],
      [x + 0.03, 1.4, (endZ) * 0.5],
      [x, PAINTING.booth.fittingY, endZ + s * 0.03],
      [x, PAINTING.booth.fittingY, endZ],
    ], 0.009, i === 0 ? materials.redHose : materials.whiteHose, `Tank hose ${colour}`, { segments: 18, radialSegments: 6 });
  });
  return { root };
}

function describe(status) {
  return {
    rows: [
      ['Unit', status.unit],
      ['Booth 1', status.booth1],
      ['Booth 2', status.booth2],
      ['Layers', `${status.layers} / ${status.layerTotal}`],
      ['Bodies painted', status.completed],
    ],
    bar: { fraction: status.layers / status.layerTotal, label: `Paint ${status.layers}/${status.layerTotal} layers   ·   Speed ${status.speed}×` },
  };
}

/**
 * ST2 Painting
 * ├── StationBase · StationSign · ControlPanel · StackLight
 * ├── InfeedBelt · OutfeedBelt (kit line conveyors along z = 0)
 * ├── Diverter (cross belts, centre pusher, end pushers) · Merger (mirrored) · SignalLamp
 * ├── PaintBooth1 / PaintBooth2 (booth belt, posts, walls, tunnel doors, drip tray,
 * │     Gantry beam › Gantry carriage › Spray ram › SprayHead / Print ram › PrintHead, hoses, lamp)
 * └── PaintTanks1 / PaintTanks2 (red and white tank, hoses to the booth's feed fittings)
 */
export function buildPainting(definition = PAINTING) {
  const materials = createPaintingMaterials();
  const root = group(null, `${definition.code} ${definition.title}`);
  const base = createStationBase({ materials, bounds: definition.bounds, walkwayZ: definition.walkwayZ });
  base.root.name = 'StationBase';
  root.add(base.root);

  const { beltHeight, beltWidth } = definition;
  const infeed = lineBelt(materials, 'InfeedBelt', [definition.infeed.from, 0], [definition.infeed.to, 0], beltHeight, beltWidth);
  const outfeed = lineBelt(materials, 'OutfeedBelt', [definition.outfeed.from, 0], [definition.outfeed.to, 0], beltHeight, beltWidth);
  root.add(infeed.root, outfeed.root);

  const diverter = createTransferModule(materials, { name: 'Diverter', x: definition.diverterX, merge: false });
  const merger = createTransferModule(materials, { name: 'Merger', x: definition.mergerX, merge: true });
  root.add(diverter.root, merger.root);

  // Signal arrow lamps on a post beside the diverter: green on the side of the booth in use.
  const signal = group(root, 'SignalLamp', [definition.diverterX + 0.2, 0, 0]);
  cylinder(signal, 0.02, 1.12, [0, 0.56, 0], materials.stainless, 'Signal post', { segments: 12 });
  box(signal, [0.1, 0.01, 0.1], [0, 0.005, 0], materials.frameDark, 'Signal post foot');
  const signalLamps = [-1, 1].map((sz) => {
    const material = createLampMaterial(0x39d353);
    const lamp = cylinder(signal, 0.03, 0.06, [0, 1.15, sz * 0.035], material, `Signal arrow ${sz < 0 ? 'rear' : 'front'}`, { radiusBottom: 0, segments: 3, axis: 'z' });
    if (sz > 0) lamp.rotation.x = Math.PI;
    return material;
  });
  box(signal, [0.05, 0.05, 0.03], [0, 1.15, 0], materials.plasticBlack, 'Signal lamp housing');

  const booths = [createPaintBooth(materials, 1, -1), createPaintBooth(materials, 2, 1)];
  booths.forEach((booth) => root.add(booth.root));
  const tanks = [createPaintTanks(materials, 1), createPaintTanks(materials, 2)];
  tanks.forEach((tank) => root.add(tank.root));

  const sign = createStationSign(materials, { code: definition.code, title: definition.title, color: definition.color });
  sign.root.position.set(0, 0, -1.85);
  root.add(sign.root);
  const controlPanel = createControlPanel({ materials, title: `${definition.code} · ${definition.title.toUpperCase()}`, describe, stateColors: STATE_COLORS });
  controlPanel.root.name = 'ControlPanel';
  controlPanel.root.position.set(-1.8, 0, 1.9);
  controlPanel.root.rotation.y = (17.2 * Math.PI) / 180;
  root.add(controlPanel.root);
  const stackLight = createStackLight(materials);
  stackLight.root.position.set(2, 0, -1);
  root.add(stackLight.root);

  return { root, materials, infeed, outfeed, diverter, merger, booths, tanks, signalLamps, controlPanel, stackLight };
}
