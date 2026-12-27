/*
 * One table of everything measured (step 6.5), from the files in results/. Plain code; no number is
 * typed here, and each row names the file it came from.
 *
 *   tableRows({ trials, scalability, robustness, accuracy, baseline, trace, agents })  → rows; each list is
 *                                      [{ file, data }], in the order they were made
 *   toMarkdown(rows), toCsv(rows)
 *
 * agents is the one part copied by hand (results/earlier/agents.json): it was measured before results/ existed.
 *
 * A row: { area, line, what, measure, value, range, unit, source, mode, seeds, shift, equipment, clear, file }
 */
import { compareResults, resultsOf } from './evaluate.mjs';
import { GOALS } from './optimizer.mjs';
import { idealMaximum } from './params.mjs';

export const AREAS = {
  accuracy: 'Core accuracy', theory: 'Against textbook laws', change: 'Changes to a line', improvement: 'Continuous improvement', earlier: 'Against the earlier results',
  scalability: 'Scalability', robustness: 'Robustness', agents: 'The agents, measured earlier',
};
/** How to get an area's rows again. */
const AGAIN = {
  accuracy: '`npm run accuracy`', theory: '`npm run trial -- --check results/<file>` gives the same numbers again', change: '`npm run trace -- <line> --change <change>`; the page beside each file (.md) has every station and range',
  improvement: '`npm run improve -- <line> --goal <goal>`, or `npm run trial -- --check results/<file>` for the same numbers', earlier: '`npm run compare-trials -- results/baseline/<line>.json results/<file>` for every measure',
  scalability: '`npm run scalability`; the chart is [run-time.svg](run-time.svg)', robustness: '`npm run robustness -- --all`', agents: 'not from here: copied by hand from the design notes, whose run records were not kept',
};

const digits = (value) => (value == null ? null : Math.abs(value) >= 100 ? Math.round(value) : Number(value.toFixed(Math.abs(value) >= 10 ? 1 : 2)));
const signed = (value) => (value == null ? null : `${value > 0 ? '+' : ''}${digits(value)}`);
const spread = ({ low, high }) => (low == null ? null : `${signed(low)} to ${signed(high)}`);
const runOf = (results, source) => ({ source, mode: results.mode ?? 'seeds', seeds: `${results.seeds[0]}–${results.seeds.at(-1)}`, shift: `${results.seeds.length} × ${results.shift.plannedSeconds / 60} min` });

function improvement({ file, data }) {
  if (data.study?.kind !== 'improvement') return [];
  const about = { area: 'improvement', line: data.line.name, ...runOf(data.results, data.source), file };
  const goal = GOALS[data.study.goal].label.toLowerCase();
  const unit = `${data.results.economics.currency} a shift`;
  return data.study.rows.flatMap((row) => {
    const more = { ...about, what: `${row.name} (${goal})`, equipment: row.equipment };
    const line = (measure, range, name) => ({ ...more, measure, value: signed(range.mean), range: spread(range), unit: name, clear: range.low > 0 || range.high < 0 });
    // No price has a source, so: what is left if the equipment costs half as much, or half as much again.
    const half = row.equipment / row.spread / 2;
    const prices = row.equipment ? [{ ...more, measure: 'The same, equipment 50 % cheaper or dearer', value: `${signed(row.net.mean + half)} or ${signed(row.net.mean - half)}`, range: `${signed(row.net.low - half)} to ${signed(row.net.high + half)}`, unit, clear: row.net.low - half > 0 || row.net.high + half < 0 }] : [];
    return [line('Good units', row.output, 'units a shift'), line('Lead time', row.leadTime, 's'), line('Money after the equipment', row.net, unit), ...prices];
  });
}

function earlier({ file, data }, baseline) {
  const [results, before] = [resultsOf(data), baseline.find((item) => item.data.line === data.line?.id)];
  if (!before || data.study || data.tried || (results.mode ?? 'seeds') !== 'seeds' || JSON.stringify(results.seeds) !== JSON.stringify(before.data.seeds)) return [];
  return compareResults(before.data, results).rows.filter(({ key }) => ['output', 'leadTimeMean'].includes(key)).map((row) => ({
    area: 'earlier', line: data.line.name, what: 'As built, before this work and now', measure: row.name, value: `${digits(row.a)} → ${digits(row.b)}`, range: spread(row), unit: row.unit, ...runOf(results, data.source), equipment: 0, clear: row.clear, file,
  }));
}

