// The saved runs as they are on disk, without the recordings the other tests add.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { OFFERED, mockSets, mockSimCalls, offeredSets } from './mock.mjs';
import { reportShots } from './pipeline.mjs';
import { REPO } from './sandbox.mjs';

const at = (file) => path.join(REPO, file);
const json = (file) => JSON.parse(readFileSync(at(file), 'utf8'));

describe('the saved runs', () => {
  it('are the sports car, the dining table, the BMX bike and the car rim line, each whole, and nothing else', () => {
    const sets = mockSets();
    expect(OFFERED).toEqual(['miu-01-line', 'dining-table-line', 'bmx-bike-line', 'rim-line']);
    for (const role of ['clarifier', 'specWriter', 'builder', 'simModeller', 'simFixer']) expect(sets[role].map((set) => set.id)).toEqual(OFFERED);
    for (const role of ['reviewer', 'fixer', 'partEditor', 'analyst']) expect(sets[role]).toEqual([]);
    expect(offeredSets()).toEqual(sets);
    for (const folder of ['clarifier', 'spec-writer', 'builder', 'sim']) {
      expect(readdirSync(at(`agent/mock/${folder}`)).filter((name) => name.endsWith('.json') && name !== 'manifest.json').sort()).toEqual(['bmx-bike-line.json', 'dining-table-line.json', 'miu-01-line.json', 'rim-line.json']);
    }
  });

  it('have every file they name: the line, its model and the pictures', async () => {
    for (const set of mockSets().builder) {
      const { line, steps } = json(set.file);
      expect(existsSync(at(`src/station/generated/${line}/line/line.json`)), line).toBe(true);
      for (const { file } of steps.flatMap((step) => step.result?.shots ?? [])) expect(existsSync(at(file)), file).toBe(true);
      const { setId, write } = mockSimCalls({ setId: set.id, line, pace: 0 });
      expect(setId).toBe(set.id);
      expect((await write()).output).toMatch(/^```python/);
    }
  });
});

describe('the pictures of a build', () => {
  it('leave out a view that couldn\'t be taken', () => {
    const missing = { time: 11, cam: 'focus:BmxBike', missing: 'view "focus:BmxBike" doesn\'t exist (no such object?)' };
    expect(reportShots({ screenshots: [], review: [{ id: 'AC-no-clipping', screenshots: [missing] }] }, REPO, 'any')).toEqual([]);
  });
});
