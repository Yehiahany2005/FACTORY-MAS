// The list of problems (problems.mjs): what code decides by itself, on the findings of the recorded
// BMX reviews sorted by hand, and what the user can say about a problem.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { USER_ACTIONS, addMeasured, addReview, colourWords, counts, judgeByFacts, newList, toAsk } from './problems.mjs';

const { findings } = JSON.parse(readFileSync(new URL('./testing/bmx-findings.json', import.meta.url), 'utf8'));
const told = ({ problem, things }) => judgeByFacts(problem, things)?.real ?? null;

describe('the recorded BMX findings, sorted by hand', () => {
  it.each(findings.filter(({ hand }) => hand === 'notReal'))('closes the false alarm: $problem.what', (one) => expect(told(one)).toBe(false));
  it.each(findings.filter(({ hand }) => hand === 'eye'))('leaves it to an eye: $problem.what ($problem.time s)', (one) => expect(told(one)).toBeNull());
  it('makes no problem of a blocked camera, only a question with new pictures', () => {
    const list = newList('st1');
    const blocked = findings.filter(({ hand }) => hand === 'blocked').map(({ problem }) => ({ ...problem, where: problem.names[0], severity: 'minor', screenshots: [] }));
    addReview(list, { criteria: [], otherProblems: blocked }, { review: [] });
    expect(counts(list)).toMatchObject({ open: 0, questions: 3 }); // the rack was named twice
    expect(toAsk(list).shots.map(({ focus, angles }) => [focus, angles])).toEqual([['TubeSaw', 2], ['CollectTable', 2], ['TubeRack', 2]]);
  });
});

describe('the list', () => {
  const contact = { kind: 'through', where: 'SeatTube', with: 'Ramp', what: 'Seat tube passes 9 mm into Ramp', time: 12, from: 10, to: 14, mm: 9, confirmed: true };
  const problem = (more) => ({ severity: 'major', kind: 'contact', what: 'The tube sinks into the ramp', where: 'SeatTube', names: ['SeatTube'], time: 12, screenshots: [], fix: '', ...more });

  it('puts what was measured on once, though the reviewer saw it too', () => {
    const list = newList('st1');
    addMeasured(list, { contact: { findings: [contact, { ...contact, kind: 'idle', confirmed: false }] } });
    addReview(list, { criteria: [], otherProblems: [problem(), problem({ time: 80, what: 'It floats at the end' })] }, { review: [] });
    expect(list.problems.map(({ source, state }) => [source, state])).toEqual([['contact', 'real'], ['reviewer', 'found']]);
    expect(list.problems[0].alsoSeen).toMatch(/sinks/);
  });

  it('takes a real wrong colour from the scene, and says no more than it can', () => {
    const things = [{ name: 'Clamp', found: 1, shown: 1, at: [0, 0, 0], colours: [{ hex: '#f5f5f5', share: 1 }] }];
    expect(judgeByFacts({ kind: 'colour', colour: { wanted: 'dark grey', drawn: 'white' } }, things)).toMatchObject({ real: true });
    expect(judgeByFacts({ kind: 'colour', colour: { wanted: 'matt', drawn: 'shiny' } }, things)).toBeNull();
    expect(judgeByFacts({ kind: 'place', time: 1 }, things)).toBeNull();
    expect(['#101010', '#7c8590', '#e0a621', '#2c5d8f', '#c03020'].map((hex) => colourWords(hex)[0])).toEqual(['black', 'grey', 'orange', 'blue', 'red']);
  });

  it('lets the user reopen what was closed, answer a question, and add a problem in their own words', () => {
    const list = newList('st1');
    addReview(list, { criteria: [], otherProblems: [problem({ kind: 'look' })] }, { review: [] });
    USER_ACTIONS.fine(list, { id: 'P1' });
    expect(counts(list).finished).toBe(true);
    USER_ACTIONS.words(list, { id: 'P1', text: 'Lay it on the ramp' });
    USER_ACTIONS.add(list, { text: 'The robot is too slow', where: 'PickArm', time: 20 });
    expect(counts(list)).toMatchObject({ open: 2, finished: false });
    expect(() => USER_ACTIONS.words(list, { id: 'P9', text: 'x' })).toThrow(/P9/);
    expect(() => USER_ACTIONS.add(list, { text: ' ' })).toThrow(/Write/);
  });
});
