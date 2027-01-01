import { describe, expect, it } from 'vitest';
import { againstOf, buildBody, buildBoth, curveOf, formOf, growthOf, howFound, pointGains, searchPicture, spanOf, ticksOf, fourWay, freshRows, gainOf, leverGroups, optimizerShape, progressOf, runnerRows, searchWords, splitOf, stagesOf, studyOf, verdictOf } from './optimizer-model.js';

const lever = (id, kind, now, more = {}) => ({ id, kind, code: 'ST1', name: 'Jam: time to repair', unit: 's', now, min: now / 2, max: now, cost: 500, costOf: 'for halving it', on: true, hint: null, ...more });
const levers = [lever('buffer:a', 'buffer', 6, { code: 'ST1 → ST2', name: 'Places on the belt', min: 1 }), lever('repair:a:0', 'repair', 60), lever('stop:a:0', 'stop', 'due', { min: null, max: null, on: false, cost: 50 })];
const optimizer = { settings: { goal: 'leadTime', keepOutput: true, within: 0.01, co2PerKwh: 0.4 }, words: null, last: null, starts: [{ n: 1, name: 'Original', default: false, goals: [], levers }, { n: 2, name: 'Quick', default: true, goals: [], levers: levers.slice(0, 2) }] };

const stats = (mean, half = 1) => ({ mean, low: mean - half, high: mean + half });
const kpis = (output, lead, more = {}) => ({ output: stats(output), leadTimeMean: stats(lead), profit: stats(output * 4), contribution: stats(output * 5), oee: stats(0.8, 0.01), wipMean: stats(lead / 10), energyPerUnit: { mean: null, low: null, high: null }, energyKwh: stats(0, 0), ...more });
const vs = (output, lead) => ({ output: stats(output, 0.5), leadTimeMean: stats(lead, 5), profit: stats(output * 4, 2), contribution: stats(output * 5, 2) });
const row = (id, why, more = {}) => ({ id, why, ok: why !== 'limits', short: 0, cost: 100, texts: [`change ${id}`], changes: [{ target: 'belt:a', field: 'capacity', to: 3 }, { target: 'a', field: 'mttr:0', to: 22.5 }, { target: 'a', field: 'timing:0', to: 'break' }], kpis: kpis(1000, 700), ...more });
const found = (id, more = {}) => ({
  goal: 'leadTime', metric: 'leadTimeMean', target: 900, within: 0.01, spread: 500,
  search: { combinations: 2700, tried: 800, every: false }, check: { today: row('today', 'behind', { texts: [], cost: 0, kpis: kpis(1000, 1200) }), candidates: [row('c0', 'limits', { short: 3.4 }), row('c1', 'winner'), row('c2', 'dearer', { cost: 700 })] },
  winner: { cost: 100, texts: ['change c1'], changes: [{ target: 'belt:a', field: 'capacity', from: 6, to: 3, source: 'optimizer', was: 6, text: 'x', label: 'scene' }] },
  fresh: { today: kpis(1000, 1200), winner: kpis(1001, 700), vsToday: vs(1, -500) }, verdict: { id, ok: id === 'confirmed', gain: stats(-500, 5) }, ...more,
});

