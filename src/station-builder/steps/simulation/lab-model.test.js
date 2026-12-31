// The Analyst tab's one results list, results side by side, and the catalogue's order.
import { describe, expect, it } from 'vitest';
import { againOf, catalogueGroups, resultRows, stepOf } from './lab-model.js';

const sure = (mean) => ({ n: 30, mean, low: mean, high: mean });
const base = { output: sure(1700), throughputPerHour: sure(226.7), contribution: sure(8300), leadTimeMean: sure(300), oee: sure(0.9), runningCost: sure(0), profit: sure(8300) };
const scenario = (id, output, more = {}) => ({
  id, name: id, kind: 'custom', kpis: { ...base, output: sure(1700 + output), contribution: sure(8300 + output * 5) },
  vsBase: { output: sure(output), contribution: sure(output * 5), throughputPerHour: sure(output / 7.5), leadTimeMean: sure(0), oee: sure(0) }, ...more,
});
const changes = [{ target: 'st3', field: 'step:camera-check', from: 3, base: undefined, to: 1.5, source: 'upgrade', was: 3, text: 'ST3 Camera: 3 s → 1.5 s', label: 'scene' }, { target: 'line', field: 'lengthHours', to: 10, source: 'whatif', text: 'Shift length 8 h → 10 h', label: 'ready' }];
const item = (n, more) => ({ id: `what-if-${n}`, n, by: 'you', name: `Try ${n}`, changes: [], upgrades: [], set: { [`/x/${n}`]: 1 }, label: 'ready', labelWhy: null, status: 'done', rev: 2, runs: 30, base: { kpis: base }, scenario: scenario(`s${n}`, n * 10), ...more });
const upgrade = (id, target, more = {}) => ({ id, target, code: target, label: 'ready', why: null, assumed: true, problem: null, ...more });
const sim = (whatIfs, more = {}) => ({
  rev: 2, paybackLimit: 500, whatIfs, effective: { economics: { currency: 'EUR' } }, overview: { rev: 2 },
  stations: [{ id: 'st1', code: 'ST1' }, { id: 'st3', code: 'ST3' }],
  scenarios: [{ id: 'second-st3', set: { '/machines': 2 } }],
  upgrades: [upgrade('robot-st1', 'st1'), upgrade('second-st3', 'st3', { label: 'sim', why: 'The 3D line can\'t have two.' }), upgrade('buffer', 'belt:st1')], ...more,
});
const results = { scenarios: [{ kind: 'base', kpis: base }, { ...scenario('second-st3', 400, { kind: 'investment', price: 20000, payback: { shifts: 10 } }) }] };

describe('the one results list', () => {
  it('holds your what-ifs, the Analyst\'s and the overview\'s, newest first, each with what it is worth', () => {
    const rows = resultRows(sim([
      item(1, { changes, upgrades: [{ id: 'camera-st3', assumed: true }], label: 'scene', scenario: scenario('s1', 100, { price: 5000, payback: { shifts: 510 } }) }),
      item(2, { by: 'analyst', why: 'ST3 limits the line.' }), item(3, { status: 'running', scenario: null, base: null }),
    ]), results);
    expect(rows.map((row) => [row.id, row.by, row.status])).toEqual([['what-if-3', 'you', 'running'], ['what-if-2', 'analyst', 'done'], ['what-if-1', 'you', 'done'], ['second-st3', 'overview', 'done']]);
    expect(rows[2]).toMatchObject({ price: 5000, assumed: true, worth: { id: 'late' }, notes: ['+13.3 units an hour', 'the other shift is part of this gain'] });
    expect(rows[3]).toMatchObject({ price: 20000, worth: { id: 'yes' }, label: 'sim' });
  });

  it('shows an investment once when you or the Analyst ran the same change on the same settings', () => {
    const same = item(1, { set: { '/machines': 2 } });
    expect(resultRows(sim([same]), results).map((row) => row.id)).toEqual(['what-if-1']);
    expect(resultRows(sim([{ ...same, rev: 1 }]), results).map((row) => row.id)).toEqual(['what-if-1', 'second-st3']);
  });

  it('sends a result to "Build this version" as its changes, or says why the line can\'t have it', () => {
    const rows = resultRows(sim([item(1, { changes }), item(2, { label: 'sim', labelWhy: 'Two machines.' }), item(3)]), results);
    expect(rows.find((row) => row.id === 'what-if-1').build.body.changes[0]).toEqual({ target: 'st3', field: 'step:camera-check', from: 3, to: 1.5, source: 'upgrade' });
    expect(rows.find((row) => row.id === 'what-if-2').build).toEqual({ refused: 'Two machines.' });
    // A result kept from before results had their changes in words.
    expect(rows.find((row) => row.id === 'what-if-3').build.body).toEqual({ set: { '/x/3': 1 } });
    expect(rows.at(-1).build.refused).toMatch(/can't have two/);
    expect(againOf({ changes, upgrades: [{ id: 'camera-st3' }] })).toEqual({ changes: [{ target: 'line', field: 'lengthHours', to: 10 }], upgrades: ['camera-st3'] });
  });
});

describe('the catalogue', () => {
  it('lists the station that limits the line first, and the belts last', () => {
    expect(catalogueGroups(sim([]), 'st3').map((group) => [group.code, group.limits])).toEqual([['ST3', true], ['ST1', false], ['Belts', false]]);
  });
});

describe('what an upgrade moves', () => {
  it('reads both values from its words, with their unit', () => {
    expect(stepOf('ST1 Six-axis loading arm: 1.25 times as fast (25.5 → 20.4 s a unit)')).toEqual({ before: '25.5 s a unit', after: '20.4 s a unit', share: 0.8 });
    expect(stepOf('ST1 machines 1 → 2')).toEqual({ before: '1', after: '2', share: 2 });
    expect(stepOf('Belt ST1 → ST2: 6 → 8 places').after).toBe('8 places');
    expect(stepOf('ST2 scrap rate 2 % → 1 %')).toEqual({ before: '2 %', after: '1 %', share: 0.5 });
    expect(stepOf('ST1 Machine stop: MTBF 14400 s → 28800 s').before).toBe('240 min');
    expect(stepOf('ST1 Machine stop: MTTR 120 s → 60 s').after).toBe('1 min');
    expect(stepOf('ST2 Camera checking paint: 2.8 s → 1.4 s').after).toBe('1.4 s');
    expect(stepOf('Nothing to read here')).toBeNull();
  });
});