/** A line as built against two laws every line keeps: no faster than its slowest station, and Little's
 * law (units in the line = units a second × lead time, over the whole shift, breaks too). */
function theory({ file, data }) {
  const results = resultsOf(data);
  if (data.study || data.tried || data.source === 'synthetic' || (results.mode ?? 'seeds') !== 'seeds') return [];
  const { output, scrap, wipMean, leadTimeMean } = Object.fromEntries(Object.entries(results.scenarios[0].kpis).map(([key, value]) => [key, value?.mean ?? value]));
  const about = { area: 'theory', line: data.line.name, what: 'As built', ...runOf(results, data.source), equipment: null, clear: null, range: null, file };
  const expected = ((output + scrap) / (results.shift.end - results.shift.start)) * leadTimeMean;
  const most = idealMaximum(data.params.stations, { ...data.params.operations.shift }).units;
  return [
    { ...about, measure: 'Units in the line: Little\'s law → simulated', value: `${digits(expected)} → ${digits(wipMean)} (${signed((wipMean / expected - 1) * 100)} %)`, unit: 'units' },
    { ...about, measure: 'Good units: most the slowest station allows → simulated', value: `${digits(most)} → ${digits(output)} (${digits((output / most) * 100)} %)`, unit: 'units a shift' },
  ];
}

/** One version followed through every stage (scripts/trace.mjs). */
function change({ file, data }) {
  const about = { area: 'change', line: data.name, what: data.changes.map(({ text }) => text).join('; ') || 'As built', source: 'generated', mode: 'nominal', seeds: '–', shift: 'one run', equipment: null, clear: null, range: null, unit: '', file };
  const effect = (data.effect?.rows ?? []).filter(({ key }) => ['output', 'leadTimeMean', 'contribution'].includes(key)).map((row) => ({ ...about, measure: row.name, value: `${digits(row.a)} → ${digits(row.b)}`, range: spread(row), unit: row.unit, clear: row.clear, mode: 'seeds', seeds: data.chain.results.seeds.join('–'), shift: '30 shifts' }));
  return [
    { ...about, measure: 'Mismatches between documents, SimPy and 3D', value: `${data.matching.mismatches} of ${data.matching.checked ?? data.matching.rows.length}` },
    { ...about, measure: 'Wrong link planted first', value: data.wrongLink.refused ? 'refused' : 'accepted' },
    ...effect,
  ];
}

const agent = ({ file, data }) => data.rows.map((row) => ({ area: 'agents', line: '–', what: row.what, measure: row.measure, value: `${row.value}: ${row.outcome}`, range: null, unit: row.costUsd == null ? '' : `$${row.costUsd.toFixed(2)}`, source: row.from, mode: '–', seeds: '–', shift: '–', equipment: null, clear: null, file }));

function scale({ file, data }) {
  return data.rows.flatMap((row) => {
    const about = { area: 'scalability', line: `${row.stations} stations`, source: 'synthetic', mode: 'seeds', seeds: '1–30', shift: '30 × 450 min', equipment: null, clear: null, range: null, file };
    return [
      { ...about, what: 'Its documents', measure: 'Accepted', value: row.refusedBecause ? `no: ${row.refusedBecause.replace(/^\w+: \S+ /, '')}` : 'yes', unit: '', mode: '–', seeds: '–', shift: '–' },
      { ...about, what: '30 random shifts', measure: 'Time to run', value: String(row.seedsSeconds), unit: 's' },
      { ...about, what: 'One exact shift', measure: 'Time to run', value: String(row.exactSeconds), unit: 's', mode: 'deterministic', seeds: '–', shift: '1 × 450 min' },
      ...(row.scene ? [
        { ...about, what: 'Documents, SimPy and 3D', measure: 'Wrong links', value: `${row.scene.wrongLinks} (planted: ${row.scene.planted.wrongLinks} found)`, unit: '', mode: 'nominal', seeds: '–', shift: 'one run' },
        { ...about, what: 'Documents, SimPy and 3D', measure: 'Misplaced stations', value: `${row.scene.misplaced} (planted: ${row.scene.planted.misplaced} found)`, unit: '', mode: 'nominal', seeds: '–', shift: 'one run' },
      ] : []),
    ];
  });
}

