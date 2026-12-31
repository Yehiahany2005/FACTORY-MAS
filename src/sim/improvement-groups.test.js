import { describe, expect, it } from 'vitest';
import { comparableUpgrades, grouped, groupOf, machineAt } from './improvement-groups.js';

const item = (id, kind, target, problem = null) => ({ id, kind, target, problem });
const upgrades = [item('repair-st1', 'repair', 'a'), item('second-st1', 'machine', 'a'), item('camera-st2', 'camera', 'b'), item('second-st2', 'machine', 'b'), item('buffer', 'buffer', 'belt:a'), item('robot-st2', 'robot', 'b', 'No room')];

describe('the groups of improvements', () => {
  it('keeps tuning, better equipment and an extra machine apart', () => {
    expect(grouped(upgrades).map((group) => [group.id, group.items.map(({ id }) => id)])).toEqual([['tuning', ['repair-st1', 'buffer']], ['equipment', ['camera-st2', 'robot-st2']], ['machine', ['second-st1', 'second-st2']]]);
    expect(groupOf('something')).toBeNull();
  });

  it('sets beside tuning only what tuning can\'t do, and starts at the slowest station', () => {
    expect(comparableUpgrades(upgrades).map(({ id }) => id)).toEqual(['second-st1', 'camera-st2', 'second-st2']);
    expect(machineAt(upgrades, 'b').id).toBe('second-st2');
    expect(machineAt(upgrades, null).id).toBe('second-st1');
    expect(machineAt([], 'b')).toBeNull();
  });
});
