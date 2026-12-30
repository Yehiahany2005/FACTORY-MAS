import Ajv2020 from 'ajv/dist/2020.js';
import schema from './line-spec.schema.json';
import { linkProblems } from './lineLinks.js';
import { handOver } from './checkMovement.js';
import { LEAST_WORK, mostPerShift, scrapText, USUAL_SHIFT } from './rates.js';
import { resolvePointer } from './validateSpec.js';
import { joinAfter, joinAt } from './lineJoins.js';
import { layoutOptions, layoutStations } from './lineLayout.js';
import { LINE_TEMPLATES, layoutLine } from '../station/kit/LineLayout.js';

export { bufferAfter, fitsOn, footprintBox, layoutOptions, layoutStations } from './lineLayout.js';

/*
 * Checks a line spec (line-spec.schema.json; D40, docs/architecture/STATION_BUILDER_AGENT.md section 26) in
 * three layers, in the style of validateSpec.js:
 *   1. its shape, against the schema;
 *   2. the chain: every station takes the stage the one before it gives, starting from the
 *      product's first stage, so the product can travel the whole line;
 *   3. given the line's station specs, that they fit the line: each spec names this line and its
 *      place in it, works on the line's product at the right stages, points at its real
 *      neighbours, has its belt and ports at the line's belt height, and the stations laid out
 *      by the template (layoutLine() of src/station/kit/LineLayout.js) neither overlap nor
 *      leave the floor.
 *
 *   validateLineSpec(line, { stations }) → { valid, errors: [{ path, message }], warnings: [...] }
 *
 *   stations   optional: { [station id]: station spec }. Without it only layers 1 and 2 run
 *              (the spec writer writes the line spec before the station specs).
 *
 * `path` is a JSON Pointer into the line spec. Each station spec is still checked on its own by
 * validateSpec(); layer 3 reads only the fields that join it to the line, and is careful with
 * specs that are not finished yet. Plain code, no three.js: it runs in Node and in the browser.
 */

/** Metres two stations may differ in where the product's measuring point is at their hand-over. */
const POINT_SLACK = 0.01;
const ajv = new Ajv2020({ allErrors: true, allowUnionTypes: true, strict: true, strictRequired: false });
const checkShape = ajv.compile(schema);

/** Metres two heights may differ by and still count as one belt height (Line.js allows 5 mm). */
const HEIGHT_SLACK = 0.005;

export const LINE_SPEC_SCHEMA = schema;

export function validateLineSpec(line, { stations = null } = {}) {
  const errors = [];
  const warnings = [];
  if (!checkShape(line)) {
    checkShape.errors.forEach((error) => errors.push({ path: error.instancePath, message: describeSchemaError(error) }));
    // The later layers assume the shape is right; with shape errors they would only add noise.
    return { valid: false, errors, warnings };
  }
  const report = {
    // `fix`: what to do about it, kept apart as well so it can be counted (step 6.4).
    error: (path, message, fix = null) => errors.push({ path, message: fix ? `${message}. To fix it: ${fix}` : message, ...(fix ? { fix } : {}) }),
    warn: (path, message) => warnings.push({ path, message }),
  };
  checkIds(line, report);
  checkChain(line, report);
  checkTemplate(line, report);
  checkProduct(line, report);
  checkPacks(line, report);
  checkBuffers(line, report);
  checkJoins(line, report);
  checkAssumptions(line, report);
  if (stations) {
    checkStationSpecs(line, stations, report);
    // The layout needs every station's footprint and ports, so it runs only once all are there.
    if (line.stations.every((station) => stations[station.id])) checkLayout(line, stations, report);
  }
  return { valid: errors.length === 0, errors, warnings };
}

function describeSchemaError(error) {
  const { keyword, params, message } = error;
  if (keyword === 'additionalProperties') return `unknown field '${params.additionalProperty}'`;
  if (keyword === 'required') return `missing '${params.missingProperty}'`;
  if (keyword === 'enum') return `must be one of: ${params.allowedValues.join(', ')}`;
  if (keyword === 'const') return `must be ${JSON.stringify(params.allowedValue)}`;
  return message;
}

// ---- Layer 2: ids and the chain of stages --------------------------------------------------------

