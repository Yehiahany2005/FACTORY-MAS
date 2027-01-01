// The 3D view: one shift on the line's own stations, over the whole window. The picture has the stage, the
// numbers of this second stand at the right, and the shift runs along the foot. Two configurations play on one
// clock, in one view (A or B) or in two beside each other; their numbers stay in front either way.
//
//   openTheatre(state, actions, { a, b, which, seed, moment, station })   opens it, or shows this in the open one
//   syncTheatre(state, actions)     on every repaint of the simulation; opens it again after a reload
//   closeTheatre()                  the simulation was left
//
// What plays is worked out in sim-theatre.js; the 3D is theatre-view.js, the numbers theatre-numbers.js and the
// foot theatre-timeline.js.
import { h, icon, toast } from '../../common/dom.js';
import { differing } from '../../../sim/shiftStates.js';
import { SPEEDS, STATE_SPEED } from '../../../sim/ShiftPlayer.js';
import { openLineEdits } from '../line-edits/line-room.js';
import { botMark } from './editor-hud.js';
import { lendView } from './line-stage.js';
import { goTo } from './places.js';
import { runOf } from './shift-data.js';
import { Theatre } from './sim-theatre.js';
import { liveDuel, liveFigures, shiftEnd, stationDetail, stationRows } from './theatre-numbers.js';
import { TheatreTimeline } from './theatre-timeline.js';
import { TheatreView, set } from './theatre-view.js';
import { WHICH, clock, seedStanding } from './theatre-model.js';
import './theatre.css';

const STORE = 'twingen.sim3d.open';
const KINDS = { base: 'The line', whatif: 'Your changes', investment: 'Upgrades', analyst: 'From the Analyst', saved: 'Saved' };
const NARROW = matchMedia('(max-width: 900px)'); // no room for two views
const [TOO_SLOW, SLOW_FOR] = [48, 4]; // milliseconds a picture, for so many seconds: the split is offered an end

let current = null;
const kept = () => { try { return JSON.parse(sessionStorage.getItem(STORE)); } catch { return null; } };
const keep = (value) => { try { if (value) sessionStorage.setItem(STORE, JSON.stringify(value)); else sessionStorage.removeItem(STORE); } catch { /* private mode */ } };

export function openTheatre(state, actions, request = {}) {
  const { simPicked: picked } = state;
  const wanted = !request.a && picked?.length >= 2 ? { ...request, a: picked[0], b: picked[1] } : request;
  if (current) current.theatre.show(wanted);
  else current = new Room(state, actions, wanted);
}

export function syncTheatre(state, actions) {
  if (current && current.build !== state.build.id) current.close();
  if (current) { current.sync(state, actions); return; }
  const last = kept();
  if (last?.build === state.build.id && state.build.simulation?.overview?.status === 'done') current = new Room(state, actions, last.pick, last.at);
}

export function closeTheatre() { current?.close(); }

const iconButton = (name, label, onclick, extra = {}) => h('button', { type: 'button', class: 'tr-tool', title: label, 'aria-label': label, onclick, ...extra }, icon(name, 17));

class Room {
  constructor(state, actions, { moment, station, ...pick } = {}, at = null) {
    this.build = state.build.id;
    this.look = { twin: false, hall: false };
    this.picked = null;
    this.from = document.activeElement;
    this.theatre = new Theatre({ pick: { ...pick, b: pick.b ?? null, split: Boolean(pick.split) && !NARROW.matches }, tell: (what, data) => this[`on_${what}`]?.(data) });
    // The picture of the Line page, when it is there: the same line, already open, at the same second.
    this.lent = lendView();
    if (this.lent) this.theatre.speed = this.lent.speed;
    this.theatre.resumeAt = at ?? this.lent?.at ?? null;
    if (moment) this.theatre.moment = { kind: moment, station: station ?? null };
    this.make();
    document.body.append(this.el);
    document.body.classList.add('lk-open');
    // The page under it is out of reach of the keyboard.
    this.under = [...document.body.children].filter((el) => el !== this.el && !el.inert && !el.matches('script, [data-toast]'));
    this.under.forEach((el) => { el.inert = true; });
    this.onKey = this.onKey.bind(this);
    this.onFull = () => this.drawTools();
    this.onNarrow = () => { if (NARROW.matches && this.theatre.pick.split) this.split(false); else this.drawTools(); };
    document.addEventListener('keydown', this.onKey);
    document.addEventListener('fullscreenchange', this.onFull);
    NARROW.addEventListener('change', this.onNarrow);
    this.theatre.opened = this.addView(state.build.simulation.line);
    this.sync(state, actions);
    if (this.theatre.pick.split) this.addView(state.build.simulation.line);
    this.stage.focus({ preventScroll: true });
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
  }

