/*
 * What a change asked for in words is about, read by plain rules before any model is asked. Only a
 * short sentence that says one thing exactly is turned into a change here; everything else goes to
 * the document writer, whose proposal the user accepts or rejects.
 *
 *   readChange(text, docs)  → { kind: 'change', change }      the same change the form would make
 *                             { kind: 'add', after, request } a new station and its place
 *                             { kind: 'looks', station }      how something looks: the Part editor's
 *                             { kind: 'document' }            for the document writer
 */

const clean = (text) => String(text ?? '').trim().replace(/[.!]+$/, '').replace(/^please\s+/i, '');
const NUMBER = '(\\d+(?:\\.\\d+)?)';
const LOOKS = /\b(colou?rs?|paint(ed)?|looks?\s+(like|better|nicer|more)|looks|shape|shiny|matte?|texture|prettier|taller|shorter|wider|narrower|(red|blue|green|yellow|black|white|grey|gray|orange|purple|pink)(?=$|\s))\b/i;
const NUMERIC = /\d|\b(faster|slower|scrap|breakdowns?|target|steps?|minutes?|seconds?)\b/i;

export function readChange(text, { lineSpec }) {
  const words = clean(text);
  const { stations } = lineSpec;
  const named = (part) => {
    const said = String(part ?? '').toLowerCase();
    const code = said.match(/\bst\s?-?(\d+)\b/);
    if (code) return stations.find((station) => station.code.toLowerCase() === `st${code[1]}`) ?? null;
    const hits = stations.filter((station) => said.includes(station.name.toLowerCase()));
    return hits.length === 1 ? hits[0] : null;
  };
  const many = (words.match(/\bst\s?-?\d+\b/gi) ?? []).length;
  const change = (target, field, to) => ({ kind: 'change', change: { target, field, to, source: 'you' } });

  const add = words.match(/^(?:add|insert|put)\b(.*)$/i);
  const place = words.match(/\b(before|after|between)\s+(.+)$/i);
  // "A check" is a station only with a place in the line: "add a check to ST3" is a step of it.
  if (add && (/\b(station|camera|robot|machine|cell|inspection|press|oven)\b/i.test(add[1]) || (place && /\b(check|quality|scanner)\b/i.test(add[1])))) {
    const at = place ? named(place[2].split(/\band\b/i)[0]) : null;
    const index = at ? stations.indexOf(at) : -1;
    if (/\b(at the|in the|as the|to the)\s+(start|front|beginning)\b/i.test(words)) return { kind: 'add', after: null, request: words };
    if (place && at) return { kind: 'add', after: /before/i.test(place[1]) ? stations[index - 1]?.id ?? null : at.id, request: words };
    if (!place) return { kind: 'add', after: stations.at(-1).id, request: words };
  }

  const remove = words.match(/^(?:remove|delete|drop|take\s+out|take)\s+(?:the\s+)?(?:station\s+)?(.+?)(?:\s+out)?(?:\s+(?:of|from)\s+the\s+line)?$/i);
  if (remove && many <= 1 && remove[1].split(/\s+/).length <= 5 && !/\b(step|belt|machine|robot|stop|breakdown)\b/i.test(remove[1])) {
    const station = named(remove[1]);
    if (station) return change(station.id, 'remove', null);
  }

  const numbers = words.replace(/\bst\s?-?\d+\b/gi, '').match(/\d+(?:\.\d+)?/g) ?? [];
  if (numbers.length === 1 && many <= 2 && words.length <= 140) {
    const value = Number(numbers[0]);
    let match = words.match(new RegExp(`\\bscrap\\b.*\\b(?:to|is|at|=)\\s*${NUMBER}\\s*(?:%|percent)`, 'i'));
    const station = named(words);
    if (match && many <= 1 && station) return change(station.id, 'scrapRate', value / 100);
    match = words.match(new RegExp(`\\b(?:belt|buffer)\\s+(?:after|from|between)\\s+(st\\s?-?\\d+)\\b.*?\\b(?:to|holds?|hold|with|of|at)\\s+${NUMBER}\\s*(?:places|units|pieces|products)?$`, 'i'));
    if (match) {
      const from = named(match[1]);
      if (from && from !== stations.at(-1)) return change(`belt:${from.id}`, 'capacity', value);
    }
    match = words.match(new RegExp(`^(?:set|change|raise|lower|make)?\\s*(?:the\\s+)?(?:target|output target|target per shift)\\s+(?:per shift\\s+)?(?:to|is|=)\\s*${NUMBER}(?:\\s+\\w+)?(?:\\s+(?:a|per)\\s+shift)?$`, 'i'));
    if (match) return change('line', 'targetPerShift', value);
  }

  if (LOOKS.test(words) && !NUMERIC.test(words.replace(/\bst\s?-?\d+\b/gi, ''))) return { kind: 'looks', station: named(words)?.id ?? null };
  return { kind: 'document' };
}
