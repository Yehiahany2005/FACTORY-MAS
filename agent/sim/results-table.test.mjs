import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from './params.mjs';
import { sizeChart } from './size-chart.mjs';
import { tableRows, toCsv, toMarkdown } from './results-table.mjs';

const toy = JSON.parse(readFileSync(path.join(REPO, 'results/baseline/toy-car-line-sonnet.json'), 'utf8'));
const range = (mean, half) => ({ mean, low: mean - half, high: mean + half });
const row = (more) => ({ id: 'optimized', name: 'Current, optimized', equipment: 1300, spread: 500, output: range(3, 5), leadTime: range(-564, 3), net: range(12, 20), ...more });
const trial = { file: 'trials/a.json', data: { source: 'generated', line: { id: toy.line, name: 'Toy car, "wooden"' }, results: toy, study: { kind: 'improvement', goal: 'leadTime', rows: [row()] } } };
const plain = { file: 'trials/b.json', data: { ...trial.data, study: undefined, params: JSON.parse(readFileSync(path.join(REPO, 'sim/models/toy-car-line-sonnet/params.json'), 'utf8')) } };

describe('the results table', () => {
  it('gives each gain its range, equipment, seeds and run length, and says when it isn\'t clear', () => {
    const rows = tableRows({ trials: [trial] });
    expect(rows.map(({ measure, value, clear }) => [measure, value, clear])).toEqual([['Good units', '+3', false], ['Lead time', '-564', true], ['Money after the equipment', '+12', false], ['The same, equipment 50 % cheaper or dearer', '+13.3 or +10.7', false]]);
    expect(rows[0]).toMatchObject({ range: '-2 to +8', equipment: 1300, seeds: '1–30', shift: '30 × 450 min', source: 'generated', file: 'trials/a.json' });
    const text = toMarkdown(rows, { missing: ['accuracy'] });
    expect(text).toContain('+3 (not clear)');
    expect(text).toContain('## Core accuracy\n\nNot measured yet.');
  });

  it('gives what the machine adds to the tuned line a row of its own', () => {
    const split = { machine: { output: range(40, 2), leadTimeMean: range(-9, 1), net: range(150, 5), cost: 20000 } };
    const study = { ...trial.data.study, rows: [row(), row({ id: 'upgraded', name: 'Second ST3 machine' })], split };
    const added = tableRows({ trials: [{ ...trial, data: { ...trial.data, study } }] }).filter(({ what }) => /on top of the tuning/.test(what));
    expect(added.map(({ value }) => value)).toEqual(['+40', '-9', '+150', '+170 or +130']);
    expect(added[0]).toMatchObject({ what: 'Second ST3 machine, on top of the tuning (shortest lead time)', equipment: 20000, clear: true });
  });

  it('puts a plain run beside the earlier one of the same line and seeds', () => {
    const rows = tableRows({ trials: [plain], baseline: [{ file: 'baseline/x.json', data: toy }] }).filter(({ area }) => area !== 'theory');
    expect(rows.map(({ area, measure, clear }) => [area, measure, clear])).toEqual([['earlier', 'Good units a shift', false], ['earlier', 'Lead time', false]]);
    expect(tableRows({ trials: [plain] }).every(({ area }) => area === 'theory')).toBe(true);
  });

  it('holds a line as built against Little\'s law and its slowest station', () => {
    const [little, most] = tableRows({ trials: [plain] }).filter(({ area }) => area === 'theory');
    expect(little.value).toBe('45.2 → 45.8 (+1.31 %)');
    expect(most.value).toMatch(/^1710 → 1666 \(97\.4 %\)$/);
  });

  it('says what is left when the equipment costs half as much or half as much again', () => {
    const [prices] = tableRows({ trials: [{ ...trial, data: { ...trial.data, study: { ...trial.data.study, rows: [row({ net: range(12, 5) })] } } }] }).filter(({ measure }) => /cheaper or dearer/.test(measure));
    expect(prices).toMatchObject({ value: '+13.3 or +10.7', range: '+5.7 to +18.3', clear: true });
  });

  it('counts the mismatches of a traced change and keeps the failures measured earlier', () => {
    const data = { name: 'Toy car', changes: [{ text: 'Belt ST1 → ST2: 23 → 1 place' }], wrongLink: { refused: true }, matching: { mismatches: 0, checked: ['documents'], rows: Array(48) }, chain: { results: { seeds: [1, 30] } }, effect: { rows: [{ key: 'output', name: 'Good units a shift', a: 1666, b: 685, low: -989, high: -973, clear: true, unit: 'units' }] } };
    expect(tableRows({ trace: [{ file: 'trace/a.json', data }] }).map(({ value }) => value)).toEqual(['0 of 48', 'refused', '1666 → 685']);
    const agents = JSON.parse(readFileSync(path.join(REPO, 'results/earlier/agents.json'), 'utf8'));
    expect(tableRows({ agents: [{ file: 'earlier/agents.json', data: agents }] }).filter(({ value }) => /failed|missed/.test(value))).toHaveLength(4);
  });

  it('draws the run time of every size', () => {
    const svg = sizeChart([{ stations: 3, seedsSeconds: 2 }, { stations: 24, seedsSeconds: 22.4 }]);
    expect(svg.match(/<circle/g)).toHaveLength(2);
    expect(svg).toContain('30 runs, 22.4 s');
  });

  it('keeps every robustness run, the first ones too', () => {
    const run = (wrongAccepted) => ({ file: `robustness/${wrongAccepted}.json`, data: { summary: { wrong: 51, wrongAccepted, right: 23, rightRefused: 0, repairs: { perDocument: 1.08, repairs: 13, documents: 12 }, stuck: { repairs: 3 } } } });
    expect(tableRows({ robustness: [run(3), run(0)] }).filter(({ measure }) => measure === 'Wrong inputs accepted').map(({ value }) => value)).toEqual(['3 of 51', '0 of 51']);
  });

  it('writes a csv a spreadsheet can read', () => {
    const lines = toCsv(tableRows({ trials: [trial] })).trim().split('\n');
    expect(lines).toHaveLength(5);
    expect(lines[1]).toContain('"Toy car, ""wooden"""');
  });
});
