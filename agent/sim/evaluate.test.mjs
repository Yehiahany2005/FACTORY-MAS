import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { comparable, compareResults, gainOf, resultsOf, scoreRows, splitGains, tPoint } from './evaluate.mjs';
import { REPO } from './params.mjs';

const toy = JSON.parse(readFileSync(path.join(REPO, 'results/baseline/toy-car-line-sonnet.json'), 'utf8'));
const copy = (change) => { const next = structuredClone(toy); change(next); return next; };
const range = (mean, half = 1) => ({ mean, low: mean - half, high: mean + half });

describe('comparing two results', () => {
  it('finds nothing between a result and itself, shift by shift', () => {
    const { sameSeeds, rows } = compareResults(toy, structuredClone(toy));
    expect(sameSeeds).toBe(true);
    expect(rows.length).toBeGreaterThan(5);
    expect(rows.every(({ difference, clear }) => difference === 0 && !clear)).toBe(true);
    expect(rows.find(({ key }) => key === 'output').paired).toBe(true);
  });

  it('sees a small gain that every shift has, which other seeds would hide', () => {
    const better = copy((next) => { const [base] = next.scenarios; base.perRun.forEach((run) => { run.output += 5; }); ['mean', 'low', 'high'].forEach((key) => { base.kpis.output[key] += 5; }); });
    const output = (b) => compareResults(toy, b).rows.find(({ key }) => key === 'output');
    expect(output(better)).toMatchObject({ difference: 5, low: 5, high: 5, clear: true });
    better.seeds = better.seeds.map((seed) => seed + 100);
    expect(output(better)).toMatchObject({ paired: false, clear: false });
  });

  it('never compares shifts of another length', () => {
    expect(comparable(toy, copy((next) => { next.shift.plannedSeconds = 3600; })).problems).toEqual([expect.stringContaining('450 and 60 working minutes')]);
    expect(comparable(toy, copy((next) => { next.paramsHash = 'x'; }))).toMatchObject({ problems: [], notes: [expect.stringContaining('numbers')] });
    expect(() => compareResults(toy, toy, { scenario: 'gone' })).toThrow('no scenario "gone"');
    expect(resultsOf({ results: toy })).toBe(toy);
  });

  it('knows Student\'s t well enough', () => {
    expect(tPoint(29)).toBeCloseTo(2.045, 2);
    expect(tPoint(9)).toBeCloseTo(2.262, 1);
  });
});

describe('what a change is worth', () => {
  it('takes the equipment\'s cost off, spread over the shifts it must pay back in', () => {
    const scenario = { vsBase: { output: range(10), contribution: range(50, 5), leadTimeMean: range(-3) } };
    expect(gainOf(scenario, { cost: 1000, price: 4000, spread: 500 })).toMatchObject({ equipment: 5000, net: { mean: 40, low: 35, high: 45 } });
    expect(gainOf(null, { cost: 0 })).toMatchObject({ equipment: 0, net: { mean: 0 } });
  });

  it('gives tuning its own gain and the machine only what it adds to it', () => {
    const line = (id, output, luck = 0) => ({ id, perRun: [0, 1, 2, 3, 4].map((seed) => ({ seed, output: output + seed * 7 + luck * (seed % 2), contribution: (output + seed * 7) * 5, leadTimeMean: 300, profit: 0, energyPerUnit: null })) });
    const rows = [{ id: 'optimized', cost: 500, price: null }, { id: 'upgraded', cost: 0, price: 20000 }, { id: 'both', cost: 700, price: 20000 }];
    const split = splitGains({ scenarios: [line('base', 100), line('optimized', 110), line('upgraded', 150), line('both', 155, 1)] }, rows, { spread: 500 });
    expect(split.tuning).toMatchObject({ output: { mean: 10, low: 10, high: 10 }, cost: 500, net: { mean: 49 } });
    expect(split.machine).toMatchObject({ output: { mean: 45.4 }, cost: 20200, net: { mean: 184.6 } });
    expect(split.machine.output.low).toBeLessThan(45.4);
    expect(split.tuning.output.mean + split.machine.output.mean).toBeCloseTo(split.whole.output.mean, 6);
    expect(split.tuning.cost + split.machine.cost).toBe(split.whole.cost);
    expect(split.alone.output.mean).toBe(50);
    expect(split.overlap.output.mean).toBeCloseTo(4.6, 6);
    expect(split.tuning).not.toHaveProperty('energyPerUnit');
    // Nothing worth tuning: that line is the base case, and the machine has the whole gain.
    const untuned = splitGains({ scenarios: [line('base', 100), line('upgraded', 150), line('both', 150)] }, [{ ...rows[0], cost: 0 }, rows[1], { ...rows[2], cost: 0 }]);
    expect([untuned.tuning.output.mean, untuned.machine.output.mean, untuned.overlap.output.mean]).toEqual([0, 50, 0]);
  });

  it('scores rows, and leaves out what has nothing to compare with', () => {
    expect(scoreRows([{ ok: true }, { ok: false, off: 0.2 }, { ok: null }])).toMatchObject({ fields: 2, right: 1, share: 0.5, worst: [{ off: 0.2 }] });
  });
});
