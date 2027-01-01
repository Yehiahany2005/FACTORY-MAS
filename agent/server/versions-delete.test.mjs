// Deleting a version and bringing it back (versions.mjs, saved-edits.mjs): it leaves the page, never the disk.
import { describe, expect, it } from 'vitest';
import { merge, summaryOf } from './saved-edits.mjs';
import { versionOf } from './active-version.mjs';
import { Versions } from './versions.mjs';

const look = (n, parent, more = {}) => ({ n, name: `Version ${n}`, kind: 'looks', parent, line: `x-edited-${n}`, at: '2026-12-31T10:00:00.000Z', changes: ['Other colours'], documents: [], test: null, ...more });
const buildOf = (list, used = 1) => ({ id: 'b1', build: { kind: 'line', status: 'passed', line: 'x', sim: { folder: 'sim/models/x', finishedAt: 'then' } }, versions: { default: used, next: 9, list, history: [], draft: null } });
function setup(list, used) {
  const build = buildOf(list, used);
  const said = [];
  const versions = new Versions({ ledger: (_, entry) => said.push(entry.what), rememberEdits: () => {}, publish: () => {} }, build);
  return { build, versions, said };
}

describe('deleting a version', () => {
  it('marks it, keeps the versions made from it working, and brings it back', () => {
    const { build, versions, said } = setup([look(2, 1), look(3, 2)], 3);
    versions.remove({ n: 2 });
    expect(build.versions.list[0]).toMatchObject({ n: 2, removed: true, removedAt: expect.any(String) });
    expect(versionOf(build, 3)).toMatchObject({ line: 'x-edited-3', sim: 'sim/models/x' });
    expect(() => versions.makeDefault({ n: 2, reason: 'again' })).toThrow('no version 2');
    expect(() => versions.remove({ n: 2 })).toThrow('no version 2');
    versions.bringBack({ n: 2 });
    expect(build.versions.list[0].removed).toBe(false);
    expect(said).toEqual(['deleted version 2', 'brought back version 2']);
  });

  it('never the original, the one in use, or the one a new version is being made from', () => {
    const { build, versions } = setup([look(2, 1), look(3, 1)], 3);
    expect(() => versions.remove({ n: 1 })).toThrow('original');
    expect(() => versions.remove({ n: 3 })).toThrow('in use');
    build.versions.draft = { n: 4, parent: 2 };
    expect(() => versions.remove({ n: 2 })).toThrow('being made from');
    expect(() => versions.remove({ n: 7 })).toThrow('no version 7');
  });

  it('holds in a saved run too: the last word counts, whichever build said it', () => {
    const entry = (list) => ({ at: 'now', folder: 'f', line: 'x', versions: { default: 1, next: 9, list, history: [] } });
    const gone = { removed: true, removedAt: '2026-12-31T12:00:00.000Z' };
    expect(summaryOf(entry([look(2, 1, gone), look(3, 1)])).versions.map(({ n }) => n)).toEqual([1, 3]);
    const other = buildOf([look(2, 1), look(3, 1)]);
    merge(other, entry([look(2, 1, gone), look(3, 1)]), 'f');
    expect(other.versions.list[0].removed).toBe(true);
    // Deleted here after that: the older record doesn't undo it.
    const here = buildOf([look(2, 1, gone)]);
    merge(here, entry([look(2, 1)]), 'f');
    expect(here.versions.list[0].removed).toBe(true);
  });
});
