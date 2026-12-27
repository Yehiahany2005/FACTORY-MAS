import { describe, expect, it } from 'vitest';
import { compareRows, nameOf, nextOf, partOf, shown, typed } from './versions-model.js';

const draft = (more = {}) => ({ status: 'editing', proposal: null, steps: [{}], problems: [], waiting: [], test: null, revision: 3, ...more });

describe('what a version being edited waits for', () => {
  it('goes from a change to a kept version, one thing at a time', () => {
    expect(nextOf(null)).toBeNull();
    expect(nextOf(draft({ steps: [] }))).toBe('change');
    expect(nextOf(draft({ status: 'testing' }))).toBe('busy');
    expect(nextOf(draft({ proposal: {}, waiting: ['x'] }))).toBe('decide');
    expect(nextOf(draft({ problems: ['a belt is too short'], waiting: ['x'] }))).toBe('fix');
    expect(nextOf(draft({ waiting: ['x'] }))).toBe('build');
    expect(nextOf(draft())).toBe('test');
    expect(nextOf(draft({ test: { status: 'failed', revision: 3 } }))).toBe('test');
    expect(nextOf(draft({ test: { status: 'passed', revision: 2 } }))).toBe('test'); // changed since
    expect(nextOf(draft({ test: { status: 'passed', revision: 3 } }))).toBe('keep');
  });
});

describe('the form', () => {
  it('shows a share as a percentage and reads it back', () => {
    const scrap = { value: 0.05, scale: 100 };
    expect(shown(scrap)).toBe(5);
    expect(typed(scrap, '2,5')).toEqual({ to: 0.025 });
    expect(typed(scrap, '')).toEqual({ problem: expect.stringContaining('number') });
    expect(shown({ value: null })).toBe('');
    expect(typed({ choices: [['due', 'when due']] }, 'due')).toEqual({ to: 'due' });
  });

  it('falls back to the first part when the one picked is gone', () => {
    const options = [{ target: 'a' }, { target: 'b' }];
    expect(partOf(options, 'b').target).toBe('b');
    expect(partOf(options, 'gone').target).toBe('a');
    expect(nameOf([{ n: 2, name: 'Version 2' }], 2)).toBe('version 2');
    expect(nameOf([], 1)).toBe('the original');
  });
});

describe('a version beside the one it came from', () => {
  const at = (mean, half = 0) => ({ mean, low: half ? mean - half : null, high: half ? mean + half : null });
  const compare = {
    deterministic: { currency: 'EUR', bottleneck: ['a', 'a'], rows: [{ key: 'output', name: 'Good units a shift', unit: 'units', before: at(1660), after: at(1655) }, { key: 'wipMean', name: 'Units in the line', unit: 'units', before: at(20), after: at(8) }, { key: 'oee', name: 'OEE', unit: '%', before: at(0.9), after: at(0.9) }] },
    seeds: { currency: 'EUR', bottleneck: ['a', 'b'], rows: [{ key: 'output', name: 'Good units a shift', unit: 'units', before: at(1660, 8), after: at(1655, 8) }, { key: 'contribution', name: 'Contribution a shift', unit: 'money', before: at(8000, 10), after: at(8100, 10) }] },
  };

  it('counts every difference of an exact shift, and knows less can be better', () => {
    const { rows, exact } = compareRows(compare, 'deterministic');
    expect(exact).toBe(true);
    expect(rows.map((row) => [row.key, row.difference, row.tone])).toEqual([['output', '−5.0', 'worse'], ['wipMean', '−12.0', 'better'], ['oee', 'the same', 'same']]);
    expect(rows[0].range).toBeNull();
  });

  it('calls it a difference on random shifts only when the ranges are apart', () => {
    const { rows } = compareRows(compare, 'seeds');
    expect(rows.map((row) => row.tone)).toEqual(['same', 'better']);
    expect(rows[1]).toMatchObject({ before: '€8,000', after: '€8,100', difference: '+€100', range: ['€7,990 to €8,010', '€8,090 to €8,110'] });
    expect(compareRows(compare, 'other')).toBeNull();
  });
});
