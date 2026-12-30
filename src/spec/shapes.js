/*
 * Simple solid shapes for the document check (checkMovement.js). Every shape becomes a few upright
 * prisms: a convex outline on the floor plan and a range of heights. That is enough to say how deep
 * two things are in each other, how far apart they are, and what stands on what. No three.js.
 *
 *   bodyOf(shapes, at, turn)   shapes ({ shape, size, axis, at, yaw }) in a frame → a body at the origin
 *   depth(a, b, move)          metres body a (moved by `move`) is inside body b; negative: the gap
 *   footing(a, tops, move)     what of a's underside lies on these bodies' tops
 */
const SIDES = 24; // of a round outline
const SLABS = 20; // of a cylinder that lies down
const rad = (degrees) => (degrees * Math.PI) / 180;

/** A point turned by swing about Z, then by yaw about Y (the document's convention for poses). */
export function turned([x, y, z], { yaw = 0, swing = 0 } = {}) {
  const [cs, ss, cy, sy] = [Math.cos(rad(swing)), Math.sin(rad(swing)), Math.cos(rad(yaw)), Math.sin(rad(yaw))];
  const [a, b] = [x * cs - y * ss, x * ss + y * cs];
  return [a * cy + z * sy, b, -a * sy + z * cy];
}

/** The convex outline round some floor points. */
export function hull(points) {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list) => list.reduce((chain, point) => {
    while (chain.length > 1 && cross(chain.at(-2), chain.at(-1), point) <= 1e-12) chain.pop();
    chain.push(point);
    return chain;
  }, []);
  if (sorted.length < 3) return sorted;
  return [...half(sorted).slice(0, -1), ...half(sorted.reverse()).slice(0, -1)];
}

const boxCorners = ([x, y, z]) => [-1, 1].flatMap((i) => [-1, 1].flatMap((j) => [-1, 1].map((k) => [(i * x) / 2, (j * y) / 2, (k * z) / 2])));

/** One shape as lists of corner points, each list a convex block, in the shape's own frame. */
function blocks({ shape, size, axis = 'y' }) {
  if (shape !== 'cylinder') return [boxCorners(size)];
  const [x, y, z] = size;
  if (axis === 'y') {
    return [Array.from({ length: SIDES }, (_, i) => {
      const angle = (2 * Math.PI * i) / SIDES;
      return [[(x / 2) * Math.cos(angle), -y / 2, (z / 2) * Math.sin(angle)], [(x / 2) * Math.cos(angle), y / 2, (z / 2) * Math.sin(angle)]];
    }).flat()];
  }
  // Lying down: slabs one above the other, each as wide as the circle is at its middle.
  return Array.from({ length: SLABS }, (_, i) => {
    const [low, high] = [-1 + (2 * i) / SLABS, -1 + (2 * (i + 1)) / SLABS];
    const width = Math.sqrt(1 - ((low + high) / 2) ** 2);
    const slab = axis === 'z' ? [x * width, y, z] : [x, y, z * width];
    return boxCorners(slab).map(([a, b, c]) => [a, ((b < 0 ? low : high) * y) / 2, c]);
  });
}

function prism(points) {
  const poly = hull(points.map(([x, , z]) => [x, z]));
  const ys = points.map(([, y]) => y);
  const normals = poly.map(([x1, z1], i) => {
    const [x2, z2] = poly[(i + 1) % poly.length];
    const length = Math.hypot(x2 - x1, z2 - z1) || 1;
    return [(z2 - z1) / length, -(x2 - x1) / length];
  });
  return { poly, normals, low: Math.min(...ys), high: Math.max(...ys) };
}

export function bodyOf(shapes, at = [0, 0, 0], turn = {}) {
  return shapes.flatMap((shape) => blocks(shape).map((points) => prism(points.map((point) => {
    const inFrame = turned(point, { yaw: shape.yaw }).map((value, i) => value + (shape.at?.[i] ?? 0));
    return turned(inFrame, turn).map((value, i) => value + at[i]);
  }))));
}

export const lowest = (body) => Math.min(...body.map(({ low }) => low));
export const highest = (body) => Math.max(...body.map(({ high }) => high));

