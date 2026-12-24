import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const id = 'dining-table-line';
const line = 'dining-table-line-sonnet';
const source = JSON.parse(readFileSync(path.join(repo, 'agent/builds/76ad84f2/build.json'), 'utf8'));
const out = (...parts) => path.join(repo, ...parts);
const write = (file, value) => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
};
const clone = (value) => JSON.parse(JSON.stringify(value));
const manifest = JSON.parse(readFileSync(out('agent/mock/manifest.json'), 'utf8'));
const simManifest = JSON.parse(readFileSync(out('agent/mock/sim/manifest.json'), 'utf8'));
const replace = (list, entry) => [...list.filter((item) => item.id !== id), entry];

const clarifier = {
  model: source.clarifier.model,
  recorded: '20261220',
  station: source.clarifier.state?.brief?.station ?? source.title,
  log: source.clarifier.log.map(({ user, turn, costUsd, ms }) => ({ user, turn, costUsd, ms })),
};
write(out('agent/mock/clarifier', `${id}.json`), clarifier);
manifest.clarifier = replace(manifest.clarifier, {
  id, kind: 'line', name: source.title, model: clarifier.model,
  station: clarifier.station, turns: clarifier.log.length, costUsd: source.clarifier.costUsd,
  file: `agent/mock/clarifier/${id}.json`, quickOpen: true, liveRoles: ['analyst', 'partEditor'],
});

const first = source.spec.history?.[0] ?? source.spec.current;
const specWriter = {
  model: source.spec.model,
  recorded: '20261220',
  message: source.spec.message,
  repairs: source.spec.repairs ?? 0,
  costUsd: source.spec.costUsd,
  ms: 0,
  calls: [],
  spec: clone(source.spec.current),
  line: first.line,
  stations: first.stations,
  changes: [],
};
write(out('agent/mock/spec-writer', `${id}.json`), specWriter);
manifest.specWriter = replace(manifest.specWriter, {
  id, kind: 'line', name: source.title, model: specWriter.model,
  station: clarifier.station, stations: 3, changes: [],
  file: `agent/mock/spec-writer/${id}.json`,
});

const builder = {
  kind: 'line', model: source.build.model, line, recorded: '20261220',
  costUsd: source.build.costUsd,
  steps: source.build.steps.map((step) => ({
    key: step.key, code: step.code, name: step.name, status: step.status,
    costUsd: step.costUsd, minutes: step.minutes, events: step.events ?? [],
    result: { ...clone(step.result ?? {}), shots: [] },
  })),
};
write(out('agent/mock/builder', `${id}.json`), builder);
manifest.builder = replace(manifest.builder, {
  id, kind: 'line', name: source.title, model: builder.model, station: line,
  minutes: builder.steps.reduce((sum, step) => sum + (step.minutes ?? 0), 0),
  costUsd: builder.costUsd, file: `agent/mock/builder/${id}.json`,
});

const simFile = `src/station/generated/${line}/sim/model.py`;
write(out('agent/mock/sim', `${id}.json`), {
  line,
  answers: [{ role: 'simModeller', modelFile: simFile, notes: source.build.sim.notes ?? [], ms: 0 }],
});
simManifest.sets = replace(simManifest.sets, {
  id, kind: 'line', line, scenario: id, name: `${source.title} (saved model)`,
  madeBy: 'recorded', rounds: 1, file: `agent/mock/sim/${id}.json`,
});

const build = clone(source.build);
build.runsOn = 'mock';
build.mock = id;
build.sim = {
  ...build.sim,
  runsOn: 'mock',
  mock: id,
  status: 'accepted',
  saved: `src/station/generated/${line}/sim`,
  snapshot: id,
};
build.steps.forEach((step) => {
  step.result = { ...clone(step.result ?? {}), shots: [] };
  step.review = step.review ? { ...step.review, status: 'skipped', why: 'Visual review was not part of this saved mock.' } : step.review;
});
const snapshot = {
  title: source.title,
  clarifier: { ...clone(source.clarifier), runsOn: 'mock', mock: id },
  spec: { ...clone(source.spec), runsOn: 'mock', mock: id },
  build,
  simulation: { ...clone(source.simulation), analyst: null },
};
write(out('agent/mock/snapshots', id, 'build.json'), snapshot);
write(out('agent/mock/snapshots', id, 'st3-report.json'), { passed: true, note: 'Saved from the accepted line build.' });
write(out('agent/mock/manifest.json'), manifest);
write(out('agent/mock/sim/manifest.json'), simManifest);

console.log(`saved ${id}`);
