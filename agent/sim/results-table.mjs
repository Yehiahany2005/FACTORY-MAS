/*
 * One table of everything measured (step 6.5), from the files in results/. Plain code; no number is
 * typed here, and each row names the file it came from.
 *
 *   tableRows({ trials, scalability, robustness, accuracy, baseline })  → rows; each list is
 *                                      [{ file, data }], in the order they were made
 *   toMarkdown(rows), toCsv(rows)
 *
 * A row: { area, line, what, measure, value, range, unit, source, mode, seeds, shift, equipment, clear, file }
 */
import { compareResults, resultsOf } from './evaluate.mjs';
import { GOALS } from './optimizer.mjs';

export const AREAS = { accuracy: 'Core accuracy', improvement: 'Continuous improvement', earlier: 'Against the earlier results', scalability: 'Scalability', robustness: 'Robustness' };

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
    return [line('Good units', row.output, 'units a shift'), line('Lead time', row.leadTime, 's'), line('Money after the equipment', row.net, unit)];
  });
}

function earlier({ file, data }, baseline) {
  const [results, before] = [resultsOf(data), baseline.find((item) => item.data.line === data.line?.id)];
  if (!before || data.study || data.tried || (results.mode ?? 'seeds') !== 'seeds' || JSON.stringify(results.seeds) !== JSON.stringify(before.data.seeds)) return [];
  return compareResults(before.data, results).rows.filter(({ key }) => ['output', 'leadTimeMean'].includes(key)).map((row) => ({
    area: 'earlier', line: data.line.name, what: 'As built, before this work and now', measure: row.name, value: `${digits(row.a)} → ${digits(row.b)}`, range: spread(row), unit: row.unit, ...runOf(results, data.source), equipment: 0, clear: row.clear, file,
  }));
}

function scale({ file, data }) {
  return data.rows.flatMap((row) => {
    const about = { area: 'scalability', line: `${row.stations} stations`, source: 'synthetic', mode: 'seeds', seeds: '1–30', shift: '30 × 450 min', equipment: null, clear: null, range: null, file };
    return [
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

export function tableRows({ trials = [], scalability = [], robustness = [], accuracy = [], baseline = [] }) {
  return [...accuracy.flatMap(accurate), ...trials.flatMap(improvement), ...trials.flatMap((item) => earlier(item, baseline)), ...scalability.slice(-1).flatMap(scale), ...robustness.flatMap(robust)];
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
    return [`## ${title}\n`, `| ${COLUMNS.map(([, name]) => name).join(' | ')} |`, `|${COLUMNS.map(() => '---').join('|')}|`, ...own.map((row) => `| ${COLUMNS.map(([key]) => cell(row, key).replaceAll('|', '/')).join(' | ')} |`), ''].join('\n');
  });
  return `# Results\n\nWritten by \`npm run results-table\` from the files named in the last column. Don't edit it by hand.\nGains are against the same line as it is, on the same shifts; "not clear" means the 95 % range holds zero.\nPrices are assumptions without a source, and no result of one mode is compared with another's.\n\n${parts.filter(Boolean).join('\n')}`;
}

const quoted = (text) => (/[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text);
export const toCsv = (rows) => `${['area', ...COLUMNS.map(([key]) => key), 'mode', 'clear'].join(',')}\n${rows.map((row) => ['area', ...COLUMNS.map(([key]) => key), 'mode', 'clear'].map((key) => quoted(String(row[key] ?? ''))).join(',')).join('\n')}\n`;