function checkIds(line, { error }) {
  const seen = { id: new Map(), code: new Map() };
  line.stations.forEach((station, i) => {
    ['id', 'code'].forEach((key) => {
      if (seen[key].has(station[key])) error(`/stations/${i}/${key}`, `'${station[key]}' is also station ${seen[key].get(station[key]) + 1}'s ${key}; every station needs its own`);
      else seen[key].set(station[key], i);
    });
  });
  const stages = new Set();
  line.product.stages.forEach(({ stage }, i) => {
    if (stages.has(stage)) error(`/product/stages/${i}/stage`, `stage '${stage}' appears twice`);
    stages.add(stage);
  });
}

/**
 * The product must be able to travel the whole line: the first station takes the first stage,
 * each station takes what the one before it gives, and no station hands on an earlier stage than
 * it took (a station that only checks gives the same stage it takes).
 */
function checkChain(line, { error, warn }) {
  const order = line.product.stages.map((entry) => entry.stage);
  const first = order[0];
  line.stations.forEach((station, i) => {
    const at = `/stations/${i}`;
    ['takes', 'gives'].forEach((key) => {
      if (!order.includes(station[key])) error(`${at}/${key}`, `'${station[key]}' is not one of the product's stages (${order.join(', ')})`);
    });
    if (order.indexOf(station.gives) < order.indexOf(station.takes)) error(`${at}/gives`, `${station.code} gives '${station.gives}', an earlier stage than the '${station.takes}' it takes`);
    if (i === 0 && station.takes !== first) error(`${at}/takes`, `the first station must take the product's first stage, '${first}' (it takes '${station.takes}')`);
    if (i > 0) {
      const before = line.stations[i - 1];
      if (station.takes !== before.gives) error(`${at}/takes`, `${station.code} takes '${station.takes}', but ${before.code} before it gives '${before.gives}'`, `let ${before.code} give '${station.takes}', or ${station.code} take '${before.gives}'`);
    }
  });
  const last = line.stations.at(-1);
  if (last && last.gives !== order.at(-1)) warn(`/stations/${line.stations.length - 1}/gives`, `the last station gives '${last.gives}', not the product's last stage '${order.at(-1)}': the later stages are never reached`);
}

/** What rides on the belt (the product, or its carrier) may stick out of it, not be twice as wide. */
function checkProduct(line, { error }) {
  const riding = line.product.carrier ?? line.product;
  const [, , width] = riding.size;
  if (width > 2 * line.belt.width) error(line.product.carrier ? '/product/carrier/size/2' : '/product/size/2', `${riding.name} is ${width} m wide, more than twice the belt's ${line.belt.width} m: it would not ride on it`, `make the belt at least ${Math.ceil(width * 100) / 100} m wide, or check the size (length, height, width in metres)`);
}

function checkTemplate(line, { error }) {
  const { template, turnAfter } = line.layout;
  const count = line.stations.length;
  if (!LINE_TEMPLATES.includes(template)) return; // the schema has already said so
  if (template === 'straight') return;
  if (count < 2) error('/layout/template', `an ${template} line needs at least two stations (this line has ${count}); use straight`);
  else if (turnAfter !== undefined && turnAfter > count - 2) error('/layout/turnAfter', `the turn must come after one of stations 1 to ${count - 1} (0 to ${count - 2}); it is ${turnAfter}`);
}

/**
 * A run must fill every pack: with 4 cars a carton and 16 cartons a pallet, a run that is not a
 * multiple of 64 leaves a pallet half full, and the line waits for the rest for ever.
 */
function checkPacks(line, { error }) {
  const whole = line.stations.reduce((product, station) => product * (station.packs ?? 1), 1);
  if (whole === 1 || line.runSize % whole === 0) return;
  const packers = line.stations.filter((station) => (station.packs ?? 1) > 1).map((station) => `${station.code} packs ${station.packs} into 1`);
  const below = Math.floor(line.runSize / whole) * whole;
  error('/runSize', `a run of ${line.runSize} can't finish: ${packers.join(', ')}, so one finished unit takes ${whole}, and ${line.runSize - below} would be left waiting`, `use a multiple of ${whole}, such as ${below || whole}`);
}

