import { describe, expect, it } from 'vitest';
import { paceOf } from './StepPace.js';

describe('the pace of a station\'s steps', () => {
  const step = (label, seconds, factor = 1) => ({ label, seconds, factor });

  it('takes a whole state at one pace, and leaves the others', () => {
    const ask = paceOf([{ state: 'WORK', factor: 0.5 }]);
    expect([ask('WORK', 'anything', 4), ask('REST', 'anything', 4)]).toEqual([2, 4]);
  });

  it('finds a step by its name', () => {
    const ask = paceOf([{ state: 'WORK', visits: [[step('Clamp', 2), step('Cut', 6, 0.5), step('Open', 1)]] }]);
    expect([ask('WORK', 'Clamp', 2), ask('WORK', 'Cut', 6), ask('WORK', 'Open', 1)]).toEqual([2, 3, 1]);
  });

  it('finds the movements of a step by time when the code has names of its own', () => {
    // The document: the door opens (3 s), then the arm takes the part (5 s), 1.25 times as fast now.
    const ask = paceOf([{ state: 'UNLOADING', visits: [[step('Door opening', 3), step('Arm taking the part', 5, 0.8)]] }]);
    for (let unit = 0; unit < 3; unit += 1) {
      const moved = [['Door opening', 3], ['In through the door', 2], ['Down', 1], ['Grip', 1], ['Lift', 1]].map(([label, seconds]) => ask('UNLOADING', label, seconds));
      expect(moved.map((seconds) => Number(seconds.toFixed(6)))).toEqual([3, 1.6, 0.8, 0.8, 0.8]);
      ask('OUTPUT', 'Out', 2);
    }
  });

  it('shares a movement that covers two steps, so the state has its new time', () => {
    const ask = paceOf([{ state: 'WORK', visits: [[step('One', 2, 0.5), step('Two', 2)]] }]);
    expect(ask('WORK', 'All of it', 4)).toBe(3);
  });

  it('knows which time of the cycle it is, and starts again when the line does', () => {
    const ask = paceOf([{ state: 'FIT', visits: [[step('Wheel', 2, 0.5)], [step('Chain', 4, 1)]] }]);
    const cycle = () => [ask('FIT', 'a', 2), ask('SCREW', 'b', 1), ask('FIT', 'c', 4), ask('SCREW', 'd', 1)];
    expect(cycle()).toEqual([1, 1, 4, 1]);
    ask('FIT', 'a', 2);
    ask.reset();
    expect(cycle()).toEqual([1, 1, 4, 1]);
  });
});
