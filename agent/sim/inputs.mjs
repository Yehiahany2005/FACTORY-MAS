/*
 * The numbers of a line you can set on the Simulation page's Settings tab, one row each: every
 * station's phase times, stops, scrap and power, and every belt's capacity. Plain code.
 *
 *   completeParams(params)                       params with the optional fields filled in (running
 *                                                cost 0, power unknown, each stop's timing), so every
 *                                                row has a value to show and a pointer to set
 *   lineInputs(params, { values, documents })    the table: [{ kind, id, code, name, rows: [{ key,
 *                                                label, unit, value, was, type, min, max, step,
 *                                                source ('you' | 'document' | 'assumed' | 'missing'),
 *                                                why }] }]
 *   checkInputs(params, values)                  { values (what differs from params), problems }
 *   inputSet(params, values)                     the rows you set as { '/json/pointer': value }
 *
 * A row's key is where its number sits in params.json. Two rows stand for more than one number: a
 * phase's typical time moves its whole spread with it, and a stop's timing is `planned` and
 * `inBreak` together. `values` ({ key: value }) is what the build keeps (settings.line).
 */

const PHASES = ['intake', 'work', 'output'];
/** Stops a crew chooses the time of, by their names. Only a suggestion: the row says "assumed". */
const PLANNABLE = /\b(?:clean(?:ing|ed)?|(?:bit|tool|blade|reel|roll) change|change-?over|refill(?:ing|ed)?|maintenance|empt(?:y|ied|ying)\b.*\bbin|bin\b.*\bempt(?:y|ied|ying))\b/i;
export const TIMINGS = ['unplanned', 'due', 'break'];

export function completeParams(params) {
  const copy = structuredClone(params);
  copy.economics = { ...copy.economics, runningCostPerHour: copy.economics?.runningCostPerHour ?? 0 };
  copy.stations.forEach((station) => {
    station.powerKw ??= null;
    station.breakdowns.forEach((stop) => {
      stop.planned ??= PLANNABLE.test(stop.name);
      stop.inBreak ??= false;
    });
  });
  return copy;
}

const timingOf = (stop) => (!stop.planned ? 'unplanned' : stop.inBreak ? 'break' : 'due');
const trim = (value) => Math.round(value * 1e4) / 1e4;

/** Every row of the table, with the pointer into the station's spec its number came from. */
function rowsOf(params) {
  const groups = params.stations.map((station, i) => {
    const at = `/stations/${i}`;
    const rows = [];
    PHASES.filter((phase) => station.phases[phase]).forEach((phase) => {
      const p = station.phases[phase];
      rows.push({ key: `${at}/phases/${phase}/typical`, label: `${phase[0].toUpperCase()}${phase.slice(1)} time`, unit: 's', type: 'number', value: p.typical, min: 0.1, max: 3600, step: 0.1, hint: p.max > p.min ? `Between ${p.min} and ${p.max} s; the spread moves with it` : null, spec: { phase } });
    });
    station.breakdowns.forEach((stop, b) => {
      rows.push(
        { key: `${at}/breakdowns/${b}/mtbf`, label: `${stop.name}: every`, unit: 's of work', type: 'number', value: stop.mtbf, min: 1, step: 10, hint: 'MTBF: the working time between two of these stops', spec: { stop: b } },
        { key: `${at}/breakdowns/${b}/mttr`, label: `${stop.name}: lasts`, unit: 's', type: 'number', value: stop.mttr, min: 1, step: 1, hint: 'MTTR: how long one takes', spec: { stop: b } },
        { key: `${at}/breakdowns/${b}/timing`, label: `${stop.name}: when`, unit: '', type: 'choice', value: timingOf(stop), choices: [['unplanned', 'Whenever it happens'], ['due', 'Planned, when it is due'], ['break', 'Planned, in every break']], hint: 'A planned stop (cleaning, a bit change) can be done in a break, where it costs no working time', spec: { timing: b } },
      );
    });
    rows.push(
      { key: `${at}/scrapRate`, label: 'Scrap', unit: '%', type: 'number', scale: 100, value: station.scrapRate, min: 0, max: 0.5, step: 0.1, spec: { scrap: true } },
      { key: `${at}/powerKw`, label: 'Power while it works', unit: 'kW', type: 'number', optional: true, value: station.powerKw, min: 0, max: 10000, step: 0.1, hint: 'For the electricity a shift uses, shown once every station has one', spec: { power: true } },
    );
    return { kind: 'station', id: station.id, code: station.code, name: station.name, rows };
  });
  params.belts.forEach((belt, i) => {
    const code = (id) => params.stations.find((station) => station.id === id)?.code ?? id;
    groups.push({
      kind: 'belt', id: belt.id, code: `Belt ${i + 1}`, name: `${code(belt.from)} to ${code(belt.to)}`,
      rows: [{ key: `/belts/${i}/capacity`, label: 'Places on the belt', unit: 'units', type: 'number', whole: true, value: belt.capacity, min: 1, max: 200, step: 1, hint: `The belt as built holds ${belt.capacity}; more needs a longer one`, spec: { belt: true } }],
    });
  });
  return groups;
}

