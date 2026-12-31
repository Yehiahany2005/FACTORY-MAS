// Why the line does as it does: the charts under the line map, one at a time (line-home.js).
//
//   chartsOf(results, sim)  → [{ id, name, lede, draw }]
import { h, icon } from '../../common/dom.js';
import { drawing } from './art.js';
import { stateBar, stateLegend } from './line-map.js';
import { see } from './places.js';
import { baseOf, cash, downtimeRows, lossSteps, num, pct, runningFigures, shiftStrip } from './sim-model.js';
import { table } from './sim-parts.js';
import { mapRows } from './workspace-model.js';

export function chartsOf(results, sim) {
  const { kpis } = baseOf(results);
  const steps = lossSteps(results);
  const strip = shiftStrip(results);
  const neck = sim.stations.find((station) => station.id === results.bottleneck);
  const stopped = downtimeRows(results, sim.stations).reduce((sum, row) => sum + row.minutes, 0);
  return [
    { id: 'lost', name: 'Lost units', icon: 'trending-down', figure: `−${num(steps.capacity - kpis.output.mean, 1)}`, lede: 'What the slowest station could make with no loss at all, and where units go on the way to the good ones you get.', draw: () => lossChart(results) },
    { id: 'stations', name: 'Stations', icon: 'factory', figure: neck ? `${neck.code} is slowest` : String(sim.stations.length), lede: 'What each station does with the shift. The one that works most of it is the one that sets the pace.', draw: () => stationChart(results, sim) },
    { id: 'oee', name: 'OEE', icon: 'gauge', figure: pct(kpis.oee.mean), lede: 'OEE at the bottleneck is three shares multiplied: how much of the shift it runs, how fast, and how much of it is good.', draw: () => oeeChart(results) },
    { id: 'money', name: 'Money', icon: 'coins', figure: cash(kpis.contribution.mean, results.economics.currency), lede: 'Follow the money of one shift: what the good units bring in, what is taken off on the way, and what is left.', draw: () => moneyChart(results, sim) },
    { id: 'stops', name: 'Breakdowns', icon: 'wrench', figure: `${num(stopped, stopped < 10 ? 1 : 0)} min`, lede: 'Minutes stopped a shift, by cause, longest first. The thin line is the 95 % range.', draw: () => stopsChart(results, sim.stations) },
    strip && { id: 'shifts', name: 'Every run', icon: 'chart-column', figure: strip.target === null ? `${strip.points.length} runs` : `${strip.hits} of ${strip.points.length}`, lede: 'Good units in each of the 30 runs of the shift. They differ by luck alone: when things break, how long that takes, what is scrapped. Select one to watch it in 3D.', draw: () => shiftsChart(results) },
  ].filter(Boolean);
}

const row3d = (request, label) => h('button', { type: 'button', class: 'wc-see', title: label, 'aria-label': label, onclick: () => see(request) }, icon('boxes', 14));
const asTable = (body) => h('details', { class: 'wc-table' }, h('summary', {}, icon('layout-grid', 13), 'As a table'), h('div', { class: 'ag-sim-table-scroll' }, body));

/** From what the bottleneck could make down to the good units: each loss where it falls on one scale. */
function lossChart(results) {
  const steps = lossSteps(results);
  const at = (value) => `${(value / steps.capacity) * 100}%`;
  return h('div', { class: 'wc wc-loss', role: 'list' }, steps.rows.map((row) => h('div', { role: 'listitem', class: `wc-row is-${row.kind}` },
    h('span', { class: 'wc-name' }, row.kind === 'loss' ? row.name : row.name === 'Capacity' ? 'With no loss at all' : row.name, row.kind === 'loss' && h('small', {}, row.why)),
    h('span', { class: 'wc-track' }, h('i', { style: { left: at(row.from), width: row.value > 0 ? `max(3px, ${at(row.value)})` : '0' } })),
    h('b', { class: 'wc-value' }, row.kind === 'loss' ? (row.value > 0 ? `−${num(row.value, 1)}` : '0') : num(row.value, 1)))));
}

function stationChart(results, sim) {
  const rows = mapRows(baseOf(results), sim.stations, { bottleneck: results.bottleneck, plannedSeconds: results.shift?.plannedSeconds });
  return h('div', { class: 'wc wc-stations' }, stateLegend(), rows.map((row) => h('div', { class: `wc-row${row.bottleneck ? ' is-neck' : ''}` },
    h('span', { class: 'wc-name' }, `${row.code} ${row.name}`, row.bottleneck && h('small', {}, 'holds the line back')),
    stateBar(row),
    h('span', { class: 'wc-value' }, h('b', {}, pct(row.working, 0)), ' working'),
    row3d({ a: 'base', b: null, which: 'typical', moment: 'station', station: row.id }, `Watch ${row.code} at its longest stop`))));
}

