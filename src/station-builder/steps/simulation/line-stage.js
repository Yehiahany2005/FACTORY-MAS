// The top of the Line page: the line itself in 3D, playing one of its shifts, with the numbers that matter
// over it. All its stations are in view and the camera stays where it is until you turn it. "Full screen"
// hands this same picture to the 3D view (theatre-room.js), which gives it back when it closes.
//
//   lineStage(state, sim, results, { selected, onPick, figures })   its element: one for as long as the
//                               simulation is open, so a repaint of the page doesn't start the 3D again
//   lendView()                  the picture for the 3D view, or null: { view, opened, at, speed, back(speed) }
//   closeLineStage()            the simulation was left
import { SPEEDS } from '../../../sim/ShiftPlayer.js';
import { h, icon } from '../../common/dom.js';
import { see } from './places.js';
import { runOf } from './shift-data.js';
import { num, pct } from './sim-model.js';
import { Theatre } from './sim-theatre.js';
import { clock } from './theatre-model.js';
import { TheatreView, set } from './theatre-view.js';
import './theatre.css';
import './line-stage.css';

const SETTLED = 600; // seconds after the first good unit: where in the shift it opens, with the line full
const FRAME = 30; // milliseconds: 30 pictures a second are enough beside the rest of the page
const still = matchMedia('(prefers-reduced-motion: reduce)');

let current = null;

export function lineStage(state, sim, results, options) {
  const key = `${state.build.id}:${sim.line}`;
  if (current?.key !== key) { current?.dispose(); current = new LineStage(key, sim.line); }
  current.sync(state, sim, results, options);
  return current.el;
}

export const lendView = () => current?.lend() ?? null;

export function closeLineStage() { current?.dispose(); current = null; }

