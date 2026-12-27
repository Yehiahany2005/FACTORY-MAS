import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { allowedNumbers, analystPrompt, checkPlan, compactResults, numberCheck, overviewOf, scenariosOf } from './analyst.mjs';
import { GENERATED, loadLine } from './params.mjs';
import { hasLocalPython, runExperiment } from './python.mjs';
import { planFor, reportFor } from './mock-analyst.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const params = JSON.parse(readFileSync(path.join(REPO, 'sim/models/toy-car-line-sonnet/params.json'), 'utf8'));
const docs = loadLine(path.join(GENERATED, 'toy-car-line-sonnet'));
const [DRILL, AXLE, CHECK] = params.stations.map((station) => station.id);
const overview = { bottleneck: CHECK };
const plan = (question, more = {}) => planFor(question, { params, docs, overview, ...more });
const change = (id, target, field, to) => expect.objectContaining({ id, changes: [{ target, field, to }], why: expect.any(String) });

describe('the Analyst on Mock, by plain rules (D52)', () => {
  it('plans each kind of question it knows, and the checklist passes every plan', () => {
    const cases = [
      ['Should we buy a second ST3 machine?', 'investment', [expect.objectContaining({ id: 'second-st3', upgrades: ['second-st3'], why: expect.stringContaining('ST3 is the station that limits the line') })]],
      ['What if ST2 were 20 % faster?', 'whatif', [change('faster-st2', AXLE, 'phase:work', 6.08)]],
      ['What if ST3 had a second machine?', 'whatif', [change('more-machines-st3', CHECK, 'machines', 2)]],
      ['What if repairs at ST2 took half as long?', 'whatif', [change('quicker-repair-st2', AXLE, 'mttr:0', 15)]],
      ['What if ST3 scrapped 2 %?', 'whatif', [change('less-scrap-st3', CHECK, 'scrapRate', 0.02)]],
      ['Should we buy a faster camera for ST3?', 'investment', [expect.objectContaining({ id: 'camera-st3', upgrades: ['camera-st3'] })]],
      ['What if the belt after ST1 held 5 cars?', 'whatif', [change('buffer', `belt:${DRILL}`, 'capacity', 5)]],
      ['What if the shift lasted 10 hours?', 'whatif', [change('shift', 'line', 'lengthHours', 10)]],
      ['Which station is the bottleneck?', 'bottleneck', []],
      ['What do breakdowns cost us a week?', 'breakdowns', []],
      ['Can we reach the target every shift?', 'capacity', []],
    ];
    cases.forEach(([question, type, scenarios]) => {
      const reply = plan(question);
      expect(reply.reply, question).toBe('plan');
      expect(reply.plan, question).toMatchObject({ type, scenarios });
      expect(checkPlan({ ...reply.plan, message: reply.message }, params, { docs }).problems, question).toEqual([]);
    });
    expect(plan('What do breakdowns cost us a week?').plan.horizon).toBe('week');
  });

  it('tries every upgrade a station has when asked what would lift it, and says what the line can\'t have', () => {
    expect(plan('What would lift output at ST3, the bottleneck?').plan.scenarios.map((item) => item.id)).toEqual(['camera-st3', 'second-st3', 'reliable-st3', 'repair-st3', 'tooling-st3']);
    expect(plan('Should we buy a faster robot for ST3?')).toMatchObject({ reply: 'ask', message: expect.stringContaining('ST3 has no robot') });
    expect(plan('What if the belt after ST1 held 900 cars?')).toMatchObject({ reply: 'ask', message: expect.stringContaining('between 1 and 200') });
  });

  it('uses a saved scenario by its name, and asks back when it can\'t tell', () => {
    const saved = [{ name: 'Quick repairs', set: { '/stations/1/breakdowns/0/mttr': 10 } }];
    expect(plan('Run Quick repairs please', { saved }).plan.scenarios).toMatchObject([{ id: 'saved-scenario', name: 'Quick repairs', set: saved[0].set }]);
    expect(plan('hi')).toMatchObject({ reply: 'ask', message: expect.stringMatching(/What if ST2 were 20 % faster/) });
    expect(plan('what about ST2?').message).toMatch(/^What should change at ST2\?/);
  });

  it('writes the report from the results only: the number check finds every number', () => {
    const compact = {
      runs: 30, target: 1530, currency: 'EUR', ratesAssumed: true, targetAssumed: true, bottleneck: 'ST3',
      scenarios: [
        { id: 'base', name: 'Base case', kind: 'base', kpis: { output: { mean: 1666.2, low: 1658.3, high: 1674.1 }, oee: { mean: 0.926, low: 0.92, high: 0.93 }, contribution: { mean: 8154.9, low: 8100, high: 8200 }, hit: { mean: 1, low: 1, high: 1 } } },
        { id: 'faster-st2', name: 'ST2 work 7.6 s → 6.08 s', kind: 'custom', kpis: { output: { mean: 1666.4, low: 1658.5, high: 1674.3 }, oee: { mean: 0.926, low: 0.92, high: 0.93 }, contribution: { mean: 8156.2, low: 8101, high: 8201 }, hit: { mean: 1, low: 1, high: 1 } }, vsBase: { output: { mean: 0.267, low: 0.099, high: 0.435, changePercent: 0 }, contribution: { mean: 1.267, low: 0.5, high: 2 } } },
        { id: 'no-breakdowns', name: 'No breakdowns (reference)', kind: 'reference', kpis: { output: { mean: 1684.9, low: 1680, high: 1690 } } },
      ],
      stations: [{ code: 'ST3', utilisation: 0.985, bottleneckShare: 0.995, starvedShare: 0, blockedShare: 0, downMinutes: 4.8 }],
      breakdownCost: { unitsPerShift: { mean: 18.8, low: 12.3, high: 25.3 }, moneyPerShift: 181.22, moneyPerWeek: 1812.17 },
    };
    const report = reportFor({ type: 'whatif' }, compact);
    expect(report.answer).toMatch(/^Yes, but barely\. With a faster ST2, good output rises from 1,666\.2 to 1,666\.4/);
    const text = [report.answer, ...report.sections.map((s) => s.text), ...report.caveats].join('\n');
    expect(numberCheck(text, allowedNumbers(compact, params, [30])).unknown).toEqual([]);
    const breakdowns = reportFor({ type: 'breakdowns' }, { ...compact, scenarios: [compact.scenarios[0]] });
    expect(breakdowns.answer).toMatch(/18\.8 good units a shift.*EUR 1,812\.17 a week/);
  });
});

