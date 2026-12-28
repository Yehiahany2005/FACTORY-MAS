/*
 * A station takes the product as it is made in product/index.js (docs/planning/Scene and Review
 * Plan.md, part 3): it never draws a part of it itself, and never writes the product's paint in its
 * own code. Otherwise a change of the product would not show in that station.
 *
 *   productColours(productCode)                the paints written in the product's code: '#rrggbb'
 *   coloursCopied(productCode, files)          [{ file, line, colour }], files: { name: code }
 *   partsCopied(product, station, follows)     [{ name, part }]: meshes of the station, outside every
 *                                              product, with a product mesh's own shape and colour.
 *                                              follows(mesh): it came from the product's code after
 *                                              all (a maker it exports), so it changes with it
 *
 * Greys, black and white are left out: machines are made of them too. Plain code, tested in Node.
 */
import * as THREE from 'three';

const HEX = /['"`]#([0-9a-fA-F]{6})['"`]|\b0x([0-9a-fA-F]{6})\b/g;
const STRONG = 70; // between the strongest and the weakest of red, green and blue (0–255)
const MOST = 20;

function strong(hex) {
  const rgb = [0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16));
  return Math.max(...rgb) - Math.min(...rgb) >= STRONG;
}

/** The code without its comments; the lines keep their numbers. */
const bare = (code) => code.replace(/\/\*[\s\S]*?\*\//g, (text) => text.replace(/[^\n]/g, '')).replace(/(^|\s)\/\/.*$/gm, '$1');

const found = (code) => bare(code).split('\n').flatMap((text, i) => [...text.matchAll(HEX)].map((match) => ({ line: i + 1, colour: `#${(match[1] ?? match[2]).toLowerCase()}` })));

export const productColours = (code) => [...new Set(found(code).map(({ colour }) => colour))].filter((colour) => strong(colour.slice(1)));

export function coloursCopied(productCode, files) {
  const paints = new Set(productColours(productCode));
  return Object.entries(files).flatMap(([file, code]) => found(code).filter(({ colour }) => paints.has(colour)).map((one) => ({ file, ...one }))).slice(0, MOST);
}

/** What a mesh is, whatever its place and turn: its corners, its three sides and its colour. */
function markOf(mesh, scale) {
  const { geometry } = mesh;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const sides = geometry.boundingBox.getSize(new THREE.Vector3()).multiply(mesh.getWorldScale(scale)).toArray().map((side) => Math.round(Math.abs(side) * 1000)).sort((a, b) => a - b);
  const colour = [mesh.material].flat()[0]?.color?.getHexString() ?? '';
  return { colour, key: `${geometry.attributes.position.count}/${sides.join('×')}/${colour}` };
}

export function partsCopied(product, station, follows = () => false) {
  const scale = new THREE.Vector3();
  const own = new Map();
  product.updateMatrixWorld(true);
  product.traverse((mesh) => {
    if (!mesh.isMesh) return;
    const { colour, key } = markOf(mesh, scale);
    if (strong(colour)) own.set(key, mesh.name);
  });
  const copies = [];
  station.updateMatrixWorld(true);
  (function look(node) {
    if (node.name === product.name) return;
    if (node.isMesh && node.geometry?.attributes?.position) {
      const part = own.get(markOf(node, scale).key);
      if (part !== undefined && !follows(node)) copies.push({ name: node.name, part });
    }
    node.children.forEach(look);
  }(station));
  return copies.slice(0, MOST);
}