class LineStage {
  constructor(key, line) {
    this.key = key;
    this.seen = true;
    this.theatre = new Theatre({ pick: {}, tell: (what, data) => this[`on_${what}`]?.(data) });
    this.view = new TheatreView({});
    this.make();
    this.take();
    this.opened = this.view.open(line).then((ready) => {
      if (!ready || this.gone) { this.el.classList.toggle('is-flat', !ready); return ready; }
      this.view.stage.controls.autoRotate = false;
      if (!this.lent) { this.measure(); this.view.stage.flown = still.matches; this.view.stage.frame(); }
      return ready;
    });
    this.theatre.opened = this.opened;
    this.watch = new IntersectionObserver(([entry]) => { this.seen = entry.isIntersecting; });
    this.watch.observe(this.el);
    this.sizes = new ResizeObserver(() => this.measure());
    [this.el, this.foot].forEach((el) => this.sizes.observe(el));
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  // ---------- what it is made of ----------

  make() {
    this.scene = h('div', { class: 'ls-scene' });
    // The wheel scrolls the page here; with Ctrl or ⌘ it zooms. In full screen it always zooms.
    this.scene.addEventListener('wheel', (event) => { if (!event.ctrlKey && !event.metaKey) event.stopPropagation(); }, { capture: true, passive: true });
    this.scene.addEventListener('pointerdown', () => { this.held = true; }, { capture: true });
    window.addEventListener('pointerup', this.onUp = () => { this.held = false; });
    this.play = h('button', { type: 'button', class: 'tr-play', 'aria-label': 'Play', onclick: () => this.theatre.toggle() }, icon('play', 19));
    this.clock = h('strong', {}, '00:00:00');
    this.status = h('span');
    this.speeds = h('div', { class: 'ls-speeds', role: 'group', 'aria-label': 'Speed' }, SPEEDS.slice(0, 3).map((speed) => h('button', { type: 'button', 'data-speed': String(speed), onclick: () => this.theatre.setSpeed(speed) }, `${speed}×`)));
    this.live = Object.fromEntries(['good', 'oee', 'down'].map((id) => [id, h('dd', {}, '–')]));
    this.pace = h('p', { class: 'ls-pace' });
    this.centre = h('button', { type: 'button', class: 'ls-tool', title: 'Show the whole line again', hidden: true, onclick: () => { this.moved = false; this.view.stage?.frame({ fly: false }); this.drawTools(); } }, icon('crosshair', 16), h('span', {}, 'Whole line'));
    this.range = h('input', { type: 'range', min: '0', max: '1', step: 'any', value: '0', 'aria-label': 'Time of the shift', oninput: (event) => { const { theatre } = this; theatre.jump(theatre.start() + Number(event.target.value) * (theatre.end() - theatre.start())); } });
    this.marks = h('div', { class: 'ls-marks', 'aria-hidden': 'true' });
    this.track = h('div', { class: 'ls-track' }, this.marks, this.range);
    this.figures = h('div', { class: 'ls-figures' });
    this.over = h('div', { class: 'tr-over is-on', role: 'status' }, h('span', { class: 'tr-spin' }), h('strong', {}, 'Opening the line'));
    const readout = (id, name) => h('div', {}, h('dt', {}, name), this.live[id]);
    this.foot = h('div', { class: 'ls-foot' }, this.track, this.figures);
    this.el = h('section', { class: 'ls', 'aria-label': 'The line at work, in 3D' },
      this.scene, this.over,
      h('div', { class: 'ls-top' },
        h('div', { class: 'ls-plate', title: 'The run closest to the average of the 30' },
          h('div', { class: 'ls-time' }, this.play, h('div', {}, this.clock, this.status), this.speeds),
          h('dl', {}, readout('good', 'good so far'), readout('oee', 'OEE so far'), readout('down', 'stopped')), this.pace),
        h('div', { class: 'ls-tools' }, this.centre, h('button', { type: 'button', class: 'ls-tool is-full', title: 'The 3D view over the whole window, with every number of the shift', onclick: () => see({ a: 'base', b: null }) }, icon('maximize-2', 16), h('span', {}, 'Full screen')))),
      this.foot);
  }

  /** The picture stands here, and answers to this page. */
  take() {
    this.view.onPick = (i) => { if (i !== null) this.onPick?.(this.sim.stations[i].id); };
    this.view.onLead = () => { this.moved = true; this.drawTools(); };
    this.scene.append(this.view.el);
    this.theatre.views = [this.view];
  }

  sync(state, sim, results, { selected, onPick, figures }) {
    Object.assign(this, { sim, onPick, known: { run: runOf(state.build, sim), sim, results } });
    this.picked = sim.stations.findIndex((station) => station.id === selected);
    this.neck = sim.stations.findIndex((station) => station.id === results.bottleneck);
    this.figures.replaceChildren(figures);
    if (!this.lent) this.theatre.update(this.known);
  }

  /** The line is framed in what the cards leave free. */
  measure() {
    const box = this.scene.getBoundingClientRect();
    if (this.lent || !box.width || !this.view.stage) return;
    const over = Math.max(0, box.bottom - this.foot.getBoundingClientRect().top);
    const { stage } = this.view;
    stage.setInsets({ top: this.el.querySelector('.ls-top').offsetHeight + 22, bottom: Math.round(over), left: 0, right: 0 });
    if (!this.moved) stage.frame({ fly: false });
  }

  drawTools() { this.centre.hidden = !this.moved; }

  // ---------- lent to the 3D view ----------

  lend() {
    if (this.lent || this.gone) return null;
    this.lent = true;
    const { theatre, view } = this;
    const lent = {
      view, opened: this.opened, at: theatre.data.a ? theatre.now() : null, speed: theatre.speed,
      back: (speed) => {
        this.lent = false;
        if (this.gone) { view.dispose(); return; }
        const { stage, player } = view;
        const [at, play] = [player?.log ? player.time : null, Boolean(player?.playing)];
        this.take();
        view.label(null);
        stage?.setTwinView(false);
        stage?.setHall(false);
        this.moved = false;
        this.drawTools();
        this.measure();
        theatre.speed = SPEEDS.slice(0, 3).includes(speed) ? speed : SPEEDS[2];
        theatre.update(this.known);
        if (theatre.isReady() && at !== null) theatre.restage({ at, play });
      },
    };
    // What was still on its way here is let go: the other one loads its own.
    theatre.loading = null;
    theatre.seeking = null;
    theatre.views = [];
    return lent;
  }

  // ---------- told by what plays ----------

  on_loading() { this.cover('Running the shift'); }

  on_data() {
    const { a } = this.theatre.data;
    this.marks.replaceChildren(...a.markers.filter(({ kind }) => ['down', 'break'].includes(kind)).map(({ kind, x, w }) => h('i', { class: `is-${kind}`, style: { left: `${x * 100}%`, width: `${w * 100}%` } })));
  }

  on_ready() {
    const { theatre } = this;
    if (this.begun) { this.cover(null); return; }
    this.begun = true;
    const { series } = theatre.data.a.timeline;
    const first = series.t[series.good.findIndex((good) => good > 0)] ?? theatre.start();
    theatre.jump(Math.min(first + SETTLED, theatre.start() + (theatre.end() - theatre.start()) / 3), { play: !still.matches });
  }

  on_seek(seek) { this.cover(seek ? (this.shown ? `Going to ${clock(seek.t, this.theatre.start())}` : 'Filling the line') : null); if (!seek) this.shown = true; }

  on_failed({ message }) {
    this.over.className = 'tr-over is-on is-failed';
    this.over.replaceChildren(icon('circle-alert', 24), h('strong', {}, 'The shift didn\'t load'), h('p', {}, message), h('button', { type: 'button', class: 'ag-btn is-small', onclick: () => this.theatre.load() }, icon('refresh-ccw', 14), 'Try again'));
  }

  cover(text) {
    this.over.className = `tr-over${text ? ' is-on' : ''}`;
    this.over.replaceChildren(...(text ? [h('span', { class: 'tr-spin' }), h('strong', {}, text)] : []));
  }

  // ---------- every picture ----------

  loop(ts) {
    if (this.gone) return;
    requestAnimationFrame(this.loop);
    if (this.lent || !this.seen || !this.el.isConnected) { this.drawnAt = null; return; }
    const took = this.drawnAt ? ts - this.drawnAt : FRAME;
    if (!this.held && took < FRAME) return;
    this.drawnAt = ts;
    const { theatre, view } = this;
    const dt = Math.min(0.1, took / 1000);
    theatre.frame(dt);
    if (!theatre.data.a) { view.stage?.render(dt); return; }
    const now = theatre.at();
    if (!theatre.seeking) view.draw({ dt, stations: theatre.data.a.timeline.stations, states: now.a.states, differs: [], picked: this.picked, neck: this.neck, badges: theatre.choice('base').set });
    if (ts - (this.wroteAt ?? 0) > 120) { this.wroteAt = ts; this.write(now); }
  }

  write({ t, a: { hud } }) {
    const { theatre } = this;
    const start = theatre.start();
    set(this.clock, clock(t, start));
    set(this.status, t >= theatre.end() - 0.5 ? 'Shift over' : hud.inBreak ? 'Break' : theatre.playing ? 'of the shift' : 'Paused');
    set(this.live.good, num(hud.good));
    set(this.live.oee, hud.oee === null ? '–' : pct(hud.oee, 0));
    set(this.live.down, `${num(hud.downMinutes)} min`);
    const near = hud.ahead !== null && Math.abs(hud.ahead) < 0.5;
    set(this.pace, hud.ahead === null ? '' : near ? 'On the pace of the target' : `${num(Math.abs(hud.ahead))} ${hud.ahead > 0 ? 'ahead of' : 'behind'} the target's pace`);
    this.pace.dataset.tone = near || hud.ahead > 0 ? 'good' : 'bad';
    const at = (t - start) / (theatre.end() - start || 1);
    if (document.activeElement !== this.range || !this.range.matches(':active')) this.range.value = String(at);
    this.range.setAttribute('aria-valuetext', clock(t, start));
    this.track.style.setProperty('--at', at);
    const playing = String(theatre.playing);
    if (this.play.dataset.on !== playing) {
      this.play.dataset.on = playing;
      this.play.replaceChildren(icon(theatre.playing ? 'pause' : 'play', 19));
      this.play.setAttribute('aria-label', theatre.playing ? 'Pause' : 'Play');
    }
    if (this.speeds.dataset.at !== String(theatre.speed)) {
      this.speeds.dataset.at = String(theatre.speed);
      [...this.speeds.children].forEach((button) => button.setAttribute('aria-pressed', String(Number(button.dataset.speed) === theatre.speed)));
    }
  }

  dispose() {
    if (this.gone) return;
    this.gone = true;
    this.watch.disconnect();
    this.sizes.disconnect();
    window.removeEventListener('pointerup', this.onUp);
    this.theatre.dispose(); // its view with it, unless the 3D view has it: that one ends it
    this.el.remove();
  }
}
