// The numbers of one part of the line, as controls to set by hand: a slider that remembers where it is
// now, two buttons, and the number itself to type. They come in kinds (speed, stops, quality, size),
// one kind open at a time, so that a station with a dozen numbers still reads at one look.
//
//   KINDS, kindsOf(part)                   the kinds a part has, each with its fields
//   valuesView(part, ctx)                  the open kind's controls; ctx: { typed, changesOf, take, leave }
import { h, icon } from '../../common/dom.js';
import { shown, typed } from './versions-model.js';

export const KINDS = [
  { id: 'speed', name: 'Speed', icon: 'gauge', about: 'How long the work takes', has: (field) => /^(phase|step|pace):/.test(field) },
  { id: 'stops', name: 'Stops', icon: 'wrench', about: 'How often it breaks, and for how long', has: (field) => /^(mtbf|mttr|timing):/.test(field) },
  { id: 'quality', name: 'Quality', icon: 'shield-check', about: 'What is scrapped', has: (field) => field === 'scrapRate' },
  { id: 'size', name: 'Size', icon: 'layers', about: 'How much it can take at once', has: (field) => ['machines', 'capacity'].includes(field) },
  { id: 'power', name: 'Power', icon: 'zap', about: 'The electricity it uses', has: (field) => field === 'powerKw' },
  { id: 'time', name: 'Time', icon: 'clock', about: 'How long the shift is', has: (field) => ['lengthHours', 'breakMinutes'].includes(field) },
];

export const kindsOf = (part) => {
  const kinds = KINDS.map((kind) => ({ ...kind, fields: part.fields.filter((field) => kind.has(field.field)) }));
  // A number of a kind not known here is still shown.
  const known = new Set(kinds.flatMap((kind) => kind.fields));
  const other = part.fields.filter((field) => !known.has(field));
  return [...kinds, { id: 'other', name: 'Other', icon: 'sliders-horizontal', about: 'What else can change', fields: other }].filter((kind) => kind.fields.length);
};

export const written = (field, value) => (field.choices ? field.choices.find(([id]) => id === value)?.[1] ?? '' : `${shown(field, value)}${field.unit ? ` ${field.unit}` : ''}`);

/** Beside a control the unit is short: a speed is '×', and what a long time is in minutes is said too. */
const unitOf = (field) => (field.field.startsWith('pace:') ? '×' : field.unit);
const nowOf = (field) => (field.field.startsWith('pace:') ? 'now 1 ×' : `now ${written(field, field.value)}${field.unit === 's' && field.value >= 120 ? `, ${Number((field.value / 60).toFixed(1))} min` : ''}`);

const whole = (field) => ['machines', 'capacity'].includes(field.field);
const inside = (field, value) => Math.min(field.max ?? Infinity, Math.max(field.min ?? -Infinity, value));
/** A value on the field's own step and inside its bounds. */
function onStep(field, value) {
  const step = field.step / (field.scale ?? 1);
  return Number((Math.round(inside(field, value) / step) * step).toFixed(6));
}

/** Where a slider starts and ends: wide enough to try things, narrow enough to aim; typing goes further. */
export function reachOf(field) {
  const now = field.value;
  if (field.max != null && field.max / Math.max(field.min || 1, 1e-6) <= 20) return [field.min, field.max];
  if (field.scale) return [field.min ?? 0, inside(field, Math.max(0.1, now * 3))];
  if (!(now > 0)) return [field.min ?? 0, inside(field, 10)];
  if (whole(field)) return [field.min ?? 1, inside(field, Math.max(12, now * 3))];
  return [inside(field, now * 0.25), inside(field, now * 2)];
}

