/*
 * Whether the document an agent wrote for a new station is the station that was asked for: its work and its
 * machines. Plain rules over words, no model. They only say what is plainly wrong (an inspection station where
 * a machining one was asked), since the user reads this in red above "Approve", before anything is built.
 *
 *   notAsAsked(request, { entry, spec })  → [sentence]   entry: the station in the line spec; spec: its own
 */

/** Kinds of work, and the words that name one. */
const WORK = [
  ['machining', /\b(machin(e[sd]? the|ing)|milling|mills?|turning|lathe|cnc|grind(s|ing)?|cuts?|cutting|saw(s|ing)?)\b/i],
  ['drilling', /\bdrill(s|ing)?\b/i],
  ['welding', /\bweld(s|ing|er)?\b/i],
  ['painting', /\b(paint(s|ing)?|spray(s|ing)?|coat(s|ing)?|varnish(es|ing)?|lacquer(s|ing)?)\b/i],
  ['drying', /\b(dry(ing)?|dries|cur(es|ing)|oven|bak(es|ing))\b/i],
  ['cooling', /\b(cool(s|ing)?|chill(s|ing)?)\b/i],
  ['cleaning', /\b(clean(s|ing)?|wash(es|ing)?|rins(es|ing))\b/i],
  ['polishing', /\b(polish(es|ing)?|sand(s|ing)?|buff(s|ing)?|deburr(s|ing)?)\b/i],
  ['inspection', /\b(inspect(s|ion|ing)?|quality|scan(s|ning)?|measur(es|ing|ement)|checks?|checking|camera)\b/i],
  ['labelling', /\b(label(s|l?ing)?|stickers?|print(s|ing)?|engrav(es|ing)|mark(s|ing)?)\b/i],
  ['assembly', /\b(assembl(y|es|ing)|fits?|fitting|screw(s|ing)?|mounts?|mounting|attach(es|ing)?|insert(s|ing)?|glu(es|ing))\b/i],
  ['packing', /\b(pack(s|ing|aging)?|box(es|ing)|carton(s|ing)?|palleti[sz](es|ing)|wrap(s|ping)?)\b/i],
];

/** Machines that can be asked for by name; each with the words a document may have for it. */
const MACHINES = [
  ['robot', /\b(robots?|cobots?|robot arms?|arms?)\b/i, /\b(robot|cobot|arm|scara|gantry|delta)\b/i],
  ['camera', /\bcameras?\b/i, /\b(camera|vision|scanner)\b/i],
  ['scanner', /\bscanners?\b/i, /\b(scanner|camera|vision|reader)\b/i],
  ['oven', /\bovens?\b/i, /\b(oven|furnace|heater|heating|dryer|tunnel)\b/i],
  ['press', /\b(a|the|one|two|hydraulic|heat|stamping) press(es)?\b/i, /\bpress\b/i],
  ['printer', /\bprinters?\b/i, /\b(printer|print|inkjet)\b/i],
  ['laser', /\blasers?\b/i, /\blaser\b/i],
  ['CNC machine', /\b(cnc|lathe|milling machine)\b/i, /\b(cnc|lathe|mill|milling|machining|spindle)\b/i],
  ['turntable', /\bturntables?\b/i, /\b(turntable|rotary)\b/i],
  ['hoist', /\bhoists?\b/i, /\b(hoist|crane|lift)\b/i],
];

const COUNT = { two: 2, three: 3, four: 4, both: 2, 2: 2, 3: 3, 4: 4 };
/** Where it stands says nothing of what it does: "after the painting station". */
const PLACE = /\b(?:before|after|between|behind|following|ahead of|next to|from|for)\s+(?:the\s+)?(?:st\s?-?\d+\b(?:\s+\w+ing\b)?|[\w-]+(?:\s+[\w-]+)?\s+(?:station|booth|cell|step))(?:\s+and\s+(?:the\s+)?(?:st\s?-?\d+\b|[\w-]+\s+station))?/gi;
/** What was done to the unit before is no work of this station: "the machined rim". */
const DONE = /\b\w+(?:ed|t)\s+(?=\w+)/gi;
const doneWords = (text) => String(text ?? '').replace(DONE, (word) => (/ed\s$/i.test(word) ? '' : word));
const worksIn = (text) => WORK.filter(([, said]) => said.test(text)).map(([name]) => name);

export function notAsAsked(request, { entry, spec }) {
  // A plan around the request (full-change.mjs) and its own "no …" are not what this station is.
  const asked = doneWords(String(request ?? '').split('\n\n')[0].replace(PLACE, ' ').replace(/\b(no|without|not)\s+(?:an?\s+|any\s+)?[\w-]+/gi, ' '));
  const title = doneWords(entry.name);
  const written = doneWords([entry.name, entry.does, spec?.meta?.title, ...(spec?.process?.steps ?? []).map((step) => step.name), ...(spec?.equipment ?? []).map((item) => item.name ?? item.id)].join(' · '));
  const problems = [];

  const wanted = worksIn(asked);
  const found = worksIn(written);
  const missing = wanted.filter((work) => !found.includes(work));
  if (wanted.length && missing.length === wanted.length) {
    const is = worksIn(title);
    problems.push(`You asked for ${missing.join(' and ')}. The document describes "${entry.name}"${is.length ? `, a station for ${is.join(' and ')}` : ''}, and none of its steps does that.`);
  } else if (missing.length) problems.push(`You also asked for ${missing.join(' and ')}: no step of the document does that.`);

  const machines = (spec?.equipment ?? []).map((item) => `${item.name ?? ''} ${item.id ?? ''}`.replace(/([a-z])([A-Z])/g, '$1 $2'));
  MACHINES.forEach(([name, says, is]) => {
    if (!says.test(asked) || !spec) return;
    const have = machines.filter((machine) => is.test(machine)).length;
    if (!have) { problems.push(`You asked for a ${name}: the document has none.`); return; }
    const many = COUNT[asked.match(new RegExp(`\\b(two|three|four|both|[234])\\s+(?:[\\w-]+\\s+){0,2}?${says.source.replace(/^\\b|\\b$/g, '')}`, 'i'))?.[1]?.toLowerCase()];
    if (many > have) problems.push(`You asked for ${many} ${name}s: the document has ${have}.`);
  });
  return problems;
}
