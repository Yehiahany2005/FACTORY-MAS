import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FIX_REQUEST, askedWords, fixRequest, problemWords, tellRequest } from './check-words.js';

const station = {
  products: [{ id: 'CarRim', name: 'Aluminium car rim' }],
  equipment: [{ id: 'CncMachine', name: 'CNC machine', pieces: [{ id: 'LeftLeaf', name: 'Left door leaf' }, { id: 'FrontLeft', name: 'Front wall, left part' }] }],
  process: { steps: [{ name: 'Rim rides in' }, { name: 'Arm carrying rim into CNC' }] },
};
const docs = [{ doc: 'line', code: 'Line', current: {} }, { doc: 'st1', code: 'ST1', current: station }];
const HIT = "ST1: /process/steps/1/movement: Aluminium car rim (CarRim) goes through Left door leaf (LeftLeaf) and Front wall, left part (FrontLeft) of CncMachine, 206 mm deep, at about 15.1 s, in 'Arm carrying rim into CNC', with it at [-0.34, 1.1, -1.126] (its underside at 1.1 m, the top of that at 2.04 m). To fix it: take it another way, at least 206 mm further off; or move it aside first, with 'pieceMoves'; only if it goes into the product by design, give it 'enters'";
const title = (message) => problemWords(`ST1: /process/steps/1: ${message}`, docs).title;

describe('what the checks found, in plain words', () => {
  it('says a hit with its step, its time and how deep, and how it could be solved', () => {
    expect(problemWords(HIT, docs)).toMatchObject({
      doc: 'st1', code: 'ST1', step: { n: 2, index: 1, name: 'Arm carrying rim into CNC' }, place: null,
      title: 'The aluminium car rim hits the left door leaf and the front wall (left part) of the CNC machine', facts: ['206 mm deep', 'at 15.1 s'],
      idea: 'Take it another way, at least 206 mm further off, or move what is in its way aside first', raw: HIT,
    });
  });

  it('says the other common ones like a person would', () => {
    expect(title("Aluminium car rim (CarRim) jumps: the step before leaves it at [0, 1, 2], and 'X' starts with it at [1, 1, 2], 1 m away")).toBe('The aluminium car rim jumps from one place to another between two steps');
    expect(title("Aluminium car rim (CarRim) meets Left door leaf (LeftLeaf) of CncMachine while still closed, at about 5 s, in 'X', with it at [0, 1, 1]")).toContain('arrives while the left door leaf of the CNC machine is still closed');
    expect(title("Nothing holds Aluminium car rim (CarRim) at the start of 'X': Left door leaf (LeftLeaf) is 80 mm away from it")).toBe('Nothing holds the aluminium car rim at the start of “X”: the left door leaf is 80 mm away from it');
  });

  it('keeps the format’s own words, paths and coordinates out of what the page says', () => {
    const raws = [
      HIT, "ST1: /process/steps/1: 'Paint' doesn't say where the product is and what holds it: add its 'movement' (when it stays: 'what', 'from' and 'heldBy.start')",
      "ST1: /equipment/0/pieces/0: must have required property 'size'", 'ST1: patch: /a/b: nothing there; nothing in that patch was applied',
      "ST1: /simulation/phases: the simulated phases take 40 s a unit, but the station is accepted at one every 30 s (/acceptance/3/check/target)",
      "Line check: /layout/floor: the straight line needs 12 × 4 m of floor, more than the 10 × 4 m it has",
      "ST1: /process/steps/1/from: Aluminium car rim (CarRim) is first seen at [0, 1, 2] in 'X', 1 m from where it comes in ([1, 1, 2]). To fix it: start at [1, 1, 2], or say how it gets here",
    ];
    raws.map((raw) => problemWords(raw, docs)).forEach(({ title: said, facts, idea, place }) => {
      const page = [said, ...facts, idea, place].filter(Boolean).join(' ');
      expect(said.length).toBeGreaterThan(20);
      expect(page).not.toMatch(/\[|\]|\/\w+\/|CarRim|CncMachine|pieceMoves|heldBy|movement|must have/);
    });
  });

  it('knows every sentence of the check: none is lost', () => {
    const source = readFileSync(new URL('../../spec/checkMovement.js', import.meta.url), 'utf8');
    for (const words of ['goes through ${where}, ${mm(inside)} deep, ${moment}', 'meets ${where} while still closed, ${moment}', 'jumps: the step before', 'has nothing under it at about', "can't carry ${label(thing)} through", 'when the last step ends']) expect(source).toContain(words);
  });

  it('gives a station of its own no code, and an unknown document no link', () => {
    expect(problemWords(HIT.slice(5), [{ doc: 'station', code: null, current: station }])).toMatchObject({ doc: 'station', code: null, step: { n: 2 } });
    expect(problemWords('Line check: /layout: too big', docs)).toMatchObject({ doc: 'line', code: 'Line' });
  });
});

describe('what the Spec writer is asked', () => {
  it('sends the check’s own text along, and the page shows only the request', () => {
    const request = fixRequest([HIT]);
    expect(request).toContain(HIT);
    expect(askedWords(request)).toBe(FIX_REQUEST);
    const told = tellRequest(problemWords(HIT, docs), ' open the door first ');
    expect(told).toContain(HIT);
    expect(askedWords(told)).toBe('ST1, step 2 “Arm carrying rim into CNC”: The aluminium car rim hits the left door leaf and the front wall (left part) of the CNC machine.\nFix it this way: open the door first');
    expect(askedWords('make ST2 faster')).toBe('make ST2 faster');
  });

  it('stays within what the server takes', () => {
    expect(fixRequest(Array(40).fill(HIT)).length).toBeLessThanOrEqual(4000);
    expect(tellRequest(problemWords(HIT, docs), 'x'.repeat(1500)).length).toBeLessThanOrEqual(4000);
  });
});
