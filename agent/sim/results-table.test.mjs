import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './params.mjs';
import { tableRows, toCsv, toMarkdown } from './results-table.mjs';

const toy = JSON.parse(readFileSync(path.join(REPO, 'results/baseline/toy-car-line-sonnet.json'), 'utf8'));
const range = (mean, half) => ({ mean, low: mean - half, high: mean + half });
const row = (more) => ({ id: 'optimized', name: 'Current, optimized', equipment: 1300, output: range(3, 5), leadTime: range(-564, 3), net: range(12, 20), ...more });
const trial = { file: 'trials/a.json', data: { source: 'generated', line: { id: toy.line, name: 'Toy car, "wooden"' }, results: toy, study: { kind: 'improvement', goal: 'leadTime', rows: [row()] } } };

describe('the results table', () => {
  it('gives each gain its range, equipment, seeds and run length, and says when it isn\'t clear', () => {
    const rows = tableRows({ trials: [trial] });
    expect(rows.map(({ measure, value, clear }) => [measure, value, clear])).toEqual([['Good units', '+3', false], ['Lead time', '-564', true], ['Money after the equipment', '+12', false]]);
    expect(rows[0]).toMatchObject({ range: '-2 to +8', equipment: 1300, seeds: '1–30', shift: '30 × 450 min', source: 'generated', file: 'trials/a.json' });
    const text = toMarkdown(rows, { missing: ['accuracy'] });
    expect(text).toContain('+3 (not clear)');
    expect(text).toContain('## Core accuracy\n\nNot measured yet.');
  });

  it('puts a plain run beside the earlier one of the same line and seeds', () => {
    const plain = { file: 'trials/b.json', data: { ...trial.data, study: undefined } };
    const rows = tableRows({ trials: [plain], baseline: [{ file: 'baseline/x.json', data: toy }] });
    expect(rows.map(({ area, measure, clear }) => [area, measure, clear])).toEqual([['earlier', 'Good units a shift', false], ['earlier', 'Lead time', false]]);
    expect(tableRows({ trials: [plain] })).toEqual([]);
  });

  it('keeps every robustness run, the first ones too', () => {
    const run = (wrongAccepted) => ({ file: `robustness/${wrongAccepted}.json`, data: { summary: { wrong: 51, wrongAccepted, right: 23, rightRefused: 0, repairs: { perDocument: 1.08, repairs: 13, documents: 12 }, stuck: { repairs: 3 } } } });
    expect(tableRows({ robustness: [run(3), run(0)] }).filter(({ measure }) => measure === 'Wrong inputs accepted').map(({ value }) => value)).toEqual(['3 of 51', '0 of 51']);
  });

  it('writes a csv a spreadsheet can read', () => {
    const lines = toCsv(tableRows({ trials: [trial] })).trim().split('\n');
    expect(lines).toHaveLength(4);
    expect(lines[1]).toContain('"Toy car, ""wooden"""');
  });
});
