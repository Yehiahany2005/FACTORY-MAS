import { describe, expect, it } from 'vitest';
import { firstSentence, headlineOf, leadOf, metricOf, optionsOf, scaleOf, sortSections, textPieces, topicOf } from './report-model.js';

const stats = (mean, low = mean, high = mean) => ({ mean, low, high });
const option = (id, gain, low, high, more = {}) => ({ id, name: `Option ${id}`, kind: 'investment', kpis: { output: stats(136.3 + gain) }, vsBase: { output: stats(gain, low, high) }, ...more });
const compact = {
  currency: 'EUR', target: 127, bottleneck: 'ST3', paybackLimitShifts: 491,
  stations: [{ code: 'ST3', utilisation: 0.937, bottleneckShare: 0.978 }],
  breakdownCost: { unitsPerShift: stats(5.733, 3.304, 8.163) },
  scenarios: [
    { id: 'base', name: 'Now', kind: 'base', kpis: { output: stats(136.3) } },
    option('booth', 28.333, 25.825, 30.841, { price: 20000, payback: { shifts: 141.2 }, worth: 'Worth it' }),
    option('belts', -0.033, -0.102, 0.035, { price: 4000, payback: null, worth: 'Never pays back' }),
    option('both', 28.433, 25.94, 30.927, { price: 24500, payback: { shifts: 172.3 }, worth: 'Worth it' }),
  ],
};
const options = optionsOf(compact, { kpis: ['output'] });

describe('the Analyst\'s report', () => {
  it('lists what was tried, best first, and opens on what pays back soonest', () => {
    expect(options.map((item) => [item.id, item.main.text, item.main.verdict])).toEqual([['both', '+28.4', 'better'], ['booth', '+28.3', 'better'], ['belts', '−0.0', 'same']]);
    expect(leadOf(options).id).toBe('booth');
    expect(leadOf(options.slice(2)).id).toBe('belts');
    expect(leadOf([])).toBe(null);
  });

  it('measures by what was asked: less time in the line is better', () => {
    const timed = { ...compact, scenarios: [{ ...compact.scenarios[0], kpis: { leadTimeMean: stats(3600) } }, { ...option('a', 0, 0, 0), kpis: { leadTimeMean: stats(3000) }, vsBase: { leadTimeMean: stats(-600, -660, -540) } }] };
    expect(metricOf({ kpis: ['leadTimeMean'] })).toBe('leadTimeMean');
    expect(metricOf({ kpis: ['oee', 'output'] })).toBe('output');
    expect(optionsOf(timed, { kpis: ['leadTimeMean'] })[0].main).toMatchObject({ text: '−10.0 min', from: '60.0 min', to: '50.0 min', verdict: 'better' });
  });

  it('keeps 0 on the scale', () => {
    const at = scaleOf(options);
    expect(at(0)).toBeGreaterThan(0);
    expect(at(0)).toBeLessThan(1);
    expect(at(30.927)).toBe(100);
  });

  it('draws an effect of almost nothing small', () => {
    const at = scaleOf(options.slice(2));
    expect(at(0.035) - at(-0.102)).toBeLessThan(5);
    expect(Math.abs(at(0) - 50)).toBeLessThan(2);
  });

  it('puts a paragraph with the option whose numbers it quotes, and leaves the others alone', () => {
    const booth = { heading: 'Second booth', text: 'A gain of 28.333 (25.825 to 30.841), paid back in 141.2 shifts.' };
    const named = { heading: 'option BELTS', text: 'Nothing happens.' };
    const compares = { heading: 'Side by side', text: 'The booth gains 28.333 (25.825 to 30.841), both gain 28.433 (25.94 to 30.927).' };
    const base = { heading: 'Why ST3', text: 'The line makes 136.3 units against 127.' };
    const sorted = sortSections([base, booth, named, compares], compact, options);
    expect(sorted).toEqual({ byOption: { booth: [booth], belts: [named] }, rest: [base, compares] });
    expect(sortSections([booth], compact, options.slice(0, 1)).rest).toEqual([booth]);
  });

  it('has a figure on top for every kind of question', () => {
    expect(headlineOf(compact, {}, options[1])).toMatchObject({ tone: 'better', big: '+28.3', from: '136.3', to: '164.6' });
    expect(headlineOf(compact, {}, options[2]).big).toBe('No clear change');
    expect(headlineOf(compact, { type: 'bottleneck' }, null)).toMatchObject({ big: 'ST3', caption: 'limits the line 97.8 % of the time' });
    expect(headlineOf(compact, { type: 'breakdowns' }, null)).toMatchObject({ big: '−5.7', tone: 'worse' });
    expect(headlineOf(compact, { type: 'capacity' }, null)).toMatchObject({ big: '136.3', caption: 'good units a shift, target 127' });
  });

  it('knows a paragraph\'s topic by its heading', () => {
    expect(['What breakdowns cost', 'Why ST3 is the lever', 'Output and money', 'Flow and lead time', 'Anything'].map((text) => topicOf(text).id)).toEqual(['stops', 'limits', 'output', 'flow', 'other']);
  });

  it('splits the first sentence, not a decimal', () => {
    expect(firstSentence('Slower by 2.5 % does nothing. Output stays.')).toEqual(['Slower by 2.5 % does nothing.', 'Output stays.']);
    expect(firstSentence('One sentence only.')).toEqual(['One sentence only.', '']);
  });

  it('tells figures and ranges from words, and loses no letter', () => {
    const text = 'ST3 gains 28.333 (range 25.8 to 30.8) or +20.8 % for €20,000 (assumed).';
    const pieces = textPieces(text, ['20.8']);
    expect(pieces.flatMap((piece) => piece.parts.map((part) => part.text)).join('')).toBe(text);
    expect(pieces.filter((piece) => piece.kind !== 'text').map((piece) => [piece.kind, piece.parts.map((part) => part.text).join('')])).toEqual([['figure', '28.333'], ['aside', '(range 25.8 to 30.8)'], ['figure', '+20.8 %'], ['figure', '€20,000']]);
    expect(pieces.some((piece) => piece.parts.some((part) => part.unknown && part.text === '20.8'))).toBe(true);
  });
});
