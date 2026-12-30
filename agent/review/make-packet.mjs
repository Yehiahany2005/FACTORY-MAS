// Builds the visual reviewer's packet (step 10, D32) from a `npm run verify -- <id> --review` run:
//
//   node agent/review/make-packet.mjs <verify folder> <spec.json> <packet folder>
//   node agent/review/make-packet.mjs --look <verify folder> <spec.json> <packet folder> <problems.json> [recheck]
//
// The second form is the short second look (run-review.sh … look): REVIEW.md holds one question per
// finding that code can't settle, without who said it or how it was proved, and its new close-ups.
//
// <verify folder> is verify-out/<id>/ (report.json and the PNGs). The packet holds only what the
// reviewer may see: REVIEW.md (the criteria, their screenshots and the panel read-outs),
// spec.json (a copy) and shots/ (the review screenshots). No code, no builder notes.
//
// The criteria are the spec's reviewer criteria and any more that verify shot (--review-criteria:
// a line station's contact check, or a whole line's criteria, whose "spec" is the line's review
// document from agent/line-builder/line-review.mjs). `spec.reviewNote`, when there is one, is
// printed under the summary.
//
// The movements' small pictures are criteria too, one per step (`STEP-<id>`), and what was measured
// close to a fault is listed with its close-up. With many pictures the packet is also cut into
// parts/<n>/, each a packet of its own with only the part of the document it needs: run-review.sh has
// them judged side by side. The second look is told about the whole line (which station is slowest).
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { readList, stepEntries, toAsk } from './problems.mjs';

const look = process.argv[2] === '--look';
const [verifyDir, specFile, packetDir, listFile, mode] = process.argv.slice(look ? 3 : 2);
if (!packetDir) {
  console.error('usage: node agent/review/make-packet.mjs <verify folder> <spec.json> <packet folder>');
  process.exit(2);
}

const report = JSON.parse(readFileSync(path.join(verifyDir, 'report.json'), 'utf8'));
const spec = JSON.parse(readFileSync(specFile, 'utf8'));
if (report.error) throw new Error(`the verify run failed: ${report.error}`);
if (!look && !Array.isArray(report.review)) throw new Error('report.json has no review screenshots (run verify with --review)');

for (const old of ['shots', 'parts']) rmSync(path.join(packetDir, old), { recursive: true, force: true });
mkdirSync(path.join(packetDir, 'shots'), { recursive: true });
copyFileSync(specFile, path.join(packetDir, 'spec.json'));

/** Which side a close-up was taken from, and what stands in the way. */
const seenFrom = ({ from, share, hidden, note }) => [from && `from ${from}`, share !== undefined && share < 0.6 && `only ${Math.round(share * 100)} % of it is seen`, hidden?.length && `in front of it: ${hidden.join(', ')}`, note].filter(Boolean).map((text) => ` (${text})`).join('');

/** Copies a picture (once) and lists it, with its X-ray when it has one. */
function listShot(shot, folder, what = `t = ${shot.time} s, view \`${shot.cam}\``) {
  const copy = (file) => {
    const name = path.basename(file);
    const from = path.join(verifyDir, name);
    if (!existsSync(from)) throw new Error(`screenshot ${from} is missing`);
    const to = path.join(folder, 'shots', name);
    if (!existsSync(to)) { mkdirSync(path.dirname(to), { recursive: true }); copyFileSync(from, to); }
    return name;
  };
  return [`- \`shots/${copy(shot.file)}\`: ${what}${seenFrom(shot)}`, ...(shot.xray ? [`- \`shots/${copy(shot.xray)}\`: the same as an **X-ray**: faint on purpose, and really there: ${shot.hidden.join(', ')}`] : [])];
}

/** The seconds between units: the document's own figure, else its steps, those for rejects left out. */
const cycleSeconds = ({ process, kpis }) => kpis?.find(({ id }) => id === 'unitInterval')?.target || (process?.steps ?? []).filter(({ onlyFor }) => !onlyFor).reduce((sum, { duration }) => sum + duration, 0);

