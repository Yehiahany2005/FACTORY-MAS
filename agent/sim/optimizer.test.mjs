// The Optimizer's settings (optimizer.mjs) and the sentence they can be read from (study-words.mjs).
// The search itself is tested in sim/tests/test_optimize.py; a whole run in agent/server/versions.test.mjs.
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkPlan, planInput } from './analyst.mjs';
import { completeParams } from './inputs.mjs';
import { planFor } from './mock-analyst.mjs';
import { changesOf, checkStudy, goalsOf, leversOf, studyOf, studySettings } from './optimizer.mjs';
import { buildParams, GENERATED, loadLine } from './params.mjs';
import { resolveChanges } from './what-if.mjs';
import { differences, readStudy, wordsPrompt } from './study-words.mjs';

const docs = loadLine(path.join(GENERATED, 'toy-car-line-sonnet'));
const params = completeParams(buildParams(docs));
const toy = { params, docs };
const [DRILL, AXLE, CHECK] = params.stations.map((station) => station.id);
const lever = (id, settings) => leversOf(toy, settings).find((item) => item.id === id);
const set = (levers, more = {}) => ({ ...studySettings(), goal: 'leadTime', levers, ...more });

describe('what the Optimizer may change', () => {
  it('is the belts, the repair times and the stops of the line, each with limits and a cost marked assumed', () => {
    expect(leversOf(toy).map((item) => item.id)).toEqual([
      `buffer:${DRILL}`, `buffer:${AXLE}`, `repair:${DRILL}:0`, `stop:${DRILL}:0`, `repair:${AXLE}:0`, `stop:${AXLE}:0`, `repair:${CHECK}:0`, `stop:${CHECK}:0`,
    ]);
    expect(lever(`buffer:${DRILL}`)).toMatchObject({ code: 'ST1 → ST2', now: 23, min: 1, max: 46, cost: 100, costAssumed: true, on: true });
    expect(lever(`repair:${CHECK}:0`)).toMatchObject({ now: 120, min: 60, max: 120, cost: 500 });
    // Whether a stop can be planned is the engineer's to say, unless the document says it is.
    expect(lever(`stop:${CHECK}:0`)).toMatchObject({ now: 'due', on: true, hint: null });
    expect(lever(`stop:${AXLE}:0`)).toMatchObject({ now: 'unplanned', on: false, hint: expect.stringContaining('Only if') });
    const noBreak = { docs, params: { ...params, operations: { ...params.operations, shift: { lengthHours: 8, breaks: [] } } } };
    expect(leversOf(noBreak).some((item) => item.kind === 'stop')).toBe(false);
  });

  it('offers electricity only when every station has its power', () => {
    expect(goalsOf(params).find((goal) => goal.id === 'energy')).toMatchObject({ available: false, why: expect.stringContaining('power') });
    const powered = { ...params, stations: params.stations.map((station) => ({ ...station, powerKw: 2 })) };
    expect(goalsOf(powered).every((goal) => goal.available)).toBe(true);
    expect(checkStudy(toy, set({}, { goal: 'energy' })).problems).toEqual([expect.stringContaining('power')]);
  });

  it('checks the form in words, and keeps only what differs from the start', () => {
    const { settings, problems } = checkStudy(toy, set({
      [`buffer:${DRILL}`]: { on: true, min: 2, max: 46, cost: 100 }, [`repair:${AXLE}:0`]: { on: false }, [`stop:${AXLE}:0`]: { on: true, cost: 80 }, 'buffer:gone': { on: true },
    }));
    expect(problems).toEqual([]);
    expect(settings.levers).toEqual({ [`buffer:${DRILL}`]: { min: 2 }, [`repair:${AXLE}:0`]: { on: false }, [`stop:${AXLE}:0`]: { on: true, cost: 80 } });
    expect(lever(`stop:${AXLE}:0`, settings)).toMatchObject({ on: true, cost: 80, costAssumed: false });
    const bad = (value) => checkStudy(toy, set({ [`buffer:${DRILL}`]: value })).problems.join(' ');
    expect(bad({ max: 5 })).toMatch(/today's 23 must be inside/);
    expect(bad({ min: 2.5 })).toMatch(/whole number/);
    expect(bad({ min: '' })).toMatch(/a number from 1 to 200/);
    expect(bad({ cost: -1 })).toMatch(/at least 0/);
    expect(checkStudy(toy, { levers: {} }).problems).toEqual([expect.stringContaining('best')]);
  });
});

describe('the study the search gets', () => {
  it('holds every value with its pointers and its cost, today\'s marked', () => {
    const { study, levers } = studyOf(toy, set({ [`buffer:${DRILL}`]: { min: 20, max: 23 }, [`repair:${CHECK}:0`]: { cost: 600 } }), { spread: 200 });
    expect(study).toMatchObject({ goal: 'leadTime', keepOutput: true, within: 0.01, spread: 200, limit: 1000 });
    const options = (id) => study.levers.find((item) => item.id === id).options;
    expect(options(`buffer:${DRILL}`).map((option) => [option.set['/belts/0/capacity'] ?? 'now', option.cost])).toEqual([[20, 100], [21, 100], [22, 100], ['now', 0]]);
    // Half as long costs what is written, a quarter less half of that.
    expect(options(`repair:${CHECK}:0`)).toMatchObject([{ set: { '/stations/2/breakdowns/0/mttr': 60 }, cost: 600 }, { cost: 300 }, { cost: 0, current: true }]);
    expect(options(`buffer:${AXLE}`).length).toBeLessThanOrEqual(10);
    // More places than fit make the belt longer, so the ride takes longer too.
    expect(options(`buffer:${AXLE}`).at(-1).set).toEqual({ '/belts/1/capacity': 44, '/belts/1/travelSeconds': expect.closeTo(70.4, 1) });
    study.levers.forEach((item) => expect(item.options.filter((option) => option.current)).toHaveLength(1));
    expect(levers.flatMap((item) => item.options).every((option) => ['ready', 'scene', 'build'].includes(option.label))).toBe(true);
  });

  it('turns what the search picked back into changes to the line', () => {
    const { levers } = studyOf(toy, set({ [`buffer:${DRILL}`]: { min: 20 } }));
    expect(changesOf(levers, [{ lever: `buffer:${DRILL}`, option: 0 }, { lever: `stop:${CHECK}:0`, option: 1 }])).toEqual([
      { target: `belt:${DRILL}`, field: 'capacity', to: 20, source: 'optimizer' }, { target: CHECK, field: 'timing:0', to: 'break', source: 'optimizer' },
    ]);
  });

  it('says how much longer a belt gets, and only of one that must grow', () => {
    const { levers } = studyOf(toy, set({}));
    const belt = levers.find((item) => item.id === `buffer:${DRILL}`).options;
    expect(belt.at(-1).length).toMatchObject({ from: 3.7, to: expect.any(Number) });
    expect(belt.at(-1).length.to).toBeGreaterThan(7);
    expect(belt.filter((option) => option.to <= 23 && option.length)).toEqual([]);
  });

  it('leaves out longer belts that don\'t fit on the floor together', () => {
    const id = 'bluetooth-speaker-line-opus';
    const own = loadLine(path.join(GENERATED, id));
    const speakers = { docs: own, params: completeParams(buildParams(own)) };
    const { levers, skipped } = studyOf(speakers, studySettings());
    expect(skipped.length).toBeGreaterThan(0);
    const longest = levers.filter((item) => item.kind === 'buffer' && !item.options.at(-1).current).map((item) => ({ target: item.target, field: item.field, to: item.options.at(-1).to }));
    expect(resolveChanges(speakers, longest)).toMatchObject({ label: 'scene' });
  });

  it('names a second goal, unless it is the same one or the line has no numbers for it', () => {
    const check = (more) => checkStudy(toy, set({}, more));
    expect(check({ secondGoal: 'cost' }).settings.secondGoal).toBe('cost');
    expect(studyOf(toy, check({ secondGoal: 'cost' }).settings).study.secondGoal).toBe('cost');
    expect(check({ secondGoal: 'leadTime' }).settings.secondGoal).toBeNull();
    expect(studyOf(toy, check({}).settings).study).not.toHaveProperty('secondGoal');
    expect(check({ secondGoal: 'energy' }).problems).toEqual([expect.stringContaining('power')]);
    expect(check({ secondGoal: 'magic' }).problems).toEqual([expect.stringContaining('second goal')]);
  });

  it('starts from configurations it is given, at the nearest value it may take', () => {
    const { levers, study } = studyOf(toy, set({ [`buffer:${DRILL}`]: { min: 20, max: 23 } }), { starts: [{ '/belts/0/capacity': 21, '/stations/2/breakdowns/0/mttr': 61 }] });
    const [start] = study.starts;
    const at = (id) => { const i = levers.findIndex((item) => item.id === id); return levers[i].options[start[i]].to; };
    expect([at(`buffer:${DRILL}`), at(`repair:${CHECK}:0`), at(`buffer:${AXLE}`)]).toEqual([21, 60, 22]);
    expect(studyOf(toy, set({})).study).not.toHaveProperty('starts');
  });

  it('says so when nothing may change', () => {
    const off = Object.fromEntries(leversOf(toy).map((item) => [item.id, { on: false }]));
    expect(studyOf(toy, set(off)).problem).toMatch(/at least one thing/);
  });
});

describe('a sentence read as settings', () => {
  const read = (text, settings = null) => readStudy({ text, bench: toy, settings });
  const on = (settings) => leversOf(toy, settings).filter((item) => item.on).map((item) => item.id);

  it('by plain rules: the goal, what may change, and its limits', async () => {
    const one = await read('Shortest lead time, only the belts');
    expect(one.settings.goal).toBe('leadTime');
    expect(on(one.settings)).toEqual([`buffer:${DRILL}`, `buffer:${AXLE}`]);
    expect(one.says).toEqual(expect.arrayContaining(['Goal: shortest lead time', 'ST1, bit change: time to repair: stays as it is']));
    const two = await read('Highest profit, don\'t touch ST2, repairs at ST3 no less than 90 s, and reaching the target is enough');
    expect(two.settings).toMatchObject({ goal: 'profit', keepOutput: false });
    expect(on(two.settings)).not.toContain(`repair:${AXLE}:0`);
    expect(lever(`repair:${CHECK}:0`, two.settings)).toMatchObject({ min: 90, max: 120 });
    expect((await read('highest throughput, belts up to 30 places')).settings.levers[`buffer:${DRILL}`]).toEqual({ max: 30 });
    expect(differences(toy, null, set({}, { goal: 'throughput', secondGoal: 'cost' }))).toEqual(['Weighed against: lowest cost of the changes']);
  });

  it('asks again when it reads nothing, or nothing new', async () => {
    expect((await read('hello')).problem).toMatch(/plain sentences/);
    expect((await read('highest throughput')).problem).toMatch(/set already/);
    expect((await read('lowest electricity')).problem).toMatch(/power/);
  });

  it('live: a model\'s answer is checked by the same code, and sent back once', async () => {
    const said = [];
    const answers = [{ message: 'x', settings: { goal: 'leadTime', levers: { 'buffer:nowhere': { on: true } } } }, { message: 'Only the first belt.', settings: { goal: 'leadTime', levers: { [`buffer:${DRILL}`]: { min: 2, max: 46 } } } }];
    const call = async (text) => { said.push(text); return { output: JSON.stringify(answers[said.length - 1]), costUsd: 0.01, ms: 5 }; };
    const result = await readStudy({ text: 'shorter lead time', bench: toy, call });
    expect(result).toMatchObject({ message: 'Only the first belt.', settings: { goal: 'leadTime', levers: { [`buffer:${DRILL}`]: { min: 2 } } }, calls: [{}, { purpose: 'repair the settings' }] });
    expect(said[1]).toContain('no "buffer:nowhere"');
    expect(await readStudy({ text: 'buy a robot', bench: toy, call: async () => ({ output: '{"message":"The upgrades do that.","settings":null}' }) })).toMatchObject({ problem: 'The upgrades do that.' });
    expect(wordsPrompt()).toContain('never pick or guess a result');
  });

  it('says what two settings differ in', () => {
    expect(differences(toy, null, set({ [`buffer:${DRILL}`]: { min: 4 } }, { keepOutput: false }))).toEqual(['Goal: shortest lead time', 'Reaching the target is enough', 'ST1 → ST2, places on the belt: from 4 to 46 places']);
  });
});

describe('"Explain this result"', () => {
  const optimizer = { goal: 'leadTime', changes: [{ target: `belt:${DRILL}`, field: 'capacity', to: 4, text: 'Belt ST1 → ST2: 23 → 4 places' }, { target: CHECK, field: 'mttr:0', to: 60, text: 'ST3 stop: MTTR 120 s → 60 s' }], cost: 600, verdict: 'confirmed' };

  it('plans the winner whole and each change alone, and passes the checklist', () => {
    const reply = planFor('Explain the Optimizer\'s result', { ...toy, optimizer });
    expect(reply.plan.scenarios.map((scenario) => scenario.id)).toEqual(['optimized', 'alone-1', 'alone-2']);
    expect(reply.plan.kpis[0]).toBe('leadTimeMean');
    expect(checkPlan({ ...reply.plan, message: reply.message }, params, { docs }).problems).toEqual([]);
    expect(planFor('Explain the Optimizer\'s result', { ...toy })).toMatchObject({ reply: 'ask', message: expect.stringContaining('run it first') });
  });

  it('is in what a live Analyst reads', () => {
    expect(planInput({ ...toy, optimizer })).toContain('<optimizer>');
    expect(planInput({ ...toy })).not.toContain('<optimizer>');
  });
});
