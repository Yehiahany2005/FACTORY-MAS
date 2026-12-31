/**
 * The three groups an improvement belongs to, so that what tuning gains is never mixed up with what
 * new equipment gains. Shared by the page, the agent server and the evaluation scripts.
 *
 *   IMPROVEMENTS                       the groups in order, each with the upgrade kinds (agent/sim/upgrades.mjs) in it
 *   groupOf(kind)                      the id of a kind's group
 *   grouped(upgrades)                  the groups that have any of these upgrades, each with its `items`
 *   comparableUpgrades(upgrades)       those that can stand beside tuning: not the ones the search tunes itself
 *   machineAt(upgrades, station)       one more machine at that station, or the first there is
 */
export const IMPROVEMENTS = [
  { id: 'tuning', name: 'Tuning', about: 'Better settings of what the line has', kinds: ['repair', 'buffer'] },
  { id: 'equipment', name: 'Better equipment', about: 'The same machines, faster or more reliable', kinds: ['robot', 'camera', 'reliable', 'tooling'] },
  { id: 'machine', name: 'Extra machine', about: 'One more of the same machine', kinds: ['machine'] },
];

export const groupOf = (kind) => IMPROVEMENTS.find((group) => group.kinds.includes(kind))?.id ?? null;

export const grouped = (upgrades) => IMPROVEMENTS.map((group) => ({ ...group, items: upgrades.filter((item) => groupOf(item.kind) === group.id) })).filter((group) => group.items.length);

export const comparableUpgrades = (upgrades) => upgrades.filter((item) => !item.problem && ['machine', 'equipment'].includes(groupOf(item.kind)));

export function machineAt(upgrades, station) {
  const machines = comparableUpgrades(upgrades).filter((item) => item.kind === 'machine');
  return machines.find((item) => item.target === station) ?? machines[0] ?? null;
}