function robust({ file, data }) {
  const { summary } = data;
  const about = { area: 'robustness', line: 'Toy car line', source: 'fixed set', mode: '–', seeds: '–', shift: '–', equipment: null, clear: null, range: null, unit: '', file };
  const sets = summary.sets ?? [{ set: 1, ...summary }];
  return [
    ...sets.flatMap((item) => [
      { ...about, what: `Set ${item.set}`, measure: 'Wrong inputs accepted', value: `${item.wrongAccepted} of ${item.wrong}` },
      { ...about, what: `Set ${item.set}`, measure: 'Right inputs refused', value: `${item.rightRefused} of ${item.right}` },
    ]),
    { ...about, line: 'Three saved live runs', what: 'Document writer', measure: 'Repairs a document', value: `${summary.repairs.perDocument} (${summary.repairs.repairs} for ${summary.repairs.documents})`, source: 'generated' },
    { ...about, what: 'A writer that never gets it right', measure: 'Stopped after', value: `${summary.stuck.repairs} repairs, then a person`, source: 'fixed set' },
  ];
}

function accurate({ file, data }) {
  const about = { area: 'accuracy', line: data.reference.name, source: 'generated', mode: 'seeds', seeds: '1–30', shift: '30 shifts', equipment: null, clear: null, range: null, unit: '', file };
  const share = ({ right, fields }) => `${right} of ${fields}`;
  return [
    { ...about, what: 'Fields', measure: 'Right', value: share(data.score.fields) }, { ...about, what: 'Results', measure: 'Right', value: share(data.score.results) },
    ...data.results.map((row) => ({ ...about, what: row.what, measure: 'Published → generated', value: `${row.published ?? '–'} → ${row.generated ?? '–'}`, unit: row.unit })),
  ];
}

export function tableRows({ trials = [], scalability = [], robustness = [], accuracy = [], baseline = [], trace = [], agents = [] }) {
  return [...accuracy.flatMap(accurate), ...trials.flatMap(theory), ...trace.flatMap(change), ...trials.flatMap(improvement), ...trials.flatMap((item) => earlier(item, baseline)), ...scalability.slice(-1).flatMap(scale), ...robustness.flatMap(robust), ...agents.flatMap(agent)];
}

const COLUMNS = [['line', 'Line'], ['what', 'What'], ['measure', 'Measure'], ['value', 'Result'], ['range', '95 % range'], ['unit', 'Unit'], ['equipment', 'Equipment (EUR)'], ['source', 'Source'], ['seeds', 'Seeds'], ['shift', 'Run length'], ['file', 'File']];
const cell = (row, key) => {
  if (key === 'value' && row.clear === false) return `${row.value} (not clear)`;
  return row[key] == null || row[key] === '' ? '–' : String(row[key]);
};

export function toMarkdown(rows, { missing = [] } = {}) {
  const parts = Object.entries(AREAS).map(([area, title]) => {
    const own = rows.filter((row) => row.area === area);
    if (!own.length) return missing.includes(area) ? `## ${title}\n\nNot measured yet.\n` : '';
    return [`## ${title}\n`, `Again: ${AGAIN[area]}.\n`, `| ${COLUMNS.map(([, name]) => name).join(' | ')} |`, `|${COLUMNS.map(() => '---').join('|')}|`, ...own.map((row) => `| ${COLUMNS.map(([key]) => cell(row, key).replaceAll('|', '/')).join(' | ')} |`), ''].join('\n');
  });
  return `# Results\n\nWritten by \`npm run results-table\` from the files named in the last column. Don't edit it by hand.\nGains are against the same line as it is, on the same shifts; "not clear" means the 95 % range holds zero.\nPrices are assumptions without a source, and no result of one mode is compared with another's.\n\n${parts.filter(Boolean).join('\n')}`;
}

const quoted = (text) => (/[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text);
export const toCsv = (rows) => `${['area', ...COLUMNS.map(([key]) => key), 'mode', 'clear'].join(',')}\n${rows.map((row) => ['area', ...COLUMNS.map(([key]) => key), 'mode', 'clear'].map((key) => quoted(String(row[key] ?? ''))).join(',')).join('\n')}\n`;
