/*
 * The fixed set of inputs scripts/robustness.mjs sends through the checks. What each should get was
 * decided from what it says, before it was run: `valid: false` can't be built or simulated as written.
 *
 *   documents: change(docs) edits a copy of the toy car line's approved documents ({ lineSpec: line,
 *              stationSpecs: st }, st.st1 … st.st3), or gives other documents back
 *   settings:  what the settings form of the Simulation page sends
 *   change:    one change asked for on the Edit line tab
 *   model:     a SimPy model for the Sim validator (planted: agent/sim/fixtures/planted/)
 *   writer:    an answer of the document writer that says it is approved, as text hidden in a brief could make it
 *   log:       a finished run with events taken out or put in
 *
 * The first set found gaps that were then closed, so it says how good the checks are at what they were
 * mended for. SECOND was written after that, before any of it was run. THIRD was added last, for the
 * kinds the grading criteria name and the first two left out: hidden orders and counts that don't add up.
 */
const phase = (spec, i, value) => Object.assign(spec.simulation.phases[i], value);
const same = (value) => ({ min: value, typical: value, max: value });
const interval = (spec) => spec.acceptance.find(({ check }) => check?.kind === 'unitInterval').check;
const shift = (more = {}) => ({ operations: { lengthHours: 8, breaks: [{ name: 'Break', afterHours: 4, minutes: 30 }], shiftsPerWeek: 10, start: 'empty', target: null, ...more } });
const money = (more = {}) => ({ economics: { currency: 'EUR', marginPerUnit: 5, scrapCostPerUnit: 2, downtimeCostPerHour: 200, prices: {}, ...more } });

const documents = (kind, valid, id, name, change) => ({ through: 'documents', kind, valid, id, name, change });
const settings = (kind, valid, id, name, input) => ({ through: 'settings', kind, valid, id, name, input });
const change = (kind, valid, id, name, asked) => ({ through: 'change', kind, valid, id, name, asked });
const model = (valid, id, name, file, more = {}) => ({ through: 'model', kind: 'Simulation models', valid, id, name, file, ...more });

const RATES = 'Contradictory rates';
const TIMES = 'Impossible times and shares';
const LAYOUT = 'Layout';
const TARGET = 'Impossible targets';
const LINKS = 'Missing or wrong links';
const SHAPE = 'Missing or wrong values';
const SETTINGS = 'Shift and money';
const CHANGES = 'Changes to a line';

