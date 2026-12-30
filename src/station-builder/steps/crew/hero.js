// View 1 of the Crew step: the welcome. Factory MAS as a company: the mark is headquarters, in the
// middle, where LangGraph orchestrates the work; around it sit the three crews as departments,
// each a team of agents (its members as avatars, AI agents solid, plain-code checks dashed). The
// work flows Spec → Scene → Simulation along the arcs between them; now and then headquarters
// sends a task down a spoke. Under it: the promise, the journey a request takes, and the way on.
//
// Over it all, the title: "Intelligent Multi-Agent Factory Simulation" in a glass pill, a beam of
// light running round its rim, its words blurring in one after another when the page opens (GSAP,
// once) and a sheen crossing them now and then.
//
// Calm on purpose: the layout is still; what moves is opacity and transform only (CSS, and the
// Web Animations API for the dispatches), so it all runs on the compositor. The spokes and arcs
// are drawn from the real boxes once, and again on resize, never per frame.
import gsap from 'gsap';
import { BRAND, badge } from '../../../brand/mark.js';
import { botHead } from '../../common/bots.js';
import { h, icon } from '../../common/dom.js';
import './hero.css';

const NS = 'http://www.w3.org/2000/svg';
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const svg = (tag, attrs = {}) => {
  const node = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
};

/** What each crew does, in a few words: its department here and its tab in Meet the crew. */
export const CREW_BLURB = {
  spec: { name: 'Spec crew', line: 'Asks what matters, writes the spec' },
  scene: { name: 'Scene crew', line: 'Builds it in 3D and reviews it' },
  simulation: { name: 'Simulation crew', line: 'Models the line, runs every shift' },
};

const TITLE = ['Intelligent', 'Multi-Agent', 'Factory Simulation'];

const JOURNEY = [
  ['message-circle-question-mark', 'Describe'],
  ['scroll-text', 'Spec'],
  ['hammer', 'Build in 3D'],
  ['scan-eye', 'Review'],
  ['chart-column', 'Simulate'],
];

/** "3 AI agents · 1 check" */
function teamLine(team) {
  const agents = team.filter((m) => m.llm).length;
  const steps = team.length - agents;
  return `${agents} AI agent${agents === 1 ? '' : 's'}${steps ? ` · ${steps} check${steps === 1 ? '' : 's'}` : ''}`;
}

/**
 * The welcome view.
 *   crews: the crews shown, [{ id, name, summary }] in working order
 *   members: every crew member (crewMembers), for the teams
 *   onStart(): go on to How to start; onCrew(id): to Meet the crew, with that crew picked
 */
