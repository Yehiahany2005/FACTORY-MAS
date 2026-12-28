import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { coloursCopied, partsCopied, productColours } from './ProductCopies.js';

const box = (name, size, color) => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), new THREE.MeshStandardMaterial({ color }));
  mesh.name = name;
  return mesh;
};
const group = (name, ...children) => { const node = new THREE.Group(); node.name = name; node.add(...children); return node; };

describe('the product\'s paint in a station\'s code', () => {
  const product = "const red = '#D4141C'; // was '#00ff00'\nconst tyre = 0x1b1c1e;\nconst grip = 0x2fbf4a;";

  it('knows the strong colours, not greys and not what is in a comment', () => {
    expect(productColours(product)).toEqual(['#d4141c', '#2fbf4a']);
  });

  it('finds them on their line', () => {
    expect(coloursCopied(product, { 'A.js': "/* two\nlines */\npaint(0xd4141c);", 'B.js': "tyre('#1b1c1e'); // 0xd4141c" })).toEqual([{ file: 'A.js', line: 3, colour: '#d4141c' }]);
  });
});

describe('a product part drawn by a station', () => {
  const product = () => group('Car', box('Light', [0.01, 0.02, 0.03], '#c4001a'), box('Tyre', [0.1, 0.1, 0.02], '#1b1c1e'));

  it('is found turned and moved, but not inside the product itself, and not for grey parts', () => {
    const drawn = box('Mine', [0.03, 0.01, 0.02], '#c4001a');
    drawn.position.set(3, 1, 0);
    expect(partsCopied(product(), group('Station', product(), drawn, box('Roller', [0.1, 0.1, 0.02], '#1b1c1e')))).toEqual([{ name: 'Mine', part: 'Light' }]);
    expect(partsCopied(product(), group('Station', box('Other', [0.03, 0.01, 0.02], '#0000ff'), box('Bigger', [0.03, 0.01, 0.04], '#c4001a')))).toEqual([]);
  });

  it('is fine when it came from the product\'s own code', () => {
    expect(partsCopied(product(), group('Station', box('Spare', [0.01, 0.02, 0.03], '#c4001a')), () => true)).toEqual([]);
  });
});
