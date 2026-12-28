import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { keepTwinKey, keptTwin } from './twin-key.mjs';

describe('the 3D recording kept beside a line', () => {
  let lineFolder;
  const params = { runSize: 4 };
  beforeEach(() => {
    lineFolder = mkdtempSync(path.join(os.tmpdir(), 'twin-key-'));
    ['st1', 'sim'].forEach((name) => mkdirSync(path.join(lineFolder, name)));
    writeFileSync(path.join(lineFolder, 'st1/Cycle.js'), 'export const seconds = 3;');
    writeFileSync(path.join(lineFolder, 'sim/twin-nominal.log.json'), '{}');
  });
  afterEach(() => rmSync(lineFolder, { recursive: true }));

  it('is used while nothing it was made from has changed', () => {
    expect(keptTwin({ lineFolder, params })).toBeNull(); // no hash beside it: nobody knows what it was made from
    keepTwinKey({ lineFolder, params });
    expect(keptTwin({ lineFolder, params })).toBe(path.join(lineFolder, 'sim/twin-nominal.log.json'));
    writeFileSync(path.join(lineFolder, 'NOTES.md'), 'words change no run');
    expect(keptTwin({ lineFolder, params })).not.toBeNull();
  });

  it('is made again when a station or a number has changed', () => {
    keepTwinKey({ lineFolder, params });
    expect(keptTwin({ lineFolder, params: { runSize: 5 } })).toBeNull();
    writeFileSync(path.join(lineFolder, 'st1/Cycle.js'), 'export const seconds = 4;');
    expect(keptTwin({ lineFolder, params })).toBeNull();
  });
});
