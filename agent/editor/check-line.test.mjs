// The check of a full change (part 5c), on real lines that are only read.
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { runSceneCheck } from './check-run.mjs';
import { productNames, readLine } from './context.mjs';
import { alignBelts, lostColour } from './check-line.mjs';
import { mentions, wordsOf } from './words.mjs';

const at = (line) => path.resolve('src/station/generated', line);
function check(line, open, more = {}) {
  const read = readLine(at(line));
  const stages = read.line.product.stages.map(({ stage }) => stage);
  return runSceneCheck({ mode: 'line', before: at(line), after: at(line), stations: read.stations.map(({ folder, code }) => ({ folder, code, open: open.includes(code) })), products: productNames(read), product: { id: read.line.product.id, stages, was: stages }, ...more });
}

describe('the check of a full change', () => {
  it('finds nothing on a line that did not change', async () => {
    const { problems, facts, scene } = await check('toy-car-line-sonnet', ['ST1']);
    expect(problems).toEqual([]);
    expect(facts.lineSeconds.before).toBe(facts.lineSeconds.after);
    expect(scene.stations.length).toBeGreaterThan(1);
  }, 60_000);

  it('sees legs that jump as the table is handed on, once the plan is about them', async () => {
    const { problems } = await check('dining-table-line-sonnet', ['ST2'], { about: ['leg'] });
    expect(problems).toHaveLength(4);
    expect(problems[0]).toMatch(/ST2: .*LegFL body takes over from Leg_2 body as it is handed on, 162 mm/);
  }, 60_000);

  it('finds a removed part wherever it still is', async () => {
    const { problems } = await check('dining-table-line-sonnet', [], { removed: [{ name: 'The legs', words: ['leg'] }] });
    expect(problems[0]).toMatch(/^The legs is removed, but these files still have it: .*product\/index\.js.*st2\//);
    expect(problems[1]).toContain('the 3D line still has');
  }, 60_000);

  it('wants a blue car to stay blue, but lets a station repaint what it always repainted', () => {
    const red = [{ Body: 'aa0000' }, { Body: 'aa0000' }, { Body: 'aa0000' }];
    const blue = [{ Body: '0000aa' }, { Body: '0000aa' }, { Body: '0000aa' }];
    expect(lostColour([red, red], [red, blue])).toBe(null);
    expect(lostColour([red, red], [red, [blue[0], blue[1], red[2]]])).toMatchObject({ unit: 2, belt: 2, mesh: 'Body', from: '0000aa', to: 'aa0000' });
    expect(lostColour([[{ Body: 'c0c0c0' }, ...red]], [[{ Body: 'c0c0c0' }, ...blue]])).toBe(null);
  });

  it('lets only a new station give a unit another colour', () => {
    const [red, blue] = [{ Body: 'aa0000' }, { Body: '0000aa' }];
    const old = alignBelts([red, red], [{}, { fresh: true }, {}]);
    expect(old).toEqual([red, red, red]);
    expect(lostColour([old], [[red, blue, blue]], [1])).toBe(null);
    expect(lostColour([old], [[red, blue, red]], [1])).toMatchObject({ belt: 2 });
  });

  it('wants an added part on the product, and lets it stay', async () => {
    const ask = (added) => check('miu-01-line-opus', [], { productOnly: true, added });
    const [there, missing] = await Promise.all([ask([{ name: 'Spoiler', words: ['spoiler'] }]), ask([{ name: 'Roof rack', words: ['roof rack'] }])]);
    expect(there.problems).toEqual([]);
    expect(missing.problems).toEqual(['Product: Roof rack is new, but the product has nothing of that name at any stage']);
  }, 60_000);

  it('reads names as words', () => {
    expect(wordsOf('LegFL_body Spoiler trays')).toEqual(['leg', 'fl', 'body', 'spoiler', 'tray']);
    expect([mentions('SpoilerTray', ['spoiler']), mentions('spoilt', ['spoiler']), mentions('WheelFrontNear', ['wheel front near'])]).toEqual([true, false, true]);
  });
});
