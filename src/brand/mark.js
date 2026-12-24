// Factory MAS's mark: a hexagonal factory cell (the bolt head every line is held together by)
// with three agents inside it, linked to each other and to the gear at the core, the factory
// they run. Signals travel the links (agents talking), sparks leave the core for each agent
// (work handed out), each agent pings in turn and a scan sweeps the cell. One inline SVG, so it
// stays sharp at any size and its parts can move; the motion lives in brand.css.
//
//   mark({ label })   the mark alone (header medallion, loading screen)
//   lockup()          mark + "Factory MAS" wordmark, for a top bar
//   hero()            the large mark with orbiting agents, the wordmark and the tagline

const NS = 'http://www.w3.org/2000/svg';
export const BRAND = 'Factory MAS';
export const TAGLINE = 'Intelligent Multi-Agent Factory Simulation';

let uid = 0;

function svg(tag, attrs = {}, ...children) {
  const node = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) node.setAttribute(k, v);
  node.append(...children);
  return node;
}

function html(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) if (v != null) node.setAttribute(k, v);
  node.append(...children);
  return node;
}

// A pointy-top hexagon of radius 44 round (50, 50), and the agents on a circle of radius 25.
const HEX = 'M50 6 L88.1 28 L88.1 72 L50 94 L11.9 72 L11.9 28 Z';
const AGENTS = [[50, 25], [71.65, 62.5], [28.35, 62.5]];
const RING = `M${AGENTS[0]} L${AGENTS[1]} L${AGENTS[2]} Z`.replaceAll(',', ' ');

/** The mark as an <svg>; extra classes go on the root (e.g. 'ag-emblem'). */
export function mark({ label = BRAND, className = '' } = {}) {
  const p = `fm${++uid}`;
  const defs = svg('defs', {},
    svg('linearGradient', { id: `${p}-edge`, x1: 0, y1: 0, x2: 1, y2: 1 },
      svg('stop', { offset: 0, 'stop-color': '#a6fff7' }),
      svg('stop', { offset: 0.45, 'stop-color': '#00c1b6' }),
      svg('stop', { offset: 1, 'stop-color': '#006b6a' })),
    svg('radialGradient', { id: `${p}-glow`, cx: 0.5, cy: 0.55, r: 0.55 },
      svg('stop', { offset: 0, 'stop-color': '#00c1b6', 'stop-opacity': 0.34 }),
      svg('stop', { offset: 1, 'stop-color': '#00c1b6', 'stop-opacity': 0 })),
    svg('linearGradient', { id: `${p}-scan`, x1: 0, y1: 0, x2: 1, y2: 0 },
      svg('stop', { offset: 0, 'stop-color': '#a6fff7', 'stop-opacity': 0 }),
      svg('stop', { offset: 0.5, 'stop-color': '#a6fff7', 'stop-opacity': 0.3 }),
      svg('stop', { offset: 1, 'stop-color': '#a6fff7', 'stop-opacity': 0 })),
    svg('clipPath', { id: `${p}-clip` }, svg('path', { d: HEX })),
    svg('filter', { id: `${p}-bloom`, x: '-50%', y: '-50%', width: '200%', height: '200%' },
      svg('feGaussianBlur', { stdDeviation: 1.6, result: 'b' }),
      svg('feMerge', {}, svg('feMergeNode', { in: 'b' }), svg('feMergeNode', { in: 'SourceGraphic' }))));

  const sparks = AGENTS.map(([x, y], i) => svg('path', {
    class: 'fm-spark', d: `M50 50 L${x} ${y}`, pathLength: 100, style: `--i:${i}`, filter: `url(#${p}-bloom)`,
  }));
  const agents = AGENTS.map(([x, y], i) => svg('g', { class: 'fm-agent', style: `--i:${i}` },
    svg('circle', { class: 'fm-agent-halo', cx: x, cy: y, r: 6 }),
    svg('circle', { class: 'fm-agent-ring', cx: x, cy: y, r: 5.2 }),
    svg('circle', { class: 'fm-agent-core', cx: x, cy: y, r: 2.1 })));

  return svg('svg', { class: `fm-mark ${className}`.trim(), viewBox: '0 0 100 100', role: 'img', 'aria-label': label },
    defs,
    svg('path', { class: 'fm-cell', d: HEX }),
    svg('path', { class: 'fm-cell-glow', d: HEX, fill: `url(#${p}-glow)` }),
    svg('g', { 'clip-path': `url(#${p}-clip)` },
      svg('rect', { class: 'fm-scan', x: -40, y: 0, width: 36, height: 100, fill: `url(#${p}-scan)` })),
    svg('path', { class: 'fm-edge', d: HEX, pathLength: 100, stroke: `url(#${p}-edge)` }),
    svg('path', { class: 'fm-edge-ticks', d: HEX, pathLength: 120 }),
    svg('g', { class: 'fm-links' },
      svg('path', { class: 'fm-link', d: RING }),
      svg('path', { class: 'fm-spoke', d: AGENTS.map(([x, y]) => `M50 50 L${x} ${y}`).join(' ') })),
    svg('path', { class: 'fm-pulse', d: RING, pathLength: 100, filter: `url(#${p}-bloom)` }),
    svg('path', { class: 'fm-pulse is-late', d: RING, pathLength: 100, filter: `url(#${p}-bloom)` }),
    ...sparks,
    svg('g', { class: 'fm-gear' },
      svg('circle', { class: 'fm-gear-teeth', cx: 50, cy: 50, r: 8.4, pathLength: 48 }),
      svg('circle', { class: 'fm-gear-body', cx: 50, cy: 50, r: 6.4 }),
      svg('circle', { class: 'fm-gear-hub', cx: 50, cy: 50, r: 2.3 })),
    ...agents);
}