/** An assumption of a document that covers a pointer into it, or null. */
function assumptionOn(spec, pointer) {
  return (spec?.assumptions ?? []).find((item) => (item.refs ?? []).some((ref) => pointer === ref || pointer.startsWith(`${ref}/`) || ref.startsWith(`${pointer}/`))) ?? null;
}

/** Where a row's own number came from: the documents, or a guess they say they made. */
function originOf(row, station, { lineSpec, stationSpecs } = {}) {
  const { phase, stop, timing, scrap, power, belt } = row.spec;
  const spec = belt ? lineSpec : stationSpecs?.[station];
  if (power && spec?.simulation?.powerKw === undefined) return { source: 'missing', why: 'No document says it' };
  if (!spec) return { source: 'assumed', why: null };
  if (timing !== undefined && spec.simulation?.breakdowns?.[timing]?.planned === undefined) return { source: 'assumed', why: 'Told from the stop\'s name' };
  const pointer = belt ? '/layout/gap'
    : phase ? `/simulation/phases/${spec.simulation?.phases?.findIndex((item) => item.phase === phase)}`
      : power ? '/simulation/powerKw' : scrap ? '/simulation/scrapRate' : `/simulation/breakdowns/${stop ?? timing}`;
  const guess = assumptionOn(spec, pointer);
  return guess ? { source: 'assumed', why: guess.text } : { source: 'document', why: `${belt ? 'The line' : spec.meta?.code ?? 'The station'}'s document` };
}

export function lineInputs(params, { values = {}, documents = {} } = {}) {
  return rowsOf(params).map((group) => ({
    ...group,
    rows: group.rows.map((row) => {
      const { spec: _, ...shown } = row;
      const yours = Object.hasOwn(values ?? {}, row.key);
      return { ...shown, was: row.value, value: yours ? values[row.key] : row.value, ...(yours ? { source: 'you', why: null } : originOf(row, group.id, documents)) };
    }),
  }));
}

/** What the table sent, checked: only the rows that differ from the line's own numbers are kept. */
export function checkInputs(params, input) {
  const problems = [];
  const values = {};
  const rows = new Map(rowsOf(params).flatMap((group) => group.rows.map((row) => [row.key, { ...row, where: `${group.code} ${row.label.toLowerCase()}` }])));
  Object.entries(input ?? {}).forEach(([key, sent]) => {
    const row = rows.get(key);
    if (!row) { problems.push(`${key} is not a number of this line you can set.`); return; }
    if (row.type === 'choice') {
      if (!row.choices.some(([id]) => id === sent)) problems.push(`${row.where}: choose one of the options.`);
      else if (sent !== row.value) values[key] = sent;
      return;
    }
    if (sent === null || sent === '') {
      if (!row.optional) problems.push(`${row.where}: it needs a number.`);
      return;
    }
    const value = typeof sent === 'number' ? sent : NaN;
    const scale = row.scale ?? 1;
    const unit = row.unit ? ` ${row.unit}` : '';
    if (!Number.isFinite(value) || (row.whole && !Number.isInteger(value))) problems.push(`${row.where}: a ${row.whole ? 'whole ' : ''}number.`);
    else if (value < row.min || (row.max !== undefined && value > row.max)) problems.push(`${row.where}: ${row.max === undefined ? `at least ${row.min * scale}${unit}` : `from ${row.min * scale} to ${row.max * scale}${unit}`}.`);
    else if (value !== row.value) values[key] = value;
  });
  return { values, problems };
}

export function inputSet(params, values = {}) {
  const set = {};
  Object.entries(values ?? {}).forEach(([key, value]) => {
    const [, kind, index, part, which] = key.split('/');
    if (key.endsWith('/typical')) {
      // The whole spread moves with the typical time, so min ≤ typical ≤ max still holds.
      const p = params.stations[index].phases[which];
      const at = key.slice(0, -'/typical'.length);
      const factor = value / p.typical;
      Object.assign(set, { [`${at}/min`]: trim(p.min * factor), [`${at}/typical`]: trim(value), [`${at}/max`]: trim(p.max * factor) });
    } else if (kind === 'stations' && part === 'breakdowns' && key.endsWith('/timing')) {
      const at = key.slice(0, -'/timing'.length);
      Object.assign(set, { [`${at}/planned`]: value !== 'unplanned', [`${at}/inBreak`]: value === 'break' });
    } else set[key] = value;
  });
  return set;
}
