/*
 * Records written before every result was 30 runs of the shift. They kept results of two kinds, one
 * set in use and the other aside. The 30-run set is the one that stays; anything else is dropped and
 * can be run again. Settings, saved scenarios and trials are kept as they are.
 *
 *   currentSimulation(simulation)  build.simulation, or a saved run's, as it is written now
 *   currentVersions(versions)      the same for the comparison each version was tested with
 *   currentRecord(build)           both, in a build read from disk
 */
const RUNS_OF = ['overview', 'whatIfs', 'analyst'];

export function currentSimulation(simulation) {
  if (!simulation?.mode) return simulation;
  const { mode, parked, ...rest } = simulation;
  if (mode === 'seeds' || !('overview' in rest)) return rest;
  const none = { overview: null, whatIfs: [], analyst: null };
  return { ...rest, ...Object.fromEntries(RUNS_OF.map((key) => [key, parked?.[key] ?? none[key]])) };
}

const currentTest = (test) => (test?.compare?.seeds ? { ...test, compare: test.compare.seeds } : test);

export function currentVersions(versions) {
  if (!versions) return versions;
  const own = (item) => (item?.test ? { ...item, test: currentTest(item.test) } : item);
  return { ...versions, list: (versions.list ?? []).map(own), ...(versions.draft ? { draft: own(versions.draft) } : {}) };
}

export function currentRecord(build) {
  if (build.simulation) build.simulation = currentSimulation(build.simulation);
  if (build.versions) build.versions = currentVersions(build.versions);
  return build;
}
