import { describe, expect, it } from 'vitest';
import { clock, lengthOf, markersOf, namesIn, stepBefore } from './run-model.js';

const spec = (...durations) => ({ process: { steps: durations.map((duration) => ({ duration })) } });

describe('the run view\'s time bar', () => {
  it('writes and adds up times', () => {
    expect([0, 65.4, 600].map(clock)).toEqual(['0:00', '1:05', '10:00']);
    expect(lengthOf([spec(30, 60)])).toBe(90);
    expect(lengthOf([spec(30, 60), spec(100)])).toBe(210);
    expect(lengthOf([])).toBe(10);
  });

  it('puts the problems at their moment, the closed ones left out', () => {
    const problems = [{ id: 'P1', time: 30, state: 'open' }, { id: 'P2', time: 60, state: 'fixed' }, { id: 'P3', time: 10, state: 'notReal' }, { id: 'P4', time: null, state: 'open' }, { id: 'P5', time: 500, state: 'open' }];
    expect(markersOf(problems, 120).map(({ problem, at, left }) => [problem.id, at, left])).toEqual([['P1', 0.25, true], ['P2', 0.5, false]]);
  });

  it('knows which things a problem is about', () => {
    expect(namesIn({ where: 'WeldArmC', with: 'StationBase', names: ['WeldArmC', 'StationBase'], what: 'joint a3 › A3 Elbow › Elbow housing passes 71 mm into StationBase › GuardFence › Fence post 6' }))
      .toEqual([['Elbow housing', 'Fence post 6'], ['WeldArmC', 'StationBase'], ['WeldArmC', 'StationBase']]);
    expect(namesIn({ where: 'Clamp', what: 'The clamp looks white' })).toEqual([['Clamp']]);
  });

  it('goes back to the step before', () => {
    const steps = [{ at: 0 }, { at: 5 }, { at: 12 }];
    expect([stepBefore(steps, 14), stepBefore(steps, 12.2), stepBefore(steps, 0.1)]).toEqual([12, 5, 0]);
  });
});
