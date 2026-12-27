import { describe, expect, it } from 'vitest';
import { balanceText, matchGroups, matchVerdict, recheckText, sourceRows } from './source-model.js';

const source = {
  run: 'a1b2c3d4e5', line: 'toy-car', version: { n: 2, name: 'Version 2' }, documentRevision: 3, configuration: { name: 'Belt of 5', set: { '/belts/0/capacity': 5 } },
  mode: 'seeds', seeds: { first: 1, last: 30, count: 30 }, shift: { lengthHours: 8, plannedMinutes: 450, breaks: 1, start: 'empty' },
  units: { before: 0, started: 100, good: 90, scrapped: 6, inLine: 4 }, model: 'm1', params: 'p1', commit: 'c1', changed: true, runsIn: 'sandbox', file: 'sim/x.json',
};

describe('where a number comes from', () => {
  it('names the version, configuration, mode, seeds, shift, run, model and commit', () => {
    const rows = Object.fromEntries(sourceRows(source));
    expect(Object.keys(rows)).toEqual(['Line version', 'Configuration', 'Mode', 'Seeds', 'Shift', 'Units', 'Run', 'Model', 'Code', 'Kept in']);
    expect(rows).toMatchObject({
      'Line version': 'Version 2, documents at revision 3 (toy-car)', Configuration: 'Belt of 5: 1 number changed', Seeds: '1 to 30 (30 shifts)',
      Shift: '8 h, 450 working minutes, 1 break, starts empty', Run: 'a1b2c3d4e5', Code: 'commit c1, with changes not committed yet',
    });
  });

  it('says an exact shift has no seeds, and leaves out what is not known', () => {
    const rows = Object.fromEntries(sourceRows({ ...source, mode: 'deterministic', seeds: null, units: null, file: null, commit: null }));
    expect(rows.Seeds).toMatch(/^None/);
    expect(rows).not.toHaveProperty('Units');
    expect(rows).not.toHaveProperty('Kept in');
    expect(rows.Code).toBe('no git here');
  });

  it('writes the unit balance', () => {
    expect(balanceText(source.units, 30)).toBe('100 started = 90 finished good + 6 scrapped + 4 still in the line, over the 30 shifts');
    expect(balanceText({ ...source.units, before: 7 })).toMatch(/^7 in the line at the start \+ 100 started/);
    expect(balanceText(null)).toBeNull();
  });

  it('says what running it again showed', () => {
    expect(recheckText(undefined)).toBeNull();
    expect(recheckText({ same: true, differences: [] }).ok).toBe(true);
    expect(recheckText({ same: false, differences: ['/x: 1 → 2'] })).toMatchObject({ ok: false, text: expect.stringContaining('/x: 1 → 2') });
  });
});

describe('the matching report', () => {
  const rows = [
    { group: 'IDs', what: 'Station ids', document: ['a', 'b'], params: ['a', 'b'], ok: true },
    { group: 'Capacities', what: 'A', document: 3, params: 3, scene: 3, ok: true },
    { group: 'Capacities', what: 'B', document: 3, params: 3, scene: null, ok: false },
  ];
  it('puts what differs first in its group, and says what a picture does not', () => {
    const [ids, capacities] = matchGroups({ rows });
    expect(ids).toMatchObject({ name: 'IDs', bad: 0, rows: [{ cells: ['a, b', 'a, b', '', ''] }] });
    expect(capacities).toMatchObject({ bad: 1, rows: [{ what: 'B', cells: ['3', '3', '', 'missing'] }, { what: 'A' }] });
    expect(matchGroups(null)).toEqual([]);
  });
  it('sums it up in one sentence', () => {
    expect(matchVerdict({ rows, mismatches: 1, checked: 'documents and params' })).toEqual({ ok: false, text: '1 of 3 comparisons don\'t match, across documents and params.' });
    expect(matchVerdict({ rows, mismatches: 0, checked: 'documents and params' }).ok).toBe(true);
    expect(matchVerdict({ error: 'no answer', rows: [] })).toMatchObject({ ok: false, text: expect.stringContaining('no answer') });
  });
});
