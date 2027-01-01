// What the Versions page shows, worked out from the build's `versions` (agent/server/versions.mjs
// versionsView). Plain functions, no page: the view is versions-view.js.
import { cash, num, pct, signed } from './sim-model.js';

/** What a change asks for, in words. */
export const LABELS = {
  ready: { text: 'Ready now', icon: 'zap', hint: 'New numbers: the simulation runs again, nothing is built.' },
  scene: { text: 'Updates the scene', icon: 'boxes', hint: 'The program writes the line\'s 3D files again; no agent is needed.' },
  build: { text: 'Needs a station build', icon: 'hammer', hint: 'A builder makes the station before the version can be tested.' },
  sim: { text: 'Simulation only', icon: 'activity', hint: 'The simulation can try it, but the 3D line can\'t show it yet: it can\'t become a version.' },
  no: { text: 'Not possible', icon: 'circle-x', hint: 'This line can\'t have it.' },
};

/** What a draft waits for: 'busy', 'decide', 'change', 'fix', 'build', 'test' or 'keep'. */
export function nextOf(draft) {
  if (!draft) return null;
  if (draft.status !== 'editing') return 'busy';
  if (draft.proposal) return 'decide';
  if (!draft.steps.length) return 'change';
  if (draft.problems.length) return 'fix';
  if (draft.waiting.length) return 'build';
  return draft.test?.status === 'passed' && draft.test.revision === draft.revision ? 'keep' : 'test';
}

/** A field's value as the form shows it (a scrap rate of 0.05 is 5), and back again. */
export const shown = (field, value = field.value) => (value === null || value === undefined ? '' : field.choices ? value : Number((value * (field.scale ?? 1)).toFixed(4)));
export function typed(field, text) {
  if (field.choices) return { to: text };
  const value = Number(String(text).trim().replace(',', '.'));
  if (String(text).trim() === '' || !Number.isFinite(value)) return { problem: 'Write the new value as a number.' };
  return { to: Number((value / (field.scale ?? 1)).toFixed(6)) };
}

const WRITE = {
  units: (value) => num(value, Math.abs(value) < 100 ? 1 : 0),
  '1/h': (value) => num(value, 1),
  '%': (value) => pct(value),
  s: (value) => (Math.abs(value) < 60 ? `${num(value, 1)} s` : `${num(value / 60, 1)} min`),
  money: (value, currency) => cash(value, currency),
};
/** Fewer of these is better. */
const LESS = new Set(['scrap', 'leadTimeMean', 'wipMean']);

/**
 * A version beside the one it was made from, each run 30 times on the same luck.
 * → { bottleneck, rows: [{ key, name, before, after, difference, tone, range }] } or null
 */
export function compareRows(compare) {
  if (!compare) return null;
  const rows = compare.rows.map(({ key, name, unit, before, after }) => {
    const write = (value) => WRITE[unit](value, compare.currency ?? 'EUR');
    const change = after.mean - before.mean;
    const apart = after.low > before.high || after.high < before.low;
    const difference = Math.abs(change) < 1e-9 ? 'the same' : unit === '%' ? `${signed(change * 100, 1)} points` : `${change > 0 ? '+' : '−'}${write(Math.abs(change))}`;
    return {
      key, name, before: write(before.mean), after: write(after.mean), difference,
      // Ranges that overlap don't show a real difference.
      tone: !apart ? 'same' : (change > 0) !== LESS.has(key) ? 'better' : 'worse',
      range: [before, after].map((stats) => `${write(stats.low)} to ${write(stats.high)}`),
    };
  });
  return { bottleneck: compare.bottleneck, rows };
}

/** The parts of the form: every station, belt and the line, each with its fields. */
export const partOf = (options, target) => options.find((row) => row.target === target) ?? options[0] ?? null;

/** Whether a version can be made the default, and what the button says. */
export const nameOf = (list, n) => (n === 1 ? 'the original' : list.find((item) => item.n === n)?.name.toLowerCase() ?? `version ${n}`);

/** What best shows a version: the 'product' when that changed, the one station it is about ('st2'), or the whole 'line'. */
export function sceneOf({ documents = [] }) {
  if (!documents.length) return 'line';
  if (documents.some((text) => /^(Line: )?Products? \u203a/.test(text))) return 'product';
  const codes = new Set(documents.map((text) => text.match(/^ST\d+(?=:)/)?.[0] ?? null));
  const [code] = codes;
  return codes.size === 1 && code ? code.toLowerCase() : 'line';
}

/** A line of the documents that changed: where it stands, and what it said before and says now. */
export function splitChange(text) {
  const [, where, from, to] = text.match(/^(.*?): "(.*)" → "(.*)"$/s) ?? text.match(/^(.*): (.+?) → (.+)$/s) ?? [];
  return where ? { where, from, to } : { where: null, from: null, to: text };
}