/** The middle of a body on the floor plan (of the box around it). */
export function middle(body) {
  const points = body.flatMap(({ poly }) => poly);
  return [0, 1].map((i) => (Math.min(...points.map((point) => point[i])) + Math.max(...points.map((point) => point[i]))) / 2);
}

function floorDepth(a, b, dx, dz) {
  let least = Infinity;
  for (const [nx, nz] of [...a.normals, ...b.normals]) {
    let [minA, maxA, minB, maxB] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const [x, z] of a.poly) {
      const at = (x + dx) * nx + (z + dz) * nz;
      if (at < minA) minA = at;
      if (at > maxA) maxA = at;
    }
    for (const [x, z] of b.poly) {
      const at = x * nx + z * nz;
      if (at < minB) minB = at;
      if (at > maxB) maxB = at;
    }
    least = Math.min(least, maxA - minB, maxB - minA);
  }
  return least;
}

export function depth(a, b, [dx, dy, dz] = [0, 0, 0]) {
  let most = -Infinity;
  for (const one of a) {
    for (const other of b) {
      const up = Math.min(one.high + dy - other.low, other.high - (one.low + dy));
      // Far apart in height: how far apart on the floor changes little.
      const flat = floorDepth(one, other, dx, dz);
      const value = up > 0 && flat > 0 ? Math.min(up, flat) : -Math.hypot(Math.min(0, up), Math.min(0, flat));
      if (value > most) most = value;
    }
  }
  return most;
}

/** The part of a convex outline inside another one. */
export function clip(subject, against) {
  const middleOf = against.reduce(([x, z], point) => [x + point[0] / against.length, z + point[1] / against.length], [0, 0]);
  return against.reduce((points, [x1, z1], i) => {
    const [x2, z2] = against[(i + 1) % against.length];
    const side = ([x, z]) => (x2 - x1) * (z - z1) - (z2 - z1) * (x - x1);
    const sign = Math.sign(side(middleOf)) || 1;
    return points.flatMap((point, k) => {
      const next = points[(k + 1) % points.length];
      const [here, there] = [side(point) * sign, side(next) * sign];
      const cut = () => { const t = here / (here - there); return [point[0] + t * (next[0] - point[0]), point[1] + t * (next[1] - point[1])]; };
      if (here >= 0) return there >= 0 ? [point] : [point, cut()];
      return there > 0 ? [cut()] : [];
    });
  }, subject);
}

/** Metres a floor point is outside a convex outline (0 inside it). */
export function outside(poly, [x, z]) {
  if (!poly.length) return Infinity;
  if (poly.length > 2) {
    const sides = poly.map(([x1, z1], i) => { const [x2, z2] = poly[(i + 1) % poly.length]; return (x2 - x1) * (z - z1) - (z2 - z1) * (x - x1); });
    if (sides.every((side) => side >= -1e-9) || sides.every((side) => side <= 1e-9)) return 0;
  }
  return Math.min(...poly.map(([x1, z1], i) => {
    const [x2, z2] = poly[(i + 1) % poly.length];
    const [dx, dz] = [x2 - x1, z2 - z1];
    const t = Math.max(0, Math.min(1, ((x - x1) * dx + (z - z1) * dz) / (dx * dx + dz * dz || 1)));
    return Math.hypot(x - x1 - t * dx, z - z1 - t * dz);
  }));
}

/**
 * How body a stands on these bodies: `gap`, metres between its underside and the nearest top below or
 * at it (negative: the top is higher), and `points`, the floor outline of where they touch.
 */
export function footing(a, tops, [dx, dy, dz] = [0, 0, 0], slack = 0.01) {
  const under = lowest(a) + dy;
  const feet = a.filter(({ low }) => low + dy <= under + slack).map(({ poly }) => poly.map(([x, z]) => [x + dx, z + dz]));
  let gap = Infinity;
  const points = [];
  tops.flat().forEach((top) => {
    const shared = feet.map((foot) => clip(foot, top.poly)).filter((poly) => poly.length > 2);
    if (!shared.length) return;
    const away = under - top.high;
    if (Math.abs(away) < Math.abs(gap)) gap = away;
    if (Math.abs(away) <= slack) points.push(...shared.flat());
  });
  return { gap, points: hull(points) };
}