function control(part, field, ctx, name = field.label) {
  const key = `${part.target}|${field.field}`;
  const label = `New ${field.label} of ${part.code}`;
  const box = h('div', { class: `bv${field.choices ? ' is-choice' : ''}` });
  const said = h('p', { class: 'bv-problem', role: 'alert', hidden: true });
  const tag = h('button', { type: 'button', class: 'bv-tag', title: 'Back to what it is now', onclick: () => { ctx.leave(key); show(''); mark(); } });
  const valueNow = () => { const text = ctx.typed[key]; if (text === undefined || String(text).trim() === '') return field.value; const { to } = typed(field, text); return to ?? field.value; };
  let show = () => {};
  const mark = () => {
    const { changes, problems } = ctx.changesOf();
    const changed = changes.some((change) => change.key === key);
    box.classList.toggle('is-changed', changed);
    const to = valueNow();
    const share = !field.choices && field.value ? ((to - field.value) / field.value) * 100 : null;
    tag.replaceChildren(changed && share !== null && Math.abs(share) >= 0.5 ? `${share > 0 ? '+' : '−'}${Math.abs(share).toFixed(0)} %` : 'Changed', icon('rotate-ccw', 12));
    tag.hidden = !changed;
    said.hidden = !problems[key];
    said.textContent = problems[key] ?? '';
  };
  const take = (text) => { ctx.take(key, text); mark(); };
  const head = h('div', { class: 'bv-head' }, h('b', { title: field.hint ?? null }, name), tag, h('small', {}, field.value === null || field.value === undefined ? 'not set yet' : nowOf(field)));

  if (field.choices) {
    const options = field.choices.map(([id, text]) => h('button', { type: 'button', 'aria-pressed': 'false', onclick: () => { show(id); take(id === field.value ? '' : id); } }, text));
    show = (id) => options.forEach((button, i) => button.setAttribute('aria-pressed', String(field.choices[i][0] === (id || field.value))));
    show(ctx.typed[key]);
    box.append(head, h('div', { class: 'bv-choice', role: 'group', 'aria-label': label }, options), said);
    mark();
    return box;
  }

  const [low, high] = field.value === null || field.value === undefined ? [null, null] : reachOf(field);
  const at = (value) => Math.min(1, Math.max(0, (value - low) / (high - low || 1)));
  const input = h('input', { type: 'text', inputmode: 'decimal', value: ctx.typed[key] ?? '', placeholder: String(shown(field)), 'aria-label': label, oninput: (event) => { take(event.target.value); slide(); } });
  const range = low === null ? null : h('input', {
    type: 'range', min: String(low), max: String(high), step: whole(field) ? '1' : 'any', 'aria-label': `${field.label} of ${part.code}, slider`,
    oninput: (event) => {
      // Near where it is now the slider holds on to it, so that going back is easy.
      const raw = Number(event.target.value);
      const value = !whole(field) && Math.abs(at(raw) - at(field.value)) < 0.012 ? field.value : onStep(field, raw);
      const text = value === field.value ? '' : String(shown(field, value));
      input.value = text;
      take(text);
      slide(false);
    },
  });
  const slide = (move = true) => {
    if (!range) return;
    const value = valueNow();
    if (move) range.value = String(value);
    range.setAttribute('aria-valuetext', written(field, value));
    range.parentElement?.style.setProperty('--at', at(value));
  };
  show = (text) => { input.value = text; slide(); };
  const nudge = (way) => {
    const from = valueNow();
    const step = whole(field) ? 1 : Math.max(field.step / (field.scale ?? 1), Math.abs(field.value ?? 0) * 0.1);
    const value = onStep(field, from + way * step);
    const text = value === field.value ? '' : String(shown(field, value));
    show(text);
    take(text);
  };
  const by = whole(field) || !field.value ? 'one step' : '10 %';
  const press = (way, name) => h('button', { type: 'button', title: `${way < 0 ? 'Less' : 'More'}, by ${by}`, 'aria-label': `${way < 0 ? 'Less' : 'More'}: ${field.label} of ${part.code}, by ${by}`, onclick: () => nudge(way) }, icon(name, 15));
  box.append(head,
    h('div', { class: 'bv-set' }, range && press(-1, 'minus'), h('label', {}, input, unitOf(field) && h('span', {}, unitOf(field))), range && press(1, 'plus')),
    range && h('div', { class: 'bv-slide', style: { '--now': at(field.value), '--at': 0 } }, range, h('i', { 'aria-hidden': 'true' })),
    said);
  slide();
  mark();
  return box;
}

export function valuesView(part, kind, ctx) {
  // What stops it: one block for each cause, with its three numbers beside each other.
  if (kind.id === 'stops') {
    const causes = new Map();
    kind.fields.forEach((field) => { const n = field.field.split(':')[1]; causes.set(n, [...(causes.get(n) ?? []), field]); });
    const names = { mtbf: 'Runs this long between stops', mttr: 'Each stop lasts', timing: 'It happens' };
    return h('div', { class: 'bv-causes' }, [...causes.values()].map((fields) => h('section', { class: 'bv-cause' },
      h('h4', {}, icon('triangle-alert', 15), fields[0].label.split(':')[0]),
      h('div', {}, fields.map((field) => control(part, field, ctx, names[field.field.split(':')[0]]))))));
  }
  const name = (field) => (field.field.startsWith('pace:') ? field.label.replace(/^Speed of the /, '').replace(/^./, (c) => c.toUpperCase()) : field.label);
  return h('div', { class: 'bv-grid' }, kind.fields.map((field) => control(part, field, ctx, name(field))));
}
