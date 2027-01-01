import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { layoutLine } from '../../src/station/kit/LineLayout.js';
import { layoutOptions, layoutStations } from '../../src/spec/lineLayout.js';
import { lineData } from '../line-builder/line-files.mjs';
import { applyChanges } from './changes.mjs';
import { completeParams } from './inputs.mjs';
import { leversOf, studyOf, studySettings } from './optimizer.mjs';
import { GENERATED, applyOverrides, buildParams, loadLine } from './params.mjs';
import { upgradeCatalogue } from './upgrades.mjs';
import { resolveChanges, whatIfOptions } from './what-if.mjs';

/*
 * The promise of "Every Change in 3D Plan.md": whatever Change it myself, Ask the Analyst or Optimization
 * Search can propose, on any kept line, can become a version of it. Every field they offer is tried at its
 * ends and a step from today's value, so a new kind of change that can't be built fails here.
 */
const LINES = readdirSync(GENERATED).filter((slug) => existsSync(path.join(GENERATED, slug, 'line/line-spec.json')));
const BUILDS = ['ready', 'scene'];

const fresh = ({ lineSpec, stationSpecs }) => buildParams({ lineJson: lineData(lineSpec, stationSpecs), lineSpec, stationSpecs });
const benchOf = (slug) => {
  const { lineSpec, stationSpecs } = loadLine(path.join(GENERATED, slug));
  const docs = { lineSpec, stationSpecs };
  const params = completeParams(fresh(docs));
  return { docs, params, options: whatIfOptions(params, docs), upgrades: upgradeCatalogue({ params, docs }) };
};

/** The values of a field worth trying: its ends, and a step to each side of today's. */
function triesOf({ value, min, max, step = 1, choices }) {
  if (choices) return choices.map(([id]) => id).filter((id) => id !== value);
  const now = value ?? 1;
  const top = max ?? now * 2 + step;
  return [...new Set([min ?? 0, now - step, now + step, top].map((to) => Number(to.toFixed(4))))].filter((to) => to !== value && to >= (min ?? 0) && to <= top);
}

/** What stops a change from being built, or null. */
function stopped(bench, changes) {
  const made = resolveChanges(bench, changes);
  if (made.problem) return made.problem;
  if (!BUILDS.includes(made.label)) return `${made.label}: ${made.why}`;
  const { docs, results } = applyChanges(bench.docs, made.changes);
  const refused = results.find((result) => result.refused && !result.same);
  if (refused) return refused.why;
  const layout = layoutLine(layoutStations(docs.lineSpec, docs.stationSpecs), layoutOptions(docs.lineSpec));
  if (layout.problems.length) return layout.problems[0];
  // The what-if ran on the numbers of the line that would be built.
  const [tried, built] = [applyOverrides(bench.params, made.set), completeParams(fresh(docs))];
  const station = tried.stations.findIndex((one, i) => JSON.stringify([one.lanes ?? null, one.resources, one.breakdowns, one.scrapRate]) !== JSON.stringify([built.stations[i].lanes ?? null, built.stations[i].resources, built.stations[i].breakdowns, built.stations[i].scrapRate]));
  if (station >= 0) return `${tried.stations[station].code} is not what would be built`;
  const belt = tried.belts.findIndex((one, i) => one.capacity !== built.belts[i].capacity || Math.abs(one.travelSeconds - built.belts[i].travelSeconds) > 0.06);
  return belt >= 0 ? `belt ${belt + 1}: tried with ${tried.belts[belt].capacity} places and ${tried.belts[belt].travelSeconds} s, built with ${built.belts[belt].capacity} and ${built.belts[belt].travelSeconds} s` : null;
}

describe.each(LINES)('everything that can be proposed can be built: %s', (slug) => {
  const bench = benchOf(slug);

  it('Change it myself, and the same fields for the Analyst', () => {
    const bad = bench.options.flatMap(({ target, code, fields }) => fields.flatMap((field) => triesOf(field).flatMap((to) => {
      const why = stopped(bench, [{ target, field: field.field, to }]);
      return why ? [`${code} ${field.field} → ${to}: ${why}`] : [];
    })));
    expect(bad).toEqual([]);
  }, 120_000);

  it('the upgrades', () => {
    // One the floor has no room for is listed with that reason and can't be chosen (`problem`).
    expect(bench.upgrades.filter(({ problem }) => problem).map(({ problem }) => problem).filter((why) => !/m of floor, more than/.test(why))).toEqual([]);
    expect(bench.upgrades.filter(({ problem }) => !problem).flatMap((upgrade) => { const why = stopped(bench, upgrade.changes); return why ? [`${upgrade.text}: ${why}`] : []; })).toEqual([]);
  }, 60_000);

  it('Optimization Search: every lever it starts with, and together with an extra machine', () => {
    const settings = studySettings();
    const made = studyOf(bench, settings);
    expect(made.problem).toBeUndefined();
    const ends = made.levers.map(({ target, field, options }) => ({ target, field, to: options.at(-1).to })).filter(({ target, field, to }) => leversOf(bench, settings).some((lever) => lever.target === target && lever.field === field && lever.now !== to));
    const extra = bench.upgrades.find(({ kind, problem }) => kind === 'machine' && !problem);
    const all = [...ends, ...(extra?.changes ?? [])];
    const result = resolveChanges(bench, all, { max: Infinity });
    expect([result.problem ?? null, result.label]).toEqual([null, 'scene']);
  }, 60_000);
});