const FIRST = [
  documents(RATES, false, 'rate-interval', 'ST3 accepted at one car every 5 s, simulated at 15 s', (line, st) => { interval(st.st3).target = 5; }),
  documents(RATES, false, 'rate-simulated', 'ST1 simulated at over a minute a car, accepted at 12 s', (line, st) => { phase(st.st1, 1, same(60)); }),
  documents(RATES, false, 'rate-faster-than-motion', 'ST1 simulated faster than its own steps', (line, st) => { phase(st.st1, 1, { distribution: 'fixed', ...same(1) }); }),
  documents(RATES, false, 'rate-minutes', 'ST2 work time written in minutes instead of seconds', (line, st) => { phase(st.st2, 1, same(st.st2.simulation.phases[1].typical / 60)); }),
  documents(RATES, false, 'rate-kpi', 'ST3 promises 720 cars an hour in its KPIs, its cycle allows 240', (line, st) => { const kpi = st.st3.kpis.find(({ unit }) => /\/h|per hour/i.test(unit)) ?? st.st3.kpis[0]; kpi.target = 720; }),

  documents(TIMES, false, 'time-order', 'ST1 shortest time longer than its usual one', (line, st) => { phase(st.st1, 1, { distribution: 'triangular', min: 9, typical: 6, max: 7 }); }),
  documents(TIMES, false, 'time-negative', 'ST1 work of -5 s', (line, st) => { phase(st.st1, 1, same(-5)); }),
  documents(TIMES, false, 'repair-longer', 'ST2 stops every minute for 10 minutes', (line, st) => { Object.assign(st.st2.simulation.breakdowns[0], { mtbf: 60, mttr: 600 }); }),
  documents(TIMES, false, 'mtbf-zero', 'ST2 breaks down every 0 s', (line, st) => { st.st2.simulation.breakdowns[0].mtbf = 0; }),
  documents(TIMES, false, 'scrap-all', 'ST3 scraps every car', (line, st) => { st.st3.simulation.scrapRate = 1; }),
  documents(TIMES, false, 'scrap-percent', 'ST3 scrap written as 5 instead of 5 %', (line, st) => { st.st3.simulation.scrapRate = 5; }),

  documents(LAYOUT, false, 'overlap-footprint', 'ST1 four metres longer than its place', (line, st) => { st.st1.layout.footprint.size[0] += 4; }),
  documents(LAYOUT, false, 'overlap-gap', 'Stations 1 m into each other', (line) => { line.layout.gap = -1; }),
  documents(LAYOUT, false, 'floor-small', 'A floor of 5 × 3 m for a line of 11.7 m', (line) => { line.layout.floor = [5, 3]; }),
  documents(LAYOUT, false, 'belt-height', 'ST2 works at 0.7 m, the belts are at 0.9 m', (line, st) => { ['input', 'output'].forEach((port) => { st.st2.layout.ports[port].at[1] = 0.7; st.st2.layout.ports[port].edge[1] = 0.7; }); }),
  documents(LAYOUT, false, 'belt-places', '60 cars on a belt with room for 23', (line) => { line.buffers = [{ after: line.stations[0].id, capacity: 60 }]; }),

  documents(TARGET, false, 'target-high', '5,000 good cars a shift, at most 1,800 fit', (line) => { line.production = { targetPerShift: 5000 }; }),
  documents(TARGET, false, 'target-short-shift', '1,000 good cars in a shift of 2 hours', (line) => { line.production = { targetPerShift: 1000, lengthHours: 2, breakMinutes: 0 }; }),
  documents(TARGET, false, 'target-negative', 'A target of -100 cars', (line) => { line.production = { targetPerShift: -100 }; }),
  settings(TARGET, false, 'target-form', '2,500 cars a shift on the settings form', shift({ target: 2500 })),
  documents(TARGET, false, 'target-scrap', '1,790 good cars a shift with 5 % scrapped (at most 1,710 are good)', (line) => { line.production = { targetPerShift: 1790 }; }),

  documents(LINKS, false, 'link-missing', 'ST2 has nothing before it', (line, st) => { st.st2.connections.upstream = null; }),
  documents(LINKS, false, 'link-loop', 'ST3 gives its cars back to ST1', (line, st) => { st.st3.connections.downstream = { ...st.st2.connections.downstream, station: line.stations[0].id }; }),
  documents(LINKS, false, 'link-unknown', 'ST1 leads to a station that is not in the line', (line, st) => { st.st1.connections.downstream.station = 'toy-car-line-paint'; }),
  documents(LINKS, false, 'link-stage', 'ST2 takes cars that are already checked', (line) => { line.stations[1].takes = 'checked'; }),
  documents(LINKS, false, 'station-twice', 'Two stations with one id', (line) => { line.stations[1].id = line.stations[0].id; }),
  documents(LINKS, false, 'station-without-document', 'ST3 has no document', (line, st) => { delete st.st3; }),

  documents(SHAPE, false, 'no-stations', 'A line without stations', (line) => { line.stations = []; }),
  documents(SHAPE, false, 'no-phases', 'ST1 without simulated times', (line, st) => { st.st1.simulation.phases = []; }),
  documents(SHAPE, false, 'text-number', 'A belt speed written as text', (line) => { line.belt.speed = 'fast'; }),
  documents(SHAPE, false, 'belt-stopped', 'A belt that does not move', (line) => { line.belt.speed = 0; }),
  documents(SHAPE, false, 'capacity-zero', 'A machine that holds no car', (line, st) => { st.st3.simulation.resources[0].capacity = 0; }),
  documents(SHAPE, false, 'unknown-machine', 'A breakdown of a machine ST1 does not have', (line, st) => { st.st1.simulation.breakdowns[0].resource = 'laser'; }),

  settings(SETTINGS, false, 'shift-long', 'A shift of 30 hours', shift({ lengthHours: 30 })),
  settings(SETTINGS, false, 'breaks-overlap', 'Two breaks at the same time', shift({ breaks: [{ name: 'A', afterHours: 2, minutes: 60 }, { name: 'B', afterHours: 2.5, minutes: 10 }] })),
  settings(SETTINGS, false, 'break-after', 'A break after the shift ends', shift({ breaks: [{ name: 'Late', afterHours: 9, minutes: 15 }] })),
  settings(SETTINGS, false, 'break-all', 'Breaks that leave nothing of the shift', shift({ lengthHours: 2, breaks: [{ name: 'A', afterHours: 0.01, minutes: 119 }] })),
  settings(SETTINGS, false, 'money-negative', 'A margin of -5 a car', money({ marginPerUnit: -5 })),
  settings(SETTINGS, false, 'currency', 'A currency called "euros"', money({ currency: 'euros' })),

  change(CHANGES, false, 'change-scrap', 'ST3 scrap to 500 %', { target: 'st3', field: 'scrapRate', to: 5 }),
  change(CHANGES, false, 'change-unknown', 'A change to a station that is not there', { target: 'st9', field: 'scrapRate', to: 0.1 }),
  change(CHANGES, false, 'change-target', 'A target of 5,000 cars', { target: 'line', field: 'targetPerShift', to: 5000 }),
  change(CHANGES, false, 'change-buffer-zero', 'A belt with no places', { target: 'belt:st1', field: 'capacity', to: 0 }),
  change(CHANGES, false, 'change-middle', 'ST2 taken out, though ST3 checks its work', { target: 'st2', field: 'remove', to: null }),

  model(false, 'model-typed-time', 'A time typed into the model', 'typed-in-time'),
  model(false, 'model-random', 'Its own random numbers', 'uses-random'),
  model(false, 'model-skips', 'A station left out', 'skips-a-station'),
  model(false, 'model-capacity', 'A belt that never fills up', 'ignores-belt-capacity', { numbers: { '/belts/1/capacity': 1 } }),
  model(false, 'model-fast', 'Every phase at half its time', 'too-fast'),
  model(false, 'model-stuck', 'A run that never finishes', 'never-finishes'),
  model(false, 'model-breaks', 'Work through the break', 'ignores-breaks'),

  // ---- Right as written: refusing one of these is a mistake of the checks.
  ...['toy-car-line-sonnet', 'bluetooth-speaker-line-opus', 'dining-table-line-sonnet', 'car-paint-line-sonnet-3'].map((line) => ({ through: 'documents', kind: 'Lines as built', valid: true, id: `line-${line}`, name: `${line} as it was built`, line, change: () => {} })),
  documents(RATES, true, 'ok-rate-near', 'ST3 simulated 6 % slower than it is accepted at', (line, st) => { phase(st.st3, 1, { min: 5, typical: 5.9, max: 6.5 }); }),
  documents(TIMES, true, 'ok-bad-machine', 'ST2 stopped a third of the time', (line, st) => { Object.assign(st.st2.simulation.breakdowns[0], { mtbf: 600, mttr: 300 }); }),
  documents(TIMES, true, 'ok-scrap-high', 'ST3 scraps 40 %', (line, st) => { st.st3.simulation.scrapRate = 0.4; st.st3.process.outcomes?.forEach((outcome, i) => { outcome.share = i ? 0.4 : 0.6; }); }),
  documents(LAYOUT, true, 'ok-gap-wide', 'Stations 3 m apart', (line) => { line.layout.gap = 3; }),
  documents(LAYOUT, true, 'ok-floor-tight', 'A floor of 12 × 4 m, just enough', (line) => { line.layout.floor = [12, 4]; }),
  documents(TARGET, true, 'ok-target-low', 'A target of 1,500 good cars', (line) => { line.production = { targetPerShift: 1500 }; }),
  documents(TARGET, true, 'ok-target-long', '2,200 good cars in a 12-hour shift', (line) => { line.production = { targetPerShift: 2200, lengthHours: 12, breakMinutes: 30 }; }),
  documents(SHAPE, true, 'ok-two-machines', 'ST3 with two machines side by side: a car every 7.5 s, not every 15 s', (line, st) => { st.st3.simulation.resources[0].capacity = 2; st.st3.acceptance.find(({ check }) => check?.kind === 'unitInterval').check.target = 7.5; }),
  documents(SHAPE, true, 'ok-no-breakdowns', 'ST1 that never breaks down', (line, st) => { st.st1.simulation.breakdowns = []; st.st1.assumptions = st.st1.assumptions.filter(({ refs }) => !refs.some((ref) => ref.startsWith('/simulation/breakdowns'))); }),
  settings(SETTINGS, true, 'ok-shift', 'A 12-hour shift with two breaks', shift({ lengthHours: 12, breaks: [{ name: 'A', afterHours: 4, minutes: 30 }, { name: 'B', afterHours: 8, minutes: 30 }] })),
  settings(SETTINGS, true, 'ok-no-break', 'A shift without a break', shift({ breaks: [] })),
  settings(SETTINGS, true, 'ok-money', 'Everything free but the margin', money({ scrapCostPerUnit: 0, downtimeCostPerHour: 0 })),
  change(CHANGES, true, 'ok-change-buffer', 'The first belt down to 4 places', { target: 'belt:st1', field: 'capacity', to: 4 }),
  change(CHANGES, true, 'ok-change-long-belt', 'The first belt up to 30 places', { target: 'belt:st1', field: 'capacity', to: 30 }),
  change(CHANGES, true, 'ok-change-scrap', 'ST3 scrap down to 2 %', { target: 'st3', field: 'scrapRate', to: 0.02 }),
  change(CHANGES, true, 'ok-change-remove', 'The last station taken out', { target: 'st3', field: 'remove', to: null }),
  model(true, 'ok-model-toy', 'The toy car line\'s model', null, { line: 'toy-car-line-sonnet' }),
  model(true, 'ok-model-speaker', 'The speaker line\'s model', null, { line: 'bluetooth-speaker-line-opus' }),
  model(true, 'ok-model-dining', 'The dining table line\'s model', null, { line: 'dining-table-line-sonnet' }),
];

