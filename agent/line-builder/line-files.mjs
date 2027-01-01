/*
 * The line's own folder, written by the program, not by an agent (D40 point 2, step 1.4 of the line
 * builder): once the product and every station of a line are built, this writes
 *
 *   src/station/generated/<line>/line/manifest.js   the line's scene: the kit's ProductionLine with
 *                                                    the stations the builder wrote, their ports and
 *                                                    footprints, the layout, the belt and the run
 *                                                    size, all taken from the approved specs
 *   src/station/generated/<line>/line/line.json     the numbers the simulation model needs (#47):
 *                                                    each station's place and cycle, each belt's
 *                                                    length, capacity and travel time
 *   src/station/generated/<line>/line/line-spec.json  the approved line spec, and line/stations/<code>.json
 *                                                    each station's approved spec (written first, before
 *                                                    the product step: the product builder names its
 *                                                    parts from them, each station builder reads the
 *                                                    others'; both are mounted read-only)
 *
 * The manifest looks like the hand-written example line's (src/station/examples/line-demo/line/
 * manifest.js): only the numbers differ. The numbers come from the specs, which the builder must
 * build exactly (handbook section 14.1), so the line never reads them from the stations' code.
 *
 *   lineSlug(lineSpec, model, taken)     → { slug, tag }   the line's folder name, e.g. toy-car-line-sonnet
 *   stationFolder(code)                  → 'st1'           a station's folder inside the line
 *   stationId(slug, code)                → 'toy-car-line-sonnet-st1'   its manifest id
 *   findStationClass(folder)             → { file, className } of the StationController the builder wrote
 *   lineManifestSource(options)          → the manifest's text
 *   lineData(lineSpec, stationSpecs)     → line.json
 *   expectedRunSeconds(lineSpec, stationSpecs)  how long the run may take before the line check fails
 *   changedBelt(files, belt)             → the manifest and line.json of a built line with another width or
 *                                          other colours of its belts (the part editor)
 *   writeLineSpec(lineFolder, lineSpec, stationSpecs)  writes line-spec.json and stations/ (first)
 *   writeLineFiles(lineFolder, options)  writes manifest.js and line.json (last)
 *
 * Used by agent/server/pipeline.mjs (the line build, step 1.4). Tested in line-files.test.mjs.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { layoutLine } from '../../src/station/kit/LineLayout.js';
import { trapezoidDuration } from '../../src/station/kit/Motion.js';
import { severalMoves } from '../sim/changes.mjs';
import { joinAfter, joinAt } from '../../src/spec/lineJoins.js';
import { bufferAfter, footprintBox, layoutOptions, layoutStations } from '../../src/spec/validateLineSpec.js';
import { gateAt, groupAt } from '../../src/spec/lineLayout.js';
import { idealSeconds } from '../../src/spec/rates.js';
import { placesNeeded } from '../../src/station/kit/GroupLayout.js';

/** The belt's acceleration ramp (s), as ProductionLine's default. */
const BELT_RAMP = 0.3;

/** The line's folder name: <line id>-<model>, with a number added when that folder is taken. */
export function lineSlug(lineSpec, model, taken = () => false) {
  const base = `${lineSpec.meta.id}-${model}`;
  if (!taken(base)) return { slug: base, tag: '' };
  for (let tag = 2; tag < 100; tag += 1) {
    if (!taken(`${base}-${tag}`)) return { slug: `${base}-${tag}`, tag: String(tag) };
  }
  throw new Error(`Too many builds of the line ${lineSpec.meta.id} already exist in src/station/generated/.`);
}

/** A station's folder inside its line: its code in lower case ('ST1' → 'st1'). */
export const stationFolder = (code) => String(code).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** A station's manifest id: the line's folder name and the station's folder. */
export const stationId = (slug, code) => `${slug}-${stationFolder(code)}`;

/**
 * The station class the builder wrote: the file in the station's folder with an exported class
 * that extends the kit's StationController (handbook section 3, `<Name>Station.js`). Null when
 * there is none.
 */
export function findStationClass(folder) {
  if (!existsSync(folder)) return null;
  for (const file of readdirSync(folder).filter((name) => name.endsWith('.js') && !name.endsWith('.test.js')).sort()) {
    const match = readFileSync(path.join(folder, file), 'utf8').match(/^export\s+class\s+(\w+)\s+extends\s+StationController\b/m);
    if (match) return { file, className: match[1] };
  }
  return null;
}

