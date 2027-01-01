import { describe, expect, it } from 'vitest';
import { amountOf, buyOf, draftOf, leversOf, lockOf, sectionsOf, stopsIn, workTime } from './bench-model.js';

const pace = (id, name, seconds, steps) => ({ field: `pace:${id}`, label: `Speed of the ${name}`, unit: '× as now', value: 1, min: 0.25, max: 4, step: 0.05, seconds, inWork: seconds, steps });
const station = {
  target: 'a', kind: 'station', index: 0, code: 'ST1', name: 'Test',
  fields: [
    { field: 'machines', label: 'Machines', unit: '', value: 1, step: 1, min: 1, max: 6 },
    { field: 'phase:work', label: 'Work time', unit: 's', value: 20, step: 0.1, min: 0.1, max: 3600 },
    pace('Arm', 'six-axis arm', 8, ['load', 'unload']), pace('Box', 'test box', 7, ['test', 'light']),
    pace('Front', 'front gun', 5, ['spray']), pace('Rear', 'rear gun', 5, ['spray']), pace('Clamp', 'clamp', 9, ['load', 'hold']), pace('Gate', 'gate', 0, ['out']),
    { field: 'scrapRate', label: 'Scrap rate', unit: '%', scale: 100, value: 0.04, step: 0.1, min: 0, max: 0.5 },
    { field: 'mtbf:0', label: 'Jam: MTBF', unit: 's', value: 7000, step: 10, min: 1 },
    { field: 'mttr:0', label: 'Jam: MTTR', unit: 's', value: 200, step: 1, min: 1 },
    { field: 'timing:0', label: 'Jam: when', unit: '', choices: [['unplanned', 'whenever'], ['break', 'in every break']], value: 'unplanned' },
  ],
};
const sold = (id, kind, lever, price = 1000, more = {}) => ({ id, kind, target: 'a', code: 'ST1', name: id, price, assumed: true, problem: null, lever, ...more });
const upgrades = [
  sold('robot', 'robot', { field: 'pace:Arm', name: 'Six-axis arm', seconds: 8, inWork: 8, steps: ['load', 'unload'], to: 1.25 }, 15000),
  sold('camera', 'camera', { field: 'check:Box', name: 'Test box', seconds: 6, inWork: 6, steps: ['test'], parts: [{ field: 'step:test', seconds: 6 }], to: 2 }, 5000),
  sold('second', 'machine', { field: 'machines', to: 2 }, 20000), sold('reliable', 'reliable', { field: 'mtbf:0', to: 14000 }), sold('repair', 'repair', { field: 'mttr:0', to: 100 }), sold('tooling', 'tooling', { field: 'scrapRate', to: 0.02 }),
  sold('welder', 'robot', { field: 'pace:Weld', name: 'Welder', to: 1.25 }, 1, { problem: 'two rates for one station' }),
];
const levers = leversOf([station], upgrades);
const lever = (field) => levers.get(`a|${field}`);
const made = (typed, bought = []) => draftOf({ typed: Object.fromEntries(Object.entries(typed).map(([field, text]) => [`a|${field}`, text])), upgrades: bought }, levers);

describe('the numbers of a part', () => {
  const { sections, refused } = sectionsOf(station, upgrades);

  it('come in sections, each number once and each purchase on the number it moves', () => {
    expect(sections.map((section) => section.id)).toEqual(['speed', 'stops', 'quality', 'machines']);
    const keys = sections.flatMap((section) => section.levers.map((item) => item.key));
    expect(new Set(keys).size).toBe(keys.length);
    const carried = sections.flatMap((section) => section.levers.map((item) => item.upgrade?.id)).filter(Boolean);
    expect(carried.sort()).toEqual(['camera', 'reliable', 'repair', 'robot', 'second', 'tooling']);
    expect(refused).toEqual([{ name: 'welder', problem: 'two rates for one station' }]);
  });

  it('have one speed for each machine: a checker\'s is its checking, two on the same steps are one, one that takes no time is left out', () => {
    expect(sections[0].levers.map((item) => item.name)).toEqual(['The whole station', 'Clamp', 'Six-axis arm', 'Test box', 'Front gun and rear gun']);
  });
});