describe('the form', () => {
  it('opens on the default version with the kept settings, and on another when asked', () => {
    expect(formOf(optimizer)).toMatchObject({ version: 2, goal: 'leadTime', keepOutput: true, within: '1', levers: { 'buffer:a': { on: true, min: '1', max: '6', cost: '500' } } });
    expect(Object.keys(formOf(optimizer, 1).levers)).toHaveLength(3);
    expect(leverGroups(optimizer.starts[0]).map((group) => group.kind)).toEqual(['buffer', 'repair', 'stop']);
  });

  it('sends numbers and shares, and stops at the first thing that is wrong', () => {
    const [start] = optimizer.starts;
    const form = formOf(optimizer, 1);
    form.within = '2,5';
    expect(studyOf(form, start).body).toEqual({ version: 1, settings: { goal: 'leadTime', secondGoal: null, keepOutput: true, within: 0.025, co2PerKwh: 0.4, levers: { 'buffer:a': { on: true, cost: 500, min: 1, max: 6 }, 'repair:a:0': { on: true, cost: 500, min: 30, max: 60 }, 'stop:a:0': { on: false, cost: 50 } } } });
    form.levers['buffer:a'].max = '4';
    expect(studyOf(form, start).problem).toMatch(/today's 6/);
    form.levers['buffer:a'].max = '';
    expect(studyOf(form, start).problem).toMatch(/both limits/);
    Object.values(form.levers).forEach((item) => { item.on = false; });
    expect(studyOf(form, start).problem).toMatch(/at least one/);
  });
});

describe('a search that is running', () => {
  it('shows its stage, each with its own runs, and how far it is', () => {
    const run = { status: 'running', stage: 'check', done: 0, of: 5, at: 'x' };
    expect(stagesOf(run).map((stage) => [stage.state, stage.about])).toEqual([['done', '5 runs for each configuration'], ['active', '30 runs for each of them'], ['todo', '30 new runs']]);
    expect(progressOf({ stage: 'search', done: 400, of: 800, generation: 9, best: 700, settings: { goal: 'leadTime' } })).toEqual({ share: 0.5, text: 'Generation 10. 400 configurations tried, 800 at most. Best so far 700 s' });
    expect(progressOf({ stage: 'search', done: 40, of: 800, generation: 0, best: null, settings: { goal: 'leadTime' } }).text).toMatch(/Nothing within your limits yet/);
    expect(progressOf(run).share).toBeNull();
  });

  it('repaints the page for a new stage only: the generations are drawn in place', () => {
    const at = (done) => optimizerShape({ last: { status: 'running', stage: 'search', done, of: 800, at: 'x' } });
    expect(at(32)).toBe(at(64));
    expect(at(64)).not.toBe(optimizerShape({ last: { status: 'running', stage: 'check', done: 0, of: 5, at: 'x' } }));
    expect(optimizerShape(undefined)).toBe(optimizerShape({ last: null, words: null }));
  });
});

describe('the result', () => {
  it('says what fresh runs confirmed, and what they did not', () => {
    expect(verdictOf(found('confirmed'), 'EUR')).toMatchObject({ tone: 'ok', text: expect.stringContaining('−500 s') });
    expect(verdictOf(found('limits'), 'EUR')).toMatchObject({ tone: 'warn', text: expect.stringContaining('900') });
    expect(verdictOf(found('luck'), 'EUR').title).toMatch(/luck/);
    expect(verdictOf(found('today'), 'EUR').text).toContain('1 %');
    expect(verdictOf(found('none', { check: { ...found('none').check, today: row('today', 'limits', { texts: [], short: 9 }) } }), 'EUR').text).toMatch(/The line as it is makes 1,000 \(999 to 1,001\)/);
    expect(gainOf(found('confirmed'), 'EUR')).toMatchObject({ text: '−500 s', share: '−41.7 %', tone: 'better', afterCost: false });
    expect(gainOf(found('today', { verdict: { id: 'today', gain: null } }), 'EUR')).toBeNull();
  });

  it('puts the goal first, colours only what is not luck, and shows CO₂ only when the power is known', () => {
    const rows = freshRows(found('confirmed'), 'EUR', 0.4);
    expect(rows[0]).toMatchObject({ key: 'leadTimeMean', goal: true, change: { tone: 'better' } });
    expect(rows.map((item) => item.key)).not.toContain('co2');
    expect(rows.find((item) => item.key === 'output').change).toMatchObject({ text: '+1.0', tone: 'better' });
    const energy = { energyPerUnit: stats(0.05, 0.001), energyKwh: stats(50) };
    const powered = found('confirmed', { fresh: { today: kpis(1000, 1200, energy), winner: kpis(1000, 700, { ...energy, energyKwh: stats(40) }), vsToday: { ...vs(0.2, -500), output: stats(0.2, 0.5) } } });
    expect(freshRows(powered, 'EUR', 0.4).at(-1)).toMatchObject({ key: 'co2', before: '20.0 kg', after: '16.0 kg', change: { text: '−4.0 kg' } });
    expect(freshRows(powered, 'EUR', 0.4).find((item) => item.key === 'output').change.tone).toBe('same');
  });

  it('names every runner-up with why it lost, the winner first', () => {
    const rows = runnerRows(found('confirmed'), 'EUR', [{ target: 'belt:a', code: 'ST1 → ST2' }, { target: 'a', code: 'ST1' }]);
    expect(rows[0]).toMatchObject({ name: 'ST1 → ST2: 3 places, ST1 repair: 22.5 s, ST1 stop in the break', full: 'change c1' });
    expect(rows.map((item) => item.why)).toEqual(['winner', 'dearer', 'behind', 'limits']);
    expect(rows[1].reason).toMatch(/costs more/);
    expect(rows[2].name).toBe('The line as it is');
    expect(rows[3].reason).toMatch(/3 units short/);
    expect(searchWords(found('confirmed'))).toBe('800 of 2,700 combinations, by a guided search on 5 runs each; 3 on 30 runs, beside the line as it is.');
  });

  it('builds the winner as changes, without what the page shows of them', () => {
    expect(buildBody({ result: found('confirmed') })).toEqual({ body: { changes: [{ target: 'belt:a', field: 'capacity', from: 6, to: 3, source: 'optimizer' }] } });
    expect(buildBody({ result: found('today', { winner: { changes: [] } }) }).refused).toMatch(/nothing to build/);
  });

  const paired = (lead, output, cost) => ({ leadTimeMean: stats(lead, 5), output: stats(output, 0.5), cost, net: stats(output * 5 - cost / 500, 2) });
  const four = { upgrade: { name: 'Second ST1 machine', kind: 'machine', price: 4600, assumed: true }, rows: [
    { id: 'current', name: 'Now', texts: [], cost: 0, price: null, kpis: kpis(1000, 1200), vsBase: null, payback: null },
    { id: 'optimized', name: 'Tuned', texts: ['x'], cost: 100, price: null, kpis: kpis(1001, 700), vsBase: vs(1, -500), payback: null },
    { id: 'upgraded', name: 'Upgraded', texts: ['y'], cost: 0, price: 5000, kpis: kpis(1100, 1100), vsBase: vs(100, -100), payback: { shifts: 10 } },
    { id: 'both', name: 'Upgraded, tuned', texts: ['x', 'y'], cost: 100, price: 5000, kpis: kpis(1100, 680), vsBase: vs(100, -520), payback: { shifts: 10 } },
  ], split: { tuning: paired(-500, 1, 100), machine: paired(-20, 99, 5000), alone: paired(-100, 100, 5000), whole: paired(-520, 100, 5100), overlap: { leadTimeMean: stats(-80, 5), output: stats(1, 2) } } };

  it('builds the tuned line with the machine from its changes, or says why not', () => {
    const both = { id: 'both', label: 'scene', changes: [{ target: 'st1', field: 'machines', to: 2, source: 'upgrade', text: 'left out' }] };
    expect(buildBoth({ rows: [both] })).toEqual({ body: { changes: [{ target: 'st1', field: 'machines', to: 2, source: 'upgrade' }] } });
    expect(buildBoth({ rows: [{ ...both, label: 'sim', labelWhy: 'Not yet.' }] })).toEqual({ refused: 'Not yet.' });
    expect(buildBoth(four).refused).toMatch(/Compare again/);
  });

  it('sets the four side by side', () => {
    const { columns, rows } = fourWay(four, 'leadTimeMean', 'EUR', 500);
    expect(columns).toHaveLength(4);
    expect(rows[0]).toMatchObject({ name: 'Time through the line', cells: [{ difference: null }, { tone: 'better' }, {}, {}] });
    expect(rows.at(-1).cells.map((cell) => cell.text)).toEqual(['–', '–', 'Worth it', 'Worth it']);
  });

  it('splits the gain between tuning and the machine: two bars that add up, right is better', () => {
    const split = splitOf(four, 'leadTimeMean', 'EUR');
    expect(split.words).toBe('Tuning gives −500 s. The extra machine adds −20.0 s.');
    expect(split.rows.map((item) => [item.id, item.change.text, item.change.tone])).toEqual([['tuning', '−500 s', 'better'], ['machine', '−20.0 s', 'better'], ['whole', '−520 s', 'better'], ['alone', '−100 s', 'better']]);
    const [tuning, machine] = split.rows.map((item) => item.bars[0]);
    expect(tuning.left).toBe(0);
    expect(machine.left).toBeCloseTo(tuning.width, 6);
    expect(tuning.width + machine.width).toBeCloseTo(1, 6);
    expect(split.overlap).toMatch(/80\.0 s less/);
    expect(split.again).toMatch(/€400 more/);
    // On the units the overlap may be luck, so nothing is said of it.
    expect(splitOf(four, 'output', 'EUR').overlap).toBeNull();
  });

  it('says a gain is not clear, and leaves out a split from before it was worked out', () => {
    const unclear = { ...four, split: { ...four.split, tuning: paired(0, 0, 0) }, rows: four.rows.map((item) => ({ ...item, texts: [] })) };
    expect(splitOf(unclear, 'output', 'EUR')).toMatchObject({ words: 'Tuning gives no clear gain. The extra machine adds +99.0 units.', rows: [{ about: 'nothing was worth changing', cost: 'free' }, {}, {}, {}] });
    expect(splitOf({ ...four, split: undefined }, 'output', 'EUR')).toBeNull();
  });
});

describe('two goals', () => {
  const point = (id, output, lead, cost, more = {}) => ({ id, texts: [`change ${id}`], changes: [], cost, kpis: kpis(output, lead), suggested: false, verdict: { id: 'confirmed', ok: true, gain: stats(lead - 1200, 5), gain2: null }, ...more });
  const two = found('confirmed', { secondGoal: 'cost', winner: { ...found('confirmed').winner, id: 'c1' }, front: [point('c0', 1000, 600, 900), point('c1', 1000, 700, 100, { suggested: true }), point('c2', 1000, 650, 300, { verdict: { id: 'luck', ok: false, gain: stats(-3, 5), gain2: null } })] });

  it('offers the goals the line has numbers for, without the one chosen already', () => {
    const goals = [{ id: 'throughput', label: 'T', available: true }, { id: 'leadTime', label: 'L', available: true }, { id: 'energy', label: 'E', available: false }];
    expect(againstOf(goals, 'leadTime').map((item) => item.id)).toEqual([null, 'cost', 'throughput']);
  });

  it('puts the points in order beside today\'s line, each with what it gains', () => {
    const curve = curveOf(two, 'EUR');
    expect(curve.points.map((item) => [item.id, item.x, item.y, item.tone])).toEqual([['c1', 100, 700, 'ok'], ['c2', 300, 650, 'warn'], ['c0', 900, 600, 'ok']]);
    expect(curve.today).toMatchObject({ x: 0, y: 1200 });
    expect(curve.points[0]).toMatchObject({ suggested: true, chosen: true, gains: [{ text: '−500 s', tone: 'better' }, { text: '€100', range: null }] });
    expect(curveOf(found('confirmed'), 'EUR')).toBeNull();
    expect(pointGains({ goal: 'leadTime', secondGoal: 'throughput' }, { cost: 5, verdict: { gain: stats(-9), gain2: stats(4) } }, 'EUR').map((gain) => gain.text)).toEqual(['−9.0 s', '+4.0']);
  });

  it('says of every one checked whether it is on the curve, and which you chose', () => {
    const check = { today: row('today', 'curve', { texts: [], cost: 0 }), candidates: [row('c0', 'curve'), row('c1', 'winner'), row('c3', 'behind')] };
    expect(runnerRows({ ...two, check }, 'EUR').map((item) => item.why)).toEqual(['winner', 'curve', 'curve', 'behind']);
    const other = runnerRows({ ...two, check, winner: { ...two.winner, id: 'c0' } }, 'EUR');
    expect(other[0]).toMatchObject({ id: 'c0', reason: 'The point you chose' });
    expect(verdictOf(two, 'EUR').text).toMatch(/−500 s.*€100/);
  });
});

describe('the picture of a search', () => {
  const points = [[0, 1200, 0, 1], [0, 900, 100, 1], [1, 5000, 50, 0], [1, 950, 100, 1], [2, 700, 200, 1]];

  it('has every configuration as a dot, and the best so far', () => {
    const picture = searchPicture({ points, metric: 'leadTimeMean', of: 1000 }, 'EUR');
    expect(picture.best).toEqual([{ x: 1, y: 1200 }, { x: 2, y: 900 }, { x: 5, y: 700 }]);
    expect(picture.dots.map((dot) => dot.share)).toEqual([0, 0, 0.5, 0.5, 1]);
    // One far outside the limits stays at the edge, so the others can be told apart.
    expect(picture.dots[2]).toMatchObject({ ok: false, y: picture.y[1], said: expect.stringContaining('outside your limits') });
    expect(picture.x).toEqual([0, 1001]);
    const against = searchPicture({ points, metric: 'leadTimeMean', second: 'cost' }, 'EUR');
    expect(against).toMatchObject({ best: [], xName: 'One-off cost', today: { x: 0, y: 1200 } });
    expect(searchPicture({ points: [], metric: 'output' }, 'EUR')).toBeNull();
  });

  it('has round numbers on its axes, also when there is one value only', () => {
    expect(ticksOf(0, 1001, 5)).toEqual([0, 500, 1000]);
    expect(ticksOf(0.12, 0.31, 4)).toEqual([0.15, 0.2, 0.25, 0.3]);
    const [low, high] = spanOf([5, 5]);
    expect(low).toBeLessThan(5);
    expect(high).toBeGreaterThan(5);
  });

  it('tells how it was found, and nothing of a search from before that was kept', () => {
    const search = { algorithm: 'nsga2', stopped: 'converged', patience: 5, population: 40, limit: 1000, combinations: 1e9, tried: 480, withinLimits: 200, every: false, generations: [{ tried: 40, best: null, withinLimits: 0 }, { tried: 78, best: 700, withinLimits: 9 }] };
    const how = howFound({ ...found('confirmed'), search }, 'EUR');
    expect(how.text.join(' ')).toMatch(/genetic algorithm.*480 of.*5 generations in a row.*need not be the best/);
    expect(how.rows).toEqual([{ generation: 1, tried: '40', within: '0', best: 'none yet' }, { generation: 2, tried: '78', within: '9', best: '700 s' }]);
    expect(howFound(found('confirmed'), 'EUR')).toBeNull();
    expect(JSON.stringify(how)).not.toMatch(/optimal|guarantee/);
  });

  it('says how much longer the belts get', () => {
    expect(growthOf([{ length: { from: 5.65, to: 9 } }, {}])).toMatchObject({ metres: expect.closeTo(3.35, 2), text: expect.stringMatching(/^One belt gets longer, 3\.[34] m/) });
    expect(growthOf([{}])).toBeNull();
  });
});
