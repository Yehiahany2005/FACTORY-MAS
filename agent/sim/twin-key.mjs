/**
 * Which code and numbers a line's 3D recording (sim/twin-nominal.log.json) was made from, as one
 * hash. A saved run uses the recording kept beside its line while the hash still matches, instead of
 * playing the whole run again (minutes on a long line); any change to the line, the kit, the recorder
 * or the numbers changes the hash, and the line is recorded again.
 *
 *   twinKey({ lineFolder, params })             → the hash now
 *   keptTwin({ lineFolder, params })            → the path of the kept recording, or null
 *   keepTwinKey({ lineFolder, params })         writes the hash beside the recording just made
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SHARED = ['src/station/kit', 'src/sim'];
const LOG = 'sim/twin-nominal.log.json';
const KEY = 'sim/twin-nominal.key';

/** The .js files of a folder that run, in a fixed order, without tests. */
function sources(folder) {
  return readdirSync(folder, { recursive: true }).map(String).filter((name) => name.endsWith('.js') && !name.endsWith('.test.js')).sort();
}

export function twinKey({ lineFolder, params }) {
  const hash = createHash('sha256').update(JSON.stringify(params));
  for (const folder of [lineFolder, ...SHARED.map((name) => path.join(REPO, name))]) {
    for (const name of sources(folder)) hash.update(`\n${name}\n`).update(readFileSync(path.join(folder, name)));
  }
  return hash.digest('hex');
}

export function keptTwin({ lineFolder, params }) {
  const [log, key] = [LOG, KEY].map((name) => path.join(lineFolder, name));
  if (!existsSync(log) || !existsSync(key)) return null;
  return readFileSync(key, 'utf8').trim() === twinKey({ lineFolder, params }) ? log : null;
}

export function keepTwinKey({ lineFolder, params }) {
  writeFileSync(path.join(lineFolder, KEY), `${twinKey({ lineFolder, params })}\n`);
}
