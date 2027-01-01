// The numbers of one part of the line, as sections to read down: speed, stops, quality, machines. Each has a
// figure that follows what is typed, and one row for each number: a slider that remembers where it is now, and
// the number itself to type. Under a number that money can move stands what that costs. No tabs, nothing twice
// (what belongs where is worked out in bench-model.js).
//
//   sectionsView(part, ctx) → { el, update }   update(): follows a change anywhere on the bench
//     ctx: { sections, refused, typed, made() (draftOf), take(key, text), leave(key), buy(lever), pay(lever, on),
//            form(lever) (its price form, or null), openForm(lever), isPaid(lever), currency, whole, setWhole(on), seconds() }
import { IMPROVEMENTS } from '../../../sim/improvement-groups.js';
import { h, icon } from '../../common/dom.js';
import { buyOf, lockOf, stopsIn, workTime } from './bench-model.js';
import { cash, num } from './sim-model.js';
import { shown, typed } from './versions-model.js';

const wholeNumber = (lever) => ['machines', 'capacity'].includes(lever.field);
const isSpeed = (lever) => /^(pace|check):/.test(lever.field);
const withUnit = (lever, value) => `${shown(lever, value)}${lever.unit ? ` ${lever.unit}` : ''}`;
const inMinutes = (lever, value) => (lever.unit === 's' && value >= 120 ? ` (${num(value / 60, value % 60 ? 1 : 0)} min)` : '');
const inside = (lever, value) => Math.min(lever.max ?? Infinity, Math.max(lever.min ?? -Infinity, value));
/** A value on the lever's own step and inside its bounds. */
function onStep(lever, value) {
  const step = lever.step / (lever.scale ?? 1);
  return Number((Math.round(inside(lever, value) / step) * step).toFixed(6));
}

/** Where a slider starts and ends: wide enough to try things, narrow enough to aim; typing goes further. */
function reachOf(lever) {
  const now = lever.value;
  if (lever.max != null && lever.max / Math.max(lever.min || 1, 1e-6) <= 20) return [lever.min, lever.max];
  if (lever.scale) return [lever.min ?? 0, inside(lever, Math.max(0.1, now * 3))];
  if (!(now > 0)) return [lever.min ?? 0, inside(lever, 10)];
  if (wholeNumber(lever)) return [lever.min ?? 1, inside(lever, Math.max(12, now * 3))];
  return [inside(lever, now * 0.25), inside(lever, now * (lever.buyTo > now * 2 ? 3 : 2))];
}

/** What stands under a number's name: what it is now, in terms that mean something. */
function nowOf(lever, to) {
  if (isSpeed(lever) && lever.seconds) return to === lever.value ? `Works ${seconds(lever.seconds)} on each unit` : `${seconds(lever.seconds)} → ${seconds(lever.seconds / to)} on each unit`;
  if (lever.value === null || lever.value === undefined) return 'Not set yet';
  const together = lever.field === 'machines' && lever.step > 1 ? `, built together: each copy adds ${lever.step}` : '';
  return `Now ${withUnit(lever, lever.value)}${inMinutes(lever, lever.value)}${together}`;
}

/** What is for sale on a number, in words that say what you get. */
function offerOf(lever) {
  const { upgrade, buyTo } = lever;
  const to = withUnit(lever, buyTo);
  const time = lever.unit === 's' && buyTo >= 120 ? `${num(buyTo / 60, buyTo % 60 ? 1 : 0)} min` : to;
  return { robot: `A robot ${to} as fast`, camera: `Checks ${to} as fast`, machine: buyTo - lever.value === 1 ? 'One more machine' : `${buyTo - lever.value} more machines`, buffer: `${buyTo - lever.value} more places`, reliable: `Parts that run ${time}`, repair: `Repairs in ${time}`, tooling: `Tooling with ${to} scrap` }[upgrade.kind] ?? upgrade.name;
}
const seconds = (value) => `${num(value, Math.abs(value - Math.round(value)) < 0.05 ? 0 : 1)} s`;

// ---------- one number ----------

