// The sketch of the whole line on the Documents step (line-plan.js works it out): each station's
// floor and machines, the belts with how many units they hold, the way units go, and the floor the
// line has. A station opens its document.
import { h, icon } from '../../common/dom.js';
import { linePlan } from './line-plan.js';

const SVG = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}, ...children) => {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null && v !== false) el.setAttribute(k, v);
  for (const c of children.flat()) if (c) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
};

const [W, PAD_X, PAD_Y, MAX_H] = [960, 66, 52, 460];

/** Only the drawing, or null while the documents don't say enough for one. */
export function lineDrawing(line, docs, pick) {
  try {
    const plan = linePlan(line, Object.fromEntries(docs.filter((d) => d.doc !== 'line' && d.current).map((d) => [d.doc, d.current])));
    return plan.stations ? draw(plan, pick) : null;
  } catch { return null; }
}

export function lineSketch(line, docs, pick) {
  const specs = Object.fromEntries(docs.filter((d) => d.doc !== 'line' && d.current).map((d) => [d.doc, d.current]));
  let plan;
  try { plan = linePlan(line, specs); } catch { plan = { waiting: [], problems: ['the documents are not complete enough to lay the line out'] }; }
  const drawn = Boolean(plan.stations);
  return h('article', { class: 'ag-card ag-line-sketch' },
    h('header', {}, h('h2', {}, icon('layout-grid', 16), 'The whole line, from above'),
      h('span', { class: 'ag-card-sub' }, drawn ? `${plan.size[0]} × ${plan.size[1]} m${plan.floor ? ` on a floor of ${plan.floor[0]} × ${plan.floor[1]} m` : ''}. Open a station to read its document` : 'Before anything is built')),
    drawn ? h('div', { class: 'ag-sketch-scroll' }, draw(plan, pick)) : h('p', { class: 'ag-muted' }, plan.waiting.length ? `Drawn once ${plan.waiting.join(', ')} ${plan.waiting.length === 1 ? 'has its document' : 'have their documents'}.` : `It can't be drawn: ${plan.problems.join('; ')}.`),
    drawn && (plan.problems.length > 0 || !plan.fits) && h('p', { class: 'ag-line-sketch-bad' }, icon('triangle-alert', 14), plan.problems.length ? `As written, ${plan.problems.join('; ')}.` : 'The line is larger than its floor.'));
}

function draw(plan, pick) {
  const { minX, maxX, minZ, maxZ } = plan.bounds;
  // The floor the line has is drawn around it, centred: the documents give its size, not its place.
  const [w, d] = [Math.max(maxX - minX, plan.floor?.[0] ?? 0), Math.max(maxZ - minZ, plan.floor?.[1] ?? 0)];
  const [midX, midZ] = [(minX + maxX) / 2, (minZ + maxZ) / 2];
  const scale = Math.min((W - PAD_X * 2) / w, MAX_H / d);
  const H = d * scale + PAD_Y * 2;
  const X = (x) => W / 2 + (x - midX) * scale;
  const Z = (z) => H / 2 + (z - midZ) * scale;
  const path = (points, close) => `${points.map(([x, z], i) => `${i ? 'L' : 'M'} ${X(x).toFixed(1)} ${Z(z).toFixed(1)}`).join(' ')}${close ? ' Z' : ''}`;
  const pill = ([x, z], text, before) => svg('g', { class: 'sk-port' },
    svg('rect', { x: X(x) + (before ? -46 : 6), y: Z(z) - 11, width: 40, height: 22, rx: 11 }), svg('text', { x: X(x) + (before ? -26 : 26), y: Z(z) + 4 }, text));
  const box = (cx, cz, sx, sz, attrs) => svg('rect', { x: X(cx - sx / 2), y: Z(cz - sz / 2), width: sx * scale, height: sz * scale, ...attrs });

  const station = (s) => {
    const open = () => pick(s.id);
    const g = svg('g', { class: `sk-station${s.overlaps ? ' is-bad' : ''}`, role: 'button', tabindex: 0, 'aria-label': `Open the document of ${s.code} ${s.name}` },
      svg('title', {}, `${s.code} ${s.name}${s.overlaps ? ': overlaps another station' : ''}`),
      svg('path', { class: 'sk-station-floor', d: path(s.corners, true) }),
      s.equipment.map((item) => svg('path', { class: 'sk-station-machine', d: path(item.corners, true) }, svg('title', {}, item.name))),
      svg('g', { class: 'sk-station-code' }, svg('rect', { x: X(s.center[0]) - 22, y: Z(s.center[1]) - 13, width: 44, height: 26, rx: 13 }), svg('text', { x: X(s.center[0]), y: Z(s.center[1]) + 4.5 }, s.code)));
    g.addEventListener('click', open);
    g.addEventListener('keydown', (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); open(); } });
    return g;
  };
  const belt = (b) => {
    const [x, z] = b.points[Math.floor(b.points.length / 2)];
    return svg('g', { class: 'sk-belt' },
      svg('title', {}, `${b.from} to ${b.to}: ${b.length} m, holds ${b.places}`),
      svg('path', { class: 'sk-belt-bed', d: path(b.points) }), svg('path', { class: 'sk-flow', fill: 'none', d: path(b.points), 'marker-end': 'url(#sk-line-arrow)' }),
      svg('text', { class: 'sk-belt-places', x: X(x), y: Z(z) - 13 }, `holds ${b.places}`));
  };
  return svg('svg', { viewBox: `0 0 ${W} ${H.toFixed(0)}`, class: 'ag-sketch is-line', role: 'group', 'aria-label': 'The line from above' },
    svg('defs', {},
      svg('pattern', { id: 'sk-line-grid', width: scale, height: scale, patternUnits: 'userSpaceOnUse', x: X(midX - w / 2), y: Z(midZ - d / 2) }, svg('path', { d: `M ${scale} 0 L 0 0 0 ${scale}`, class: 'sk-grid-line' })),
      svg('marker', { id: 'sk-line-arrow', viewBox: '0 0 10 10', refX: 6, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto' }, svg('path', { d: 'M 0 1 L 8 5 L 0 9 z', class: 'sk-arrow-head' }))),
    box(midX, midZ, w, d, { rx: 8, class: `sk-floor${plan.fits ? '' : ' is-bad'}` }),
    box(midX, midZ, w, d, { rx: 8, fill: 'url(#sk-line-grid)', class: 'sk-gridfill' }),
    svg('g', { class: 'sk-dim' },
      svg('line', { x1: X(minX), x2: X(maxX), y1: Z(midZ - d / 2) - 16, y2: Z(midZ - d / 2) - 16 }),
      svg('text', { x: X(midX), y: Z(midZ - d / 2) - 23, class: 'sk-dim-text' }, `${plan.size[0]} m`)),
    plan.belts.map(belt),
    plan.stations.map(station),
    pill(plan.input, 'IN', true), pill(plan.output, 'OUT', false),
    svg('text', { x: X(midX), y: Z(midZ + d / 2) + 24, class: 'sk-side' }, 'Squares of 1 m'));
}
