import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { completeParams } from './inputs.mjs';
import { applyOverrides, buildParams, GENERATED, loadLine } from './params.mjs';
import { checkUpgrade, scenarioOf, upgradeCatalogue, whyMissing } from './upgrades.mjs';
import { resolveChanges, whatIfOptions } from './what-if.mjs';
import { worthOf } from '../../src/sim/worth.js';

const benchOf = (line, values = {}) => {
  const docs = loadLine(path.join(GENERATED, line));
  const params = completeParams(buildParams(docs));
  return { params, docs, upgrades: upgradeCatalogue({ params, docs, values }) };
};
const toy = benchOf('toy-car-line-sonnet');
const [DRILL, AXLE, CHECK] = toy.params.stations.map((station) => station.id);
const tried = (...changes) => resolveChanges(toy, changes);

describe('a what-if', () => {
  it('offers every station, belt and the shift, with values it calls "already so"', () => {
    const options = whatIfOptions(toy.params, toy.docs);
    expect(options.map((row) => row.kind)).toEqual(['station', 'station', 'station', 'belt', 'belt', 'line']);
    expect(options[2].fields.map((field) => field.field)).toContain('pace:CameraHead');
    expect(options.at(-1).fields.map((field) => [field.field, field.value])).toEqual([['lengthHours', 8], ['breakMinutes', 30]]);
    options.forEach(({ target, fields }) => fields.forEach(({ field, value }) => expect(tried({ target, field, to: value }).problem, field).toMatch(/already|changes nothing/)));
  });

  it('makes several changes at once, and says what the line would need for them', () => {
    const made = tried({ target: `belt:${DRILL}`, field: 'capacity', to: 5 }, { target: 'line', field: 'lengthHours', to: 10 }, { target: 'line', field: 'breakMinutes', to: 45 });
    expect(made).toMatchObject({
      name: 'Belt ST1 → ST2: 23 → 5 places + Shift length 8 h → 10 h + Break 30 min → 45 min', label: 'scene',
      set: { '/belts/0/capacity': 5, '/operations/shift/lengthHours': 10, '/operations/shift/breaks': [{ name: 'Break', afterHours: 5, minutes: 45 }] },
    });
    expect(tried({ target: 'line', field: 'breakMinutes', to: 0 }).set).toEqual({ '/operations/shift/breaks': [] });
    expect(tried({ target: CHECK, field: 'mttr:0', to: 60 }).label).toBe('ready');
    expect(tried({ target: CHECK, field: 'machines', to: 2 })).toMatchObject({ label: 'scene', set: { '/stations/2/resources/cell/capacity': 2, '/stations/2/lanes': [{ in: { places: 2 }, out: null }, { in: { places: 4 }, out: null }] } });
    expect(tried({ target: AXLE, field: 'phase:work', to: 3.8 })).toMatchObject({ label: 'scene', set: { '/stations/1/phases/work/min': 3.8 } });
  });

  it('leaves the ways to a second machine alone when something else changes', () => {
    const two = tried({ target: DRILL, field: 'machines', to: 2 });
    const bench = { docs: toy.docs, params: applyOverrides(toy.params, two.set) };
    expect(resolveChanges(bench, [{ target: DRILL, field: 'mttr:0', to: 20 }]).set).toEqual({ '/stations/0/breakdowns/0/mttr': 20 });
  });

  it('speeds one machine up by its own steps, with the rest of the phase as it was', () => {
    expect(tried({ target: CHECK, field: 'pace:CameraHead', to: 2 })).toMatchObject({ label: 'scene', changes: [{ base: 5 }], set: { '/stations/2/phases/work/min': 2.5, '/stations/2/phases/work/typical': 2.5, '/stations/2/phases/work/max': 3 } });
    // The numbers you set stay under it: only what the machine saves is taken off.
    const params = applyOverrides(toy.params, { '/stations/2/phases/work/typical': 6, '/stations/2/phases/work/max': 6.5 });
    expect(resolveChanges({ ...toy, params }, [{ target: CHECK, field: 'step:camera-check', to: 1.5 }]).set['/stations/2/phases/work/typical']).toBe(4.5);
  });

  it('refuses in words what it can\'t try', () => {
    const why = (...changes) => tried(...changes).problem;
    expect(why()).toBe('Say what to change.');
    expect(why({ target: CHECK, field: 'machines', to: 1.5 })).toMatch(/whole number from 1 to 6/);
    expect(why({ target: CHECK, field: 'scrapRate', to: 'much' })).toMatch(/is a number/);
    expect(why({ target: 'gone', field: 'scrapRate', to: 0.1 })).toMatch(/Choose a station/);
    expect(why({ target: CHECK, field: 'remove', to: 1 })).toMatch(/Line Edits/);
    expect(why({ target: CHECK, field: 'pace:CameraHead', to: 9 })).toMatch(/between 0\.25 and 4/);
    expect(why({ target: CHECK, field: 'pace:CameraHead', to: 2 }, { target: CHECK, field: 'step:camera-check', to: 1 })).toMatch(/same steps of ST3/);
    expect(why({ target: CHECK, field: 'pace:CameraHead', to: 2 }, { target: CHECK, field: 'phase:work', to: 9 })).toMatch(/choose one/);
    expect(why({ target: CHECK, field: 'scrapRate', to: 0.1 }, { target: CHECK, field: 'scrapRate', to: 0.2 })).toMatch(/changed twice/);
    expect(why({ target: 'line', field: 'lengthHours', to: 1 }, { target: 'line', field: 'breakMinutes', to: 60 })).toMatch(/don't fit/);
  });
});

describe('the upgrade catalogue', () => {
  it('shows an upgrade only where the equipment for it is', () => {
    expect(toy.upgrades.map((item) => item.id)).toEqual(['second-st1', 'repair-st1', 'robot-st2', 'second-st2', 'reliable-st2', 'repair-st2', 'camera-st3', 'second-st3', 'repair-st3', 'tooling-st3', 'buffer-st1-st2', 'buffer-st2-st3']);
    expect(whyMissing(toy.params, toy.upgrades, 'tooling-st1')).toMatch(/scraps nothing/);
    expect(whyMissing(toy.params, toy.upgrades, 'camera-st9')).toMatch(/no station ST9/);
    expect(whyMissing(toy.params, toy.upgrades, 'laser')).toMatch(/there are: second-st1/);
    // Two arms that spray together are one purchase; a belt the floor has no room for says so.
    const dining = benchOf('dining-table-line-sonnet').upgrades;
    expect(dining.filter((item) => item.id.startsWith('robot-st3')).map((item) => item.name)).toEqual(['Faster Front spray arm and Rear spray arm at ST3']);
    expect(dining.find((item) => item.id === 'robot-st2')).toMatchObject({ label: 'scene' });
    const speaker = benchOf('bluetooth-speaker-line-opus');
    expect(speaker.upgrades.find((item) => item.id === 'buffer-st2-st3')).toMatchObject({ label: 'no', why: expect.stringContaining('of floor') });
    expect(scenarioOf(speaker, { upgrades: ['buffer-st2-st3'] }).problem).toMatch(/of floor/);
  });

  it('starts from the same machine and price as the line\'s investment, all of it assumed', () => {
    const [investment] = toy.params.economics.investments;
    const second = toy.upgrades.find((item) => item.id === investment.id);
    expect(second).toMatchObject({ name: investment.name, price: investment.price });
    expect(scenarioOf(toy, { upgrades: [second.id] }).set).toMatchObject(investment.set);
    toy.upgrades.forEach((item) => expect(item).toMatchObject({ assumed: true, source: null, powerKw: null, price: expect.any(Number) }));
  });

  it('checks what the user sets of one, and counts its power only where the station\'s is known', () => {
    const camera = toy.upgrades.find((item) => item.id === 'camera-st3');
    expect(checkUpgrade(camera, { price: '7500', amount: 1.5, source: ' a quote ', powerKw: '' })).toEqual({ value: { price: 7500, amount: 1.5, source: 'a quote' }, problems: [] });
    expect(checkUpgrade(camera, { price: 0, amount: 9, powerKw: -1 }).problems).toHaveLength(3);
    const values = { 'camera-st3': { powerKw: 0.2 } };
    expect(upgradeCatalogue({ ...toy, values }).find((item) => item.id === 'camera-st3').changes).toHaveLength(1);
    const params = applyOverrides(toy.params, { '/stations/2/powerKw': 1.5 });
    expect(upgradeCatalogue({ params, docs: toy.docs, values }).find((item) => item.id === 'camera-st3').changes[1]).toMatchObject({ field: 'powerKw', to: 1.7 });
  });

  it('adds the prices of a combination, and still works when the documents are gone', () => {
    expect(scenarioOf(toy, { upgrades: ['camera-st3', 'repair-st2'], changes: [{ target: DRILL, field: 'mttr:0', to: 20 }] })).toMatchObject({ price: 6500, label: 'scene', name: expect.stringMatching(/^Faster .* \+ Quicker repair .* \+ ST1 Bit change/) });
    expect(scenarioOf(toy, { upgrades: ['camera-st3', 'camera-st3'] }).problem).toMatch(/twice/);
    const bare = upgradeCatalogue({ params: toy.params });
    expect(bare.map((item) => item.kind)).not.toContain('camera');
    expect(scenarioOf({ params: toy.params, upgrades: bare }, { upgrades: ['second-st3'] })).toMatchObject({ label: null, price: 20000 });
  });
});

describe('whether a purchase is worth it', () => {
  it('goes by the payback limit, and promises nothing on a gain that may be luck', () => {
    const buy = (shifts, low = null) => ({ price: 5000, contribution: { mean: 10, low }, payback: shifts && { shifts } });
    expect(worthOf(buy(500), 500)).toMatchObject({ id: 'yes', ok: true });
    expect(worthOf(buy(500.1), 500)).toMatchObject({ id: 'late', ok: false, text: 'Doesn\'t pay back in time' });
    expect(worthOf(buy(null))).toMatchObject({ id: 'never' });
    expect(worthOf(buy(20, -3))).toMatchObject({ id: 'unclear', ok: false });
    expect(worthOf(buy(20, 3))).toMatchObject({ id: 'yes' });
    expect(worthOf({ price: null })).toBeNull();
  });
});