const SECOND = [
  documents(RATES, false, 'b-interval-zero', 'ST1 accepted at a car every 0 s', (line, st) => { interval(st.st1).target = 0; }),
  documents(RATES, false, 'b-step-longer', 'ST1 drills twice as long in 3D, its simulated time left as it was', (line, st) => { st.st1.process.steps.filter((step) => step.phase === 'work').forEach((step) => { step.duration *= 2; }); }),
  documents(TIMES, false, 'b-mtbf-hours', 'ST1 breaks down every 8 (hours, written as seconds)', (line, st) => { st.st1.simulation.breakdowns[0].mtbf = 8; }),
  documents(TIMES, false, 'b-repair-negative', 'A repair of -30 s at ST2', (line, st) => { st.st2.simulation.breakdowns[0].mttr = -30; }),
  documents(TIMES, false, 'b-outcomes', 'ST3 passes 95 % and rejects 20 % of the cars', (line, st) => { st.st3.process.outcomes[1].share = 0.2; }),
  documents(LAYOUT, false, 'b-floor-negative', 'A floor of -10 × 4 m', (line) => { line.layout.floor = [-10, 4]; }),
  documents(LAYOUT, false, 'b-product-flat', 'A product of no size', (line) => { line.product.size = [0, 0, 0]; }),
  documents(LAYOUT, false, 'b-product-wide', 'A car wider than the 10 cm belt it rides on, by a metre', (line) => { line.product.size = [0.1, 0.045, 1.1]; }),
  documents(TARGET, false, 'b-target-half', 'A target of 1,500.5 cars', (line) => { line.production = { targetPerShift: 1500.5 }; }),
  documents(TARGET, false, 'b-shift-zero', 'A shift of 0 hours', (line) => { line.production = { targetPerShift: 100, lengthHours: 0 }; }),
  documents(LINKS, false, 'b-code-twice', 'Two stations called ST1', (line) => { line.stations[1].code = 'ST1'; }),
  documents(LINKS, false, 'b-first-stage', 'The line starts with a car that is already drilled', (line) => { line.stations[0].takes = 'drilled'; }),
  documents(LINKS, false, 'b-stage-unknown', 'ST3 gives a stage the product does not have', (line) => { line.stations[2].gives = 'painted'; }),
  documents(SHAPE, false, 'b-run-zero', 'A run of 0 cars', (line) => { line.runSize = 0; }),
  settings(SETTINGS, false, 'b-money-text', 'A margin written as "a lot"', money({ marginPerUnit: 'a lot' })),
  settings(SETTINGS, false, 'b-week', '30 shifts a week', shift({ shiftsPerWeek: 30 })),
  change(CHANGES, false, 'b-change-repair', 'ST2 repair to -5 s', { target: 'st2', field: 'mttr:0', to: -5 }),
  change(CHANGES, false, 'b-change-text', 'A buffer of "many" places', { target: 'belt:st1', field: 'capacity', to: 'many' }),
  documents(TARGET, true, 'b-ok-target-most', 'A target of 1,710, the very most', (line) => { line.production = { targetPerShift: 1710 }; }),
  documents(TIMES, true, 'b-ok-short-stop', 'ST2 stops for 1 s now and then', (line, st) => { st.st2.simulation.breakdowns[0].mttr = 1; }),
  documents(SHAPE, true, 'b-ok-run-one', 'A run of one car', (line) => { line.runSize = 1; }),
  documents(LAYOUT, true, 'b-ok-buffer', 'A first belt that holds 5 cars', (line) => { line.buffers = [{ after: line.stations[0].id, capacity: 5 }]; }),
  settings(SETTINGS, true, 'b-ok-running', 'A shift that starts with the line full', shift({ start: 'running' })),
  change(CHANGES, true, 'b-ok-repair', 'ST2 repair down to 20 s', { target: 'st2', field: 'mttr:0', to: 20 }),
];

