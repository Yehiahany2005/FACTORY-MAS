// "Where does this number come from?" and the matching report, in words. Plain functions, no page:
// the server's records (agent/sim/source.mjs, agent/sim/layout-diff.mjs) in, texts out.
import { num } from './sim-model.js';

const s = (n) => (n === 1 ? '' : 's');

/** Started = finished good + scrapped + still in the line, over every run of the result. */
export function balanceText(units, runs = 1) {
  if (!units) return null;
  const before = units.before ? `${num(units.before)} in the line at the start + ` : '';
  return `${before}${num(units.started)} started = ${num(units.good)} finished good + ${num(units.scrapped)} scrapped + ${num(units.inLine)} still in the line${runs > 1 ? `, over the ${runs} shifts` : ''}`;
}

/** The rows of a source: [name, text]. */
export function sourceRows(source) {
  const { version, seeds, shift, units } = source;
  const changes = Object.keys(source.configuration.set).length;
  return [
    ['Line version', `${version.name}${source.documentRevision ? `, documents at revision ${source.documentRevision}` : ''} (${source.line})`],
    ['Configuration', `${source.configuration.name}${changes ? `: ${changes} number${s(changes)} changed` : ''}`],
    ['Mode', seeds ? 'Random shifts, each on its own seed' : 'One exact shift, worked out from the averages'],
    ['Seeds', seeds ? `${seeds.first} to ${seeds.last} (${seeds.count} shifts)` : 'None: every run of it is the same'],
    ['Shift', `${num(shift.lengthHours, Number.isInteger(shift.lengthHours) ? 0 : 1)} h, ${num(shift.plannedMinutes)} working minutes, ${shift.breaks || 'no'} break${s(shift.breaks)}, starts ${shift.start}`],
    ['Units', balanceText(units, seeds?.count)],
    ['Run', source.run],
    ['Model', `${source.model}, ${source.runsIn === 'local' ? 'run on this computer' : 'run in the sandbox'}`],
    ['Code', source.commit ? `commit ${source.commit}${source.changed ? ', with changes not committed yet' : ''}` : 'no git here'],
    ['Kept in', source.file],
  ].filter(([, text]) => text);
}

/** What running it again showed, or null when nobody has. */
export function recheckText(checked) {
  if (!checked) return null;
  return checked.same ? { ok: true, text: 'Run again: every number came out the same.' }
    : { ok: false, text: `Run again: it gave other numbers${checked.differences?.length ? ` (${checked.differences[0]})` : ''}.` };
}

export const PICTURES = [['document', 'Documents'], ['params', 'Parameters'], ['simpy', 'SimPy run'], ['scene', '3D']];

const said = (value) => (value === undefined ? '' : value === null ? 'missing' : Array.isArray(value) ? (value.length ? value.map((item) => item ?? 'missing').join(', ') : 'none') : String(value));

/** The matching report as groups of rows, what doesn't match first. */
export function matchGroups(report) {
  if (!report?.rows?.length) return [];
  const names = [...new Set(report.rows.map((row) => row.group))];
  return names.map((name) => {
    const rows = report.rows.filter((row) => row.group === name).map((row) => ({ what: row.what, ok: row.ok, cells: PICTURES.map(([key]) => said(row[key])) }));
    return { name, bad: rows.filter((row) => !row.ok).length, rows: rows.sort((a, b) => Number(a.ok) - Number(b.ok)) };
  });
}

export function matchVerdict(report) {
  if (!report) return null;
  if (report.error) return { ok: false, text: `The comparison didn't finish: ${report.error}` };
  const { mismatches, rows, checked } = report;
  return mismatches ? { ok: false, text: `${mismatches} of ${rows.length} comparisons don't match, across ${checked}.` }
    : { ok: true, text: `All ${rows.length} comparisons match, across ${checked}.` };
}