  // ---------- what it is made of ----------

  make() {
    this.picks = h('div', { class: 'tr-picks' });
    this.tools = h('div', { class: 'tr-tools' });
    this.clock = h('strong', {}, '00:00:00');
    this.status = h('span');
    this.switch = h('div', { class: 'tr-switch', role: 'group', 'aria-label': 'Which one the 3D shows', hidden: true });
    this.viewsEl = h('div', { class: 'tr-views' });
    this.over = h('div', { class: 'tr-over', role: 'status' });
    this.slow = h('div', { class: 'tr-slow', role: 'status', hidden: true });
    this.stage = h('div', { class: 'tr-stage', tabindex: '0', 'aria-label': 'The line playing the shift. Space plays or pauses, the arrows jump 30 seconds, Tab changes between A and B, F is full screen.' },
      this.viewsEl, h('div', { class: 'tr-clock' }, this.clock, this.status), this.switch, this.slow, this.over);
    this.timeline = new TheatreTimeline({ jump: (t) => this.theatre.jump(t) });
    this.play = h('button', { type: 'button', class: 'tr-play', 'aria-label': 'Play', onclick: () => this.theatre.toggle() }, icon('play', 20));
    this.speeds = h('div', { class: 'tr-speeds', role: 'group', 'aria-label': 'Speed' }, SPEEDS.map((speed) => h('button', {
      type: 'button', 'data-speed': String(speed), title: speed > STATE_SPEED ? 'Fast: the robots jump from step to step, the colours and numbers stay right' : null, onclick: () => this.theatre.setSpeed(speed),
    }, `${speed}×`)));
    this.lanes = h('button', { type: 'button', class: 'tr-quiet', 'aria-pressed': 'false', title: 'What each station does, minute by minute', onclick: () => {
      const on = !this.timeline.lanes;
      this.timeline.toggleLanes(on);
      this.lanes.setAttribute('aria-pressed', String(on));
    } }, icon('layers', 15), h('span', {}, 'Stations by minute'));
    const next = () => { if (!this.theatre.next()) toast('Nothing more happens in this shift', 'ok'); };
    this.dock = h('aside', { class: 'tr-dock', 'aria-label': 'Numbers at this moment' });
    this.el = h('div', { class: 'tr', role: 'dialog', 'aria-modal': 'true', 'aria-label': '3D view of a shift' },
      h('header', { class: 'tr-top' }, h('button', { type: 'button', class: 'tr-back', onclick: () => this.close() }, icon('arrow-left', 16), h('span', {}, 'Back')), this.picks, this.tools),
      this.stage,
      h('div', { class: 'tr-foot' },
        h('div', { class: 'tr-transport' }, this.play, this.speeds,
          h('button', { type: 'button', class: 'tr-quiet', title: 'To the next breakdown, break, scrapped unit or the target', onclick: next }, icon('skip-forward', 15), h('span', {}, 'Next event')),
          h('button', { type: 'button', class: 'tr-quiet', title: 'Back to the start of the shift', onclick: () => this.theatre.jump(this.theatre.start()) }, icon('rotate-ccw', 15), h('span', {}, 'Start')),
          this.lanes),
        this.timeline.el),
      this.dock);
  }

