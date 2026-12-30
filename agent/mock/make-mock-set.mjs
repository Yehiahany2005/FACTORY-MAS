#!/usr/bin/env node
/*
 * Makes the saved runs of the sports car, BMX bike and car rim lines (D18): small, committed copies of real recorded runs that
 * the agent server replays when a role is on Saved Runs. The run records themselves are git-ignored
 * and large (screenshots, full transcripts); this keeps only what the screens show, so teammates
 * without a token or the records still get a working page, and the tests stay repeatable.
 *
 *   node --import ./agent/spec-writer/register-json.mjs agent/mock/make-mock-set.mjs [miu-01-line | bmx-bike-line | rim-line]
 *
 * Each is one live run made on the page (a build record in agent/builds/), whole: the clarifier's
 * conversation, the spec writer's documents and the line build, each step (the product, every
 * station, the line check) with its Builder transcript, result, notes and screenshots, and the
 * simulation model beside the line. It needs that build record (its `dir` below) on this machine.
 * The dining table's saved run is made by scripts/save-dining-table-mock.mjs.
 *
 * Writes the manifests and one file per role; the other saved runs stay as they are. Screenshots are
 * shrunk to 960 px JPEGs with ffmpeg (or sips on a Mac without it).
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { upgradeTurn } from '../clarifier/brief.mjs';
import { readTranscript } from '../server/transcript.mjs';
import { compactReport } from '../server/records.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../..');
const at = (...parts) => path.join(REPO, ...parts);
const json = (file) => JSON.parse(readFileSync(file, 'utf8'));
const write = (file, value) => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
};
const round = (value, digits = 4) => (value == null ? null : Number(value.toFixed(digits)));

/** Shrinks a screenshot into the mock set; returns its repo-relative path. */
function shot(source, name) {
  const target = path.join(HERE, name);
  mkdirSync(path.dirname(target), { recursive: true });
  try {
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', source, '-vf', 'scale=960:-2', '-q:v', '5', target]);
  } catch (error) {
    // No ffmpeg (a Mac without it): macOS's own sips makes the same 960 px JPEG.
    if (error.code !== 'ENOENT') throw error;
    execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '60', '--resampleWidth', '960', source, '--out', target], { stdio: 'ignore' });
  }
  return path.relative(REPO, target);
}

/** Removes the pictures of a step that were replaced by others. */
function rmStale(folder, names) {
  readdirSync(folder).filter((file) => !names.includes(path.basename(file, '.jpg'))).forEach((file) => rmSync(path.join(folder, file)));
}

/** What was corrected by hand after the run, put into a step's result: pictures, report, the line's numbers, the words. */
function correct(source, step, result) {
  const { id, fixed = {} } = source;
  // Pictures and the report of the corrected step, from a check made after it (`source.shots`: its folder, and which).
  const [folder, names] = source.shots?.[step.key] ?? [];
  if (folder) {
    const report = json(at(source.shotsFrom, folder, 'report.json'));
    const taken = report.screenshots;
    result.report = { ...result.report, ...compactReport(report), ...(report.line ? { line: report.line, error: null } : {}) };
    result.shots = names.map((shotName) => {
      const { time, cam } = taken.find((item) => path.basename(item.file, '.png') === shotName);
      return { file: shot(at(source.shotsFrom, folder, `${shotName}.png`), `builder/${id}/${step.code.toLowerCase()}/${shotName}.jpg`), time, cam, criterion: null };
    });
    rmStale(path.join(HERE, `builder/${id}/${step.code.toLowerCase()}`), names);
  }
  if (step.key === 'line' && source.documents?.includes('/')) {
    const { belts, stations, runSize, expectedRunSeconds, template } = json(at(source.documents, 'line.json'));
    result.data = { belts, stations, runSize, expectedRunSeconds, template };
  }
  if (fixed[step.key]) {
    // Team-made: the recording failed here; the repository's code was fixed by hand since.
    delete result.why;
    if (result.report) result.report = { ...result.report, passed: true, problems: [], criteria: (result.report.criteria ?? []).map((item) => (item.result === 'fail' ? { ...item, result: 'pass', detail: `Fixed after the run: ${fixed[step.key]}` } : item)) };
    result.fixedAfter = fixed[step.key];
  }
}

/**
 * The same corrections on a saved run whose build record is gone (agent/builds/ is git-ignored and
 * the page can delete a build): only what `source` corrects changes, the rest stays as recorded.
 */
