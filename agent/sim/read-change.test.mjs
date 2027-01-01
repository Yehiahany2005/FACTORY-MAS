import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { GENERATED, loadLine } from './params.mjs';
import { readChange } from './read-change.mjs';

const docs = loadLine(path.join(GENERATED, 'toy-car-line-sonnet'));
const [drill, axle, check] = docs.lineSpec.stations.map(({ id }) => id);
const read = (text) => readChange(text, docs);

describe('a change asked for in words', () => {
  it.each([
    ['Set the scrap of ST3 to 2 %', { target: check, field: 'scrapRate', to: 0.02 }],
    ['Change the belt after ST1 to 6 places.', { target: `belt:${drill}`, field: 'capacity', to: 6 }],
    ['the buffer between ST2 and ST3 holds 4 units', { target: `belt:${axle}`, field: 'capacity', to: 4 }],
    ['Set the target per shift to 900', { target: 'line', field: 'targetPerShift', to: 900 }],
    ['Please remove ST3', { target: check, field: 'remove', to: null }],
    ['take out Check wheels', { target: check, field: 'remove', to: null }],
  ])('%s', (text, change) => {
    expect(read(text)).toEqual({ kind: 'change', change: { ...change, source: 'you' } });
  });

  it.each([
    ['add a second ST1 machine', drill, 2],
    ['Add another machine at ST3', check, 2],
    ['give ST1 three machines', drill, 3],
    ['one more machine at ST2, please', axle, 2],
    ['Put two ST3 machines side by side', check, 2],
    ['Duplicate ST1', drill, 2],
    ['a second Check wheels station', check, 2],
  ])('the same station once more, side by side: %s', (text, target, to) => {
    expect(read(text)).toEqual({ kind: 'change', change: { target, field: 'machines', to, source: 'you' } });
  });

  it('asks where, when no station is named, and knows another thing by its name', () => {
    expect(read('Add a second machine')).toEqual({ kind: 'machines' });
    ['add a second robot to ST2', 'Add another camera station after ST2', 'make the second machine in ST2 faster'].forEach((text) => {
      expect(read(text).change?.field).not.toBe('machines');
    });
    const twice = structuredClone(docs);
    twice.lineSpec.stations[0].machines = 2;
    expect(readChange('add one more ST1 machine', twice).change.to).toBe(3);
  });

  it('finds where a new station goes', () => {
    expect(read('Add a camera station after ST2')).toMatchObject({ kind: 'add', after: axle });
    expect(read('Add a camera station before ST2')).toMatchObject({ kind: 'add', after: drill });
    expect(read('Insert an inspection station between ST1 and ST2')).toMatchObject({ kind: 'add', after: drill });
    expect(read('Add a wash station before ST1')).toMatchObject({ kind: 'add', after: null });
    expect(read('Add a packing station')).toMatchObject({ kind: 'add', after: check });
  });

  it('sends looks to the Part editor and the rest to the document writer', () => {
    expect(read('Make the drill at ST1 red')).toEqual({ kind: 'looks', station: drill });
    ['Make ST2 pick two axles at a time', 'ST1 should drill in 4 seconds and ST2 in 5', 'Remove the second step of ST2', 'Add a second gripper to ST2', 'Scrap is too high at ST3, make it 2 % by checking twice', 'Set the scrap to 2 %'].forEach((text) => expect([text, read(text).kind]).toEqual([text, 'document']));
  });
});