/** A station's cycle in seconds: its unit interval (kpis), else its simulation phases, else null. */
export function cycleSeconds(spec) {
  const interval = spec?.kpis?.find((kpi) => kpi.id === 'unitInterval')?.target;
  if (Number.isFinite(interval) && interval > 0) return interval;
  const phases = spec?.simulation?.phases ?? [];
  const total = phases.reduce((sum, phase) => sum + (Number(phase.typical) || 0), 0);
  return total > 0 ? total : null;
}

/** The seconds between units its 3D run is accepted at (the unitInterval check), or 0. */
const shownInterval = (spec) => spec?.acceptance?.find((entry) => entry.check?.kind === 'unitInterval')?.check.target ?? 0;

const round = (value, digits = 3) => Number(value.toFixed(digits));

/** The layout of the line, as the line will run it (the same layoutLine() the kit's ProductionLine calls). */
export function lineLayout(lineSpec, stationSpecs) {
  return layoutLine(layoutStations(lineSpec, stationSpecs), layoutOptions(lineSpec));
}

/** Seconds from one station to the next with nothing in the way: a belt's own ramp included, as ProductionLine's. */
function rideSeconds(lineSpec, index, length) {
  const { kind, travelSeconds } = joinAt(lineSpec, index, length);
  return kind === 'belt' ? trapezoidDuration(length, lineSpec.belt.speed, BELT_RAMP) : travelSeconds;
}

/**
 * Which of a station's steps now take longer or shorter than when its code was written: `built` is
 * the spec the code was built from, `spec` the approved one now. → [{ state, factor } | { state, visits }]
 * for ProductionLine (kit/StepPace.js): one factor for a whole state when all its steps changed alike,
 * else its steps in order, one list for each time the cycle comes to that state. A pick or a run of
 * screws takes as long in the 3D as the robot's way is, not exactly what the document says: its whole
 * state then goes at one pace, the one that gives the state its new time.
 */
export function stationPace(built, spec) {
  if (!built?.process || !spec?.process) return [];
  const was = new Map(built.process.steps.map((step) => [step.id, step.duration]));
  const usual = spec.process.outcomes?.[0]?.id;
  const steps = spec.process.steps.filter((step) => was.get(step.id) > 0).map((step) => ({
    state: step.state, label: step.name, factor: round(step.duration / was.get(step.id), 6),
    several: severalMoves(step), usual: !step.onlyFor || step.onlyFor === usual, now: step.duration, before: was.get(step.id),
  }));
  return [...new Set(steps.map((step) => step.state))].flatMap((state) => {
    const mine = steps.filter((step) => step.state === state);
    if (mine.every((step) => step.factor === mine[0].factor)) return mine[0].factor === 1 ? [] : [{ state, factor: mine[0].factor }];
    if (mine.some((step) => step.several && step.factor !== 1)) {
      const counted = mine.some((step) => step.usual) ? mine.filter((step) => step.usual) : mine;
      const seconds = (of) => counted.reduce((sum, step) => sum + step[of], 0);
      return [{ state, factor: round(seconds('now') / seconds('before'), 6) }];
    }
    // A step of an unusual outcome (a reject) is found by its name only: it takes none of the usual unit's time.
    const visits = [];
    steps.forEach((step, i) => {
      if (step.state !== state) return;
      if (steps[i - 1]?.state !== state) visits.push([]);
      visits.at(-1).push({ label: step.label, seconds: step.usual ? step.before : 0, factor: step.factor });
    });
    return [{ state, visits }];
  });
}

/**
 * A station the line has several times side by side, as line.json and the manifest say it: { machines,
 * places: [{ in, out }] for the 3D, lanes: [{ in, out }] in seconds for the simulation }, or null.
 */
export function groupOf(lineSpec, stationSpecs, index) {
  const found = groupAt(lineSpec, stationSpecs, index);
  if (!found) return null;
  const { machines, before, after, layout } = found;
  const entry = lineSpec.stations[index];
  const cycle = idealSeconds(stationSpecs[entry.id]);
  const places = layout.lanes.map((lane) => ({ in: lane.in ? placesNeeded(lane.in, { speed: before.speed, cycle, packs: entry.packs }) : 0, out: lane.out?.places ?? 0 }));
  const lanes = layout.lanes.map((lane, n) => ({
    in: lane.in && { travelSeconds: round(lane.in.length / before.speed, 4), spacingSeconds: round(before.pitch / before.speed, 4), places: places[n].in },
    out: lane.out && { travelSeconds: round((lane.out.length - lane.out.merge) / after.speed, 4), spacingSeconds: round(after.pitch / after.speed, 4), places: places[n].out, mergeSeconds: round(lane.out.merge / after.speed, 4) },
  }));
  return { machines, places, lanes, ...(entry.feed === 'middle' && before ? { feed: 'middle' } : {}) };
}

