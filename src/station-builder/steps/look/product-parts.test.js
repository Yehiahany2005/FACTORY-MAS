import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { cardsOf, coloursOf, kindName, lengthText, madeIn, sizeText, spoken } from './product-parts.js';

const part = (name, [x, y, z], at = [0, 0, 0], colour = '#ff0000') => {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(x, y, z), new THREE.MeshStandardMaterial({ color: colour }));
  mesh.name = name;
  mesh.position.set(...at);
  mesh.updateMatrixWorld(true);
  return { name, objects: [mesh], box: new THREE.Box3().setFromObject(mesh) };
};

describe('the cards of a product\'s parts', () => {
  it('names a kind of part without its side, and keeps whole words whole', () => {
    expect(['RearWheel', 'LeftPedal', 'WheelFrontNear', 'LegFL', 'Leg_3', 'HeadlightFar', 'Chain stay L', 'Handlebar', 'LongTube1', 'Front'].map(kindName))
      .toEqual(['Wheel', 'Pedal', 'Wheel', 'Leg', 'Leg', 'Headlight', 'Chain stay', 'Handlebar', 'Long tube', 'Front']);
    expect(spoken('WindowInsert')).toBe('Window insert');
  });

  it('puts parts of one kind and size on one card, and others on their own', () => {
    const cards = cardsOf([part('FrontWheel', [1, 1, 0.2]), part('RearWheel', [1, 1, 0.2], [3, 0, 0]), part('SpareWheel', [2, 2, 0.4]), part('RearBrake', [0.1, 0.2, 0.1]), part('FrontBrake', [0.3, 0.1, 0.1])], (id) => (id === 'RearBrake' ? 'Caliper' : null));
    expect(cards.map(({ name, count }) => [name, count])).toEqual([['Wheels', 2], ['Spare wheel', 1], ['Caliper', 1], ['Front brake', 1]]);
    expect(cards[0].size[0]).toBeCloseTo(1);
  });

  it('shows the colours that cover most of a part first', () => {
    expect(coloursOf([...part('a', [0.1, 0.1, 0.1], undefined, '#00ff00').objects, ...part('b', [1, 1, 1], undefined, '#0000ff').objects])).toEqual(['#0000ff', '#00ff00']);
  });

  it('follows a part back to the station it was made in', () => {
    const stages = [
      { stage: 'raw', parts: [part('Tabletop', [2, 0.1, 1])] },
      { stage: 'welded', parts: [part('A', [1, 0.1, 0.1]), part('B', [0.1, 1, 0.1], [0.45, 0.45, 0])] },
      { stage: 'done', parts: [part('Frame', [1, 1, 0.1]), part('Wheel', [0.4, 0.4, 0.05])] },
    ];
    const by = (stage) => ({ welded: 'ST1', done: 'ST2' })[stage] ?? null;
    expect(madeIn('Frame', stages, by)).toEqual({ stage: 'welded', station: 'ST1' });
    expect(madeIn('Wheel', stages, by)).toEqual({ stage: 'done', station: 'ST2' });
    expect(madeIn('TableTop', [stages[0], { stage: 'up', parts: [part('TableTop', [2, 0.12, 1])] }], by)).toEqual({ stage: 'raw', station: null });
  });

  it('writes sizes in the unit that suits them', () => {
    expect(sizeText([1.5, 0.932, 0.72])).toBe('1.5 × 0.932 × 0.72 m');
    expect(sizeText([0.124, 0.038, 0.055])).toBe('12.4 × 3.8 × 5.5 cm');
    expect(lengthText(0.038)).toBe('38 mm');
  });
});
