import { describe, expect, it } from 'vitest';
import { compareRows, nameOf, nextOf, partOf, sceneOf, shown, splitChange, typed } from './versions-model.js';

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
  const at = (mean, half = 0) => ({ mean, low: mean - half, high: mean + half });
  const compare = { currency: 'EUR', bottleneck: ['a', 'b'], rows: [
    { key: 'output', name: 'Good units a shift', unit: 'units', before: at(1660, 8), after: at(1655, 8) }, { key: 'contribution', name: 'Contribution a shift', unit: 'money', before: at(8000, 10), after: at(8100, 10) },
    { key: 'wipMean', name: 'Units in the line', unit: 'units', before: at(20, 1), after: at(8, 1) }, { key: 'oee', name: 'OEE', unit: '%', before: at(0.9, 0.01), after: at(0.9, 0.01) },
  ] };

  it('calls it a difference only when the ranges are apart, and knows less can be better', () => {
    const { rows, bottleneck } = compareRows(compare);
    expect(bottleneck).toEqual(['a', 'b']);
    expect(rows.map((row) => [row.key, row.difference, row.tone])).toEqual([['output', '−5.0', 'same'], ['contribution', '+€100', 'better'], ['wipMean', '−12.0', 'better'], ['oee', 'the same', 'same']]);
    expect(rows[1]).toMatchObject({ before: '€8,000', after: '€8,100', range: ['€7,990 to €8,010', '€8,090 to €8,110'] });
    expect(compareRows(undefined)).toBeNull();
  });

  it('writes a long time in minutes and a short one in seconds', () => {
    const at = (mean) => ({ mean, low: mean - 1, high: mean + 1 });
    const { rows: [row] } = compareRows({ currency: 'EUR', bottleneck: ['a', 'a'], rows: [{ key: 'leadTimeMean', name: 'Time through the line', unit: 's', before: at(2850), after: at(2820) }] });
    expect(row).toMatchObject({ before: '47.5 min', after: '47.0 min', difference: '−30.0 s', tone: 'better' });
  });
});

describe('what a version changed', () => {
  it('knows what to show it on', () => {
    expect(sceneOf({ documents: ['ST1: Equipment › Cell: 1 → 2', 'ST1: Scrap: 2 % → 1 %'] })).toBe('st1');
    expect(sceneOf({ documents: ['ST1: Scrap: 2 % → 1 %', 'ST2: Scrap: 2 % → 1 %'] })).toBe('line');
    expect(sceneOf({ documents: ['Line: Product › Looks › #1: "a" → "b"', 'Products › Table › Looks: "a" → "b"'] })).toBe('product');
    expect(sceneOf({})).toBe('line');
  });

  it('parts a line of the documents into where, before and now', () => {
    expect(splitChange('ST1: Details › #8: "Rail: [2.0]" → "Door: glass"')).toEqual({ where: 'ST1: Details › #8', from: 'Rail: [2.0]', to: 'Door: glass' });
    expect(splitChange('Belt ST1 → ST2: 23 → 1 place')).toEqual({ where: 'Belt ST1 → ST2', from: '23', to: '1 place' });
    expect(splitChange('ST4 added')).toEqual({ where: null, from: null, to: 'ST4 added' });
  });
});
