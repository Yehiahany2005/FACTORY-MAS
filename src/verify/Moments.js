/*
 * When to take the reviewer's pictures (docs/planning/Documents and ReviewFixer Improvements.md, 2.2).
 * The document says what must be seen; the station itself, played once by the measurements, says when
 * that is. A document's own seconds were planned before the station existed, and a station that is two
 * seconds late showed the wrong step in every picture.
 *
 *   realTime(spec, timeline, planned)       → the second at which the station really is where the
 *                                           document's plan is at `planned`
 *   picturePlan(spec, measured, options)    → { criteria, small, suspicions }
 *        criteria     [{ id, text, times, views }]: the document's looks, each at its real moment
 *        small        [{ id, step, name, time, part, focus, near, says }]: hand-overs as three small
 *                     pictures (before, during, after), other steps of the timetable at their end
 *        suspicions   [{ id, time, focus, what }]: where a measurement was close to a fault
 *
 * `timeline`: [{ id, label, from, to }] (agent/review/timetable-watch.mjs); `id` is the document's step.
 */
import { movesOf, tracksMovement } from '../spec/checkMovement.js';
import { timetableOf } from '../spec/timetable.js';

const round = (value) => Math.round(value * 10) / 10;
/** Seconds between two moments that count as one picture. */
const SAME = 0.4;

/** The document's plan of one unit: [{ id, from, to }], the steps outside the usual cycle left out. */
function planOf(spec) {
  let at = 0;
  return spec.process.steps.filter(({ onlyFor }) => !onlyFor).map(({ id, duration }) => ({ id, from: at, to: (at += duration) }));
}

export function realTime(spec, timeline, planned) {
  const known = (timeline ?? []).filter(({ id }) => id);
  if (!known.length) return planned;
  const plan = planOf(spec);
  const cycle = plan.at(-1)?.to ?? 0;
  const unit = cycle ? Math.min(Math.floor((planned - 1e-6) / cycle), 9) : 0;
  const inUnit = planned - Math.max(0, unit) * cycle;
  const step = plan.find(({ from, to }) => inUnit >= from - 1e-6 && inUnit <= to + 1e-6);
  if (!step) return planned;
  const times = known.filter(({ id }) => id === step.id);
  const spell = times[Math.max(0, unit)] ?? times.at(-1);
  if (spell) return round(spell.from + ((inUnit - step.from) / Math.max(step.to - step.from, 0.01)) * (spell.to - spell.from));
  // The station shows this step under names of its own: measured from the nearest step before it that it does show.
  const before = plan.slice(0, plan.indexOf(step)).reverse().map((one) => ({ one, seen: known.filter(({ id }) => id === one.id)[Math.max(0, unit)] })).find(({ seen }) => seen);
  return before ? round(before.seen.to + (inUnit - before.one.to)) : planned;
}

/** Whether a step hands the product over: something else holds it afterwards. */
const handsOver = ({ heldBy }) => { const [a, b] = [heldBy.start, heldBy.end]; return a.length !== b.length || a.some((id) => !b.includes(id)); };

export function picturePlan(spec, measured, { criteria = spec.acceptance.filter(({ checkedBy }) => checkedBy === 'reviewer'), strips = 4, ends = 4, suspicions = 3 } = {}) {
  const timeline = measured?.timeline ?? [];
  const last = timeline.at(-1)?.to ?? Infinity;
  const looks = criteria.map((criterion) => ({ ...criterion, times: [...new Set(criterion.times.map((time) => Math.min(realTime(spec, timeline, time), last)))].sort((a, b) => a - b) }));
  const small = [];
  if (Array.isArray(spec?.process?.steps) && tracksMovement(spec)) {
    const { moves } = movesOf(spec);
    const says = timetableOf(spec);
    const taken = (time) => small.some((one) => Math.abs(one.time - time) < SAME);
    const add = (step, i, time, part) => {
      if (taken(time)) return;
      const { what, from, to } = moves[i];
      const near = part === 'before' ? from : part === 'during' ? from.map((value, axis) => (value + to[axis]) / 2) : to;
      small.push({ id: `${step.id}-${part}`, step: step.id, name: step.name, time: round(time), part, focus: what, near, says: says[i].says.join(' ') });
    };
    const shown = spec.process.steps.map((step, i) => ({ step, i, move: moves[i], spell: timeline.find(({ id }) => id === step.id) })).filter(({ move, spell }) => move && spell);
    // The steps in which most happens first: where the product changes hands, then the longest ways.
    const way = ({ from, to }) => Math.hypot(...to.map((value, axis) => value - from[axis]));
    const moving = shown.filter(({ move }) => handsOver(move) || way(move) > 0.05).sort((a, b) => Number(handsOver(b.move)) - Number(handsOver(a.move)) || way(b.move) - way(a.move));
    moving.slice(0, strips).sort((a, b) => a.i - b.i).forEach(({ step, i, spell }) => {
      add(step, i, spell.from + 0.05, 'before');
      add(step, i, (spell.from + spell.to) / 2, 'during');
      add(step, i, spell.to - 0.05, 'after');
    });
    // The rest at its end, unless a look or a strip already shows that moment.
    const seen = looks.flatMap(({ times }) => times);
    shown.filter((one) => !moving.slice(0, strips).includes(one)).filter(({ spell }) => !seen.some((time) => time >= spell.from && time <= spell.to)).slice(0, ends).forEach(({ step, i, spell }) => add(step, i, Math.max(spell.from, spell.to - 0.1), 'end'));
    small.sort((a, b) => a.time - b.time);
  }
  // Not sure, or close to a fault: an eye decides. What is confirmed is settled and needs no picture.
  const close = (measured?.findings ?? []).filter(({ confirmed, kind }) => !confirmed && ['through', 'size', 'floating'].includes(kind)).slice(0, suspicions)
    .map((one, n) => ({ id: `suspicion-${n + 1}`, time: Math.min(one.time ?? 5, last), focus: one.where.split(' › ').at(-1), what: one.what }));
  return { criteria: looks, small, suspicions: close };
}
