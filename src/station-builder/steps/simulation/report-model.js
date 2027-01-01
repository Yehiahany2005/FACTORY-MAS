// What the Analyst's report shows beside its words, worked out without any page code: its options as
// gains on one scale, which option each paragraph is about, and the figure that stands on top. Every
// number is one of `compact` (agent/sim/analyst.mjs compactResults), which the report was written from.
import { cash, markUnknown, num, signed, signedCash } from './sim-model.js';

/** What a report can be measured by. `up`: more of it is better. */
const METRICS = {
  output: { name: 'good units a shift', up: true, say: (v) => num(v, 1), by: (v) => signed(v) },
  profit: { name: 'profit a shift', up: true, say: (v, c) => cash(v, c), by: (v, c) => signedCash(v, c) },
  contribution: { name: 'contribution a shift', up: true, say: (v, c) => cash(v, c), by: (v, c) => signedCash(v, c) },
  leadTimeMean: { name: 'time in the line', up: false, say: (v) => `${num(v / 60, 1)} min`, by: (v) => `${signed(v / 60)} min` },
};

/** What the plan asked about first, when it can be drawn; good units otherwise. */
export const metricOf = (plan) => (METRICS[plan?.kpis?.[0]] ? plan.kpis[0] : 'output');

/** A paired difference in words and with its verdict: better, worse, or same when its range includes 0. */
function difference(key, scenario, base, currency) {
  const gain = scenario.vsBase?.[key];
  const metric = METRICS[key];
  if (!gain) return null;
  const clear = gain.low > 0 || gain.high < 0;
  return {
    key, name: metric.name, before: base?.kpis[key]?.mean ?? 0, gain: gain.mean, low: gain.low, high: gain.high,
    text: metric.by(gain.mean, currency), from: metric.say(base?.kpis[key]?.mean, currency), to: metric.say(scenario.kpis[key]?.mean, currency),
    verdict: !clear ? 'same' : (gain.mean > 0) === metric.up ? 'better' : 'worse',
  };
}

const baseCase = (compact) => compact.scenarios.find((item) => item.kind === 'base') ?? compact.scenarios[0];

/** What the plan tried, best first: [{ id, name, main, others, price, assumed, payback, limit, worth, changes }]. */
export function optionsOf(compact, plan) {
  const key = metricOf(plan);
  const base = baseCase(compact);
  const planned = new Map((plan?.scenarios ?? []).map((item) => [item.id, item]));
  return compact.scenarios.filter((item) => !['base', 'reference'].includes(item.kind)).map((item) => ({
    id: item.id, name: item.name, scenario: item, main: difference(key, item, base, compact.currency),
    others: Object.keys(METRICS).filter((other) => other !== key).map((other) => difference(other, item, base, compact.currency)).filter(Boolean),
    price: item.price ?? null, assumed: (planned.get(item.id)?.upgrades ?? []).some((upgrade) => upgrade.assumed),
    payback: item.payback?.shifts ?? null, limit: compact.paybackLimitShifts ?? null, worth: item.worth ?? null, changes: item.changes ?? [],
  })).filter((item) => item.main).sort((a, b) => (b.main.gain - a.main.gain) * (METRICS[key].up ? 1 : -1));
}

/** The option that is open first: worth its price and soonest paid back, else the largest clear gain. */
export function leadOf(options) {
  const better = options.filter((item) => item.main.verdict === 'better');
  const worth = better.filter((item) => item.worth === 'Worth it' && item.payback !== null).sort((a, b) => a.payback - b.payback);
  return worth[0] ?? better[0] ?? options[0] ?? null;
}

/** The least a scale spans, as a share of today's value: an effect of almost nothing must not fill it. */
const LEAST_SPAN = 0.04;
/** One scale for every option: 0 is always on it. → the place of a value, 0 to 100. */
export function scaleOf(options) {
  const values = options.flatMap(({ main }) => [main.gain, main.low, main.high]);
  const [lowest, highest] = [Math.min(0, ...values), Math.max(0, ...values)];
  const room = Math.max(0, LEAST_SPAN * Math.abs(options[0]?.main.before ?? 0) - (highest - lowest)) / 2;
  const [low, high] = [lowest - room, highest + room];
  const span = high - low || 1;
  return (value) => ((value - low) / span) * 100;
}

/** The numbers a text writes that say something: three digits or more, without the sign. */
const telling = (text) => new Set([...String(text ?? '').matchAll(/(?<![A-Za-z\d.,])\d[\d,]*(?:\.\d+)?/g)].map(([found]) => found.replace(/,/g, '')).filter((found) => found.replace(/\D/g, '').length >= 3).map(Number));
function valuesIn(value, into = new Set()) {
  if (typeof value === 'number') into.add(Math.abs(value));
  else if (value && typeof value === 'object') Object.values(value).forEach((item) => valuesIn(item, into));
  return into;
}