function row(lever, ctx) {
  const { key } = lever;
  const label = `${lever.name}${lever.cause ? ` (${lever.cause})` : ''} at ${lever.code}`;
  const box = h('div', { class: 'bv', 'data-lever': key });
  const about = h('small');
  const said = h('p', { class: 'bv-problem', role: 'alert', hidden: true });
  const back = h('button', { type: 'button', class: 'bv-tag', title: 'Back to what it is now', onclick: () => { ctx.leave(key); show(''); } });
  const cost = h('div', { class: 'bv-cost' });
  const valueNow = () => { const text = ctx.typed[key]; if (text === undefined || String(text).trim() === '') return lever.value; return typed(lever, text).to ?? lever.value; };
  const take = (text) => ctx.take(key, text);
  const head = h('div', { class: 'bv-head' }, h('b', {}, lever.name), about, back);

  const [low, high] = lever.value === null || lever.value === undefined ? [null, null] : reachOf(lever);
  const at = (value) => Math.min(1, Math.max(0, (value - low) / (high - low || 1)));
  const input = h('input', { type: 'text', inputmode: 'decimal', value: ctx.typed[key] ?? '', placeholder: String(shown(lever)), 'aria-label': label, oninput: (event) => { take(event.target.value); slide(); } });
  const range = low === null ? null : h('input', {
    type: 'range', min: String(low), max: String(high), step: wholeNumber(lever) ? String(lever.step ?? 1) : 'any', 'aria-label': `${label}, slider`,
    oninput: (event) => {
      // Near where it is now, and near what its price is for, the slider holds on.
      const raw = Number(event.target.value);
      const hold = wholeNumber(lever) ? undefined : [lever.value, lever.buyTo].find((stop) => stop != null && Math.abs(at(raw) - at(stop)) < 0.012);
      const value = hold ?? onStep(lever, raw);
      const text = value === lever.value ? '' : String(shown(lever, value));
      input.value = text;
      take(text);
      slide(false);
    },
  });
  const slide = (move = true) => {
    if (!range) return;
    const value = valueNow();
    if (move) range.value = String(value);
    range.setAttribute('aria-valuetext', withUnit(lever, value));
    range.parentElement?.style.setProperty('--at', at(value));
  };
  const show = (text) => { input.value = text; slide(); };
  const nudge = (way) => {
    const step = wholeNumber(lever) ? lever.step ?? 1 : Math.max(lever.step / (lever.scale ?? 1), Math.abs(lever.value ?? 0) * 0.1);
    const value = onStep(lever, valueNow() + way * step);
    const text = value === lever.value ? '' : String(shown(lever, value));
    take(text);
    show(text);
  };
  const by = wholeNumber(lever) || !lever.value ? 'one step' : '10 %';
  const press = (way, name) => h('button', { type: 'button', title: `${way < 0 ? 'Less' : 'More'}, by ${by}`, 'aria-label': `${way < 0 ? 'Less' : 'More'}: ${label}, by ${by}`, onclick: () => nudge(way) }, icon(name, 15));
  const controls = [range && press(-1, 'minus'), range, input, range && press(1, 'plus')].filter(Boolean);
  box.append(...[head,
    range && h('div', { class: 'bv-slide', style: { '--now': at(lever.value), '--at': 0 } }, range, h('i', { 'aria-hidden': 'true' })),
    h('div', { class: 'bv-set' }, range && controls[0], h('label', {}, input, lever.unit && h('span', {}, lever.unit)), range && controls.at(-1)),
    said, lever.upgrade && cost].filter(Boolean));
  slide();

  const update = () => {
    const { changes, problems } = ctx.made();
    const change = changes.find((item) => item.key === key);
    const to = change?.to ?? lever.value;
    const lock = lockOf(lever, changes);
    box.classList.toggle('is-changed', Boolean(change));
    box.classList.toggle('is-locked', Boolean(lock));
    controls.forEach((control) => { control.disabled = Boolean(lock) && !change; });
    about.textContent = lock && !change ? lock : nowOf(lever, to);
    const share = change && lever.value ? ((to - lever.value) / lever.value) * 100 : null;
    back.hidden = !change;
    back.replaceChildren(share !== null && Math.abs(share) >= 0.5 ? `${share > 0 ? '+' : '−'}${num(Math.abs(share), 0)} %` : 'Changed', icon('rotate-ccw', 12));
    said.hidden = !problems[key];
    said.textContent = problems[key] ?? '';
    if (lever.upgrade) {
      const locked = Boolean(lock) && !change;
      const state = locked ? 'locked' : `${change?.buy ?? 'no'}:${Boolean(change?.bought)}:${change?.buy === 'other' ? to : ''}:${ctx.isOpen(lever)}`;
      if (cost.dataset.state !== state) { cost.dataset.state = state; cost.replaceChildren(...(locked ? [] : costOf(lever, change, ctx, (text) => { take(text); show(text); }))); }
    }
  };
  return { el: box, update };
}