/** The reject gate behind a station, as the manifest says it: its size and the share it takes out; or null. */
function gateOf(lineSpec, stationSpecs, index) {
  const size = gateAt(lineSpec, index);
  return size && { ...size, share: stationSpecs[lineSpec.stations[index].id].simulation?.scrapRate ?? 0 };
}

/** A join that is not a belt, for line.json: { kind, rideSeconds, spacingSeconds }; nothing for a belt. */
function joinData(lineSpec, index, length) {
  const { kind, travelSeconds, spacingSeconds } = joinAt(lineSpec, index, length);
  return kind === 'belt' ? {} : { kind, rideSeconds: round(travelSeconds, 4), spacingSeconds: round(spacingSeconds, 4) };
}

/**
 * line.json, for the simulation model (D11, #47): where each station stands and its cycle, and
 * each belt between two stations with its length, its capacity (the buffer: how many products fit
 * at the belt's pitch) and its empty travel time. The numbers are the ones ProductionLine uses.
 */
export function lineData(lineSpec, stationSpecs, { slug = null } = {}) {
  const layout = lineLayout(lineSpec, stationSpecs);
  const { belt } = lineSpec;
  return {
    format: 'twingen-line',
    formatVersion: 1,
    line: slug ?? lineSpec.meta.id,
    name: lineSpec.meta.name,
    template: lineSpec.layout.template,
    runSize: lineSpec.runSize,
    product: { id: lineSpec.product.id, stages: lineSpec.product.stages.map((entry) => entry.stage) },
    belt: { height: belt.height, width: belt.width, speed: belt.speed, pitch: belt.pitch },
    stations: lineSpec.stations.map((entry, i) => ({
      id: entry.id,
      code: entry.code,
      name: entry.name,
      takes: entry.takes,
      gives: entry.gives,
      position: layout.stations[i]?.position.map((value) => round(value)) ?? null,
      headingDeg: layout.stations[i] ? round((layout.stations[i].heading * 180) / Math.PI, 1) : null,
      cycleSeconds: cycleSeconds(stationSpecs[entry.id]),
      // Only for a station that stands there several times: how many, and the way to each copy and back.
      ...(({ machines, lanes } = {}) => (machines ? { machines, lanes } : {}))(groupOf(lineSpec, stationSpecs, i) ?? undefined),
    })),
    belts: layout.joins.map((join, i) => ({
      from: lineSpec.stations[i].id,
      to: lineSpec.stations[i + 1].id,
      length: round(join.travel.length),
      capacity: joinAt(lineSpec, i, join.travel.length).places,
      travelSeconds: round(rideSeconds(lineSpec, i, join.travel.length), 2),
      // Only where no belt stands: what does, and its numbers for the simulation.
      ...joinData(lineSpec, i, join.travel.length),
    })),
    bounds: layout.bounds ? Object.fromEntries(Object.entries(layout.bounds).map(([key, value]) => [key, round(value)])) : null,
    problems: layout.problems,
    expectedRunSeconds: expectedRunSeconds(lineSpec, stationSpecs),
  };
}

/**
 * How long the whole run may take, in simulated seconds, before the line check says it doesn't
 * finish: the first unit through every station and belt, then the rest at the slowest station's
 * pace, with half as much again for slack, plus 30 s. After a station that packs N units into one
 * (`packs`) there are N times fewer. The pace is the slower of what the station promises and what
 * its 3D run is accepted at: two booths side by side may still show one unit at a time.
 */