  async addView(line) {
    const lent = this.theatre.views.length ? null : this.lent;
    const view = lent?.view ?? new TheatreView({});
    Object.assign(view, { onPick: (i) => this.pick(i, { fly: false }), onLead: (one) => { this.lead = one; } });
    this.theatre.views.push(view);
    this.viewsEl.append(view.el);
    this.viewsEl.classList.toggle('is-split', this.theatre.views.length > 1);
    const opened = await (lent ? lent.opened : view.open(line));
    if (opened && lent && !this.gone) { view.stage.setInsets(null); this.refit(); }
    if (opened && !this.gone) { view.stage.setTwinView(this.look.twin); view.stage.setHall(this.look.hall); }
    if (this.gone) return;
    this.drawTools();
    this.label();
    if (opened && this.theatre.views[0] !== view) { this.refit(); await this.theatre.restage(); }
  }

  /** The views have another size: the line, or the station picked, fills them again. */
  refit() {
    requestAnimationFrame(() => {
      const { stage } = this.theatre.views[0] ?? {};
      if (!stage) return;
      this.lead = this.theatre.views[0];
      stage.resize();
      if (this.picked === null) stage.frame({ fly: false }); else stage.focus(this.picked);
    });
  }

  /** Two views or one. The first stays as it is; the second comes and goes. */
  async split(on) {
    const { theatre } = this;
    this.slow.hidden = true;
    this.slowFor = 0;
    theatre.pick.split = on;
    if (on && theatre.views.length < 2) this.addView(this.sim.line);
    if (!on) { theatre.views.splice(1).forEach((view) => view.dispose()); this.lead = theatre.views[0]; this.viewsEl.classList.remove('is-split'); this.refit(); }
    this.on_data();
    await theatre.restage();
  }

  sync(state, actions) {
    const sim = state.build.simulation;
    if (!sim?.ready) { this.close(); return; }
    Object.assign(this, { state, actions, sim });
    const results = sim.overview?.status === 'done' ? sim.overview.results : null;
    this.theatre.update({ run: runOf(state.build, sim), sim, results });
    this.drawPicks();
    this.drawTools();
  }

  // ---------- told by what plays ----------

  on_loading({ names }) {
    this.drawPicks();
    this.over.className = 'tr-over is-on';
    this.over.replaceChildren(h('span', { class: 'tr-spin' }), h('strong', {}, 'Running the shift'), h('p', {}, names.join(' and ')));
  }

  on_ready() { this.over.className = 'tr-over'; this.over.replaceChildren(); this.keep(); }

  on_failed({ message }) {
    this.over.className = 'tr-over is-on is-failed';
    this.over.replaceChildren(icon('circle-alert', 24), h('strong', {}, 'The shift didn\'t load'), h('p', {}, message),
      h('button', { type: 'button', class: 'ag-btn is-small', onclick: () => this.theatre.load() }, icon('refresh-ccw', 14), 'Try again'));
  }

  on_seek(seek) {
    if (!seek) { if (!this.theatre.loading) this.on_ready(); return; }
    if (!this.over.classList.contains('is-seek')) {
      this.over.className = 'tr-over is-on is-seek';
      this.over.replaceChildren(h('strong'), h('span', { class: 'tr-going' }, h('i')));
    }
    set(this.over.firstChild, `Going to ${clock(seek.t, this.theatre.start())}`);
    this.over.querySelector('i').style.width = `${Math.round(seek.part * 100)}%`;
  }

  on_data() {
    const { theatre } = this;
    if (!theatre.data.a) return;
    if (this.picked !== null && !theatre.data.a.timeline.stations[this.picked]) this.picked = null;
    this.drawPicks();
    this.drawTools();
    this.drawSwitch();
    this.label();
    this.timeline.set(theatre.data, theatre.data[theatre.side()], theatre.parts);
    this.drawDock();
    this.keep();
  }

  on_moment(moment) {
    if (!moment) { toast('Nothing like that happens in this shift', 'ok'); return; }
    toast(moment.why, 'ok');
    const at = this.theatre.data.a.timeline.stations.findIndex((station) => station.id === moment.station);
    if (at >= 0) this.pick(at);
  }

  keep() { keep({ build: this.build, pick: this.theatre.pick, at: this.theatre.now() }); }

  // ---------- the top ----------

