// The shift along the foot of the theatre: good units against the target's pace, what happens when, and on
// demand every station's lane, minute by minute. Click or drag to go there.
import { h, icon } from '../../common/dom.js';
import { clock } from './theatre-model.js';

const COLOURS = { busy: '#00c1b6', starved: '#64717f', blocked: '#f0b429', down: '#ff6b6b', break: '#2f363d' };
const LANES = [['busy', 'Working'], ['starved', 'Waiting'], ['blocked', 'Blocked'], ['down', 'Stopped'], ['break', 'Break']];
const [SPARK, ROW, GAP, BETWEEN] = [54, 11, 4, 12];

export class TheatreTimeline {
  constructor({ jump }) {
    this.canvas = h('canvas', { 'aria-hidden': 'true' });
    this.labels = h('div', { class: 'tr-lane-names', 'aria-hidden': 'true' });
    this.markers = h('div', { class: 'tr-markers' });
    this.head = h('i', { class: 'tr-head' });
    this.parting = h('i', { class: 'tr-parting', hidden: true });
    this.tip = h('div', { class: 'tr-tip', hidden: true });
    this.track = h('div', { class: 'tr-track' }, this.canvas, this.markers, this.parting, this.head, this.tip);
    this.legend = h('ul', { class: 'tr-legend', hidden: true }, LANES.map(([id, name]) => h('li', {}, h('i', { style: { background: COLOURS[id] } }), name)));
    this.el = h('div', { class: 'tr-timeline' }, this.labels, this.track, this.legend);
    this.jump = jump;
    this.lanes = false;
    this.listen();
    this.observer = new ResizeObserver(() => this.draw());
    this.observer.observe(this.track);
  }

  listen() {
    const { track } = this;
    let dragging = false;
    const at = (event) => {
      const box = track.getBoundingClientRect();
      return this.start + Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)) * (this.end - this.start);
    };
    const show = (event) => {
      if (!this.data) return;
      const box = track.getBoundingClientRect();
      const t = at(event);
      const near = this.shown.markers.filter((m) => Math.abs(m.x * box.width + box.left - event.clientX) < 6 || (m.w && t >= m.t && t <= m.end));
      this.tip.hidden = false;
      this.tip.style.left = `${Math.min(box.width - 90, Math.max(90, event.clientX - box.left))}px`;
      this.tip.replaceChildren(h('b', {}, clock(t, this.start)), ...near.slice(0, 3).map((m) => h('span', {}, m.label)));
      if (dragging) this.head.style.left = `${((t - this.start) / (this.end - this.start)) * 100}%`;
    };
    track.addEventListener('pointerdown', (event) => { if (!this.data || event.target.closest('button')) return; dragging = true; this.held = true; track.setPointerCapture(event.pointerId); show(event); });
    track.addEventListener('pointermove', show);
    track.addEventListener('pointerleave', () => { this.tip.hidden = true; });
    track.addEventListener('pointerup', (event) => { if (!dragging) return; dragging = false; this.held = false; this.jump(at(event)); });
    track.addEventListener('pointercancel', () => { dragging = false; this.held = false; });
  }

  /** `shown`: the side whose output is bright and whose events are marked. */
  set(data, shown, parts) {
    Object.assign(this, { data, shown, parts, start: data.a.timeline.start, end: data.a.timeline.end });
    this.markers.replaceChildren(...shown.markers.map((m) => h('button', {
      type: 'button', tabindex: '-1', class: `is-${m.kind}`, title: m.label, 'aria-label': m.label,
      style: { left: `${m.x * 100}%`, ...(m.w ? { width: `${Math.max(0.2, m.w * 100)}%` } : {}) }, onclick: () => this.jump(Math.max(this.start, m.t - 4)),
    }, m.kind === 'target' && icon('check', 10))));
    this.parting.hidden = !(data.b && parts !== null);
    if (!this.parting.hidden) { this.parting.style.left = `${((parts - this.start) / (this.end - this.start)) * 100}%`; this.parting.title = `A and B part at ${clock(parts, this.start)}`; }
    this.draw();
  }

  toggleLanes(on) { this.lanes = on; this.legend.hidden = !on; this.draw(); }

  at(t) { if (!this.held && this.data) this.head.style.left = `${Math.max(0, Math.min(100, ((t - this.start) / (this.end - this.start)) * 100))}%`; }

  draw() {
    if (!this.data) return;
    const { a, b } = this.data;
    const { stations } = a.timeline;
    const groups = this.lanes ? [a, b].filter(Boolean) : [];
    const height = SPARK + (groups.length ? 8 + groups.length * stations.length * (ROW + GAP) + (groups.length - 1) * BETWEEN : 0);
    const width = this.track.clientWidth;
    if (!width) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    Object.assign(this.canvas, { width: Math.round(width * dpr), height: Math.round(height * dpr) });
    this.canvas.style.height = `${height}px`;
    const ctx = this.canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n = a.timeline.series.t.length;
    const col = width / n;
    const top = Math.max(1, ...[a, b].filter(Boolean).flatMap(({ timeline: { series } }) => [series.good.at(-1), series.targetPace.at(-1) ?? 0]));
    const y = (v) => SPARK - 2 - (v / top) * (SPARK - 8);
    const trace = (values) => { ctx.beginPath(); ctx.moveTo(0, y(0)); values.forEach((v, k) => { if (v !== null) ctx.lineTo((k + 1) * col, y(v)); }); };
    const line = (values, colour, w, dash = []) => { trace(values); ctx.setLineDash(dash); ctx.strokeStyle = colour; ctx.lineWidth = w; ctx.stroke(); ctx.setLineDash([]); };
    trace(this.shown.timeline.series.good);
    ctx.lineTo(width, y(0));
    ctx.fillStyle = b ? 'rgba(255, 255, 255, 0.05)' : 'rgba(0, 193, 182, 0.16)';
    ctx.fill();
    if (a.timeline.target) line(a.timeline.series.targetPace, 'rgba(198, 204, 214, 0.55)', 1.5, [5, 4]);
    line(a.timeline.series.good, b ? '#c9ced6' : '#00c1b6', 2);
    if (b) line(b.timeline.series.good, '#00c1b6', 2);
    const names = [h('span', { style: { height: `${SPARK}px` } }, 'Good units')];
    let at = SPARK + 8;
    groups.forEach((shift, g) => {
      if (g) at += BETWEEN;
      stations.forEach((station, s) => {
        const lanes = shift.timeline.lanes[station.id];
        for (let k = 0; k < n; k += 1) {
          let foot = at + ROW;
          LANES.forEach(([state]) => {
            const share = lanes[state]?.[k] ?? 0;
            if (share <= 0) return;
            ctx.fillStyle = COLOURS[state];
            ctx.fillRect(k * col, foot - share * ROW, Math.max(1, col), share * ROW);
            foot -= share * ROW;
          });
        }
        names.push(h('span', { style: { height: `${ROW}px`, marginTop: `${s ? GAP : g ? BETWEEN + GAP : 8}px` } }, b && h('em', { class: g ? 'is-b' : 'is-a' }, 'AB'[g]), station.code ?? station.id));
        at += ROW + GAP;
      });
    });
    this.labels.replaceChildren(...names);
  }

  dispose() { this.observer.disconnect(); }
}