function oeeChart(results) {
  const { kpis } = baseOf(results);
  const line = (name, key, note) => h('div', { class: `wc-row${key === 'oee' ? ' is-total' : ''}` },
    h('span', { class: 'wc-name' }, name, h('small', {}, note)),
    h('span', { class: 'wc-track' }, h('i', { style: { width: `${Math.min(1, Math.max(0, kpis[key].mean)) * 100}%` } })),
    h('b', { class: 'wc-value' }, pct(kpis[key].mean)));
  return h('div', { class: 'wc wc-oee' },
    line('Availability', 'availability', 'the share of the shift it isn\'t stopped'),
    line('Performance', 'performance', 'how close it comes to its best speed'),
    line('Quality', 'quality', 'the share of units that are good'),
    line('OEE', 'oee', 'the three multiplied'));
}

/**
 * The money of one shift as a stream: it comes in at the left, what is taken off turns away, and what is
 * left runs out at the right. Every width is on one scale. The steps are those of sim/KPIS.md: contribution =
 * good units × margin − scrap × its cost; profit = that − running cost − the extra cost of stops.
 */
function moneyChart(results, sim) {
  const { currency, marginPerUnit, scrapCostPerUnit } = results.economics;
  const { kpis } = baseOf(results);
  const { energy } = runningFigures(results);
  const mean = (key) => kpis[key]?.mean ?? 0;
  const lost = mean('scrap') * scrapCostPerUnit;
  const inside = mean('contribution') + lost;
  const running = mean('runningCost');
  const steps = [
    { name: 'Scrap', value: lost, note: `${num(mean('scrap'), 1)} units × ${cash(scrapCostPerUnit, currency, 2)}` },
    { name: 'Running cost', value: running, note: 'people, energy and room', after: true },
    { name: 'Extra cost of stops', value: mean('downtimeCost'), note: 'such as a repair crew', after: true },
  ].filter((step) => step.value > 0.5);
  const left = steps.reduce((sum, step) => sum - step.value, inside);
  const isProfit = steps.some((step) => step.after);
  const guesses = sim.effective.economics.assumedNames.filter((name) => name !== 'the machine prices');
  const card = (iconName, value, name, note, cls = '') => h('div', { class: cls }, icon(iconName, 18), h('dd', {}, value), h('dt', {}, name, note && h('small', {}, note)));
  return h('div', { class: 'wc wc-money' },
    h('div', { class: 'mf' },
      h('div', { class: 'mf-end is-in', style: { minHeight: `${STREAM}px` } }, h('b', {}, cash(inside, currency)), h('span', {}, 'Good units bring in'), h('small', {}, `${num(mean('output'), 1)} units × ${cash(marginPerUnit, currency, 2)}`)),
      h('div', { class: 'mf-mid' },
        stream(steps, inside, left),
        h('ul', { class: 'mf-off', style: { '--n': Math.max(1, steps.length) } }, steps.map((step) => h('li', {}, h('b', {}, `−${cash(step.value, currency)}`), h('span', {}, step.name), h('small', {}, step.note))))),
      h('div', { class: `mf-end is-out${left < 0 ? ' is-bad' : ''}`, style: { minHeight: `${Math.max(104, (Math.max(0, left) / Math.max(inside, 1)) * STREAM)}px` } }, h('b', {}, cash(left, currency)), h('span', {}, running > 0 ? 'Left at the end of the shift' : isProfit ? 'Left after stops' : 'Contribution'), h('small', {}, running > 0 ? 'your profit' : 'running cost not set yet'))),
    h('dl', { class: 'mf-week' },
      card('wallet', cash(mean('contribution'), currency), 'Contribution a shift', 'what the good units bring in, less scrap'),
      card('coins', cash(results.week?.contribution?.mean, currency), 'Contribution a week', `${results.shiftsPerWeek} shifts`),
      card('wrench', cash(results.breakdownCost?.moneyPerWeek, currency), 'Lost to breakdowns a week', 'against the same line without breakdowns', 'is-lost'),
      energy && card('zap', `${num(energy.kwh, 1)} kWh`, 'Electricity a shift', energy.perUnit ? `${num(energy.perUnit, 2)} kWh a good unit` : null)),
    guesses.length > 0 && h('p', { class: 'sw-guess' }, icon('triangle-alert', 14), `Still guesses: ${guesses.join(', ')}.`));
}

/** How high the stream is where it comes in, in pixels: both ends are as high as it is there. */
const STREAM = 132;