  drawPicks() {
    const { theatre } = this;
    const { pick } = theatre;
    if (this.picks.contains(document.activeElement) && document.activeElement.matches('input')) return;
    const focused = this.picks.contains(document.activeElement) ? document.activeElement.getAttribute('aria-label') : null;
    const options = (chosen, skip) => Object.entries(KINDS).map(([kind, label]) => {
      const list = theatre.choices.filter((one) => one.kind === kind && one.id !== skip);
      return list.length > 0 && h('optgroup', { label }, list.map((one) => h('option', { value: one.id, selected: one.id === chosen }, one.id === 'base' ? 'Line now' : one.name)));
    });
    this.picks.replaceChildren(
      h('label', { class: 'tr-pick is-a' }, pick.b && h('b', {}, 'A'), h('select', { 'aria-label': 'Configuration A', onchange: (event) => theatre.set({ a: event.target.value, view: 'a' }) }, options(pick.a, null)), icon('chevron-down', 14)),
      h('label', { class: `tr-pick is-b${pick.b ? '' : ' is-empty'}` }, pick.b ? h('b', {}, 'B') : icon('plus', 15),
        h('select', { 'aria-label': 'Configuration B', onchange: (event) => this.setB(event.target.value || null) }, h('option', { value: '', selected: !pick.b }, pick.b ? 'No comparison' : 'Compare with'), options(pick.b, pick.a)), icon('chevron-down', 14)));
    if (focused) this.picks.querySelector(`[aria-label="${focused}"]`)?.focus({ preventScroll: true });
  }

  setB(b) {
    if (!b && this.theatre.pick.split) { this.theatre.pick.b = null; this.split(false); }
    return this.theatre.set({ b, view: 'a' });
  }

  drawTools() {
    const { theatre, look } = this;
    const ready = theatre.views.some((view) => view.stage);
    const full = Boolean(document.fullscreenElement);
    const looks = (key, name, label, how) => iconButton(name, label, () => { look[key] = !look[key]; theatre.views.forEach((view) => view.stage?.[how](look[key])); this.el.classList.toggle('is-hall', look.hall); this.drawTools(); }, { 'aria-pressed': String(look[key]), disabled: !ready });
    const focused = this.tools.contains(document.activeElement) ? document.activeElement.getAttribute('aria-label') : null;
    this.tools.replaceChildren(...[
      theatre.pick.b && !NARROW.matches && iconButton('columns-2', theatre.pick.split ? 'One view' : 'Split: A and B beside each other', () => this.split(!theatre.pick.split), { 'aria-pressed': String(theatre.pick.split), disabled: !ready }),
      looks('twin', 'scan-eye', 'Holo view: fades what hides the robots or the product', 'setTwinView'),
      looks('hall', 'factory', 'Factory hall around the line', 'setHall'),
      iconButton(full ? 'minimize-2' : 'maximize-2', full ? 'Leave full screen (F)' : 'Full screen (F)', () => this.full()),
      this.state?.build.versions && h('button', { type: 'button', class: 'tr-agent', title: 'Change the product, the stations or the line in words', onclick: () => { const { state, actions } = this; this.close(); openLineEdits(state, actions, {}); } }, botMark(17), h('span', {}, 'Editor Agent')),
    ].filter(Boolean));
    if (focused) this.tools.querySelector(`[aria-label="${focused}"]`)?.focus({ preventScroll: true });
  }

  /** A | B over the picture, while one view shows one of two. */
  drawSwitch() {
    const { theatre } = this;
    this.switch.hidden = !theatre.comparing || theatre.split;
    this.switch.replaceChildren(...['a', 'b'].map((side) => h('button', { type: 'button', class: `is-${side}`, 'aria-pressed': String(theatre.pick.view === side), title: 'Tab changes between them', onclick: () => theatre.view(side) }, h('b', {}, side.toUpperCase()), h('span', {}, theatre.nameOf(side)))));
  }

  label() {
    const { theatre } = this;
    theatre.views.forEach((view, i) => {
      const side = theatre.side(i);
      if (theatre.data.a) view.label(theatre.split ? theatre.nameOf(side) : null, side, view.failed ? null : theatre.cannotShow(side));
    });
  }

  // ---------- the numbers ----------

