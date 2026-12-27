// The Analyst tab's one results list, results side by side, and the catalogue's order.
import { describe, expect, it } from 'vitest';
import { addChange, againOf, catalogueGroups, pickedOf, resultRows, sideBySide } from './lab-model.js';

const exact = (mean) => ({ n: 1, mean, low: null, high: null });
const base = { output: exact(1700), throughputPerHour: exact(226.7), contribution: exact(8300), leadTimeMean: exact(300), oee: exact(0.9), runningCost: exact(0), profit: exact(8300) };
const scenario = (id, output, more = {}) => ({
  id, name: id, kind: 'custom', kpis: { ...base, output: exact(1700 + output), contribution: exact(8300 + output * 5) },
  vsBase: { output: exact(output), contribution: exact(output * 5), throughputPerHour: exact(output / 7.5), leadTimeMean: exact(0), oee: exact(0) }, ...more,
});
const changes = [{ target: 'st3', field: 'step:camera-check', from: 3, base: undefined, to: 1.5, source: 'upgrade', was: 3, text: 'ST3 Camera: 3 s → 1.5 s', label: 'scene' }, { target: 'line', field: 'lengthHours', to: 10, source: 'whatif', text: 'Shift length 8 h → 10 h', label: 'ready' }];
const item = (n, more) => ({ id: `what-if-${n}`, n, by: 'you', name: `Try ${n}`, changes: [], upgrades: [], set: { [`/x/${n}`]: 1 }, label: 'ready', labelWhy: null, status: 'done', rev: 2, runs: 1, base: { kpis: base }, scenario: scenario(`s${n}`, n * 10), ...more });
const upgrade = (id, target, more = {}) => ({ id, target, code: target, label: 'ready', why: null, assumed: true, problem: null, ...more });
const sim = (whatIfs, more = {}) => ({
  runMode: 'deterministic', rev: 2, paybackLimit: 500, whatIfs, effective: { economics: { currency: 'EUR' } }, overview: { rev: 2 },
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

describe('results side by side', () => {
  it('compares only results of the same settings and mode', () => {
    const random = { n: 30, mean: 20, low: 10, high: 30 };
    const other = item(3, { scenario: { ...scenario('s3', 20), vsBase: { output: random } } });
    const rows = resultRows(sim([item(1), item(2, { rev: 1 }), other]), results);
    expect(pickedOf(rows, ['what-if-1', 'what-if-2', 'what-if-3', 'gone']).map((row) => row.id)).toEqual(['what-if-1']);
  });

  it('puts each beside the base case, with the money when one of them has a price', () => {
    const rows = resultRows(sim([item(1)]), results);
    const side = sideBySide(rows, 'EUR');
    expect(side.columns).toEqual(['Try 1', 'second-st3']);
    expect(side.rows[0]).toEqual({ name: 'Good output a shift', base: '1,700.0', cells: [{ text: '1,710.0', difference: '+10.0', tone: 'better' }, { text: '2,100.0', difference: '+400.0', tone: 'better' }] });
    expect(side.rows.map((row) => row.name)).not.toContain('Profit after running cost');
    expect(side.rows.at(-1).cells.map((cell) => cell.text)).toEqual(['–', 'Worth it']);
    expect(sideBySide([], 'EUR')).toBeNull();
  });

  it('colours a difference on random shifts only when its range leaves zero out', () => {
    const luck = { n: 30, mean: 5, low: -4, high: 14 };
    const real = { n: 30, mean: -20, low: -25, high: -15 };
    const row = { ...scenario('s', 5), vsBase: { output: luck, leadTimeMean: real, contribution: luck }, kpis: { ...base, output: { n: 30, mean: 1705, low: 1, high: 2 }, leadTimeMean: { n: 30, mean: 280, low: 1, high: 2 } } };
    const rows = resultRows(sim([item(1, { scenario: row })], { runMode: 'seeds' }), null);
    const tone = Object.fromEntries(sideBySide(rows, 'EUR').rows.map((x) => [x.name, x.cells[0].tone]));
    expect(tone).toMatchObject({ 'Good output a shift': 'same', 'Time through the line': 'better' });
  });
});

describe('the catalogue and the form', () => {
  it('lists the station that limits the line first, and the belts last', () => {
    expect(catalogueGroups(sim([]), 'st3').map((group) => [group.code, group.limits])).toEqual([['ST3', true], ['ST1', false], ['Belts', false]]);
  });

  it('keeps one value for each number of a what-if', () => {
    const one = { target: 'st1', field: 'machines', to: 2 };
    expect(addChange([one], { ...one, to: 3 })).toEqual([{ ...one, to: 3 }]);
    expect(addChange([one], { ...one, field: 'scrapRate', to: 0 })).toHaveLength(2);
  });
});