export function hero({ crews, members, onStart, onCrew }) {
  const lines = svg('svg', { class: 'cv-hq-lines', 'aria-hidden': 'true' });
  const defs = svg('defs');
  const head = svg('marker', { id: 'cv-arrow', viewBox: '0 0 10 10', refX: 8, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse' });
  head.append(svg('path', { d: 'M0,1 L9,5 L0,9 Z', class: 'cv-arrow' }));
  defs.append(head);
  lines.append(defs);

  const depts = crews.map((g, i) => {
    const team = members.filter((m) => m.group === g.id && m.built);
    const blurb = CREW_BLURB[g.id] ?? { name: g.name, line: g.summary };
    return h('button', {
      type: 'button', class: `cv-dept is-${g.id}`, style: { '--i': i }, 'data-crew': g.id,
      'aria-label': `${blurb.name}: ${blurb.line}. ${team.map((m) => m.name).join(', ')}. Meet this crew`,
      onclick: () => onCrew(g.id),
    },
    h('span', { class: 'cv-dept-head' },
      h('span', { class: 'cv-dept-bot' }, botHead(g.id)),
      h('span', { class: 'cv-dept-name' }, h('small', {}, `Department ${String(i + 1).padStart(2, '0')}`), h('strong', {}, blurb.name)),
      h('span', { class: 'cv-dept-go', 'aria-hidden': 'true' }, icon('arrow-right', 14))),
    h('span', { class: 'cv-dept-line' }, blurb.line),
    h('span', { class: 'cv-dept-team' },
      h('span', { class: 'cv-team', 'aria-hidden': 'true' },
        team.map((m, k) => h('span', { class: `cv-ava${m.llm ? ' is-agent' : ' is-code'}`, title: m.name, style: { '--k': k, '--n': team.length } }, icon(m.icon, 14)))),
      h('small', {}, teamLine(team))));
  });

  const core = h('div', { class: 'cv-core' },
    h('span', { class: 'cv-core-glow', 'aria-hidden': 'true' }),
    h('span', { class: 'cv-core-ring', 'aria-hidden': 'true' }),
    badge({ label: BRAND, className: 'cv-logo' }));

  // The title: the words in a glass pill, the middle one lit, a beam running round the rim.
  const words = TITLE.map((w, k) => h('span', { class: `cv-title-word${k === 1 ? ' is-key' : ''}` }, w));
  const title = h('p', { class: 'cv-title', 'aria-label': TITLE.join(' ') },
    h('span', { class: 'cv-title-beam', 'aria-hidden': 'true' }),
    h('span', { class: 'cv-title-words', 'aria-hidden': 'true' }, words));
  if (!reduced()) {
    gsap.from(words, { opacity: 0, y: 12, filter: 'blur(8px)', duration: 0.8, ease: 'power3.out', stagger: 0.12, delay: 0.25, clearProps: 'all' });
  }

  const sparks = crews.map(() => h('span', { class: 'cv-spark', 'aria-hidden': 'true' }));
  const hq = h('div', { class: 'cv-hq' }, lines, core, ...depts, ...sparks);

  const root = h('section', { class: 'cv-view cv-hero', 'aria-label': 'Factory MAS' },
    h('div', { class: 'cv-hero-in' },
      title,
      hq,
      h('h1', { class: 'cv-hero-title' },
        h('span', {}, 'Describe your factory.'),
        h('span', { class: 'is-accent' }, 'A crew of AI agents builds it and runs it.')),
      h('p', { class: 'cv-hero-lede' }, `One sentence in. ${crews.length} departments of AI agents ask what matters, write the spec, build the line in 3D, review it, and simulate every shift.`),
      h('ol', { class: 'cv-journey', 'aria-label': 'How a request travels' },
        h('span', { class: 'cv-journey-track', 'aria-hidden': 'true' }, h('i')),
        JOURNEY.map(([ic, label], i) => h('li', { style: { '--i': i } }, h('span', { class: 'cv-journey-dot' }, icon(ic, 15)), h('span', {}, label)))),
      h('button', { type: 'button', class: 'cv-cue', onclick: () => onStart() },
        h('span', { class: 'cv-cue-mouse', 'aria-hidden': 'true' }, h('i')),
        h('span', {}, 'Choose how to start'),
        icon('chevrons-down', 16))));

  // ---- The wiring, drawn from where the boxes really are (any layout, any size) ----
  let dispatches = [];
  const draw = () => {
    const box = hq.getBoundingClientRect();
    if (!box.width) return;
    const k = hq.offsetWidth / box.width; // back to its own pixels, when the view is zoomed to fit its screen (crew-view.js)
    const at = (el) => {
      const r = el.getBoundingClientRect();
      const [left, top, w, h] = [(r.left - box.left) * k, (r.top - box.top) * k, r.width * k, r.height * k];
      return { x: left + w / 2, y: top + h / 2, w, h, top, left };
    };
    const c = at(core);
    const radius = c.w / 2;
    const cards = depts.map(at);
    lines.setAttribute('viewBox', `0 0 ${box.width * k} ${box.height * k}`);
    lines.querySelectorAll('.cv-spoke, .cv-flow').forEach((n) => n.remove());
    const stacked = cards.length > 1 && cards.every((p) => Math.abs(p.x - cards[0].x) < 4); // one column: no wiring
    if (stacked) { dispatches.forEach((a) => a.cancel()); dispatches = []; return; }

    // Spokes: from the rim of headquarters to the near edge of each department.
    const ends = cards.map((p) => {
      const dx = p.x - c.x;
      const dy = p.y - c.y;
      const len = Math.hypot(dx, dy) || 1;
      const rim = radius + 8;
      const from = { x: c.x + (dx / len) * rim, y: c.y + (dy / len) * rim };
      // Where the line from the core meets the card's box.
      const t = Math.min(Math.abs((p.w / 2) / (dx || 1e-6)), Math.abs((p.h / 2) / (dy || 1e-6)));
      const to = { x: p.x - dx * Math.min(1, t), y: p.y - dy * Math.min(1, t) };
      lines.insertBefore(svg('line', { class: 'cv-spoke', x1: from.x, y1: from.y, x2: to.x, y2: to.y }), lines.firstChild.nextSibling);
      return { from, to };
    });

    // The flow, one department to the next, with an arrow: down from under one to the side of
    // a lower one, up from the side of one to under a higher one, or across between two level ones.
    cards.slice(0, -1).forEach((a, i) => {
      const b = cards[i + 1];
      const toward = (p, q) => (q.x > p.x ? p.left + p.w + 8 : p.left - 8); // p's side that faces q
      let d;
      if (b.y > a.y + 20) d = `M${a.x},${a.top + a.h + 6} Q${a.x},${b.y} ${toward(b, a)},${b.y}`;
      else if (b.y < a.y - 20) d = `M${toward(a, b)},${a.y} Q${b.x},${a.y} ${b.x},${b.top + b.h + 8}`;
      else d = `M${toward(a, b)},${a.y} Q${(a.x + b.x) / 2},${a.y + 40} ${toward(b, a)},${b.y}`;
      lines.append(svg('path', { class: 'cv-flow', d, 'marker-end': 'url(#cv-arrow)' }));
    });

    // Headquarters sends a task down each spoke, one department after another.
    dispatches.forEach((a) => a.cancel());
    dispatches = [];
    if (reduced()) return;
    sparks.forEach((spark, i) => {
      const { from, to } = ends[i];
      spark.style.left = `${from.x}px`;
      spark.style.top = `${from.y}px`;
      dispatches.push(spark.animate([
        { transform: 'translate(-50%, -50%) scale(0.4)', opacity: 0, offset: 0 },
        { transform: 'translate(-50%, -50%) scale(1)', opacity: 1, offset: 0.08 },
        { transform: `translate(calc(-50% + ${to.x - from.x}px), calc(-50% + ${to.y - from.y}px)) scale(1)`, opacity: 1, offset: 0.3 },
        { transform: `translate(calc(-50% + ${to.x - from.x}px), calc(-50% + ${to.y - from.y}px)) scale(2.4)`, opacity: 0, offset: 0.38 },
        { transform: `translate(calc(-50% + ${to.x - from.x}px), calc(-50% + ${to.y - from.y}px)) scale(2.4)`, opacity: 0, offset: 1 },
      ], { duration: 2600 * crews.length, delay: 1200 + i * 2600, iterations: Infinity, easing: 'cubic-bezier(0.45, 0, 0.55, 1)' }));
    });
  };

  /** The dispatches stop when the welcome is off screen (crew-view.js says so). */
  root.cvPause = (paused) => dispatches.forEach((a) => (paused ? a.pause() : a.play()));

  requestAnimationFrame(function wait() {
    if (!root.isConnected) { requestAnimationFrame(wait); return; }
    draw();
    let pending = 0;
    new ResizeObserver(() => { cancelAnimationFrame(pending); pending = requestAnimationFrame(draw); }).observe(hq);
  });
  return root;
}
