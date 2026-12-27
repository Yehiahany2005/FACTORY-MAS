/*
 * What a line's approved documents say about its shift and its money (sim/FORMAT.md, "Where the
 * numbers come from"), for params.json. Plain code, no model.
 *
 *   documentInputs({ lineSpec, stationSpecs, order }) → { value, source } for each of
 *     targetPerShift, lengthHours, breakMinutes, currency, marginPerUnit, scrapCostPerUnit,
 *     runningCostPerHour, downtimeCostPerHour that the documents state; a key they don't state is
 *     left out, so the caller uses its default and marks it assumed.
 *
 * 1. The line spec's `production` section (src/spec/line-spec.schema.json) wins.
 * 2. Lines written before that section existed say these things in the station specs: the target as
 *    a KPI counted per shift, the rest as a sentence in `simulation.details` ("A good speaker earns
 *    12 EUR, a scrapped one costs 9 EUR in parts, running costs 150 EUR an hour"). Only a clause
 *    that names what its amount is counts. Two different values for one thing count as none: this
 *    never picks between them. `source` holds the words it was read from, so the user can check it.
 */

const CURRENCIES = { '€': 'EUR', $: 'USD', '£': 'GBP' };
const AMOUNT = '(\\d+(?:[,.]\\d{3})*(?:\\.\\d+)?)';
const CURRENCY = '(EUR|USD|GBP|EGP|€|\\$|£)';
const MONEY = new RegExp(`${CURRENCY}\\s?${AMOUNT}|${AMOUNT}\\s?${CURRENCY}`, 'g');

/** "1,200.50" → 1200.5. A comma or a point before exactly three digits separates thousands. */
const toNumber = (text) => Number(text.replace(/[,.](?=\d{3}(?:\D|$))/g, ''));

const HOURLY = /\b(?:an|per|each|every|a) hour\b|\/\s?h\b|\bhourly\b/i;
/** What the amount in a clause is, or null when the clause doesn't say. */
function kindOf(clause) {
  if (HOURLY.test(clause)) {
    if (/\b(?:down|downtime|stopped|stoppage|breakdowns?)\b/i.test(clause)) return 'downtimeCostPerHour';
    if (/\b(?:running|run|operating|operate)\b/i.test(clause)) return 'runningCostPerHour';
    return null;
  }
  if (/\b(?:scrap(?:ped)?|reject(?:ed)?|bad)\b/i.test(clause) && /\bcosts?\b/i.test(clause)) return 'scrapCostPerUnit';
  if (/\b(?:earns?|margin|profit|contributes?)\b/i.test(clause)) return 'marginPerUnit';
  return null; // a price or a part's cost is not a margin
}

/** The clauses of a text: its sentences, split again at each comma that starts a new statement. */
const clausesOf = (text) => String(text ?? '').split(/(?<=[.;!?])\s+|,\s+(?=[A-Za-z])|\s+and\s+(?=an?\s)/).map((clause) => clause.trim()).filter(Boolean);

/** Everything one text says about the money and the shift: [{ key, value, text }]. */
export function readText(text) {
  const found = [];
  clausesOf(text).forEach((clause) => {
    const amounts = [...clause.matchAll(MONEY)];
    const key = amounts.length === 1 ? kindOf(clause) : null;
    if (key) {
      const [, before, amountAfter, amountBefore, after] = amounts[0];
      const sign = before ?? after;
      found.push({ key, value: toNumber(amountAfter ?? amountBefore), text: clause }, { key: 'currency', value: CURRENCIES[sign] ?? sign, text: clause });
    }
  });
  const shift = /\bshift\b[^.]*?\b(\d+(?:\.\d+)?)[ -]?(?:h|hours?)\b(?:[^.]*?\b(\d+)[ -]?min(?:utes?)?\s+break)?/i.exec(String(text ?? ''));
  if (shift) {
    found.push({ key: 'lengthHours', value: Number(shift[1]), text: shift[0] });
    if (shift[2]) found.push({ key: 'breakMinutes', value: Number(shift[2]), text: shift[0] });
  }
  return found;
}

/** A KPI that counts good units a shift is the line's target. */
const isShiftTarget = (kpi) => /good/i.test(`${kpi.id} ${kpi.name ?? ''}`) && /shift/i.test(`${kpi.id} ${kpi.name ?? ''}`)
  && kpi.unit === 'count' && Number.isFinite(kpi.target) && kpi.target >= 1;

export function documentInputs({ lineSpec = null, stationSpecs = {}, order = Object.keys(stationSpecs) } = {}) {
  const out = {};
  Object.entries(lineSpec?.production ?? {}).forEach(([key, value]) => {
    if (value !== null && value !== undefined) out[key] = { value, source: 'the line document' };
  });
  const found = new Map();
  const add = (key, value, source) => found.set(key, [...(found.get(key) ?? []), { value, source }]);
  order.map((id) => stationSpecs[id]).filter(Boolean).forEach((spec) => {
    const where = spec.meta?.code ?? spec.meta?.id ?? 'a station';
    (spec.kpis ?? []).filter(isShiftTarget).forEach((kpi) => add('targetPerShift', Math.round(kpi.target), `${where}'s document: ${kpi.name ?? kpi.id} ${kpi.target}`));
    (spec.simulation?.details ?? []).forEach((text) => readText(text).forEach((item) => add(item.key, item.value, `${where}'s document: "${item.text}"`)));
  });
  found.forEach((items, key) => {
    if (out[key] || new Set(items.map((item) => item.value)).size > 1) return;
    out[key] = items.at(-1);
  });
  // An amount without its currency, or in two of them, is no amount.
  if (!out.currency) ['marginPerUnit', 'scrapCostPerUnit', 'runningCostPerHour', 'downtimeCostPerHour'].forEach((key) => { delete out[key]; });
  return out;
}
