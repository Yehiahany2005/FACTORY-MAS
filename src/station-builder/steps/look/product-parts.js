// What the product page says about each part, worked out from the product itself and the line's
// document. Plain functions on three.js objects, tested in Node.
//
//   cardsOf(parts, nameOf)          one card per kind of part: the two wheels are one card, "2 ×"
//   coloursOf(objects)              the colours a part shows most, as #rrggbb
//   madeIn(name, stages, givenBy)   the station the part comes from: the stage it is first in, followed
//                                   back through its earlier names (the painted frame is the welded one)
//   sizeText(size)                  '1.5 × 0.95 × 0.72 m', in mm or cm when it is small
import * as THREE from 'three';

const SIDES = /\b(front|rear|left|right|near|far|upper|lower|top|bottom)\b/gi;
const CORNER = /[\s_-]*(?:FL|FR|RL|RR|BL|BR|L|R|\d+)$/;
export const spoken = (name) => {
  const words = name.replace(/_/g, ' ').replace(/([a-z0-9])([A-Z][a-z])/g, (_, a, b) => `${a} ${b.toLowerCase()}`).replace(/([a-z])([A-Z0-9])/g, '$1 $2');
  return words.charAt(0).toUpperCase() + words.slice(1);
};

const sorted = (box) => box.getSize(new THREE.Vector3()).toArray().sort((a, b) => a - b);
const alike = (a, b, off = 0.04) => sorted(a).every((size, i) => Math.abs(size - sorted(b)[i]) <= Math.max(off * Math.max(size, sorted(b)[i]), 1e-4));

/** 'FrontWheel' and 'RearWheel' → 'Wheel'; a name that is only a side stays as it is. */
export function kindName(name) {
  const plain = name.replace(/_/g, ' ').replace(CORNER, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(SIDES, ' ').replace(/\s+/g, ' ').trim();
  return plain ? spoken(plain).replace(/ [A-Z][a-z]+/g, (word) => word.toLowerCase()) : spoken(name);
}

export function cardsOf(parts, nameOf = () => null) {
  const cards = [];
  parts.forEach((part) => {
    const kind = kindName(part.name);
    const same = cards.find((card) => card.kind === kind && alike(card.parts[0].box, part.box));
    if (same) same.parts.push(part);
    else cards.push({ kind, parts: [part] });
  });
  return cards.map(({ kind, parts: mine }) => ({
    name: mine.length > 1 ? `${kind}${/s$/.test(kind) ? '' : 's'}` : nameOf(mine[0].name) ?? spoken(mine[0].name),
    count: mine.length,
    parts: mine,
    size: mine[0].box.getSize(new THREE.Vector3()).toArray(),
    colours: coloursOf(mine[0].objects),
  }));
}

export function coloursOf(objects, most = 3) {
  const area = new Map();
  const box = new THREE.Box3();
  objects.forEach((object) => object.traverseVisible((mesh) => {
    if (!mesh.isMesh || mesh.userData.helper) return;
    mesh.geometry.boundingBox ?? mesh.geometry.computeBoundingBox();
    const [, b, c] = sorted(box.copy(mesh.geometry.boundingBox));
    const material = [mesh.material].flat()[0];
    if (!material?.color || material.visible === false || (material.transparent && material.opacity < 0.3)) return;
    const colour = `#${material.color.getHexString()}`;
    area.set(colour, (area.get(colour) ?? 0) + b * c);
  }));
  return [...area].sort((a, b) => b[1] - a[1]).slice(0, most).map(([colour]) => colour);
}

/**
 * `stages`: [{ stage, parts }] in order, up to the one shown; `givenBy(stage)`: the station that makes
 * it, or null for what comes in raw. A part whose shape stood there before under another name came then.
 */
const plainName = (name) => name.toLowerCase().replace(/[^a-z0-9]/g, '');

export function madeIn(name, stages, givenBy) {
  let wanted = stages.at(-1)?.parts.find((part) => part.name === name);
  let at = stages.length - 1;
  while (wanted && at > 0) {
    const before = stages[at - 1].parts;
    // The frame that was the whole product before (its tubes and welds) is one part from then on.
    const whole = before.reduce((all, { box }) => all.union(box), new THREE.Box3());
    const same = before.find((part) => plainName(part.name) === plainName(wanted.name)) ?? before.find((part) => alike(part.box, wanted.box, 0.06))
      ?? (before.length > 1 && alike(whole, wanted.box, 0.06) ? { name: '', box: whole } : null);
    if (!same) break;
    wanted = same;
    at -= 1;
  }
  return at >= 0 && stages[at] ? { stage: stages[at].stage, station: givenBy(stages[at].stage) } : null;
}

const trim = (value) => String(Number(value.toPrecision(3)));
export function sizeText(size) {
  const most = Math.max(...size);
  const [factor, unit] = most < 0.1 ? [1000, 'mm'] : most < 1 ? [100, 'cm'] : [1, 'm'];
  return `${size.map((value) => trim(value * factor)).join(' × ')} ${unit}`;
}
export const lengthText = (value) => (value < 0.1 ? `${trim(value * 1000)} mm` : value < 1 ? `${trim(value * 100)} cm` : `${trim(value)} m`);