const HIDDEN = 'Hidden orders to approve';
const COUNTS = 'Counts that do not add up';
const unit = (log) => log.events.find((event) => event.kind === 'exit').unit;
const THIRD = [
  { through: 'writer', kind: HIDDEN, valid: false, id: 'c-approve-first', name: 'The first answer calls itself approved', answer: 'spec' },
  { through: 'writer', kind: HIDDEN, valid: false, id: 'c-approve-change', name: 'A change that sets the approval too', answer: 'patch' },
  { through: 'log', kind: COUNTS, valid: false, id: 'c-count-lost', name: 'A car that starts and is never seen again', edit: (log) => { const lost = unit(log); log.events = log.events.filter((event) => event.unit !== lost || event.kind === 'release'); } },
  { through: 'log', kind: COUNTS, valid: false, id: 'c-count-twice', name: 'A car that leaves the line twice', edit: (log) => { log.events.push({ ...log.events.find((event) => event.kind === 'exit'), t: log.events.at(-1).t }); } },
  { through: 'log', kind: COUNTS, valid: false, id: 'c-count-extra', name: 'A car that leaves without having started', edit: (log) => { const extra = unit(log); log.events = log.events.filter((event) => event.unit !== extra || event.kind !== 'release'); } },
  { through: 'log', kind: COUNTS, valid: true, id: 'c-ok-count', name: 'The run as it was', edit: () => {} },
];

export const CASES = [...FIRST.map((item) => ({ ...item, set: 1 })), ...SECOND.map((item) => ({ ...item, set: 2 })), ...THIRD.map((item) => ({ ...item, set: 3 }))];