export function expectedRunSeconds(lineSpec, stationSpecs) {
  const cycles = lineSpec.stations.map((entry) => Math.max(cycleSeconds(stationSpecs[entry.id]) ?? 30, shownInterval(stationSpecs[entry.id])));
  // The way through a group of copies: once for the first unit.
  const lanes = lineSpec.stations.reduce((sum, _, i) => sum + Math.max(0, ...(groupOf(lineSpec, stationSpecs, i)?.lanes ?? []).map((lane) => (lane.in?.travelSeconds ?? 0) + (lane.out ? lane.out.travelSeconds + lane.out.mergeSeconds : 0))), 0);
  let travel;
  try {
    travel = lineLayout(lineSpec, stationSpecs).joins.reduce((sum, join, i) => sum + rideSeconds(lineSpec, i, join.travel.length), 0);
  } catch {
    travel = lineSpec.stations.length * 10;
  }
  const first = cycles.reduce((sum, value) => sum + value, 0) + travel + lanes;
  let units = Math.max(1, lineSpec.runSize);
  const rest = Math.max(...lineSpec.stations.map((entry, i) => {
    units = Math.ceil(units / (entry.packs ?? 1));
    return (units - 1) * cycles[i];
  }));
  return Math.ceil(((first + rest) * 1.5 + 30) / 10) * 10;
}

/** The places the line spec gives single belts, one entry per belt, or null when it gives none. */
const capacitiesOf = (lineSpec) => {
  const own = lineSpec.stations.slice(0, -1).map((station) => bufferAfter(lineSpec, station.id)?.capacity ?? null);
  return own.some((capacity) => capacity !== null) ? own : null;
};

/** The joins that are not belts, one entry per place between two stations, or null when all are belts. */
const joinsOf = (lineSpec) => {
  const own = lineSpec.stations.slice(0, -1).map((station) => {
    const { after: _after, ...join } = joinAfter(lineSpec, station.id) ?? { kind: 'belt' };
    return join.kind === 'belt' ? null : join;
  });
  return own.some(Boolean) ? own : null;
};

const js = (value) => JSON.stringify(value);

/** The belts between the stations, as the manifest's one line about them. */
const beltSource = ({ width, speed, pitch, looks, capacities }) => `      belt: { width: ${js(width)}, speed: ${js(speed)}, pitch: ${js(pitch)}${capacities ? `, capacities: ${js(capacities)}` : ''}${looks ? `, looks: ${js(looks)}` : ''} },`;
const BELT_LINE = /^ {6}belt: \{.*\},$/gm;

/**
 * The line's own two files with other belts between its stations: { manifest, data }, as texts.
 * Only what is said about the belts changes, so an edited line keeps its name.
 */
export function changedBelt({ manifest, data }, belt) {
  if (manifest.match(BELT_LINE)?.length !== 1) throw new Error("the line's manifest doesn't say what its belts are like");
  const parsed = JSON.parse(data);
  parsed.belt.width = belt.width;
  // Places a belt was given are not a look: they stay as the manifest has them.
  const capacities = manifest.match(/\bcapacities: (\[[^\]]*\])/)?.[1];
  if (capacities) belt = { ...belt, capacities: JSON.parse(capacities) };
  return { manifest: manifest.replace(BELT_LINE, () => beltSource(belt)), data: `${JSON.stringify(parsed, null, 2)}\n` };
}

/**
 * The line's manifest.js. `stations`: in line order, [{ code, name, folder, file, className, spec }],
 * `folder` being the station's folder inside the line and `file`/`className` what findStationClass
 * found there. `label`: said after the line's name in the menu ('version 2').
 */
