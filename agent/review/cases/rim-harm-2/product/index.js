import * as THREE from 'three';
import { addMesh, box, cylinder, group, lathe } from '../../../kit/Geometry.js';
import { productHandle } from '../../../kit/Ports.js';

/**
 * The line's product: a five-spoke aluminium car rim lying flat on the belt, face up.
 * Product frame: origin at the middle of the rim's underside, on the belt; +X flow; +Y up.
 * Stages: cast (dull grey, no bolt holes) -> machined (silver, bolt holes) -> painted (glossy black).
 */
export const STAGES = Object.freeze(['cast', 'machined', 'painted']);

const HOLE_ANGLES = [90, 162, 234, 306, 18];
export const RIM = Object.freeze({
  size: [0.45, 0.2, 0.45],
  radius: 0.225,
  width: 0.2,
  centre: [0, 0.1, 0],
  boreRadius: 0.07,
  hubRadius: 0.14,
  hubBottom: 0.12,
  hubTop: 0.16,
  boltCircleRadius: 0.1,
  boltHoleRadius: 0.01,
  boltAnglesDeg: HOLE_ANGLES,
});

export const FINISHES = Object.freeze({
  cast: { color: 0x7b7e82, metalness: 0.35, roughness: 0.95 },
  machined: { color: 0xdfe3e8, metalness: 0.95, roughness: 0.18 },
  painted: { color: 0x0a0a0c, metalness: 0.25, roughness: 0.06 },
});

/** The point (product frame) of the top of bolt hole `index` (0 to 4) in the hub plate. */
export function holePoint(index) {
  const a = (HOLE_ANGLES[index] * Math.PI) / 180;
  const r = RIM.boltCircleRadius;
  return new THREE.Vector3(r * Math.cos(a), RIM.hubTop, -r * Math.sin(a));
}

function finishMaterial(finish) {
  return new THREE.MeshStandardMaterial({ ...FINISHES[finish] });
}

function paint(material, finish) {
  const f = FINISHES[finish];
  material.color.setHex(f.color);
  material.metalness = f.metalness;
  material.roughness = f.roughness;
  material.needsUpdate = true;
}

/**
 * Sets the finish ('cast' | 'machined' | 'painted') of `region`: 'all' (default), 'hub'
 * (hub plate and spokes) or 'barrel' (the outer ring). Only the colour changes.
 */
export function setRimFinish(product, finish, region = 'all') {
  if (!FINISHES[finish]) throw new Error(`Unknown finish: ${finish}`);
  const m = product.root.userData.materials;
  if (region === 'all' || region === 'hub') paint(m.face, finish);
  if (region === 'all' || region === 'barrel') paint(m.barrel, finish);
}

const FINISH_OF_STAGE = { cast: 'cast', machined: 'machined', painted: 'painted' };

/** Shows the rim as it looks at `stage`: finish, and the five bolt holes (none on a cast rim). */
export function setStage(product, stage) {
  if (!STAGES.includes(stage)) throw new Error(`Unknown stage: ${stage}`);
  setRimFinish(product, FINISH_OF_STAGE[stage]);
  const holes = product.root.getObjectByName('BoltHoles');
  holes.visible = true;
  holes.children.forEach((hole) => { hole.visible = stage !== 'cast'; });
  product.stage = stage;
}

/** A new rim at `stage`, numbered `serial`: { root, serial, stage, data, dispose() } (Ports.js). */
export function createProduct({ stage = 'cast', serial } = {}) {
  const materials = {
    face: finishMaterial('cast'),
    barrel: finishMaterial('cast'),
    hole: new THREE.MeshStandardMaterial({ color: 0x0b0c0e, metalness: 0, roughness: 0.9 }),
    holeRim: new THREE.MeshStandardMaterial({ color: 0xf2f4f7, metalness: 1, roughness: 0.15 }),
  };
  const root = group(null, 'CarRim');
  root.userData.materials = materials;

  // RimBody: origin at the middle of the rim's bounding box.
  const body = group(root, 'RimBody', RIM.centre);
  lathe(body, [
    [0.205, -0.1], [0.225, -0.1], [0.225, 0.1], [0.205, 0.1],
    [0.205, 0.08], [0.215, 0.08], [0.215, -0.08], [0.205, -0.08],
  ], [0, 0, 0], materials.barrel, 'Rim barrel', { segments: 32 });
  lathe(body, [
    [RIM.boreRadius, 0.02], [RIM.hubRadius, 0.02], [RIM.hubRadius, 0.06], [RIM.boreRadius, 0.06],
  ], [0, 0, 0], materials.face, 'Hub plate', { segments: 32 });
  HOLE_ANGLES.forEach((deg, i) => {
    const a = (deg * Math.PI) / 180;
    const r = 0.1725;
    const spoke = box(body, [0.07, 0.04, 0.04], [r * Math.cos(a), 0.04, -r * Math.sin(a)], materials.face, `Spoke ${i + 1}`);
    spoke.rotation.y = a;
  });

  // BoltHoles: origin 0.02 above the rim's middle; hub plate spans local y 0 to 0.04.
  const holes = group(root, 'BoltHoles', [0, RIM.centre[1] + 0.02, 0]);
  HOLE_ANGLES.forEach((deg, i) => {
    const a = (deg * Math.PI) / 180;
    const r = RIM.boltCircleRadius;
    const hole = cylinder(holes, RIM.boltHoleRadius, 0.0425, [r * Math.cos(a), 0.02125, -r * Math.sin(a)], materials.hole, `Bolt hole ${i + 1}`, { segments: 12 });
    addMesh(hole, new THREE.CylinderGeometry(0.0125, 0.0125, 0.001, 12), materials.holeRim, `Bolt hole ${i + 1} rim`, [0, 0.0205, 0]);
  });

  const product = productHandle(root, { serial, stage, materials: Object.values(materials) });
  setStage(product, stage);
  return product;
}
