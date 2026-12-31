/** Builds saved when results came in two kinds still open, with their 30-run results. */
import { describe, expect, it } from 'vitest';
import { currentRecord, currentSimulation } from './old-records.mjs';

const runs = (name) => ({ overview: { status: 'done', name }, whatIfs: [{ id: name }], analyst: null });

describe('records from before every result was 30 runs', () => {
  it('keeps the 30-run results, wherever they were kept', () => {
    const inUse = { mode: 'seeds', ...runs('thirty'), parked: runs('one'), rev: 2, saved: [{ id: 's1' }] };
    const aside = { mode: 'other', ...runs('one'), parked: runs('thirty'), rev: 2, saved: [{ id: 's1' }] };
    const now = { ...runs('thirty'), rev: 2, saved: [{ id: 's1' }] };
    expect(currentSimulation(inUse)).toEqual(now);
    expect(currentSimulation(aside)).toEqual(now);
    expect(currentSimulation(now)).toBe(now);
  });

  it('drops results of the other kind, never the settings', () => {
    expect(currentSimulation({ mode: 'other', ...runs('one'), settings: { line: { a: 1 } } })).toEqual({ overview: null, whatIfs: [], analyst: null, settings: { line: { a: 1 } } });
    expect(currentSimulation({ mode: 'other', settings: null, saved: [], n: 3 })).toEqual({ settings: null, saved: [], n: 3 });
    expect(currentSimulation(null)).toBeNull();
  });

  it('keeps the comparison a version was tested with, and leaves other builds as they are', () => {
    const test = (compare) => ({ list: [{ n: 2, test: { compare } }, { n: 3, test: null }], draft: null });
    expect(currentRecord({ versions: test({ other: { rows: [1] }, seeds: { rows: [30] } }) }).versions).toEqual(test({ rows: [30] }));
    expect(currentRecord({ versions: test({ rows: [30] }) }).versions).toEqual(test({ rows: [30] }));
    expect(currentRecord({ id: 'a' })).toEqual({ id: 'a' });
  });
});