/** What is normal in this line, for a station of one: its place, and which station is the slowest. */
function lineNote() {
  const folder = path.join(path.dirname(path.dirname(path.resolve(specFile))), 'line');
  const file = path.join(folder, 'line-spec.json');
  if (!spec.meta.line || !existsSync(file)) return [];
  const line = JSON.parse(readFileSync(file, 'utf8'));
  const stations = line.stations.map((one) => {
    const own = path.join(folder, 'stations', `${one.code.toLowerCase()}.json`);
    return { ...one, seconds: existsSync(own) ? cycleSeconds(JSON.parse(readFileSync(own, 'utf8'))) : null };
  });
  const known = stations.filter(({ seconds }) => seconds);
  if (known.length < 2) return [];
  const slowest = known.reduce((a, b) => (b.seconds > a.seconds ? b : a));
  const here = stations.findIndex(({ code }) => code === spec.meta.code);
  const at = stations.indexOf(slowest);
  const words = here < 0 ? '' : here === at ? ' That is this station: products may wait in front of it.' : here > at ? ' This station comes after it, so it often waits: empty belts and a robot or machine that stands still are normal here.' : ' This station comes before it, so products may queue behind it.';
  return ['', '## The line it stands in', '', `${line.meta.name}: ${stations.map(({ code, name, seconds }) => `${code} ${name}${seconds ? ` (${Math.round(seconds)} s per unit)` : ''}`).join(' → ')}. The slowest is ${slowest.code}.${words}`];
}

if (look) {
  const list = readList(listFile);
  const { shots } = toAsk(list, { recheck: mode === 'recheck' });
  const questions = shots.map(({ id }) => list.problems.find((one) => one.id === id));
  const text = [`# Second look: ${spec.meta.code ?? ''} ${spec.meta.name}`, '', `${questions.length} questions. For each: is it true, and is it wrong here?`, ...lineNote()];
  questions.forEach((one) => {
    const pictures = (report.shots ?? []).filter((shot) => shot.id === one.id && shot.file);
    const measured = (report.facts ?? []).find((fact) => fact.id === one.id)?.things.filter(({ at }) => at);
    text.push('', `## ${one.id}`, '', `**Statement:** ${one.claim ?? one.what}`, '', one.rule ? `Said to break: “${one.rule}”` : 'Nobody has named a line of the document that it breaks.', '');
    if (measured?.length) text.push(`Measured by the program: ${measured.map(({ name, at, size, colours }) => `${name}: middle at (${at.join(', ')}), size ${size.join(' × ')} m, mainly ${colours[0]?.hex ?? 'no colour'}`).join('; ')}.`, '');
    if (!pictures.length) text.push('No picture could be taken: answer `cantSee`.');
    pictures.forEach((shot) => text.push(...listShot(shot, packetDir)));
  });
  writeFileSync(path.join(packetDir, 'REVIEW.md'), `${text.join('\n')}\n`);
  console.log(`make-packet: ${packetDir} (${questions.length} questions)`);
  process.exit(0);
}

/** More pictures than this and the review is cut into parts, at most this many. */
const [MANY, PARTS] = [10, 3];

const fromSpec = spec.acceptance.filter((entry) => entry.checkedBy === 'reviewer');
// Every criterion verify shot, in its order: the spec's, then the extra ones (only their id and text).
const looks = [...fromSpec, ...report.review.filter((entry) => !fromSpec.some((criterion) => criterion.id === entry.id)).map(({ id, text }) => ({ id, text }))];
const steps = stepEntries(report);
const suspicions = report.suspicions ?? [];
const panelText = (fields) => (fields ?? []).map(([label, text]) => `${label}: ${text}`).join(' · ');
const shotsOf = (list) => new Set(list.flatMap(({ id }) => (report.review.find((item) => item.id === id) ?? steps.find((item) => item.id === id))?.screenshots.filter((shot) => shot.file).map((shot) => shot.file) ?? [])).size;
let missing = 0;

