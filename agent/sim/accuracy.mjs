/*
 * How close a generated line comes to a published one (step 6.1; results/README.md). Plain code: it
 * compares numbers that are there already, and runs nothing.
 *
 *   checkReference(reference)     → [problem]: what the file still lacks
 *   scoreAccuracy({ reference, generated: { params, results }, handBuilt: { results } | null })
 *     → { fields, results, score }. Every row: { group, what, unit, published, 'hand-built',
 *       generated, off, ok, within }. `off` is the generated value's distance from the published one
 *       (a share), `ok` whether that is within the reference's tolerance, null when nothing was published
 *
 * results/reference/<name>/reference.json (never given to an agent; description.txt beside it is all
 * the agents get):
 *   { format: 'factorymas-reference', name, source: { title, authors, year, doi, where },
 *     tolerance: { fields: 0.05, results: 0.1 },
 *     stations: [{ name, cycleSeconds, mtbfSeconds, mttrSeconds, scrapRate, machines }], in line order
 *     buffers: [places, …] between them, shiftHours,
 *     published: { outputPerHour, wip, cycleMinutes, bottleneck (a station's name), utilisation: [share, …] } }
 * A value the source doesn't give is null: it is shown, and never scored.
 */
import { idealCycle } from './params.mjs';
import { scoreRows } from './evaluate.mjs';

export const REFERENCE_FORMAT = 'factorymas-reference';
const round = (value, digits = 4) => (value == null ? null : Number(value.toFixed(digits)));

export function checkReference(reference) {
  const problems = [];
  if (reference?.format !== REFERENCE_FORMAT) return ['This is not a reference file.'];
  if (!reference.source?.title || !(reference.source.doi || reference.source.where)) problems.push('source: the title, and a DOI or where to find it.');
  if (!reference.stations?.length) problems.push('stations: at least one.');
  (reference.stations ?? []).forEach((station, i) => { if (!(station.cycleSeconds > 0)) problems.push(`stations/${i}: its cycle in seconds.`); });
  if ((reference.buffers ?? []).length !== (reference.stations?.length ?? 1) - 1) problems.push('buffers: one between every two stations.');
  if (!(reference.published?.outputPerHour > 0)) problems.push('published: the output an hour.');
  const { bottleneck } = reference.published ?? {};
  if (bottleneck != null && !(reference.stations ?? []).some(({ name }) => name === bottleneck)) problems.push(`published: the bottleneck "${bottleneck}" is not one of the stations.`);
  return problems;
}

/** One row. Numbers are right within `within` of the published one; anything else when it is the same. */
function row(group, what, unit, published, generated, within, hand = undefined) {
  const numbers = typeof published === 'number' && typeof generated === 'number';
  const off = numbers ? (published === 0 ? Math.abs(generated) : Math.abs(generated - published) / Math.abs(published)) : null;
  const ok = published == null ? null : numbers ? off <= within + 1e-9 : published === generated;
  return { group, what, unit, published: published ?? null, 'hand-built': hand ?? null, generated: generated ?? null, off: round(off), ok, within: numbers ? within : null };
}

function resultValues({ results, stations, bottleneck }) {
  const [base] = results.scenarios;
  const { output, wipMean, leadTimeMean } = base.kpis;
  return {
    outputPerHour: round(output.mean / (results.shift.plannedSeconds / 3600)), wip: round(wipMean?.mean), cycleMinutes: round((leadTimeMean?.mean ?? NaN) / 60) || null,
    bottleneck: bottleneck(results.bottleneck), utilisation: stations.map((id) => round(base.stations[id]?.utilisation?.mean)),
  };
}

export function scoreAccuracy({ reference, generated, handBuilt = null }) {
  const problems = checkReference(reference);
  if (problems.length) throw new Error(problems.join(' '));
  const { tolerance = {}, stations: wanted, buffers, published } = reference;
  const [near, close] = [tolerance.fields ?? 0.05, tolerance.results ?? 0.1];
  const { params, results } = generated;
  const made = params.stations;
  const fields = [row('Routing', 'Number of stations', '', wanted.length, made.length, 0)];
  wanted.forEach((station, i) => {
    const mine = made[i];
    const stop = mine?.breakdowns[0];
    const name = `${i + 1} ${station.name}`;
    const machines = mine ? mine.resources[Object.values(mine.phases)[0].resource].capacity : null;
    fields.push(
      row('Times', `${name}: cycle`, 's', station.cycleSeconds, mine ? round(idealCycle(mine) * machines) : null, near),
      row('Machines', `${name}: machines`, '', station.machines ?? 1, machines, 0),
      row('Breakdowns', `${name}: works between stops`, 's', station.mtbfSeconds, stop?.mtbf ?? null, near),
      row('Breakdowns', `${name}: repair`, 's', station.mttrSeconds, stop?.mttr ?? null, near),
      row('Scrap', `${name}: scrapped`, 'share', station.scrapRate, mine?.scrapRate ?? null, near),
    );
  });
  buffers.forEach((places, i) => {
    fields.push(row('Buffers', `Places between ${i + 1} and ${i + 2}`, 'units', places, params.belts[i]?.capacity ?? null, near));
    // Routing is right only when each belt joins the two stations that follow each other.
    fields.push(row('Routing', `${i + 1} leads to ${i + 2}`, '', true, Boolean(made[i + 1]) && params.belts[i]?.from === made[i]?.id && params.belts[i]?.to === made[i + 1]?.id, 0));
  });
  const place = (order) => (id) => { const at = order.indexOf(id); return at < 0 ? null : wanted[at]?.name ?? null; };
  const ids = made.map(({ id }) => id);
  const mine = resultValues({ results, stations: ids, bottleneck: place(ids) });
  const handIds = handBuilt ? Object.keys(handBuilt.results.scenarios[0].stations) : [];
  const hand = handBuilt ? resultValues({ results: handBuilt.results, stations: handIds, bottleneck: place(handIds) }) : null;
  const outcome = (what, unit, key) => row('Results', what, unit, published[key], mine[key], close, hand?.[key]);
  const out = [
    outcome('Output', '1/h', 'outputPerHour'), outcome('Units in the line', 'units', 'wip'), outcome('Time in the line', 'min', 'cycleMinutes'), outcome('Bottleneck', '', 'bottleneck'),
    ...(published.utilisation ?? []).map((share, i) => row('Results', `${i + 1} ${wanted[i].name}: working share`, 'share', share, mine.utilisation[i] ?? null, close, hand?.utilisation[i])),
  ];
  // The hand-built line must give the published output first: otherwise the source was read wrongly.
  const read = hand ? row('Results', 'Output of the hand-built line', '1/h', published.outputPerHour, hand.outputPerHour, close) : null;
  return { fields, results: out, handBuilt: read, score: { fields: scoreRows(fields), results: scoreRows(out) } };
}