function refreshLineSet(source) {
  const { id } = source;
  const documents = path.join(HERE, `spec-writer/${id}.json`);
  const spec = json(documents);
  spec.line = json(at(source.documents, 'line-spec.json'));
  spec.stations = spec.stations.map((entry) => ({ ...entry, spec: json(at(source.documents, `stations/${entry.code.toLowerCase()}.json`)) }));
  write(documents, spec);
  const file = path.join(HERE, `builder/${id}.json`);
  const build = json(file);
  build.steps.forEach((step) => correct(source, step, step.result));
  write(file, build);
  console.log(`${source.dir} is gone: corrected the saved run "${id}" itself (${spec.stations.length} documents, ${build.steps.length} build steps)`);
}

// How many of each station step's screenshots to keep (the first ones: iso, front…), and the line's.
const KEEP_SHOTS = 4;

/**
 * A line set into agent/mock/, and into the manifest beside what is there (a set of the same id
 * is replaced). `source.fixed`: steps that failed in the recording and were fixed by hand in the
 * repository afterwards, { stepKey: 'what was fixed' }: they replay as passed, saying so.
 */
async function makeLineSet(source) {
  const manifest = json(path.join(HERE, 'manifest.json'));
  const record = json(at(source.dir, 'build.json'));
  const { id, name } = source;
  const recorded = (record.build?.startedAt ?? '').slice(0, 10).replace(/-/g, '') || '20261215';
  const keep = (list) => list.filter((entry) => entry.id !== id);

  // The clarifier: the conversation as it happened, turn by turn.
  const log = record.clarifier.log.map((entry) => ({ user: entry.user, turn: upgradeTurn(entry.turn), costUsd: round(entry.costUsd), ms: entry.ms }));
  write(path.join(HERE, `clarifier/${id}.json`), { model: record.clarifier.model, recorded, station: record.clarifier.state.brief.station, log });
  manifest.clarifier = [...keep(manifest.clarifier), { id, kind: 'line', name, model: record.clarifier.model, station: record.clarifier.state.brief.station, turns: log.length, costUsd: round(log.reduce((sum, entry) => sum + entry.costUsd, 0)), file: `agent/mock/clarifier/${id}.json` }];

  // The spec writer: the documents as first written (revision 1), the calls' cost and time.
  // (`documents: 'approved'`: as approved instead, when the first ones were corrected since.)
  // (`documents: '<folder>'`: the line-spec.json and stations/ of that folder, corrected after the run.)
  const beside = (name) => json(at(source.documents, name));
  const first = source.documents?.includes('/')
    ? { line: beside('line-spec.json'), stations: Object.fromEntries(record.spec.stations.map((entry) => [entry.id, beside(`stations/${entry.code.toLowerCase()}.json`)])) }
    : source.documents === 'approved'
    ? { line: record.spec.current, stations: Object.fromEntries(record.spec.stations.map((entry) => [entry.id, entry.current])) }
    : record.spec.history[0];
  const calls = record.ledger.filter((entry) => entry.role === 'specWriter');
  const costUsd = round(calls.reduce((sum, entry) => sum + entry.costUsd, 0));
  write(path.join(HERE, `spec-writer/${id}.json`), {
    model: record.spec.model,
    recorded,
    message: record.spec.message,
    repairs: record.spec.repairs ?? 0,
    costUsd,
    ms: calls.reduce((sum, entry) => sum + (entry.ms ?? 0), 0),
    calls: calls.map((entry) => ({ what: entry.what, costUsd: entry.costUsd, ms: entry.ms })),
    line: first.line,
    stations: first.line.stations.map((entry) => ({ id: entry.id, code: entry.code, spec: first.stations[entry.id] })),
    changes: [],
  });
  manifest.specWriter = [...keep(manifest.specWriter), { id, kind: 'line', name, model: record.spec.model, station: first.line.meta.name, stations: first.line.stations.length, changes: [], file: `agent/mock/spec-writer/${id}.json` }];

  // The line build: every step as it ran (its Builder transcript, summary, result, notes and
  // screenshots), and the line check's report, belts and screenshots.
  const build = record.build;
  const fixed = source.fixed ?? {};
  const unfixed = (build?.steps ?? []).filter((step) => step.status !== 'passed' && !fixed[step.key]);
  if (build?.kind !== 'line' || unfixed.length) throw new Error(`${source.dir}: the line build hasn't passed (${unfixed.map((step) => step.key).join(', ') || build?.status}); finish it first, or list what was fixed since in \`fixed\``);
  rmSync(path.join(HERE, `builder/${id}`), { recursive: true, force: true });
  const steps = build.steps.map((step) => {
    const runDir = step.run ? at(step.run) : null;
    const transcript = runDir && existsSync(path.join(runDir, 'transcript.jsonl')) ? readTranscript(readFileSync(path.join(runDir, 'transcript.jsonl'), 'utf8')) : [];
    const start = Date.parse(transcript.find((event) => event.at)?.at);
    const events = transcript.map((event) => ({ t: event.at ? Math.round((Date.parse(event.at) - start) / 1000) : null, kind: event.kind, tool: event.tool ?? null, text: event.text, costUsd: event.costUsd ?? null }));
    const shots = (step.result?.shots ?? []).slice(0, KEEP_SHOTS).map((item) => ({ ...item, file: shot(at(item.file), `builder/${id}/${step.code.toLowerCase()}/${path.basename(item.file, '.png')}.jpg`) }));
    const result = { ...step.result, ...(step.result?.shots ? { shots } : {}) };
    correct(source, step, result);
    return {
      key: step.key,
      code: step.code,
      name: step.name,
      status: fixed[step.key] ? 'passed' : step.status,
      costUsd: round(step.costUsd ?? 0),
      minutes: step.minutes ?? null,
      events,
      result,
    };
  });
  write(path.join(HERE, `builder/${id}.json`), {
    kind: 'line',
    model: build.model,
    line: build.line,
    recorded: (build.startedAt ?? '').slice(0, 10).replace(/-/g, ''),
    costUsd: round(steps.reduce((sum, step) => sum + step.costUsd, 0)),
    steps,
  });
  const stepsMinutes = steps.reduce((sum, step) => sum + (step.minutes ?? 0), 0);
  manifest.builder = [...keep(manifest.builder), { id, kind: 'line', name: source.builderName, model: build.model, station: build.line, minutes: stepsMinutes, costUsd: round(steps.reduce((sum, step) => sum + step.costUsd, 0)), file: `agent/mock/builder/${id}.json` }];

  manifest.line = { ...(manifest.line ?? {}), [id]: { made: new Date().toISOString().slice(0, 10), from: source.dir } };
  write(path.join(HERE, 'manifest.json'), manifest);
  console.log(`line set written: clarifier, spec writer and builder "${id}" (${first.line.stations.length} stations, ${steps.length} build steps)`);
}