/** What money does to this number: the upgrade for sale, its price once chosen, or that the price is for another value. */
function costOf(lever, change, ctx, set) {
  const { upgrade, buyTo } = lever;
  const price = cash(upgrade.price, ctx.currency);
  const guess = upgrade.assumed ? h('em', { class: 'is-guess', title: 'A guess until you write where the price comes from' }, 'assumed') : h('em', { title: upgrade.source }, 'your price');
  const group = h('span', { class: `bv-group is-${lever.group}` }, IMPROVEMENTS.find((item) => item.id === lever.group)?.name);
  const edit = (text) => h('button', { type: 'button', class: 'sw-link', 'aria-expanded': String(ctx.isOpen(lever)), 'aria-label': `${text}: ${upgrade.name}`, onclick: () => ctx.openForm(lever) }, text);
  const buy = change ? buyOf(lever, change.to) : 'no';
  const form = ctx.isOpen(lever) && ctx.form(lever, change?.to ?? null);
  const line = buy === 'same'
    ? [h('label', { class: 'bv-pay' }, h('input', { type: 'checkbox', checked: change.bought, onchange: (event) => ctx.pay(lever, event.target.checked) }), h('span', {}, 'Count its price: ', h('b', {}, price))), guess, edit('Edit price'), group]
    : buy === 'other'
      ? [h('span', {}, lever.upgrade.amountAbout ? `No price for this yet: ${price} is for ${withUnit(lever, buyTo)}` : `Runs without a price: ${price} is for one more machine`), upgrade.amountAbout && edit('Set its price'), group]
      : [h('button', { type: 'button', class: 'bv-buy', title: upgrade.name, onclick: () => { ctx.buy(lever); set(String(shown(lever, buyTo))); } }, icon('plus', 13), offerOf(lever), h('b', {}, price)), guess, group];
  return [h('div', { class: 'bv-cost-line' }, line.filter(Boolean)), form].filter(Boolean);
}

// ---------- a section ----------

const FIGURES = {
  speed(part, ctx) {
    const { now, then } = workTime(part, ctx.made().changes);
    const share = then / Math.max(now, then);
    return { value: seconds(then), text: Math.abs(now - then) < 0.05 ? 'a unit' : `a unit, now ${seconds(now)}`, art: h('div', { class: 'bs-time' }, h('i', { style: { '--w': now / Math.max(now, then) } }), h('i', { class: 'is-then', style: { '--w': share } })) };
  },
  stops(part, ctx) {
    const shift = ctx.seconds();
    const all = stopsIn(part, ctx.value, shift).filter((stop) => !stop.inBreak);
    const minutes = all.reduce((sum, stop) => sum + stop.minutes, 0);
    const count = all.reduce((sum, stop) => sum + stop.count, 0);
    // One mark for each stop to expect, as wide as it is long.
    const marks = all.flatMap((stop, k) => {
      const n = Math.min(40, Math.max(1, Math.round(stop.count)));
      return Array.from({ length: n }, (_, i) => ({ at: ((i + 0.5) / n + k * 0.11) % 1, wide: (stop.minutes * 60) / n / shift }));
    });
    return {
      value: `${num(minutes, minutes < 10 ? 1 : 0)} min`, text: `standing still, in about ${num(count, count < 10 ? 1 : 0)} stops, if it works all shift`,
      art: h('div', { class: 'bs-shift' }, marks.map(({ at, wide }) => h('i', { style: { left: `${at * 100}%`, width: `max(3px, ${wide * 100}%)` } }))),
    };
  },
  quality(part, ctx) {
    const rate = ctx.value('scrapRate') * 100;
    return { value: `${num(rate, rate % 1 ? 1 : 0)} %`, text: 'of the units scrapped', art: h('div', { class: 'bs-units' }, Array.from({ length: 50 }, (_, i) => h('i', { class: i < Math.round(rate / 2) || (i === 0 && rate > 0) ? 'is-bad' : '' }))) };
  },
  machines(part, ctx) {
    const [now, then] = [part.fields.find((field) => field.field === 'machines').value, Math.max(1, Math.round(ctx.value('machines')))];
    return { value: String(then), text: then === 1 ? 'machine' : 'machines side by side', art: h('div', { class: 'bs-machines' }, Array.from({ length: Math.min(6, Math.max(now, then)) }, (_, i) => h('i', { class: i >= then ? 'is-gone' : i >= now ? 'is-new' : '' }, icon('factory', 20)))) };
  },
  places(part, ctx) {
    const [now, then] = [part.fields[0].value, Math.max(1, Math.round(ctx.value('capacity')))];
    return { value: String(then), text: then === 1 ? 'place' : 'places', art: h('div', { class: 'bs-places' }, Array.from({ length: Math.min(then, 60) }, (_, i) => h('i', { class: i >= now ? 'is-new' : '' }))) };
  },
  time(part, ctx) {
    const [hours, rest] = [ctx.value('lengthHours'), ctx.value('breakMinutes') / 60];
    const work = Math.max(0, hours - rest);
    return { value: `${num(work, work % 1 ? 1 : 0)} h`, text: 'of work in a shift', art: h('div', { class: 'bs-day' }, h('i', { style: { flexGrow: work / 2 } }), rest > 0 && h('i', { class: 'is-rest', title: 'Break', style: { flexGrow: rest } }), h('i', { style: { flexGrow: work / 2 } }), h('i', { class: 'is-off', style: { flexGrow: Math.max(0, 12 - hours) } })) };
  },
};