/**
 * Which option a paragraph is about, by the numbers it quotes: those only one scenario has. It needs two of
 * them, and twice as many as any other scenario, so a paragraph that compares several stays by itself.
 * → { byOption: { id: [section] }, rest: [section] }. With one option everything is about it, so all stays in `rest`.
 */
export function sortSections(sections, compact, options) {
  const byOption = {};
  if (options.length < 2) return { byOption, rest: sections };
  const values = compact.scenarios.map((item) => ({ id: item.id, has: valuesIn({ kpis: item.kpis, vsBase: item.vsBase, payback: item.payback, price: item.price }) }));
  const known = new Set(options.map((item) => item.id));
  const rest = sections.filter((section) => {
    const named = options.find((item) => item.name.toLowerCase() === section.heading?.toLowerCase());
    const counts = values.map(({ id, has }) => ({ id, count: [...telling(section.text)].filter((number) => has.has(number) && values.every((other) => other.id === id || !other.has.has(number))).length })).sort((a, b) => b.count - a.count);
    const [first, second] = counts;
    const id = named?.id ?? (first.count >= 2 && first.count >= 2 * (second?.count ?? 0) && known.has(first.id) ? first.id : null);
    if (!id) return true;
    (byOption[id] ??= []).push(section);
    return false;
  });
  return { byOption, rest };
}

const TOPICS = [
  ['stops', 'wrench', /breakdown|\bstops?\b|repair|downtime|^where$/i],
  ['limits', 'crosshair', /bottleneck|limit|lever|^why|other stations/i],
  ['output', 'trending-up', /output|an hour|capacity|throughput/i],
  ['money', 'coins', /money|profit|contribution|payback|cost|price/i],
  ['flow', 'hourglass', /lead time|flow|progress/i],
  ['target', 'target', /target|attainment/i],
  ['oee', 'gauge', /\boee\b/i],
];
/** What a paragraph is about, by its heading, and its icon. */
export function topicOf(heading) {
  const [id, icon] = TOPICS.find(([, , pattern]) => pattern.test(heading ?? '')) ?? ['other', 'lightbulb'];
  return { id, icon };
}

/** The figure on top: the leading option's effect, or what the question was about when nothing was changed. */
export function headlineOf(compact, plan, lead) {
  if (lead) {
    const { main } = lead;
    return main.verdict === 'same'
      ? { tone: 'same', big: 'No clear change', words: true, caption: `in ${main.name}`, from: main.from, to: main.to }
      : { tone: main.verdict, big: main.text, caption: main.name, from: main.from, to: main.to };
  }
  const neck = compact.stations?.find((item) => item.code === compact.bottleneck);
  if (plan?.type === 'bottleneck' && neck) return { tone: 'plain', big: neck.code, caption: neck.bottleneckShare === null ? 'limits the line' : `limits the line ${num(neck.bottleneckShare * 100, 1)} % of the time` };
  if (plan?.type === 'breakdowns' && compact.breakdownCost?.unitsPerShift) return { tone: 'worse', big: signed(-compact.breakdownCost.unitsPerShift.mean), caption: 'good units a shift, lost to breakdowns' };
  const output = baseCase(compact)?.kpis.output;
  return output ? { tone: 'plain', big: num(output.mean, 1), caption: `good units a shift${compact.target ? `, target ${num(compact.target)}` : ''}` } : null;
}

/** A text as its first sentence and the rest. "2.5 %" and "approx. 3" don't end one. */
export function firstSentence(text) {
  const match = /^(.+?[.!?]["”]?)\s+(?=["“€$£]?[A-Z])(.+)$/s.exec(String(text ?? '').trim());
  return match ? [match[1], match[2]] : [String(text ?? '').trim(), ''];
}

/**
 * A text in pieces, so that it can be read at a glance: [{ kind, parts }], kind 'figure' (a number with its
 * sign and %), 'aside' (a range in brackets) or 'text'; `parts` mark what the number check couldn't find.
 */
export function textPieces(text, unknown = []) {
  const pieces = [];
  const add = (kind, piece) => piece && pieces.push({ kind, parts: markUnknown(piece, unknown) });
  const source = String(text ?? '');
  let at = 0;
  for (const match of source.matchAll(/\([^()]*\d[^()]*\)|(?<![\w.,])[-+−±]?[€$£]?\d[\d,]*(?:\.\d+)?(?![\w])(?:\s?%)?/g)) {
    add('text', source.slice(at, match.index));
    add(match[0].startsWith('(') ? 'aside' : 'figure', match[0]);
    at = match.index + match[0].length;
  }
  add('text', source.slice(at));
  return pieces;
}