  drawDock() {
    const { theatre } = this;
    const { a, b } = theatre.data;
    const names = { a: theatre.nameOf('a'), b: theatre.nameOf('b') };
    const { currency } = a.timeline;
    const scroll = this.dock.querySelector('.tr-dock-in')?.scrollTop ?? 0;
    const neck = { a: a.timeline.bottleneck, b: b?.timeline.bottleneck };
    const now = theatre.at();
    const { picked } = this;
    this.live = b ? liveDuel(names, currency) : liveFigures(currency);
    this.list = picked === null
      ? stationRows(a.timeline.stations, { two: Boolean(b), neck, onPick: (i) => this.pick(i) })
      : stationDetail(now, picked, { names, onBack: () => this.pick(null), onLongest: (station) => theatre.goToMoment({ kind: 'station', station }), onChange: (i) => { const { actions } = this; this.close(); actions.simTryStation(i); } });
    this.el.classList.toggle('is-two', Boolean(b));
    this.dock.replaceChildren(
      this.shiftPick(),
      h('div', { class: 'tr-dock-in' }, this.live.el, this.list.el),
      h('footer', { class: 'tr-dock-foot' }, shiftEnd(theatre.data, theatre.parts, currency),
        b && h('div', {}, h('button', { type: 'button', class: 'ag-btn is-primary', onclick: () => this.compare() }, icon('git-compare-arrows', 15), 'Compare and save'))));
    this.dock.querySelector('.tr-dock-in').scrollTop = scroll;
    this.write(now);
  }

  /** Which of the 30 runs: the typical, worst or best one, or one by its number. */
  shiftPick() {
    const { theatre } = this;
    const seed = theatre.seed();
    const standing = seedStanding(theatre.results, theatre.pick.a, seed);
    return h('header', { class: 'tr-shift' }, h('h2', {}, 'At this moment'),
      h('div', { class: 'tr-which', role: 'group', 'aria-label': 'Which run' }, WHICH.map((which) => h('button', { type: 'button', title: which.hint, 'aria-pressed': String(!theatre.pick.seed && theatre.pick.which === which.id), onclick: () => theatre.set({ which: which.id, seed: null }) }, which.label))),
      h('label', { title: standing ? `Number ${standing.rank} of ${standing.of} by good units` : null }, 'Run',
        h('input', { type: 'number', min: '1', max: String(theatre.results?.runs ?? 30), value: String(seed), 'aria-label': 'Run number', onchange: (event) => { const value = Math.round(Number(event.target.value)); const { max } = event.target; if (value >= 1 && value <= Number(max)) theatre.set({ seed: value }); else event.target.value = String(seed); } })));
  }

  write(now) {
    this.live?.update(now);
    this.list?.update(now, this.picked);
  }

  pick(i, { fly = true } = {}) {
    if (i === undefined || (i === null && this.picked === null)) return;
    this.picked = i;
    if (this.theatre.data.a) this.drawDock();
    if (i === null) this.theatre.views[0]?.stage?.frame({ fly: false });
    else if (fly) { this.lead = this.theatre.views[0]; this.lead?.stage?.focus(i); }
  }

  compare() {
    const { theatre: { pick }, state } = this;
    Object.assign(state, { simPicked: [pick.a, pick.b], cmpWait: false, cmpOther: true });
    this.close();
    goTo('compare');
  }

  // ---------- every picture ----------

  loop(ts) {
    if (this.gone) return;
    const took = this.drawnAt ? ts - this.drawnAt : 16;
    const dt = Math.min(0.1, took / 1000);
    this.drawnAt = ts;
    const { theatre } = this;
    theatre.frame(dt);
    if (theatre.data.a) {
      const now = theatre.at();
      if (!theatre.seeking) this.draw3d(now, dt);
      this.drawClock(now);
      if (ts - (this.wroteAt ?? 0) > 200) { this.wroteAt = ts; this.write(now); }
      if (ts - (this.keptAt ?? 0) > 2000) { this.keptAt = ts; if (!theatre.loading) this.keep(); }
      if (theatre.split && !theatre.seeking) this.watchPace(took);
    } else theatre.views.forEach((view) => view.stage?.render(dt));
    requestAnimationFrame(this.loop);
  }