/** Each entry of `buffers` is about one belt of the line, and no belt has two. */
function checkBuffers(line, { error }) {
  const seen = new Set();
  (line.buffers ?? []).forEach(({ after }, i) => {
    const index = line.stations.findIndex((station) => station.id === after);
    if (index < 0) error(`/buffers/${i}/after`, `'${after}' is not a station of this line`);
    else if (index === line.stations.length - 1) error(`/buffers/${i}/after`, `${line.stations[index].code} is the last station: no belt leaves it for another`);
    if (seen.has(after)) error(`/buffers/${i}/after`, `the belt after '${after}' is already listed`);
    seen.add(after);
  });
}

/** Each entry of `joins` is about one place between two stations, and says what its kind needs. */
function checkJoins(line, { error }) {
  const seen = new Set();
  (line.joins ?? []).forEach(({ after, kind, height, width, pitch }, i) => {
    const at = `/joins/${i}`;
    const index = line.stations.findIndex((station) => station.id === after);
    if (index < 0) error(`${at}/after`, `'${after}' is not a station of this line`);
    else if (index === line.stations.length - 1) error(`${at}/after`, `${line.stations[index].code} is the last station: nothing joins it to another`);
    if (seen.has(after)) error(`${at}/after`, `the join after '${after}' is already listed`);
    seen.add(after);
    const needs = { rollers: { height, width, pitch }, overhead: { width, pitch }, carried: { height, width } }[kind] ?? {};
    Object.entries(needs).filter(([, value]) => value === undefined).forEach(([key]) => error(at, `a join of kind '${kind}' needs its ${key}`));
    if (kind === 'direct' && (line.buffers ?? []).some((buffer) => buffer.after === after && buffer.capacity > 1)) error(at, 'nothing stands between these stations, so no more than 1 unit can wait there', 'make it rollers or a belt, or leave out its buffer');
  });
}

function checkAssumptions(line, { error }) {
  line.assumptions.forEach((assumption, a) => assumption.refs.forEach((ref, r) => {
    if (resolvePointer(line, ref) === undefined) error(`/assumptions/${a}/refs/${r}`, `'${ref}' points at nothing`);
  }));
}

// ---- Layer 3: the station specs fit the line ------------------------------------------------------

/**
 * The links as the station specs tell them (each one's neighbours): a loop or a station that isn't
 * there is said in those words; anything else about a neighbour is checked station by station below.
 */
function checkLinks(line, stations, { error }) {
  const links = new Map();
  line.stations.forEach(({ id }) => {
    const { upstream, downstream } = stations[id]?.connections ?? {};
    if (upstream?.station) links.set(`${upstream.station} ${id}`, { from: upstream.station, to: id });
    if (downstream?.station) links.set(`${id} ${downstream.station}`, { from: id, to: downstream.station });
  });
  linkProblems({ stations: line.stations, links: [...links.values()] })
    .filter(({ kind }) => ['loop', 'unknown'].includes(kind))
    .forEach(({ message, fix }) => error('/stations', message, fix));
}

/**
 * One product, one measuring point: where it is handed over, both stations have it at the same height
 * above the port. The fault goes to the station that doesn't measure from the top of the belt or the rollers
 * between them, and to the later one when that says nothing (a product that hangs). A shuttle may set it down
 * at another height, and a port that isn't at the line's height is told apart. Documents that don't say how
 * the product moves (older ones) are left alone.
 */
function checkMeasuringPoint(line, stations, { error }) {
  line.stations.slice(1).forEach((entry, i) => {
    const before = line.stations[i];
    const join = joinAfter(line, before.id);
    if (join?.kind === 'carried') return;
    const [given, taken] = [stations[before.id] && handOver(stations[before.id], 'output'), stations[entry.id] && handOver(stations[entry.id], 'input')];
    if ([stations[before.id]?.layout?.ports?.output, stations[entry.id]?.layout?.ports?.input].some((port) => Math.abs((port?.at?.[1] ?? NaN) - line.belt.height) > POINT_SLACK)) return;
    if (!given || !taken || given.what !== taken.what || Math.abs(given.above - taken.above) <= POINT_SLACK) return;
    const above = (value) => (value === 0 ? 'at the port\'s height' : `${Math.abs(value)} m ${value > 0 ? 'above' : 'below'} the port's height`);
    const top = ['belt', 'rollers'].includes(join?.kind ?? 'belt') ? (join?.height ?? line.belt.height) - line.belt.height : NaN;
    const wrong = Math.abs(taken.above - top) <= POINT_SLACK ? i : i + 1;
    error(`/stations/${wrong}`, `${entry.code} and ${before.code} measure ${given.what} from different points: where ${before.code} hands it over its origin is ${above(given.above)}, and where ${entry.code} takes it ${above(taken.above)}`, `measure it from the same point in both: the middle of its underside, which is at the top of the belt or the rollers it stands on`);
  });
}