describe('a price', () => {
  it('belongs to the value it was given for', () => {
    expect([1.25, 1.6, 0.8].map((to) => buyOf(lever('pace:Arm'), to))).toEqual(['same', 'other', 'no']);
    expect([100, 50, 300].map((to) => buyOf(lever('mttr:0'), to))).toEqual(['same', 'other', 'no']);
    expect(buyOf(lever('phase:work'), 5)).toBe(null);
    expect([amountOf(lever('mttr:0'), 50), amountOf(lever('mtbf:0'), 21000), amountOf(lever('scrapRate'), 0.01), amountOf(lever('machines'), 3)]).toEqual([4, 3, 0.75, null]);
  });

  it('is counted only when asked for, and the same change is never sent twice', () => {
    expect(made({ 'pace:Arm': '1.25' })).toMatchObject({ body: { changes: [{ target: 'a', field: 'pace:Arm', to: 1.25 }], upgrades: [] }, price: 0, unpriced: 1 });
    expect(made({ 'pace:Arm': '1.25' }, ['robot'])).toMatchObject({ body: { changes: [], upgrades: ['robot'] }, price: 15000, unpriced: 0 });
    // Moved on from what the price was for: it is tried without one.
    expect(made({ 'pace:Arm': '1.6' }, ['robot'])).toMatchObject({ body: { changes: [{ field: 'pace:Arm', to: 1.6 }], upgrades: [] }, price: 0, unpriced: 1 });
  });

  it('or none, a faster checker moves the same steps', () => {
    expect(made({ 'check:Box': '2' }).body).toEqual({ changes: [{ target: 'a', field: 'step:test', to: 3 }], upgrades: [] });
  });
});

describe('what is typed', () => {
  it('is refused outside its bounds, and left out when it changes nothing', () => {
    expect(made({ 'pace:Arm': '9', scrapRate: 'x', machines: '1' })).toMatchObject({ changes: [], problems: { 'a|pace:Arm': 'From 0.25 to 4 ×.', 'a|scrapRate': expect.stringContaining('number') } });
  });

  it('gives the station\'s new time, and locks a machine that shares steps with one already changed', () => {
    const { changes } = made({ 'pace:Arm': '2' });
    expect(workTime(station, changes)).toEqual({ now: 20, then: 16 });
    expect(workTime(station, made({ 'phase:work': '12' }).changes)).toEqual({ now: 20, then: 12 });
    expect(lockOf(lever('pace:Clamp'), changes)).toContain('Six-axis arm');
    expect([lockOf(lever('pace:Arm'), changes), lockOf(lever('check:Box'), changes)]).toEqual([null, null]);
  });

  it('says what the stops come to in a shift', () => {
    const value = (field) => station.fields.find((item) => item.field === field).value;
    expect(stopsIn(station, value, 28800)).toEqual([{ name: 'Jam', count: 4, minutes: expect.closeTo(13.33, 1), inBreak: false }]);
  });
});

describe('what the Editor Agent gets', () => {
  it('is every change, bought or not, with whether the 3D line changes too', () => {
    expect(made({}).build).toBeNull();
    expect(made({ 'mttr:0': '100' }, ['repair']).build).toEqual({ kind: 'numbers', body: { changes: [{ target: 'a', field: 'mttr:0', to: 100, source: 'you' }] } });
    expect(made({ 'mttr:0': '100', 'check:Box': '2' }, ['camera']).build).toMatchObject({ kind: 'scene', body: { changes: [{ field: 'mttr:0' }, { field: 'step:test', to: 3 }] } });
  });

  it('is the second machine too, which the 3D line gets beside the first', () => {
    expect(made({ machines: '2', 'mttr:0': '100' }).build).toMatchObject({ kind: 'scene', body: { changes: expect.arrayContaining([{ target: 'a', field: 'machines', to: 2, source: 'you' }]) } });
  });
});