// The sports car line: the live run of 27 December 2026, 8 stations, with its simulation.
// Its documents are the approved ones, which say what ST5 and ST6 pack. Its simulation set is the model beside the line.
const MIU = {
  id: 'miu-01-line',
  name: 'MIU 01 sports car line, 8 stations (live run of 2026-12-27)',
  builderName: 'MIU 01 sports car line built by Opus: product, 8 stations, the line runs to the end',
  simName: 'MIU 01 sports car line: the Sim modeller’s model, accepted first time (recorded)',
  dir: 'agent/builds/e479a001',
  // Corrected by hand on 28 December: the documents are the ones beside the line, and these steps
  // say what was changed after the run and show the corrected stations.
  documents: 'src/station/generated/miu-01-line-opus/line',
  fixed: {
    painting: 'Both paint booths now work at the same time, each on a car of its own: one car every 60 s instead of 120 s.',
    'carton-packing': 'Each boxed car is now taken where the belt brings it; before, it jumped back 1.2 m.',
    palletizing: 'All 16 cartons now stay in sight, standing on the belt until the arm picks them.',
    storage: 'The pallet jack now fetches the pallet from where ST7 set it down.',
    line: 'A shuttle now carries the pallet from ST6 to ST7, and nothing stands between ST7 and ST8: a belt can\'t carry a pallet.',
  },
  shots: {
    painting: ['st2', ['t5-iso', 't5-front', 't120-iso', 't120-front']],
    'carton-packing': ['st5', ['t5-iso', 't5-front', 't120-iso', 't120-front']],
    palletizing: ['st6', ['t5-iso', 't5-front', 't120-iso', 't120-front']],
    storage: ['st8', ['t5-iso', 't5-front', 't120-iso', 't120-front']],
    line: ['line', ['t5480-iso', 't5480-focus-Belt-5-6', 't5750-focus-Shuttle-6-7-car', 't6085-iso']],
  },
  shotsFrom: 'agent/pilot/runs/miu-01-line-opus-corrected-20261228',
};