  draw3d(now, dt) {
    const { theatre } = this;
    const { stations } = theatre.data.a.timeline;
    const differs = theatre.comparing ? differing(now.a.shift.states, now.b.shift.states, now.t) : [];
    const lead = theatre.views.includes(this.lead) && this.lead.stage ? this.lead : theatre.views[0];
    const order = [lead, ...theatre.views.filter((view) => view !== lead)];
    order.forEach((view) => {
      const side = theatre.side(theatre.views.indexOf(view));
      view.draw({ dt, stations, states: now[side].states, differs, picked: this.picked, badges: theatre.choice(theatre.pick[side]).set, like: view === lead ? null : lead });
    });
  }

  drawClock({ t, a }) {
    const { theatre } = this;
    set(this.clock, clock(t, theatre.start()));
    const over = t >= theatre.end() - 0.5;
    set(this.status, over ? 'Shift over' : a.hud.inBreak ? 'Break' : theatre.playing ? `${theatre.speed}× speed` : 'Paused');
    this.timeline.at(t);
    const playing = String(theatre.playing);
    if (this.play.dataset.on !== playing) {
      this.play.dataset.on = playing;
      this.play.replaceChildren(icon(theatre.playing ? 'pause' : 'play', 20));
      this.play.setAttribute('aria-label', theatre.playing ? 'Pause' : 'Play');
    }
    if (this.speeds.dataset.at !== String(theatre.speed)) {
      this.speeds.dataset.at = String(theatre.speed);
      [...this.speeds.children].forEach((button) => button.setAttribute('aria-pressed', String(Number(button.dataset.speed) === theatre.speed)));
    }
  }

  /** Two views ask twice as much of the computer: when it can't keep up, one is offered. */
  watchPace(took) {
    if (took > 400 || this.slowSaid) return;
    this.pace = (this.pace ?? 16) + (took - (this.pace ?? 16)) * 0.05;
    this.slowFor = this.pace > TOO_SLOW ? (this.slowFor ?? 0) + took / 1000 : 0;
    if (this.slowFor < SLOW_FOR) return;
    this.slowSaid = true;
    this.slow.hidden = false;
    this.slow.replaceChildren(h('span', {}, 'Two views are a lot for this computer.'), h('button', { type: 'button', class: 'ag-btn is-small', onclick: () => this.split(false) }, 'One view'), h('button', { type: 'button', class: 'tr-tool', 'aria-label': 'Close', onclick: () => { this.slow.hidden = true; } }, icon('x', 15)));
  }

  // ---------- keys, full screen, the end ----------

  onKey(event) {
    const { target, key } = event;
    if (event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented) return;
    if (key === 'Escape') {
      if (target.closest?.('select')) return;
      if (this.picked !== null) this.pick(null); else this.close();
      return;
    }
    if (target.closest?.('input, select, textarea')) return;
    const { theatre } = this;
    const does = {
      ' ': () => !target.closest?.('button') && (theatre.toggle(), true),
      Tab: () => target === this.stage && !event.shiftKey && theatre.comparing && !theatre.split && (theatre.view(theatre.pick.view === 'a' ? 'b' : 'a'), true),
      ArrowRight: () => { theatre.jump(theatre.now() + 30); return true; },
      ArrowLeft: () => { theatre.jump(Math.max(theatre.start(), theatre.now() - 30)); return true; },
      f: () => { this.full(); return true; },
    }[key.length === 1 ? key.toLowerCase() : key];
    if (does?.()) event.preventDefault();
  }

  full() {
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    else document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => {});
  }

  close() {
    if (this.gone) return;
    this.gone = true;
    if (current === this) current = null;
    keep(null);
    document.removeEventListener('keydown', this.onKey);
    document.removeEventListener('fullscreenchange', this.onFull);
    NARROW.removeEventListener('change', this.onNarrow);
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    // The lent picture goes back as it is; the rest ends here.
    const { lent, theatre } = this;
    if (lent) theatre.views = theatre.views.filter((view) => view !== lent.view);
    lent?.back(theatre.speed);
    theatre.dispose();
    this.timeline.dispose();
    this.under.forEach((el) => { el.inert = false; });
    this.el.remove();
    document.body.classList.remove('lk-open');
    if (this.from?.isConnected) this.from.focus({ preventScroll: true });
  }
}