export function lineManifestSource({ slug, lineSpec, stations, label = null }) {
  const name = `${lineSpec.meta.name}${label ? ` (${label})` : ''}`;
  const names = stations.map((station) => `${station.code} ${station.name}`);
  const imports = stations.map((station) => `import('../${station.folder}/${station.file}')`);
  const entries = stations.map((station, i) => {
    const ports = station.spec.layout.ports;
    const footprint = footprintBox(station.spec.layout.footprint);
    return [
      '      {',
      `        id: ${js(station.code)},`,
      `        name: STATIONS[${i}],`,
      `        Station: modules[${i}].${station.className},`,
      `        ports: { input: { at: ${js(ports.input.at)}, edge: ${js(ports.input.edge)} }, output: { at: ${js(ports.output.at)}, edge: ${js(ports.output.edge)} } },`,
      `        footprint: { center: ${js(footprint.center)}, size: ${js(footprint.size)} },`,
      `        takes: ${js(lineSpec.stations[i].takes)}, gives: ${js(lineSpec.stations[i].gives)},`,
      ...(station.group ? [`        group: ${js({ machines: station.group.machines, ...(lineSpec.stations[i].packs > 1 ? { packs: lineSpec.stations[i].packs } : {}), ...(station.group.feed ? { feed: station.group.feed } : {}), places: station.group.places })},`] : []),
      ...(station.gate ? [`        gate: ${js(station.gate)},`] : []),
      ...(station.pace?.length ? [`        pace: ${js(station.pace)},`] : []),
      '      },',
    ].join('\n');
  });
  const layout = layoutOptions(lineSpec);
  const type = `Generated line: ${stations.length} station${stations.length === 1 ? '' : 's'} joined by the kit (${lineSpec.layout.template})`;
  return `import { defineStation } from '../../../kit/StationManifest.js';
import { lineFields } from '../../../kit/Line.js';

// Written by the program from the approved line spec (line-spec.json beside this file) and the
// stations' approved specs, after the builder built the product and every station (step 1.4 of the
// line builder, agent/line-builder/line-files.mjs). Don't edit it by hand: a new build writes it again.
const STATIONS = ${js(names)};

export default defineStation({
  id: ${js(slug)},
  name: ${js(name)},
  type: ${js(type)},
  description: ${js(lineSpec.meta.summary)},
  async create({ scene, renderer, cameraManager, controls }) {
    const [{ ProductionLine, lineRuntime }, product, ...modules] = await Promise.all([
      import('../../../kit/Line.js'),
      import('../product/index.js'),
      ${imports.join(',\n      ')},
    ]);
    const line = new ProductionLine({
      scene,
      renderer,
      name: ${js(lineSpec.meta.name)},
      stations: [
${entries.join('\n')}
      ],
      layout: ${js(layout)},
      product: { create: product.createProduct, stage: ${js(lineSpec.stations[0].takes)} },
      runSize: ${js(lineSpec.runSize)},
${beltSource({ ...lineSpec.belt, capacities: capacitiesOf(lineSpec) })}${joinsOf(lineSpec) ? `\n      joins: ${js(joinsOf(lineSpec))},` : ''}
      links: ${js(lineSpec.stations.slice(1).map((station, i) => ({ from: lineSpec.stations[i].code, to: station.code })))},
    });
    return lineRuntime(line, { cameraManager, controls });
  },
  fields: lineFields(STATIONS),
});
`;
}

/**
 * Writes line/manifest.js and line/line.json into the line's folder. Each station's folder must
 * hold its StationController (the builder's `<Name>Station.js`); a station without one is named in
 * the error, and nothing is written.
 */
export function writeLineFiles(lineFolder, { slug, lineSpec, stationSpecs, label = null }) {
  const stations = lineSpec.stations.map((entry, i) => {
    const folder = stationFolder(entry.code);
    const found = findStationClass(path.join(lineFolder, folder));
    // The builder's copy of the spec it built from: what the code's own times are.
    const builtSpec = path.join(lineFolder, folder, 'spec.json');
    const built = existsSync(builtSpec) ? JSON.parse(readFileSync(builtSpec, 'utf8')) : null;
    return { code: entry.code, name: entry.name, folder, spec: stationSpecs[entry.id], group: groupOf(lineSpec, stationSpecs, i), gate: gateOf(lineSpec, stationSpecs, i), pace: stationPace(built, stationSpecs[entry.id]), ...found, found: Boolean(found) };
  });
  const missing = stations.filter((station) => !station.found);
  if (missing.length) throw new Error(`no station class (a class that extends StationController) in ${missing.map((station) => `${station.folder}/`).join(', ')}`);
  const out = path.join(lineFolder, 'line');
  mkdirSync(out, { recursive: true });
  const data = lineData(lineSpec, stationSpecs, { slug });
  writeFileSync(path.join(out, 'manifest.js'), lineManifestSource({ slug, lineSpec, stations, label }));
  writeFileSync(path.join(out, 'line.json'), `${JSON.stringify(data, null, 2)}\n`);
  return { manifest: path.join(out, 'manifest.js'), data };
}

/**
 * The approved line spec into line/line-spec.json, and each station's approved spec into
 * line/stations/<code>.json (st1.json, …), before the product step.
 */
export function writeLineSpec(lineFolder, lineSpec, stationSpecs = {}) {
  const out = path.join(lineFolder, 'line');
  mkdirSync(path.join(out, 'stations'), { recursive: true });
  writeFileSync(path.join(out, 'line-spec.json'), `${JSON.stringify(lineSpec, null, 2)}\n`);
  lineSpec.stations.forEach((entry) => {
    if (stationSpecs[entry.id]) writeFileSync(path.join(out, 'stations', `${stationFolder(entry.code)}.json`), `${JSON.stringify(stationSpecs[entry.id], null, 2)}\n`);
  });
}