function checkStationSpecs(line, stations, { error }) {
  checkLinks(line, stations, { error });
  checkMeasuringPoint(line, stations, { error });
  const beltHeight = line.belt.height;
  line.stations.forEach((entry, i) => {
    const at = `/stations/${i}`;
    const spec = stations[entry.id];
    if (!spec) return error(at, `${entry.code} (${entry.id}) has no station spec yet`);
    const name = `${entry.code}'s spec`;

    // Its place in this line.
    if (spec.meta?.id !== entry.id) error(`${at}/id`, `${name} has meta.id '${spec.meta?.id}', not '${entry.id}'`);
    const place = spec.meta?.line;
    if (!place || place.id !== line.meta.id || place.order !== i + 1) {
      error(at, `${name} must have meta.line = { id: '${line.meta.id}', order: ${i + 1} } (it has ${place ? `{ id: '${place.id}', order: ${place.order} }` : 'none'})`);
    }

    // The line's product, at the stages the line gives this station.
    const product = (spec.products ?? []).find((candidate) => candidate.id === line.product.id);
    if (!product) error(at, `${name} has no product '${line.product.id}' (the line's product)`);
    else {
      if (product.arrives?.stage !== entry.takes) error(`${at}/takes`, `${name} has the product arrive at stage '${product.arrives?.stage}', but the line gives it '${entry.takes}'`);
      if (product.leaves?.stage !== entry.gives) error(`${at}/gives`, `${name} has the product leave at stage '${product.leaves?.stage}', but the line expects '${entry.gives}'`);
      if (product.madeHere) error(at, `${name} makes the product itself (madeHere), but in a line it arrives from the line`);
    }

    // Its neighbours are the stations before and after it in this line.
    const before = line.stations[i - 1] ?? null;
    const after = line.stations[i + 1] ?? null;
    const neighbour = (side, expected, stage) => {
      const actual = spec.connections?.[side] ?? null;
      if (!expected && actual) error(at, `${name} has connections.${side} '${actual.station}', but it is the ${side === 'upstream' ? 'first' : 'last'} station of the line (null)`);
      if (expected && actual?.station !== expected.id) error(at, `${name} must have connections.${side}.station '${expected.id}' (${expected.code}); it has ${actual ? `'${actual.station}'` : 'none'}`, `join it to '${expected.id}'`);
      if (expected && actual && actual.stage !== stage) error(at, `${name}'s connections.${side}.stage is '${actual.stage}'; the product crosses there at '${stage}'`, `use '${stage}' there`);
    };
    neighbour('upstream', before, entry.takes);
    neighbour('downstream', after, entry.gives);

    // One belt height for the whole line: the interface and both ports.
    const heights = [
      ['connections.interface.height', spec.connections?.interface?.height],
      ['layout.ports.input.at', spec.layout?.ports?.input?.at?.[1]],
      ['layout.ports.output.at', spec.layout?.ports?.output?.at?.[1]],
    ];
    heights.forEach(([field, height]) => {
      if (typeof height === 'number' && Math.abs(height - beltHeight) > HEIGHT_SLACK) error(at, `${name}'s ${field} is at ${height} m; the line's belts are at ${beltHeight} m`);
    });
  });
}

/** The smallest gap (to 10 cm) at which these stations stand clear of each other, or null when none does. */
function roomierGap(placed, options) {
  const from = options.gap ?? 1.2;
  for (let more = 1; more <= 80; more += 1) {
    const gap = Math.round((from + more / 10) * 10) / 10;
    if (!layoutLine(placed, { ...options, gap, gaps: (options.gaps ?? []).map((own) => (own === null ? null : Math.max(own, gap))) }).problems.length) return gap;
  }
  return null;
}

