// What a line's documents say about its shift and its money (agent/sim/documents.mjs).
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { documentInputs, readText } from './documents.mjs';
import { GENERATED, applyOverrides, lineParams, loadLine, withDocuments } from './params.mjs';

const values = (said) => Object.fromEntries(Object.entries(said).map(([key, { value }]) => [key, value]));

describe('the shift and the money in the documents', () => {
  it('reads the speaker line\'s own target, margin, scrap cost and running cost', () => {
    const said = documentInputs(loadLine(path.join(GENERATED, 'bluetooth-speaker-line-opus')));
    expect(values(said)).toEqual({ targetPerShift: 800, currency: 'EUR', marginPerUnit: 12, scrapCostPerUnit: 9, runningCostPerHour: 150, lengthHours: 8, breakMinutes: 30 });
    expect(said.runningCostPerHour.source).toMatch(/^ST3's document: ".*150 EUR an hour/);
  });

  it('puts them in params.json, marked with where they came from; the rest stays assumed', () => {
    const { operations, economics } = lineParams('bluetooth-speaker-line-opus');
    expect(operations.target).toEqual({ perShift: 800, assumed: false });
    // The downtime cost starts at 0: the running cost already pays for the hours the line stands.
    expect(economics).toMatchObject({ marginPerUnit: 12, scrapCostPerUnit: 9, runningCostPerHour: 150, downtimeCostPerHour: 0, assumed: true });
    expect(Object.keys(economics.sources)).toEqual(['marginPerUnit', 'scrapCostPerUnit', 'runningCostPerHour']);
  });

  it('leaves a line whose documents say nothing on the defaults', () => {
    ['toy-car-line-sonnet', 'dining-table-line-sonnet'].forEach((line) => {
      expect(documentInputs(loadLine(path.join(GENERATED, line)))).toEqual({});
      const params = lineParams(line);
      expect(params.economics).toMatchObject({ marginPerUnit: 5, scrapCostPerUnit: 2, downtimeCostPerHour: 200 });
      expect(withDocuments(params, {})).toBe(params);
    });
  });

  it('takes the line document\'s production section first', () => {
    const documents = loadLine(path.join(GENERATED, 'bluetooth-speaker-line-opus'));
    const lineSpec = { ...documents.lineSpec, production: { targetPerShift: 750, currency: 'EUR', marginPerUnit: 14, downtimeCostPerHour: null } };
    const said = documentInputs({ ...documents, lineSpec });
    expect(said.targetPerShift).toEqual({ value: 750, source: 'the line document' });
    expect(values(said)).toMatchObject({ marginPerUnit: 14, scrapCostPerUnit: 9 });
    expect(said).not.toHaveProperty('downtimeCostPerHour');
  });

  it('only takes an amount from a clause that says what it is', () => {
    const read = (text) => readText(text).filter((item) => item.key !== 'currency').map(({ key, value }) => [key, value]);
    expect(read('An hour down costs €1,200.')).toEqual([['downtimeCostPerHour', 1200]]);
    expect(read('A good unit earns $3.50.')).toEqual([['marginPerUnit', 3.5]]);
    expect(read('The robot costs 25000 EUR and a pack of screws 4 EUR.')).toEqual([]);
    expect(read('Scrapped units cost between 4 EUR or 6 EUR.')).toEqual([]);
    expect(read('It runs 8 hours.')).toEqual([]);
  });

  it('never picks between two values, nor takes money without one currency', () => {
    const spec = (code, details, kpis = []) => ({ meta: { code }, kpis, simulation: { details } });
    const target = (n) => [{ id: 'good-per-shift', name: 'Good units per shift', unit: 'count', target: n }];
    expect(documentInputs({ stationSpecs: { a: spec('ST1', ['A good unit earns 5 EUR.'], target(800)), b: spec('ST2', ['A good unit earns 6 EUR.'], target(900)) } })).toEqual({ currency: { value: 'EUR', source: expect.any(String) } });
    expect(documentInputs({ stationSpecs: { a: spec('ST1', ['A good unit earns 5 EUR.']), b: spec('ST2', ['A scrapped unit costs 2 USD.']) } })).toEqual({});
  });

  it('leaves params it is given alone', () => {
    const params = lineParams('toy-car-line-sonnet');
    const before = structuredClone(params);
    withDocuments(params, { marginPerUnit: { value: 9, source: 'x' }, currency: { value: 'USD', source: 'x' } });
    applyOverrides(params, { '/belts/0/capacity': 2 });
    expect(params).toEqual(before);
  });
});