/** What kind of stop it is, as the line's documents have it: that is a fact of the machine, not a setting. */
const stopKind = (when) => (when.value === 'unplanned'
  ? { id: 'random', name: 'Random failure', icon: 'zap', about: 'It comes by surprise, at another moment in each of the 30 runs' }
  : { id: 'planned', name: 'Planned maintenance', icon: 'wrench', about: 'Work on the machine that somebody plans' });

/** Planned maintenance can wait for the break, when the station stands still anyway. */
function breakSwitch(when, ctx, updates) {
  const input = h('input', { type: 'checkbox', role: 'switch', onchange: (event) => { const to = event.target.checked ? 'break' : 'due'; ctx.take(when.key, to === when.value ? '' : to); } });
  const box = h('label', { class: 'bv bs-break', 'data-lever': when.key }, h('span', {}, h('b', {}, 'Do it during the break'), h('small', {}, 'The station stands still then anyway')), input);
  updates.push(() => {
    const changed = ctx.made().changes.some((change) => change.key === when.key);
    input.checked = ctx.value(when.field) === 'break';
    box.classList.toggle('is-changed', changed);
  });
  return box;
}

function rowsOf(section, ctx, updates) {
  const add = (lever) => { const made = row(lever, ctx); updates.push(made.update); return made.el; };
  if (section.id === 'stops') {
    return [...Map.groupBy(section.levers, (lever) => lever.field.split(':')[1]).values()].map((levers) => {
      const when = levers.find((lever) => lever.choices);
      const kind = when && stopKind(when);
      return h('div', { class: 'bs-cause' },
        h('header', {}, h('h4', {}, levers[0].cause), kind && h('span', { class: `bs-kind is-${kind.id}`, title: kind.about }, icon(kind.icon, 13), kind.name)),
        levers.filter((lever) => lever !== when).map(add),
        kind?.id === 'planned' && breakSwitch(when, ctx, updates));
    });
  }
  if (section.id !== 'speed') return section.levers.map(add);
  const whole = section.levers.filter((lever) => lever.field.startsWith('phase:'));
  const machines = section.levers.filter((lever) => !whole.includes(lever));
  if (!machines.length) return whole.map(add);
  // The station's time and its machines' speeds are the same seconds: one or the other is set, never both.
  const pick = h('div', { class: 'sw-pick', role: 'group', 'aria-label': 'What to make faster' }, [[false, 'Machine by machine'], [true, 'The whole station at once']].map(([on, text]) => h('button', { type: 'button', 'aria-pressed': String(ctx.whole === on), onclick: () => ctx.setWhole(on) }, text)));
  if (ctx.whole) return [pick, ...whole.map(add)];
  const main = machines.filter((lever, i) => i < 5 && (i < 2 || lever.upgrade || lever.seconds >= 0.1 * whole[0].value || ctx.typed[lever.key]));
  const rest = machines.filter((lever) => !main.includes(lever));
  return [pick, ...main.map(add), rest.length > 0 && h('details', { class: 'bs-more', open: rest.some((lever) => ctx.typed[lever.key]) }, h('summary', {}, icon('chevron-down', 15), `${rest.length} more, with little to gain`), rest.map(add))];
}

export function sectionsView(part, ctx) {
  const updates = [];
  const el = h('div', { class: 'bs-all', id: 'im-fields' }, ctx.sections.map((section) => {
    const figure = h('div', { class: 'bs-figure' });
    updates.push(() => { const { value, text, art } = FIGURES[section.id](part, ctx); figure.replaceChildren(h('strong', {}, value), h('span', {}, text), art); });
    const refused = section.id === 'speed' && ctx.refused.length > 0;
    return h('section', { class: `bs is-${section.id}`, 'aria-label': section.name },
      h('header', {}, h('div', {}, h('h3', {}, icon(section.icon, 18), section.name), h('p', {}, section.about), figure)),
      h('div', { class: 'bs-rows' }, rowsOf(section, ctx, updates),
        refused && h('details', { class: 'bs-more' }, h('summary', {}, icon('chevron-down', 15), `${ctx.refused.length} can't be bought here`), h('ul', {}, ctx.refused.map((item) => h('li', {}, h('b', {}, item.name), h('p', {}, item.problem)))))));
  }));
  return { el, update: () => updates.forEach((update) => update()) };
}
