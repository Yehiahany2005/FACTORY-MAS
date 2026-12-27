import { describe, expect, it } from 'vitest';
import { chainOf, linkProblems } from './lineLinks.js';

const stations = [
  { id: 'a', code: 'ST1', takes: 'raw', gives: 'cut' },
  { id: 'b', code: 'ST2', takes: 'cut', gives: 'bent' },
  { id: 'c', code: 'ST3', takes: 'bent', gives: 'bent' },
];
const kinds = (links, of = stations) => linkProblems({ stations: of, links }).map((problem) => problem.kind);

describe('the links of a line', () => {
  it('accepts one chain in line order, and a line of one station', () => {
    expect(linkProblems({ stations, links: chainOf(stations) })).toEqual([]);
    expect(linkProblems({ stations: stations.slice(0, 1), links: [] })).toEqual([]);
  });
  it('refuses a link to a station the line does not have', () => {
    const problems = linkProblems({ stations, links: [{ from: 'a', to: 'b' }, { from: 'b', to: 'gone' }] });
    expect(problems.map((problem) => problem.kind)).toEqual(['unknown', 'missing']);
    expect(problems[0].message).toContain("'gone'");
  });
  it('refuses a loop, once, and a station joined to itself', () => {
    const loop = linkProblems({ stations, links: [...chainOf(stations), { from: 'c', to: 'a' }] });
    expect(loop.map((problem) => problem.kind)).toEqual(['loop']);
    expect(loop[0].message).toContain('ST1 → ST2 → ST3 → ST1');
    expect(kinds([...chainOf(stations).slice(0, 1), { from: 'c', to: 'c' }])).toContain('loop');
  });
  it('refuses a missing link, the same link twice and two links into one station', () => {
    expect(kinds([{ from: 'a', to: 'b' }])).toEqual(['missing']);
    expect(kinds([...chainOf(stations), { from: 'a', to: 'b' }])).toEqual(['duplicate']);
    expect(kinds([...chainOf(stations), { from: 'a', to: 'c' }])).toEqual(expect.arrayContaining(['duplicate', 'order']));
  });
  it('refuses two stages that do not fit, and says both', () => {
    const wrong = [stations[0], { ...stations[1], takes: 'painted' }, stations[2]];
    const [problem] = linkProblems({ stations: wrong, links: chainOf(wrong) });
    expect(problem).toMatchObject({ kind: 'stage', message: "ST1 gives 'cut', but ST2 takes 'painted'" });
  });
});