/** One packet: REVIEW.md, the document (or a part of it) and the pictures of `criteria`. */
function write(folder, criteria, { close = [], document = spec, part = '' } = {}) {
  mkdirSync(path.join(folder, 'shots'), { recursive: true });
  writeFileSync(path.join(folder, 'spec.json'), `${JSON.stringify(document, null, 2)}\n`);
  const lines = [
    `# Review: ${spec.meta.code ?? ''} ${spec.meta.name} (\`${spec.meta.id}\`), document revision ${spec.meta.revision}${part}`,
    '',
    `${spec.meta.summary}`,
    ...(spec.reviewNote ? ['', spec.reviewNote] : []),
    ...lineNote(),
    '',
    `${criteria.length} criteria, ${shotsOf(criteria)} pictures in \`shots/\` (a picture two criteria ask for is listed under both). Judge each criterion from all of its pictures.`,
  ];
  for (const criterion of criteria) {
    lines.push('', `## ${criterion.id}`, '', `**Criterion:** ${criterion.text}`, '');
    const step = steps.find((item) => item.id === criterion.id);
    if (step) {
      step.screenshots.forEach((shot) => lines.push(...listShot(shot, folder, `${{ before: 'as it starts', during: 'half-way', after: 'as it ends', end: 'at its end' }[shot.part]}, t = ${shot.time} s`)));
      continue;
    }
    const entry = report.review.find((item) => item.id === criterion.id);
    if (!entry) {
      lines.push('No pictures were taken for this criterion: judge it `unsure`.');
      continue;
    }
    for (const { time, fields } of entry.panel ?? []) lines.push(`- Panel at t = ${time} s: ${panelText(fields) || '(empty)'}`);
    lines.push('', 'Pictures:', '');
    for (const shot of entry.screenshots) {
      if (shot.missing) {
        missing += 1;
        lines.push(`- t = ${shot.time} s, view \`${shot.cam}\`: **not taken**, ${shot.missing}.`);
      } else lines.push(...listShot(shot, folder));
    }
  }
  if (close.length) {
    lines.push('', '## Close to a fault', '', 'The program measured these and was not sure. If a picture shows it, report it under `otherProblems` with kind `contact`.', '');
    close.forEach((shot) => lines.push(...listShot(shot, folder, `${shot.what}, t = ${shot.time} s`)));
  }
  lines.push('', '## Measured by the program', '');
  const measured = report.contact && !report.contact.error;
  if (!measured) lines.push('**Nothing was measured here:** judge contact too.');
  else {
    lines.push('Contacts, positions, holding and times were measured over the whole cycle.');
    const sure = report.contact.findings.filter(({ confirmed }) => confirmed);
    if (sure.length) lines.push('On the list already, so not yours:', '', ...sure.map((one) => `- ${one.what}, at t = ${one.time} s`));
  }
  writeFileSync(path.join(folder, 'REVIEW.md'), `${lines.join('\n')}\n`);
}

const all = [...looks, ...steps.map(({ id, text }) => ({ id, text }))];
write(packetDir, all, { close: suspicions });
const total = shotsOf(all) + suspicions.length;
let parts = 1;
if (total > MANY && all.length > 1) {
  // The looks in one or two groups of about the same size, the steps in one of their own.
  const wanted = Math.min(PARTS - (steps.length ? 1 : 0), Math.max(1, Math.ceil(shotsOf(looks) / MANY)), looks.length);
  const groups = Array.from({ length: wanted }, () => []);
  [...looks].sort((a, b) => shotsOf([b]) - shotsOf([a])).forEach((one) => groups.reduce((least, group) => (shotsOf(group) < shotsOf(least) ? group : least)).push(one));
  groups.forEach((group) => group.sort((a, b) => looks.indexOf(a) - looks.indexOf(b)));
  const without = (...keys) => Object.fromEntries(Object.entries(spec).filter(([key]) => !keys.includes(key)));
  const cut = [
    ...groups.map((criteria, i) => ({ criteria, close: i ? [] : suspicions, document: { ...without('process', 'states', 'connections', 'kpis', 'simulation', 'assumptions'), acceptance: criteria } })),
    ...(steps.length ? [{ criteria: steps, document: { ...without('states', 'connections', 'kpis', 'simulation', 'assumptions', 'acceptance'), equipment: (spec.equipment ?? []).map(({ id, name }) => ({ id, name })) } }] : []),
  ];
  parts = cut.length;
  if (parts > 1) cut.forEach(({ criteria, ...more }, i) => write(path.join(packetDir, 'parts', String(i + 1)), criteria, { ...more, part: `, part ${i + 1} of ${parts}` }));
}
console.log(`make-packet: ${packetDir} (${all.length} criteria, ${total} pictures${parts > 1 ? ` in ${parts} parts` : ''}${missing ? `, ${missing} views missing` : ''})`);