/** The stream itself: a band from left to right that gets thinner where something turns away downwards. */
function stream(steps, inside, left) {
  const [wide, high, top, floor] = [900, STREAM, 0, STREAM + 60];
  const scale = high / Math.max(inside, 1);
  const each = wide / Math.max(1, steps.length);
  let y = top + high;
  const off = steps.map((step, i) => {
    const thick = Math.max(3, Math.min(step.value * scale, y - top));
    const from = i * each + each * 0.16;
    const mid = i * each + each * 0.5;
    const [upper, lower] = [y - thick, y];
    y -= step.value * scale;
    // Turns down in a curve and ends in a point above its own label.
    return `<path class="m-off" style="--i:${i}" d="M${i * each} ${upper}H${from}C${mid + thick / 2} ${upper} ${mid + thick / 2} ${upper} ${mid + thick / 2} ${floor}H${mid - thick / 2}C${mid - thick / 2} ${lower} ${from} ${lower} ${i * each} ${lower}Z"/>`;
  });
  const end = Math.max(2, left * scale);
  const svg = drawing(`0 0 ${wide} ${floor}`, `
    <defs><linearGradient id="mf-gold" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="${wide}" y2="0"><stop offset="0" stop-color="#3b321a"/><stop offset="1" stop-color="#e8c468"/></linearGradient>
      <linearGradient id="mf-red"><stop offset="0" stop-color="#c9574f" stop-opacity="0"/><stop offset="0.32" stop-color="#c9574f"/></linearGradient></defs>
    <rect class="m-main" x="0" y="${top}" width="${wide}" height="${end}"/>
    ${steps.map((_, i) => { const rest = steps.slice(i).reduce((sum, step) => sum + step.value, Math.max(0, left)); return `<rect class="m-main" x="0" y="${top}" width="${Math.max(0, i * each + each * 0.16)}" height="${rest * scale}"/>`; }).join('')}
    ${off.join('')}
    ${[0, 1, 2, 3, 4].map((i) => `<circle class="m-flow" style="--i:${i}" cx="0" cy="${top + end * (0.2 + 0.15 * i)}" r="3"/>`).join('')}`, 'mf-stream');
  svg.setAttribute('preserveAspectRatio', 'none');
  return svg;
}

function stopsChart(results, stations) {
  const rows = downtimeRows(results, stations);
  if (!rows.length) return h('p', { class: 'wc-none' }, icon('circle-check', 16), 'Nothing broke down.');
  const most = Math.max(...rows.map((row) => row.high ?? row.minutes));
  return h('div', { class: 'wc wc-stops' }, rows.map((row) => h('div', { class: 'wc-row' },
    h('span', { class: 'wc-name' }, `${row.code} ${row.cause}`),
    h('span', { class: 'wc-track' }, h('i', { style: { width: `${(row.minutes / most) * 100}%` } }), h('u', { style: { left: `${(row.low / most) * 100}%`, width: `${((row.high - row.low) / most) * 100}%` } })),
    h('span', { class: 'wc-value' }, h('b', {}, num(row.minutes, 1)), ' min', h('small', {}, `${num(row.stops, 1)} stop${row.stops === 1 ? '' : 's'}`)),
    row3d({ a: 'base', b: null, which: 'worst', moment: 'station', station: row.station }, `Watch ${row.code}'s longest stop in the worst run`))),
  asTable(table(['Station', 'Cause', 'Minutes a shift', '95 % range', 'Stops a shift'], rows.map((row) => [row.code, row.cause, num(row.minutes, 1), `${num(row.low, 1)} to ${num(row.high, 1)}`, num(row.stops, 1)]))));
}

/** Every run as a column; the scale starts near the lowest, so it says so. */
function shiftsChart(results) {
  const strip = shiftStrip(results);
  const span = strip.max - strip.min || 1;
  const at = (value) => `${((value - strip.min) / span) * 100}%`;
  const said = h('p', { class: 'wc-said', role: 'status' }, `${num(strip.mean, 1)} on average, from ${num(Math.min(...strip.points.map((p) => p.output)))} to ${num(Math.max(...strip.points.map((p) => p.output)))}`);
  const rest = said.textContent;
  return h('div', { class: 'wc wc-shifts' }, said,
    h('div', { class: 'wc-plot' },
      h('span', { class: 'wc-axis is-top' }, num(strip.max)), h('span', { class: 'wc-axis' }, num(strip.min)),
      strip.target !== null && h('span', { class: 'wc-target', style: { bottom: at(strip.target) } }, h('em', {}, `Target ${num(strip.target)}`)),
      h('div', { class: 'wc-columns' }, strip.points.map((point) => {
        const text = `Shift ${point.seed}: ${num(point.output)} units${strip.target === null ? '' : point.hit ? ', reaches the target' : ', below the target'}`;
        const say = () => { said.textContent = `${text}. Select it to watch it in 3D`; };
        const back = () => { said.textContent = rest; };
        return h('button', { type: 'button', class: point.hit ? '' : 'is-miss', 'aria-label': text, onmouseenter: say, onfocus: say, onmouseleave: back, onblur: back, onclick: () => see({ a: 'base', b: null, seed: point.seed }) }, h('i', { style: { height: at(point.output) } }));
      }))),
    asTable(table(['Shift', 'Good units', 'Target'], strip.points.map((point) => [String(point.seed), num(point.output), strip.target === null ? '–' : point.hit ? 'reached' : 'missed']))));
}
