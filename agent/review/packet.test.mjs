// What the reviewer gets (make-packet.mjs), and one record of a review judged in parts (join-parts.mjs).
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { newList, writeList } from './problems.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const roots = [];
afterAll(() => roots.forEach((root) => rmSync(root, { recursive: true, force: true })));
const temp = () => { const root = mkdtempSync(path.join(os.tmpdir(), 'packet ')); roots.push(root); return root; };
const node = (...args) => { const run = spawnSync(process.execPath, args, { encoding: 'utf8' }); if (run.status) throw new Error(run.stderr); return run.stdout; };

/** A line of two stations, ST1 the slowest; `report` is ST2's. */
function made(report) {
  const root = temp();
  const spec = (code, seconds) => ({ meta: { id: `x-${code.toLowerCase()}`, code, name: code, revision: 1, summary: 'A test.', line: { id: 'x' } }, equipment: [{ id: 'Robot', name: 'Robot', details: 'orange' }], process: { steps: [{ id: 'in', name: 'Rim in', phase: 'a', duration: seconds }] }, acceptance: ['AC-a', 'AC-b'].map((id) => ({ id, text: `${id} is right`, checkedBy: 'reviewer' })) });
  const files = { 'st2/spec.json': spec('ST2', 20), 'line/stations/st1.json': spec('ST1', 70), 'line/stations/st2.json': spec('ST2', 20), 'line/line-spec.json': { meta: { name: 'Rims' }, stations: [{ code: 'ST1', name: 'Cut' }, { code: 'ST2', name: 'Paint' }] }, 'out/report.json': report };
  Object.entries(files).forEach(([file, data]) => { mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); writeFileSync(path.join(root, file), JSON.stringify(data)); });
  const shots = [...(report.review ?? []).flatMap((entry) => entry.screenshots), ...(report.movements ?? []), ...(report.shots ?? [])];
  shots.flatMap(({ file, xray }) => [file, xray]).filter(Boolean).forEach((file) => writeFileSync(path.join(root, 'out', file), 'png'));
  return { root, packet: path.join(root, 'packet'), args: [path.join(root, 'out'), path.join(root, 'st2/spec.json'), path.join(root, 'packet')] };
}
const shot = (file, more = {}) => ({ file, time: 5, cam: 'focus:Robot', from: 'the front', share: 0.9, hidden: [], ...more });
const text = (folder) => readFileSync(path.join(folder, 'REVIEW.md'), 'utf8');