/** Breaks that leave no shift, and a target no shift of this line could reach, even without a stop. */
function checkTarget(line, stations, { error }) {
  const { lengthHours = USUAL_SHIFT.lengthHours, breakMinutes = USUAL_SHIFT.breakMinutes } = line.production ?? {};
  if (breakMinutes > lengthHours * 60 * (1 - LEAST_WORK)) {
    error('/production/breakMinutes', `${breakMinutes} minutes of breaks leave ${Math.max(0, lengthHours * 60 - breakMinutes)} of the shift's ${lengthHours * 60} minutes to work`, `keep the breaks to ${lengthHours * 60 * (1 - LEAST_WORK)} minutes, or make the shift longer`);
    return;
  }
  const target = line.production?.targetPerShift;
  const most = target ? mostPerShift(line, stations) : null;
  if (!most || target <= most.units) return;
  error('/production/targetPerShift', `${target} good units a shift is more than this line could ever make: ${most.code} ${most.name} takes ${most.seconds} s a unit, so ${most.minutes} working minutes${scrapText(most.good)} give at most ${most.units}`, `lower the target to ${most.units} or less, make ${most.code} faster (at most ${Math.floor((most.minutes * 600 * most.good) / target) / 10} s a unit) or give it a second machine, or make the shift longer`);
}

/**
 * Lays the stations out by the template (the same code the line runs) and reports what the
 * layout itself finds (overlaps, a station that can't be placed) and whether the line fits the
 * floor. The spec writer gets these back as problems to repair, so a bad layout is fixed in the
 * spec, never built.
 */
function checkLayout(line, stations, { error }) {
  const placed = layoutStations(line, stations);
  // Without a layout the target can still be checked, so it comes first.
  checkTarget(line, stations, { error });
  const missing = line.stations.filter((entry, i) => !placed[i].footprint || !placed[i].input || !placed[i].output);
  if (missing.length) return error('/layout', `can't lay the line out: ${missing.map((entry) => entry.code).join(', ')} ${missing.length === 1 ? 'has' : 'have'} no footprint or ports yet`);
  const options = layoutOptions(line);
  const result = layoutLine(placed, options);
  const room = result.problems.some((problem) => /overlap|clear of/.test(problem)) ? roomierGap(placed, options) : null;
  result.problems.forEach((problem) => error('/layout', `the ${line.layout.template} layout doesn't work: ${problem}`, !/overlap|clear of/.test(problem) ? null
    : room ? `set the gap between stations to at least ${room} m, or make their footprints smaller` : 'make their footprints smaller or keep their belts inside them, or try another template'));
  (line.buffers ?? []).forEach(({ after, capacity }, i) => {
    const index = line.stations.findIndex((station) => station.id === after);
    const join = result.joins[index];
    if (!join || capacity === undefined) return;
    const { most, kind } = joinAt(line, index, join.travel.length);
    if (capacity > most && kind === 'carried') error(`/buffers/${i}/capacity`, `the shuttle after ${line.stations[index].code} carries one unit at a time, not ${capacity}`, 'leave out its buffer, or make it rollers');
    else if (capacity > most) error(`/buffers/${i}/capacity`, `the ${{ rollers: 'roller conveyor', overhead: 'overhead rail' }[kind] ?? 'belt'} after ${line.stations[index].code} is ${Math.round(join.travel.length * 100) / 100} m long and holds at most ${most}, not ${capacity}: make it longer (gap) or ask for fewer places`);
  });
  if (!result.bounds || !line.layout.floor) return;
  const size = [result.bounds.maxX - result.bounds.minX, result.bounds.maxZ - result.bounds.minZ].map((value) => Math.round(value * 100) / 100);
  const [length, depth] = line.layout.floor;
  if (size[0] > length || size[1] > depth) {
    error('/layout/floor', `the ${line.layout.template} line needs ${size[0]} × ${size[1]} m of floor, more than the ${length} × ${depth} m it has; try another template, smaller gaps or smaller stations`);
  }
}