describe('the Analyst on one exact shift (deterministic mode)', () => {
  it('is told there is one run and no range', () => {
    expect(analystPrompt('deterministic')).not.toBe(analystPrompt('seeds'));
    expect(analystPrompt('deterministic')).not.toMatch(/30 (?:runs|shifts)/);
  });

  it('plans one run, and refuses a plan that switches the mode', () => {
    const { plan: exact } = planFor('Should we buy a second ST3 machine?', { mode: 'deterministic', params, overview });
    expect(exact.runs).toBe(1);
    expect(checkPlan(exact, params, { mode: 'deterministic' }).problems).toEqual([]);
  });

  it.skipIf(!hasLocalPython())('reports without a range, every number from the results', async () => {
    const modelPath = path.join(REPO, 'sim/models/toy-car-line-sonnet/model.py');
    for (const question of ['Should we buy a second ST3 machine?', 'What do breakdowns cost us?', 'Can we reach the target every shift?', 'Which station is the bottleneck?', 'What would lift output at ST3?', 'Should we buy a faster camera for ST3?', 'What if the shift lasted 10 hours?']) {
      const checked = checkPlan(planFor(question, { mode: 'deterministic', params, docs, overview }).plan, params, { mode: 'deterministic', docs });
      const { results } = await runExperiment({ modelPath, params, scenarios: scenariosOf(checked.plan), runMode: 'deterministic' });
      expect(overviewOf(results).mode).toBe('deterministic');
      const compact = compactResults(results, checked.plan, params);
      const report = reportFor(checked.plan, compact);
      const text = [report.answer, ...report.sections.map((section) => section.text)].join(' ');
      expect(text, question).not.toMatch(/range|of the shifts|–/);
      expect(numberCheck(text, allowedNumbers(compact, params, [checked.plan.scenarios.flatMap((item) => item.changes.map((entry) => entry.to))])), question).toEqual({ ok: true, unknown: [] });
    }
  }, 60_000);
});