describe('the reviewer\'s packet', () => {
  it('is one for few pictures, and names an X-ray for what it is', () => {
    const one = made({ review: [{ id: 'AC-a', panel: [], screenshots: [shot('a.png', { share: 0.1, hidden: ['Booth › Wall'], xray: 'a-xray.png' })] }, { id: 'AC-b', panel: [], screenshots: [] }], contact: { findings: [{ what: 'Rim passes 30 mm into Hub', time: 4, confirmed: true }] } });
    node(path.join(HERE, 'make-packet.mjs'), ...one.args);
    expect(existsSync(path.join(one.packet, 'parts'))).toBe(false);
    expect(readdirSync(path.join(one.packet, 'shots'))).toEqual(['a-xray.png', 'a.png']);
    expect(text(one.packet)).toMatch(/\*\*X-ray\*\*: faint on purpose, and really there: Booth › Wall/);
    expect(text(one.packet)).toMatch(/On the list already, so not yours:\n\n- Rim passes 30 mm/);
    expect(text(one.packet)).toMatch(/The slowest is ST1\. This station comes after it, so it often waits/);
  });

  it('says so when nothing was measured', () => {
    const one = made({ review: [] });
    node(path.join(HERE, 'make-packet.mjs'), ...one.args);
    expect(text(one.packet)).toMatch(/Nothing was measured here:\*\* judge contact too/);
  });

  it('is cut into parts for many pictures, each with its own pictures and its part of the document', () => {
    const many = (id) => ({ id, panel: [], screenshots: Array.from({ length: 8 }, (_, n) => shot(`${id}-${n}.png`)) });
    const movements = ['before', 'during', 'after'].map((part) => ({ step: 'in', name: 'Rim in', says: 'The rim goes in.', part, time: 1, ...shot(`move-in-${part}.png`) }));
    const one = made({ review: [many('AC-a'), many('AC-b')], movements, contact: { findings: [] } });
    node(path.join(HERE, 'make-packet.mjs'), ...one.args);
    const part = (n) => path.join(one.packet, 'parts', n);
    expect(readdirSync(path.join(one.packet, 'parts'))).toEqual(['1', '2', '3']);
    expect(['1', '2', '3'].map((n) => [...text(part(n)).matchAll(/^## ((?:AC|STEP)-\S+)/gm)].map((match) => match[1]))).toEqual([['AC-a'], ['AC-b'], ['STEP-in']]);
    expect(readdirSync(path.join(part('3'), 'shots'))).toHaveLength(3);
    expect(JSON.parse(readFileSync(path.join(part('1'), 'spec.json'), 'utf8')).process).toBeUndefined();
    expect(JSON.parse(readFileSync(path.join(part('3'), 'spec.json'), 'utf8')).process.steps).toHaveLength(1);
  });

  it('tells the second look the line it stands in and the line of the document', () => {
    const one = made({ shots: [shot('look-P1-1.png', { id: 'P1' })] });
    const list = newList('x-st2');
    list.problems.push({ id: 'P1', state: 'found', source: 'reviewer', kind: 'look', what: 'The belt is empty', claim: 'The belt is empty', rule: null, names: ['Belt'], tries: [], seenFrom: [], ask: null });
    writeList(path.join(one.root, 'problems.json'), list);
    node(path.join(HERE, 'make-packet.mjs'), '--look', ...one.args, path.join(one.root, 'problems.json'));
    expect(text(one.packet)).toMatch(/empty belts and a robot or machine that stands still are normal here/);
    expect(text(one.packet)).toMatch(/Nobody has named a line of the document/);
  });
});

describe('a review judged in parts', () => {
  const answer = (id, more = {}) => ({ type: 'result', subtype: 'success', is_error: false, total_cost_usd: 0.25, structured_output: { criteria: [{ id, verdict: 'pass', seen: '', problems: [] }], otherProblems: [], summary: id }, ...more });
  const joined = (...parts) => {
    const out = temp();
    parts.forEach(([events, status], i) => {
      mkdirSync(path.join(out, 'parts', String(i + 1)), { recursive: true });
      writeFileSync(path.join(out, 'parts', String(i + 1), 'transcript.jsonl'), events.map((event) => JSON.stringify(event)).join('\n'));
      writeFileSync(path.join(out, 'parts', String(i + 1), 'status'), `${status}\n`);
    });
    node(path.join(HERE, 'join-parts.mjs'), out);
    return readFileSync(path.join(out, 'transcript.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line)).at(-1);
  };

  it('is one answer, and costs what all parts cost', () => {
    const result = joined([[answer('AC-a')], 0], [[answer('AC-b')], 0]);
    expect(result.structured_output.criteria.map(({ id }) => id)).toEqual(['AC-a', 'AC-b']);
    expect(result.total_cost_usd).toBe(0.5);
  });

  it('is the limit when one part met it, never half a review', () => {
    const limit = { type: 'assistant', message: { content: [{ type: 'text', text: 'You\'ve hit your 5-hour limit' }] }, is_api_error_message: true, api_error: 'usage_limit_reached' };
    const result = joined([[answer('AC-a')], 0], [[limit, { type: 'result', is_error: true, total_cost_usd: 0.1 }], 1]);
    expect(result).toMatchObject({ is_error: true, total_cost_usd: 0.35 });
    expect(result.structured_output).toBeUndefined();
  });
});
