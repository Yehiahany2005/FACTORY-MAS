import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { openLine, runLine } from '../../src/sim/headless.js';
import { paceOf } from '../../src/station/kit/StepPace.js';
import { sequencersOf } from '../../src/station/kit/StepSequencer.js';
import { stationPace } from '../line-builder/line-files.mjs';
import { applyChanges } from './changes.mjs';
import { GENERATED, buildParams, loadLine } from './params.mjs';
import { whatIfOptions } from './what-if.mjs';

/*
 * A faster machine must really be faster in 3D. A document step is found in the station's code by its name or
 * by its time (StepPace.js); where neither fits, the version would be made and the 3D would go on as before.
 * So every speed a station offers is made 1.5 times as fast and played: each phase must get shorter by what
 * the new document says.
 */
const LINES = ['toy-car-line-sonnet', 'rim-line-sonnet'];
const FASTER = 1.5;
const UNITS = 20;
const PHASES = ['intake', 'work', 'output'];
const middle = (times) => times.sort((a, b) => a - b)[Math.floor(times.length / 2)];
const typical = (spec, phase) => spec.simulation.phases.find((p) => p.phase === phase)?.typical;

/** The seconds each phase takes at each station with these paces: { "st1|work": 12.3 }. */
function play(line, params, paces) {
  line.stations.forEach((station, i) => sequencersOf(station.cycle).forEach((sequencer) => { sequencer.pace = paces[i]?.length ? paceOf(paces[i]) : null; }));
  line.reset();
  const starts = new Map();
  const times = {};
  runLine(line, { params, rejects: false, frame: 1 / 20, limit: UNITS }).log.events.forEach(({ kind, station, phase, unit, t }) => {
    const key = `${station}|${phase}`;
    if (kind === 'start') starts.set(`${key}|${unit}`, t);
    if (kind === 'finish') (times[key] ??= []).push(t - starts.get(`${key}|${unit}`));
  });
  return Object.fromEntries(Object.entries(times).map(([key, list]) => [key, middle(list)]));
}

describe.each(LINES)('a faster machine is faster in 3D: %s', (slug) => {
  it('plays every speed it offers as the new document says', { timeout: 120_000 }, async () => {
    const docs = loadLine(path.join(GENERATED, slug));
    const params = buildParams(docs);
    const options = whatIfOptions(params, docs);
    const stations = docs.lineSpec.stations.map(({ id, code }) => ({ id, code, fields: options.find((option) => (option.target ?? option.id) === id).fields.filter(({ field }) => /^(pace|phase):/.test(field)) }));
    const line = await openLine(slug);
    const before = play(line, params, []);
    const wrong = [];
    let tried = 0;
    // One speed of every station at a time, so the line is played as few times as possible.
    for (let n = 0; n < Math.max(...stations.map(({ fields }) => fields.length)); n += 1) {
      const made = stations.map(({ id, fields }) => {
        const field = fields[n];
        if (!field) return null;
        const to = field.field.startsWith('pace') ? FASTER : Number(Math.max(field.min ?? 0, field.value / FASTER).toFixed(2));
        const { docs: after, results: [result] } = applyChanges(docs, [{ target: id, field: field.field, to }]);
        if (result.refused) wrong.push(`${id} ${field.field}: refused, ${result.why}`);
        return result.refused ? null : { field: field.field, spec: after.stationSpecs[id] };
      });
      const now = play(line, params, made.map((one, i) => one && stationPace(docs.stationSpecs[stations[i].id], one.spec)));
      made.forEach((one, i) => {
        if (!one) return;
        tried += 1;
        const { id, code } = stations[i];
        PHASES.forEach((phase) => {
          const was = typical(docs.stationSpecs[id], phase);
          const is = typical(one.spec, phase);
          const played = before[`${id}|${phase}`];
          if (was === undefined || played === undefined) return;
          const wanted = played + is - was;
          const took = now[`${id}|${phase}`];
          if (!(Math.abs(took - wanted) <= Math.max(0.1, 0.02 * is))) wrong.push(`${code} ${one.field}, ${phase}: ${wanted.toFixed(2)} s in the document, ${took?.toFixed(2)} s in 3D`);
        });
      });
    }
    expect(tried).toBeGreaterThan(5);
    expect(wrong).toEqual([]);
  });
});