/**
 * The badge: the mark with the name set under it, FACTORY spaced out and MAS large in teal with a
 * light sweeping across it. All one SVG, so the name scales with the logo (the bar's medallion,
 * the loading screen).
 */
export function badge({ label = BRAND, className = '' } = {}) {
  const p = `fb${++uid}`;
  const inner = mark({ label: '' });
  for (const [k, v] of Object.entries({ x: 20, y: 0, width: 60, height: 60 })) inner.setAttribute(k, v);
  const sheen = svg('linearGradient', { id: `${p}-mas`, x1: 0, y1: 0, x2: 1, y2: 0 },
    svg('stop', { offset: 0, 'stop-color': '#14d6ca' }),
    svg('stop', { offset: 0.4, 'stop-color': '#2ee0d4' }),
    svg('stop', { offset: 0.5, 'stop-color': '#f0fffd' }),
    svg('stop', { offset: 0.6, 'stop-color': '#2ee0d4' }),
    svg('stop', { offset: 1, 'stop-color': '#14d6ca' }),
    svg('animateTransform', { attributeName: 'gradientTransform', type: 'translate', values: '-1 0;-1 0;1 0', keyTimes: '0;0.55;1', dur: '6s', repeatCount: 'indefinite' }));
  const steel = svg('linearGradient', { id: `${p}-fac`, x1: 0, y1: 0, x2: 0, y2: 1 },
    svg('stop', { offset: 0, 'stop-color': '#ffffff' }),
    svg('stop', { offset: 1, 'stop-color': '#b9bec7' }));
  return svg('svg', { class: `fm-badge ${className}`.trim(), viewBox: '0 0 100 112', role: 'img', 'aria-label': label },
    svg('defs', {}, sheen, steel),
    inner,
    svg('g', { class: 'fm-badge-name' },
      svg('text', { class: 'fm-badge-factory', x: 50, y: 78, textLength: 76, lengthAdjust: 'spacing', fill: `url(#${p}-fac)` }, 'FACTORY'),
      svg('line', { class: 'fm-badge-rule', x1: 14, y1: 84.5, x2: 86, y2: 84.5 }),
      svg('text', { class: 'fm-badge-mas', x: 50, y: 108, textLength: 64, lengthAdjust: 'spacingAndGlyphs', fill: `url(#${p}-mas)` }, 'MAS')));
}

/** "Factory MAS" as type: Factory in light steel, MAS in the signal teal with a passing sheen. */
export function wordmark({ className = '' } = {}) {
  return html('span', { class: `fm-word ${className}`.trim(), 'aria-hidden': 'true' },
    html('span', { class: 'fm-word-a' }, 'Factory'),
    html('span', { class: 'fm-word-b', 'data-text': 'MAS' }, 'MAS'));
}

/** Mark + wordmark, for a command bar. */
export function lockup() {
  return html('span', { class: 'fm-lockup', role: 'img', 'aria-label': `${BRAND}: ${TAGLINE}` },
    mark({ label: '' }), wordmark());
}

/**
 * The big version for an intro: the mark inside two orbits, with agents circling it, the wordmark
 * and the tagline under it. It leans toward the pointer a little.
 */
export function hero() {
  const orbits = svg('svg', { class: 'fm-orbits', viewBox: '0 0 200 200', 'aria-hidden': 'true' },
    svg('circle', { class: 'fm-orbit is-outer', cx: 100, cy: 100, r: 94 }),
    svg('circle', { class: 'fm-orbit is-inner', cx: 100, cy: 100, r: 78 }),
    svg('g', { class: 'fm-sats is-outer' },
      svg('circle', { class: 'fm-sat', cx: 100, cy: 6, r: 3.2 }),
      svg('circle', { class: 'fm-sat is-dim', cx: 181.4, cy: 147, r: 2.4 }),
      svg('circle', { class: 'fm-sat is-dim', cx: 18.6, cy: 147, r: 2 })),
    svg('g', { class: 'fm-sats is-inner' },
      svg('circle', { class: 'fm-sat is-warm', cx: 22, cy: 100, r: 2.6 }),
      svg('circle', { class: 'fm-sat is-dim', cx: 178, cy: 100, r: 2 })));
  const stage = html('div', { class: 'fm-hero-stage' }, orbits, mark({ label: '' }));
  const root = html('div', { class: 'fm-hero', role: 'img', 'aria-label': `${BRAND}: ${TAGLINE}` },
    stage,
    wordmark({ className: 'is-hero' }),
    html('span', { class: 'fm-hero-tag', 'aria-hidden': 'true' }, TAGLINE));

  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    root.addEventListener('pointermove', (e) => {
      const r = root.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width - 0.5;
      const y = (e.clientY - r.top) / r.height - 0.5;
      stage.style.setProperty('--tilt-x', `${(-y * 14).toFixed(2)}deg`);
      stage.style.setProperty('--tilt-y', `${(x * 14).toFixed(2)}deg`);
    });
    root.addEventListener('pointerleave', () => {
      stage.style.setProperty('--tilt-x', '0deg');
      stage.style.setProperty('--tilt-y', '0deg');
    });
  }
  return root;
}