// The BMX bike line: the live run of 28 December 2026, 5 stations, with its simulation. Its 3D
// scene was corrected by hand the same day: the documents are the ones beside the line, and every
// step says what was changed after the run.
const BMX = {
  id: 'bmx-bike-line',
  name: 'BMX bike line, 5 stations (live run of 2026-12-28)',
  builderName: 'BMX bike line built by Sonnet: product, 5 stations, the line runs to the end',
  simName: 'BMX bike line: the Sim modeller’s model, accepted first time (recorded)',
  dir: 'agent/builds/e1bb2bc5',
  documents: 'src/station/generated/bmx-bike-line-sonnet/line',
  fixed: {
    product: 'The tubes that are cut are now the very tubes that are welded, and the pedals and brakes sit where they belong on the bike.',
    'bmx-bike-line-cutting': 'The saw now cuts straight down at the right angle, and each cut tube slides down the ramp and lies on it; before, it floated.',
    'bmx-bike-line-welding': 'Each cell now has a picking robot that only picks and a welding robot that only welds. Clamps hold every tube before it is welded.',
    'bmx-bike-line-painting': 'The frame now hangs on the line\'s one overhead rail, and turns back while it dries instead of snapping round.',
    'bmx-bike-line-assembly': 'Rebuilt: the hook lowers the frame into a stand, one arm places and holds each part while a second arm tightens it, and the hook lifts the finished bike out.',
    'bmx-bike-line-testing': 'The bike now arrives on the line\'s own hook, which lowers it onto the rollers and runs on empty.',
    line: 'From ST2 to ST5 the bikes now hang from hooks on one continuous overhead rail; before, they floated under raised roller belts.',
  },
  shots: {
    'bmx-bike-line-cutting': ['st1', ['t11-iso', 't11-front', 't40-iso', 't40-front']],
    'bmx-bike-line-welding': ['st2', ['t200-iso', 't200-front', 't440-iso', 't440-front']],
    'bmx-bike-line-painting': ['st3', ['t60-iso', 't60-front', 't170-iso', 't170-front']],
    'bmx-bike-line-assembly': ['st4', ['t700-iso', 't700-front', 't1000-iso', 't1000-front']],
    'bmx-bike-line-testing': ['st5', ['t30-iso', 't30-front', 't80-iso', 't80-front']],
    line: ['line', ['t2600-iso', 't2600-top', 't2660-iso', 't2660-top']],
  },
  shotsFrom: 'agent/pilot/runs/bmx-bike-line-sonnet-corrected-20261228',
};

// The car rim line: the live run of 30 December 2026, 2 stations, with its simulation. ST1's document
// and its cycle were corrected by hand the same day: the documents are the ones beside the line.
const RIM = {
  id: 'rim-line',
  name: 'Car wheel rim line, 2 stations (live run of 2026-12-30)',
  builderName: 'Car wheel rim line built by Sonnet: product, 2 stations, the line runs to the end',
  simName: 'Car wheel rim line: the Sim modeller’s model, accepted (recorded)',
  dir: 'agent/builds/fff93477',
  documents: 'src/station/generated/rim-line-sonnet/line',
  fixed: {
    'rim-line-machining': 'Its document now measures the rim from its underside, like the product and ST2; before, it used the middle of the rim, 100 mm higher, and the placement check failed.',
    line: 'ST1 takes the next rim only when it has handed the last one on, as its document says. A fix of the line review had made it fetch rims early, which made it faster than its document.',
  },
  shots: {
    'rim-line-machining': ['st1', ['t5-iso', 't5-front', 't58-iso', 't58-front']],
    line: ['line', ['t8672-iso', 't8672-top', 't23848-iso', 't23848-top']],
  },
  shotsFrom: 'agent/pilot/runs/rim-line-sonnet-corrected-20261230',
};

const RUNS = [MIU, BMX, RIM];
const source = RUNS.find((run) => run.id === (process.argv[2] ?? MIU.id));
if (!source) throw new Error(`no such run; one of ${RUNS.map((run) => run.id).join(', ')}`);
if (existsSync(at(source.dir, 'build.json'))) {
  await makeLineSet(source);
  const record = json(at(source.dir, 'build.json')).build;
  const model = `src/station/generated/${record.line}/sim/model.py`;
  const file = `sim/${source.id}.json`;
  write(path.join(HERE, file), { line: record.line, answers: [{ role: 'simModeller', modelFile: model, notes: record.sim.notes, ms: 2000 }] });
  const simFile = path.join(HERE, 'sim/manifest.json');
  const sims = json(simFile);
  sims.sets = [...sims.sets.filter((set) => set.id !== source.id), { id: source.id, kind: 'line', line: record.line, scenario: source.id, name: source.simName, madeBy: 'recorded', rounds: 1, file: `agent/mock/${file}` }];
  write(simFile, sims);
} else refreshLineSet(source);
