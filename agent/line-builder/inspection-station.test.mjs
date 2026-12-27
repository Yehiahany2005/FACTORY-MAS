// The team's inspection station (Mock's "add a station"): it fits every line there is, at any place.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { docProblems, joinDocs } from '../sim/changes.mjs';
import { GENERATED, REPO, buildParams, loadLine } from '../sim/params.mjs';
import { REQUIRED_CHECKS } from '../spec-writer/checks.mjs';
import { hasLocalPython, runPython } from '../sim/python.mjs';
import { validateModel } from '../sim/validator.mjs';
import { inspectionEntry, inspectionSpec, isInspection, writeInspection } from './inspection-station.mjs';
import { writeVersion } from './version-files.mjs';

const DRAFTS = path.join(REPO, 'src/station/drafts');
const made = [];
const work = mkdtempSync(path.join(tmpdir(), 'inspection-'));
afterAll(() => { [...made, work].forEach((folder) => rmSync(folder, { recursive: true, force: true })); });

function added(line, index) {
  const { lineSpec, stationSpecs } = loadLine(path.join(GENERATED, line));
  const docs = structuredClone({ lineSpec, stationSpecs });
  const entry = inspectionEntry({ line: docs.lineSpec, index, code: 'ST4' });
  docs.lineSpec.stations.splice(index, 0, entry);
  const like = docs.stationSpecs[docs.lineSpec.stations[index ? index - 1 : 1].id];
  docs.stationSpecs[entry.id] = inspectionSpec({ line: docs.lineSpec, index, like });
  return joinDocs(docs);
}

describe('the inspection station', () => {
  it('knows what it can stand for', () => {
    expect(isInspection('Add a camera that checks the axles')).toBe(true);
    expect(isInspection('Add a robot that packs the cars in boxes')).toBe(false);
  });

  const CASES = [['toy-car-line-sonnet', 2], ['toy-car-line-sonnet', 0], ['dining-table-line-sonnet', 3], ['car-paint-line-sonnet-3', 1]];

  it.skipIf(!hasLocalPython()).each(CASES)('stands in the %s at place %i, the same in the document, SimPy and 3D', async (line, index) => {
    const docs = added(line, index);
    const before = loadLine(path.join(GENERATED, line));
    const had = docProblems(before);
    expect(docProblems(docs).filter((problem) => !had.includes(problem))).toEqual([]);
    const kinds = docs.stationSpecs[docs.lineSpec.stations[index].id].acceptance.map((item) => item.check?.kind);
    expect(kinds).toEqual(expect.arrayContaining(REQUIRED_CHECKS));
    const to = path.join(DRAFTS, `test-${process.pid}-inspect-${line}-${index}`);
    made.push(to);
    const from = path.join(GENERATED, line);
    expect(writeVersion({ from, to, docs, n: 2 }).missing).toEqual(['ST4']);
    writeInspection(path.join(to, 'st4'), { slug: path.basename(to), spec: docs.stationSpecs[docs.lineSpec.stations[index].id] });
    expect(writeVersion({ from, to, docs, n: 2, keep: ['st4'] }).missing).toEqual([]);
    const [json, twin, model] = ['diff.json', 'twin.json', 'model.py'].map((name) => path.join(work, `${line}-${index}-${name}`));
    execFileSync('node', ['--no-warnings', '--import', './agent/spec-writer/register-json.mjs', 'scripts/layout-diff.mjs', to, '--json', json, '--twin-out', twin], { cwd: REPO, stdio: 'pipe' });
    expect(JSON.parse(readFileSync(json, 'utf8')).mismatches).toBe(0);
    expect((await runPython('summarize.py', [twin])).code).toBe(0);
    writeFileSync(model, readFileSync(path.join(REPO, 'agent/sim/chain-model.py')));
    const checked = await validateModel({ modelPath: model, params: buildParams(loadLine(to)), twinLog: JSON.parse(readFileSync(twin, 'utf8')) });
    expect(checked.problems).toEqual([]);
  }, 90_000);

  it('is refused where the floor has no room for it', () => {
    expect(docProblems(added('bluetooth-speaker-line-opus', 1)).join(' ')).toMatch(/needs 14 × 7.6 m of floor, more than the 10 × 8 m it has/);
  });
});
