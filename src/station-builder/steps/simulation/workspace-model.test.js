import { describe, expect, it } from 'vitest';
import { answerOf, comparedIds, configOf, figureRows, filledTicks, mapRows, neckMove, neckOf, priceOf, roleOf, shelfCards, stationRowsOf, draftAnswer } from './workspace-model.js';

const one = (mean, low = mean, high = mean) => ({ mean, low, high });
const station = (u, starved, blocked, neck, down = 10) => ({ units: one(100), oee: one(u), utilisation: one(u), starvedShare: one(starved), blockedShare: one(blocked), downMinutes: one(down), stops: one(2), bottleneckShare: one(neck) });
const kpis = (output, contribution = output * 5) => ({ output: one(output), contribution: one(contribution), oee: one(0.9), scrap: one(2), runningCost: one(0), profit: one(1), leadTimeMean: one(600) });
const stations = [{ id: 'cut', code: 'ST1', name: 'Cutting' }, { id: 'paint', code: 'ST2', name: 'Painting' }];
const base = { id: 'base', kind: 'base', kpis: kpis(138), perRun: [120, 130, 146, 156].map((output, i) => ({ seed: i + 1, output })), stations: { cut: station(0.5, 0, 0.45, 0.1), paint: station(0.95, 0.02, 0, 0.9, 13.5) } };
const more = { id: 'w1', kpis: kpis(158), stations: { cut: station(0.9, 0, 0.02, 0.8), paint: station(0.6, 0.3, 0, 0.2) }, vsBase: { output: one(20), contribution: one(100) }, payback: { shifts: 200 }, price: 20000 };
const results = { bottleneck: 'paint', target: { perShift: 127 }, economics: { currency: 'EUR' }, scenarios: [base] };
const what = (id, extra = {}) => ({ id, name: 'ST2 machines 1 → 2', status: 'done', rev: 0, changes: [{ target: 'paint', field: 'machines', to: 2, text: 'ST2 machines 1 → 2' }], base: { kpis: base.kpis }, scenario: more, ...extra });
const sim = { rev: 0, stations, effective: { economics: { currency: 'EUR' } }, whatIfs: [what('w1')], saved: [{ id: 's1', name: 'Later', set: {} }], overview: { rev: 0 } };
const options = { currency: 'EUR' };
const rowsOf = (s = sim) => shelfCards(s, results).map((card) => card.entry).filter(Boolean);

describe('the line now', () => {
  it('splits each station\'s shift so that it adds up to one', () => {
    const rows = mapRows(base, stations, { plannedSeconds: 27000 });
    rows.forEach((row) => expect(row.working + row.waiting + row.blocked + row.down + row.idle).toBeCloseTo(1));
    expect(rows[1]).toMatchObject({ bottleneck: true, code: 'ST2' });
    expect(rows[1].down).toBeCloseTo(0.03);
    expect(rows.map((row) => roleOf(row).id)).toEqual(['blocked', 'neck']);
  });
  it('fills a dial as far as its percentage, never full or empty by rounding alone', () => {
    expect([0, 0.004, 0.006, 0.5, 0.64, 0.994, 0.996, 1].map((share) => filledTicks(share, 72))).toEqual([0, 0, 1, 36, 46, 71, 72, 72]);
  });
});

describe('my configurations', () => {
  it('lists the line now, the results and what is saved but not run', () => {
    expect(shelfCards(sim, results).map((card) => [card.id, card.state])).toEqual([['base', 'now'], ['w1', 'done'], ['s1', 'saved']]);
    expect(shelfCards({ ...sim, whatIfs: [what('w1', { rev: -1, saved: 's1' })] }, results).map((card) => card.state)).toEqual(['now', 'old']);
  });
  it('compares what is ticked, else the line now with the newest', () => {
    const rows = rowsOf();
    expect(comparedIds([], rows)).toEqual(['base', 'w1']);
    expect(comparedIds(['w1'], rows)).toEqual(['base', 'w1']);
    expect(comparedIds(['w1', 'base'], rows)).toEqual(['w1', 'base']);
    expect(comparedIds(['gone', 'base'], [])).toEqual(['base']);
  });
});

describe('two side by side', () => {
  const [a, b] = ['base', 'w1'].map((id) => configOf(id, rowsOf(), results));
  it('answers first, both ways round', () => {
    expect(answerOf(a, b, options)).toEqual({ tone: 'better', text: 'ST2 machines 1 → 2 makes 20.0 more good units a shift than the line now.' });
    expect(answerOf(b, a, options)).toEqual({ tone: 'worse', text: 'The line now makes 20.0 fewer good units a shift than ST2 machines 1 → 2.' });
  });
  it('gives both values and the difference of every known figure', () => {
    const rows = figureRows(a, b, options);
    expect(rows.find((row) => row.key === 'output')).toMatchObject({ a: '138.0', b: '158.0', difference: { text: '+20.0', tone: 'better' } });
    expect(rows.find((row) => row.key === 'scrap').difference.tone).toBe('same');
    expect(rows.some((row) => row.key === 'profit')).toBe(false); // no running cost is set
    expect(rows.some((row) => row.key === 'energyKwh')).toBe(false);
  });
  it('calls a difference that may be luck unclear, never better', () => {
    const lucky = { ...b, kpis: kpis(150), scenario: { ...more, vsBase: { output: one(12, -3, 27) } } };
    const sure = { ...b, scenario: { ...more, vsBase: { output: one(20, 12, 28) } } };
    const output = (from, to) => figureRows(from, to, options).find((row) => row.key === 'output').difference;
    expect(output(a, lucky).tone).toBe('unclear');
    expect(output(a, sure)).toMatchObject({ tone: 'better', range: '+12.0 to +28.0' });
    expect(output(sure, a)).toMatchObject({ tone: 'worse', range: '−28.0 to −12.0' });
    expect(output(sure, lucky).tone).toBe('unclear'); // two results: no range between them is known
  });
  it('shows each station in both and where the bottleneck went', () => {
    expect(neckOf(more)).toBe('cut');
    expect(neckMove(a, b, stations)).toBe('The bottleneck moves from ST2 Painting to ST1 Cutting.');
    const rows = stationRowsOf(a, b, stations);
    expect(rows[0]).toMatchObject({ neckA: false, neckB: true });
    expect(rows[0].cells.find((cell) => cell.key === 'blocked')).toMatchObject({ a: '45 %', b: '2 %', text: '−43', tone: 'unclear', most: true });
  });
  it('says what it costs', () => {
    expect(priceOf(a, 'EUR')).toBeNull();
    expect(priceOf(b, 'EUR').payback).toBe('Pays back in 200 shifts');
  });

  it('says what a finished version gives over the one it was made from', () => {
    const say = (text, tone) => draftAnswer('Version 4', 'the original', { difference: { text, tone } }).text;
    expect(say('+3.2', 'better')).toBe('Version 4 makes 3.2 more good units a shift than the original.');
    expect(say('−1.0', 'unclear')).toBe('No clear winner: Version 4 averages 1.0 fewer units a shift than the original, which may be luck.');
    expect(say('the same', 'same')).toBe('Version 4 makes as many units a shift as the original.');
  });
});
