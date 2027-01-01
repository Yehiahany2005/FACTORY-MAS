import * as THREE from 'three';
import { box, cylinder, group, roundedBox } from './Geometry.js';
import { OVERHEAD, createCarrier, createOverheadRail } from './Overhead.js';

/**
 * The joins of a line that are not belts and still have something standing there (Line.js,
 * src/spec/lineJoins.js). Both are built along a LinePath from one station's edge to the next's.
 *
 *   createLineRollers({ materials, path, height, width, name }) → { root, advance(distance) }
 *     a roller conveyor with its top at `height`; `advance` turns the rollers
 *   createLineShuttle({ materials, path, width, length, name }) → { root, reach, set(s, height) }
 *     a low transfer car that runs between the two edges: `s` is how far along the path the middle of
 *     its deck stands (kept inside the path, `reach`), `height` the deck's top.
 *   createLineOverhead({ materials, path, height, width, name }) → { root, advance(), hang(place, product, heading), hide(from) }
 *     the overhead rail between two stations, with a hook for each product on it. The hook holds the
 *     product at `product.data.hook`, a point in the product's own frame (its origin when it says none),
 *     which travels at `height`. The products must be handed on hanging: this never moves them.
 */
const ROLLER = 0.03;
const ROLLER_PITCH = 0.12;

export function createLineRollers({ materials, path, height, width, name = 'LineRollers' }) {
  const root = group(null, name);
  const rollers = [];
  const axis = Math.max(ROLLER, height - ROLLER);
  const count = Math.max(1, Math.floor(path.length / ROLLER_PITCH));
  for (let n = 0; n < count; n += 1) {
    const at = path.pointAt(((n + 0.5) / count) * path.length);
    const holder = group(root, `Roller place ${n + 1}`, [at.x, axis, at.z]);
    holder.rotation.y = at.heading;
    rollers.push(cylinder(holder, ROLLER, width, [0, 0, 0], materials.stainless, `Roller ${n + 1}`, { axis: 'z', segments: 14 }));
  }
  const pieces = Math.max(1, Math.round(path.length / 0.6));
  for (let n = 0; n < pieces; n += 1) {
    const at = path.pointAt(((n + 0.5) / pieces) * path.length);
    const piece = group(root, `Frame ${n + 1}`, [at.x, 0, at.z]);
    piece.rotation.y = at.heading;
    [-1, 1].forEach((side) => {
      const z = side * (width / 2 + 0.03);
      box(piece, [path.length / pieces + 0.002, 0.08, 0.04], [0, axis, z], materials.frameDark, 'Side rail');
      if (axis > 0.1) box(piece, [0.05, axis - 0.04, 0.05], [0, (axis - 0.04) / 2, z], materials.frameDark, 'Leg');
    });
  }
  let turned = 0;
  return {
    root,
    advance(distance) {
      turned += distance / ROLLER;
      rollers.forEach((roller) => { roller.rotation.z = -turned; });
    },
  };
}

export function createLineShuttle({ materials, path, width, length = 1, name = 'LineShuttle' }) {
  const root = group(null, name);
  // Two rails in the floor show the way it runs.
  const rail = (side) => {
    const pieces = Math.max(1, path.segments.length * 4);
    for (let n = 0; n < pieces; n += 1) {
      const at = path.pointAt(((n + 0.5) / pieces) * path.length);
      const piece = group(root, `Floor rail ${side < 0 ? 'left' : 'right'} ${n + 1}`, [at.x, 0, at.z]);
      piece.rotation.y = at.heading;
      box(piece, [path.length / pieces, 0.008, 0.04], [0, 0.004, side * (width / 2 + 0.07)], materials.stainless, 'Floor rail');
    }
  };
  rail(-1);
  rail(1);
  // It always has some way to run, and needs it: it changes height on the way.
  const deckLength = Math.min(length, path.length * 0.7);
  const car = group(root, `${name} car`);
  [-1, 1].forEach((side) => {
    const z = side * (width / 2 + 0.07);
    roundedBox(car, [deckLength, 0.16, 0.1], [0, 0.12, z], materials.frameDark, 'Drive beam', 0.01, 1);
    [-1, 1].forEach((end) => {
      const x = end * (deckLength / 2 - 0.09);
      cylinder(car, 0.04, 0.05, [x, 0.045, z], materials.rubber, 'Wheel', { axis: 'z', segments: 16 });
      box(car, [0.06, 0.44, 0.06], [x, 0.38, z], materials.brushed, 'Lift column');
    });
  });
  const deck = group(car, 'Deck');
  box(deck, [deckLength, 0.03, width], [0, -0.015, 0], materials.brushed, 'Deck plate');
  [-1, 1].forEach((side) => box(deck, [deckLength, 0.05, 0.025], [0, -0.015, side * (width / 2 + 0.008)], materials.aluminium, 'Deck edge'));
  const reach = [deckLength / 2, path.length - deckLength / 2];
  return {
    root,
    reach,
    set(s, top) {
      const at = path.pointAt(Math.min(reach[1], Math.max(reach[0], s)));
      car.position.set(at.x, 0, at.z);
      car.rotation.y = at.heading;
      deck.position.y = Math.max(0.035, top);
    },
  };
}

const POST_EVERY = 3;

export function createLineOverhead({ materials, path, height = OVERHEAD.hookY, width = 0.8, posts: held = true, name = 'LineOverhead' }) {
  const railY = height + OVERHEAD.railY - OVERHEAD.hookY;
  const root = group(null, name);
  // Posts beside the products' way, an arm over it.
  const count = held ? Math.max(1, Math.ceil(path.length / POST_EVERY)) : 0;
  const posts = Array.from({ length: count }, (_, n) => {
    const at = path.pointAt(((n + 0.5) / count) * path.length);
    return { x: at.x, z: at.z, side: -(width / 2 + 0.3), heading: at.heading };
  });
  root.add(createOverheadRail({ materials, paths: [path], posts, railY, name: `${name} rail` }));
  const carriers = [];
  const at = new THREE.Vector3();
  return {
    root,
    advance() {},
    /** The hook of the product in `place` of the queue stands where that product hangs. */
    hang(place, product, heading) {
      if (!carriers[place]) {
        carriers[place] = createCarrier({ materials, railY, name: `${name} hook ${place + 1}` });
        root.add(carriers[place].root);
      }
      at.set(...(product.data?.hook ?? [0, 0, 0])).applyEuler(product.root.rotation).add(product.root.position);
      carriers[place].root.visible = true;
      carriers[place].set({ x: at.x, z: at.z, heading, hookY: at.y, turn: product.root.rotation.y - heading });
    },
    /** The hooks from this place on carry nothing: they are not on this piece of the rail. */
    hide(from) { carriers.slice(from).forEach((carrier) => { carrier.root.visible = false; }); },
  };
}
