import { describe, expect, it } from 'vitest';
import { attemptOf, attemptText, countAttempts } from './attempts.mjs';

const round = (...problems) => ({ problems, warnings: [] });
const made = (more) => attemptOf({ doc: 'st1', code: 'ST1', stage: 'write', repairs: [], problems: [], ...more });

describe('how a document got through the checks', () => {
  it('tells right the first time, repaired and for a person apart', () => {
    expect(made()).toMatchObject({ outcome: 'clean', repairs: 0, left: 0 });
    expect(made({ repairs: [round()] })).toMatchObject({ outcome: 'clean', repairs: 0 }); // warnings only
    expect(made({ repairs: [round('a', 'b'), round('b')] })).toMatchObject({ outcome: 'repaired', repairs: 2, found: ['a', 'b'] });
    expect(made({ repairs: [round('a')], problems: ['a'] })).toMatchObject({ outcome: 'person', left: 1 });
  });
  it('says it in words, and nothing when there is nothing to say', () => {
    expect(attemptText(made())).toBeNull();
    expect(attemptText(made({ retries: 1 }))).toBe('ST1 could not be read once and was asked for again, then passed every check.');
    expect(attemptText(made({ repairs: [round('a'), round('a')] }))).toBe('ST1 was sent back by the checks twice, then passed. First problem: a');
    expect(attemptText(made({ repairs: [round('a')], problems: ['a'] }))).toBe('ST1 was sent back by the checks once and still has 1 problem: it needs you.');
  });
  it('counts them', () => {
    expect(countAttempts([made(), made({ retries: 1, repairs: [round('a')] }), made({ repairs: [round('a')], problems: ['a'] })])).toEqual({ documents: 3, clean: 1, repaired: 1, person: 1, repairs: 2, retries: 1 });
  });
});
