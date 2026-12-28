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
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { readList, toAsk } from './problems.mjs';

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

rmSync(path.join(packetDir, 'shots'), { recursive: true, force: true });
mkdirSync(path.join(packetDir, 'shots'), { recursive: true });
copyFileSync(specFile, path.join(packetDir, 'spec.json'));

/** Which side a close-up was taken from, and what had to be left out of it. */
const seenFrom = ({ from, share, hidden, note }) => [from && `from ${from}`, share !== undefined && share < 0.6 && `only ${Math.round(share * 100)} % of it is seen`, hidden?.length && `left out, because it stood in front: ${hidden.join(', ')}`, note].filter(Boolean).map((text) => ` (${text})`).join('');

if (look) {
  const list = readList(listFile);
  const { shots } = toAsk(list, { recheck: mode === 'recheck' });
  const questions = shots.map(({ id }) => list.problems.find((one) => one.id === id));
  const text = [`# Second look: ${spec.meta.code ?? ''} ${spec.meta.name}`, '', `${questions.length} questions. For each: is the statement real, not real, or can't you see it?`];
  questions.forEach((one) => {
    const pictures = (report.shots ?? []).filter((shot) => shot.id === one.id && shot.file);
    const measured = (report.facts ?? []).find((fact) => fact.id === one.id)?.things.filter(({ at }) => at);
    text.push('', `## ${one.id}`, '', `**Statement:** ${one.claim ?? one.what}`, '');
    if (measured?.length) text.push(`Measured by the program: ${measured.map(({ name, at, size, colours }) => `${name}: middle at (${at.join(', ')}), size ${size.join(' × ')} m, mainly ${colours[0]?.hex ?? 'no colour'}`).join('; ')}.`, '');
    if (!pictures.length) text.push('No picture could be taken: answer `cantSee`.');
    pictures.forEach((shot) => {
      copyFileSync(path.join(verifyDir, path.basename(shot.file)), path.join(packetDir, 'shots', path.basename(shot.file)));
      text.push(`- \`shots/${path.basename(shot.file)}\`: t = ${shot.time} s, view \`${shot.cam}\`${seenFrom(shot)}`);
    });
  });
  writeFileSync(path.join(packetDir, 'REVIEW.md'), `${text.join('\n')}\n`);
  console.log(`make-packet: ${packetDir} (${questions.length} questions)`);
  process.exit(0);
}

const fromSpec = spec.acceptance.filter((entry) => entry.checkedBy === 'reviewer');
// Every criterion verify shot, in its order: the spec's, then the extra ones (only their id and text).
const criteria = [...fromSpec, ...report.review.filter((entry) => !fromSpec.some((criterion) => criterion.id === entry.id)).map(({ id, text }) => ({ id, text }))];
const panelText = (fields) => (fields ?? []).map(([label, text]) => `${label}: ${text}`).join(' · ');
const lines = [
  `# Review: ${spec.meta.code ?? ''} ${spec.meta.name} (\`${spec.meta.id}\`), spec revision ${spec.meta.revision}`,
  '',
  `${spec.meta.summary}`,
  ...(spec.reviewNote ? ['', spec.reviewNote] : []),
  '',
  `${criteria.length} criteria, ${new Set(report.review.flatMap((entry) => entry.screenshots.filter((shot) => !shot.missing).map((shot) => shot.file))).size} screenshots in \`shots/\` (a picture two criteria ask for is listed under both). Judge each criterion from all of its screenshots; look at every screenshot for anything else that contradicts the spec.`,
];
let missing = 0;
for (const criterion of criteria) {
  const entry = report.review.find((item) => item.id === criterion.id);
  lines.push('', `## ${criterion.id}`, '', `**Criterion:** ${criterion.text}`, '');
  if (!entry) {
    lines.push('No screenshots were taken for this criterion: judge it `unsure`.');
    continue;
  }
  for (const { time, fields } of entry.panel ?? []) lines.push(`- Panel at t = ${time} s: ${panelText(fields) || '(empty)'}`);
  lines.push('', 'Screenshots:', '');
  for (const shot of entry.screenshots) {
    if (shot.missing) {
      missing += 1;
      lines.push(`- t = ${shot.time} s, view \`${shot.cam}\`: **not taken**, ${shot.missing}.`);
      continue;
    }
    const name = path.basename(shot.file);
    const from = path.join(verifyDir, name);
    if (!existsSync(from)) throw new Error(`screenshot ${from} is missing`);
    // A picture shared by two criteria is copied once.
    if (!existsSync(path.join(packetDir, 'shots', name))) copyFileSync(from, path.join(packetDir, 'shots', name));
    lines.push(`- \`shots/${name}\`: t = ${shot.time} s, view \`${shot.cam}\`${seenFrom(shot)}`);
  }
}

// What code measured over the whole cycle: on the list already, or only a hint.
const measured = report.contact?.findings ?? [];
if (measured.length) {
  lines.push('', '## Measured by the program', '');
  measured.filter(({ confirmed }) => confirmed).forEach((one) => lines.push(`- On the list already: ${one.what}, at t = ${one.time} s`));
  measured.filter(({ confirmed }) => !confirmed).forEach((one) => lines.push(`- Hint, not sure: ${one.what} (t = ${one.from} to ${one.to} s). Was there work for it then?`));
}
writeFileSync(path.join(packetDir, 'REVIEW.md'), `${lines.join('\n')}\n`);
console.log(`make-packet: ${packetDir} (${criteria.length} criteria${missing ? `, ${missing} views missing` : ''})`);
