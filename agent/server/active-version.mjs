/*
 * Which version of a build's line is the default one: the line the Simulation page, the documents
 * shown there and the saved trials are about (versions.mjs makes them). Version 1 is the line as it
 * was built, and is the default until the user makes another one it.
 *
 *   activeVersion(build)     → { n, name, line, sim, runsIn, stamp, twinLine, own }
 *   versionOf(build, n)      the same for any kept version, or null
 *     line      its folder in src/station/generated/        sim     its model's folder (repo path)
 *     runsIn    'local' or 'sandbox': where its model may run
 *     stamp     changes when its model does, so results on another one are stale
 *     twinLine  the line the 3D shows: itself, or its last look saved by the Part editor
 *     own       the record that holds its twinLine
 */

/** Where the line as built stands. */
function original(build) {
  const record = build.build;
  return {
    n: 1, name: 'Original', line: record.line, sim: record.sim?.folder ?? null, runsIn: record.sim?.runsOn === 'mock' ? 'local' : 'sandbox',
    stamp: record.sim?.finishedAt ?? null, twinLine: record.twinLine ?? record.line, own: record,
  };
}

export function versionOf(build, n) {
  if (!build.build) return null;
  if (n === 1) return original(build);
  const entry = build.versions?.list.find((item) => item.n === n);
  if (!entry) return null;
  return { n, name: entry.name, line: entry.line, sim: entry.sim, runsIn: entry.runsIn, stamp: `${entry.stamp}#v${n}`, twinLine: entry.twinLine ?? entry.line, own: entry };
}

export const activeVersion = (build) => versionOf(build, build.versions?.default ?? 1) ?? versionOf(build, 1);
