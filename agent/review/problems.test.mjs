// The list of problems (problems.mjs): what code decides by itself, on the findings of the recorded
// BMX reviews sorted by hand, and what the user can say about a problem.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { USER_ACTIONS, addMeasured, addReview, colourWords, counts, countsText, judgeByFacts, newList, settleByLook, toAsk } from './problems.mjs';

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
    const report = { contact: { findings: [contact, { ...contact, kind: 'idle', confirmed: false }] }, review: [] };
    addMeasured(list, report);
    addReview(list, { criteria: [], otherProblems: [problem(), problem({ time: 80, what: 'It floats at the end' })] }, report);
    // At 80 s nothing was measured anywhere near it: closed by code, nobody has to look.
    expect(list.problems.map(({ source, state }) => [source, state])).toEqual([['contact', 'real'], ['reviewer', 'notReal']]);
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

  it('leaves a contact to an eye where the measurement was not sure, or did not run', () => {
    const unsure = { contact: { findings: [{ ...contact, confirmed: false }] } };
    for (const report of [unsure, { contact: { error: 'out of time', findings: [] } }]) {
      const list = newList('st1');
      addMeasured(list, report);
      addReview(list, { criteria: [], otherProblems: [problem()] }, { review: [], ...report });
      expect(list.problems.map(({ state }) => state)).toEqual(['found']);
    }
  });
});

describe('no finding without evidence', () => {
  const found = (more) => {
    const list = newList('st1');
    addReview(list, { criteria: [], otherProblems: [{ severity: 'major', kind: 'look', what: 'The belt is empty', where: 'Belt', names: ['Belt'], time: 12, screenshots: [], fix: '', ...more }] }, { review: [] });
    return list;
  };
  const answer = (list, told) => { settleByLook(list, [{ id: 'P1', seen: 'x', rule: null, ...told }], { shots: [] }); return list.problems[0]; };

  it('drops what is true but breaks no line of the document', () => {
    expect(answer(found({ rule: null }), { answer: 'real' })).toMatchObject({ state: 'notReal', closed: { text: expect.stringMatching(/breaks nothing/) } });
  });
  it('keeps it when the second look names the line', () => {
    expect(answer(found({ rule: null }), { answer: 'real', rule: 'The belt carries one rim' })).toMatchObject({ state: 'real', rule: 'The belt carries one rim' });
  });
  it('closes what is right in this line, with the reason', () => {
    expect(answer(found({ rule: 'The belt carries one rim' }), { answer: 'rightHere', seen: 'ST1 is slower' })).toMatchObject({ state: 'notReal', closed: { text: 'True, but right here: ST1 is slower' } });
  });
  it('never turns "can\'t see" into an accusation, and says it was not shown', () => {
    const list = found({ rule: 'x' });
    expect(answer(list, { answer: 'cantSee' }).state).toBe('found');
    expect(answer(list, { answer: 'cantSee' }).state).toBe('notShown');
    expect(counts(list)).toMatchObject({ found: 0, open: 0, questions: 0, notShown: 1, finished: true });
    expect(countsText(list)).toBe('nothing found, 1 not shown clearly');
  });
  it('takes no small picture of a step for a fault only because it shows too little', () => {
    const list = newList('st1');
    const report = { review: [], movements: [{ step: 'in', name: 'Rim in', says: 'The rim goes in', part: 'before', time: 1, file: 'move-in-before.png' }] };
    const entry = (verdict, problems = []) => ({ criteria: [{ id: 'STEP-in', verdict, seen: '', problems }], otherProblems: [] });
    addReview(list, entry('unsure'), report);
    addReview(list, entry('measured'), report);
    expect(list.problems).toEqual([]);
    addReview(list, entry('fail', [{ severity: 'major', kind: 'place', what: 'The rim hangs on the wrong side', where: 'Rim', names: ['Rim'], time: null, rule: 'The rim goes in', screenshots: ['shots/move-in-before.png'], fix: '' }]), report);
    expect(list.problems).toMatchObject([{ state: 'found', time: 1, proofBefore: { shots: ['move-in-before.png'] } }]);
  });
});
