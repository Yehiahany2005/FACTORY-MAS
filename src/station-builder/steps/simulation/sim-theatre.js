// What the 3D view plays: which configurations, which shift, and one clock for all that shows it. No page
// code here: the room (theatre-room.js) draws, and is told of what changes through `tell`.
//
//   theatre.show({ a, b, which, seed, moment, station })   a pair, a shift and a moment ("show me")
//   theatre.frame(seconds)                                 every picture: the clock, and the views that follow it
//   theatre.opened                                         the first view's opening, waited for before a shift starts
//   theatre.views                                          the 3D views (theatre-view.js); without any, a plain clock
import { firstSplit, statesAt } from '../../../sim/shiftStates.js';
import { STATE_SPEED, ShiftPlayer } from '../../../sim/ShiftPlayer.js';
import { shiftOf } from './shift-data.js';
import { hudAt, momentFor, nextMarker, pickSeed, unbuildable } from './theatre-model.js';

const FAR = 300; // seconds of the shift: a longer way shows how far it is

/** A clock for when there is no 3D view (no WebGL, or the line's scene is missing): the numbers still play. */
class PlainClock {
  constructor(end, start) { Object.assign(this, { time: start, end, start, speed: 1, playing: false, seeking: 0 }); }

  play() { if (this.time >= this.end) this.time = this.start; this.playing = true; }

  pause() { this.playing = false; }

  setSpeed(speed) { this.speed = speed; }

  frame(dt) {
    if (!this.playing) return;
    this.time = Math.min(this.end, this.time + Math.min(dt, 0.1) * this.speed);
    if (this.time >= this.end) this.playing = false;
  }

  seekNow(t) { this.time = Math.max(0, Math.min(this.end, t)); }
}

export const START = { a: 'base', b: null, which: 'typical', seed: null, view: 'a', split: false };

export class Theatre {
  constructor({ pick, tell }) {
    this.pick = { ...START, ...pick };
    this.tell = tell;
    this.views = [];
    this.data = { a: null, b: null };
    this.speed = 1;
    this.loading = null;
    this.moment = null;
  }

  /** What the page knows now; a new run (settings or version) is loaded again. */
  update({ run, sim, results }) {
    const changed = this.run && this.run !== run;
    Object.assign(this, { run, sim, results });
    this.choices = sim.scenarios ?? [{ id: 'base', name: 'Base case', kind: 'base', playable: true }];
    if (!this.has(this.pick.a)) this.pick.a = 'base';
    if (this.pick.b && !this.has(this.pick.b)) this.pick.b = null;
    if (changed) this.pick.seed = null;
    if (!this.loading && !this.failed && !this.isReady()) this.load();
  }

  has(id) { return this.choices.some((choice) => choice.id === id); }

  choice(id) { return this.choices.find((choice) => choice.id === id) ?? { id, name: id, kind: 'base', playable: true }; }

  /** A configuration's name as the page says it. */
  nameOf(side) {
    const id = this.pick[side];
    return !id ? null : id === 'base' ? 'Line now' : this.choice(id).name;
  }

  seed() { return this.pick.seed ?? pickSeed(this.results, this.pick.a, this.pick.which); }

  get comparing() { return Boolean(this.pick.b && this.data.b); }

  get split() { return Boolean(this.pick.split && this.pick.b); }

  isReady() {
    const { a, b } = this.data;
    return Boolean(a) && this.loadedRun === this.run && a.seed === this.seed() && a.scenario.id === this.pick.a && (b?.scenario.id ?? null) === this.pick.b;
  }

  // ---------- the clock ----------

  get clock() {
    const player = this.views[0]?.player;
    if (player?.log) return player;
    if (!this.plain && this.data.a && !this.views.some((view) => !view.failed)) this.plain = new PlainClock(this.end(), this.start());
    return this.plain ?? null;
  }

  start() { return this.data.a?.timeline.start ?? 0; }

  end() { return this.data.a?.timeline.end ?? 28800; }

  now() { return this.clock?.time ?? this.start(); }

  get playing() { return Boolean(this.clock?.playing); }

  /** The first view leads; the others are brought to its second. */
  frame(seconds) {
    const { clock } = this;
    if (!clock || this.seeking) return;
    clock.frame(seconds);
    this.views.slice(1).forEach(({ player }) => {
      if (!player?.log) return;
      const behind = clock.time - player.time;
      if (behind < -0.001) player.seekNow(clock.time);
      else if (behind > 0) player.advance(behind, { fast: this.speed > STATE_SPEED });
    });
  }

  toggle() { const { clock } = this; if (clock) { if (clock.playing) clock.pause(); else clock.play(); } }

  setSpeed(speed) {
    this.speed = speed;
    this.clock?.setSpeed(speed);
    if (this.clock && !this.clock.playing && !this.seeking) this.clock.play();
  }

  /** To a second of the shift; a newer jump takes the place of one still on its way. */
  async jump(t, { play = null } = {}) {
    const { clock } = this;
    if (!clock) return;
    const goes = play ?? (this.seeking ? this.seeking.goes : clock.playing);
    const ticket = { goes };
    this.seeking = ticket;
    clock.pause();
    const players = this.views.map((view) => view.player).filter((player) => player?.log);
    if (!players.length) clock.seekNow(t);
    for (const [i, player] of players.entries()) {
      if (player instanceof ShiftPlayer && Math.abs(t - player.time) > FAR) {
        this.tell('seek', { t, part: i / players.length });
        await player.seek(t, { onProgress: (part) => { if (this.seeking === ticket) this.tell('seek', { t, part: (i + part) / players.length }); }, budgetMs: 28 });
      } else player.seekNow(t);
      if (this.seeking !== ticket) return;
    }
    this.seeking = null;
    this.tell('seek', null);
    if (goes) this.clock?.play();
  }

  next() {
    const marker = this.data[this.side()] && nextMarker(this.data[this.side()].markers, this.now());
    if (marker) this.jump(marker.at);
    return marker;
  }

  // ---------- the shift ----------

  shift(id) { return shiftOf(this.run, id, this.seed(), this.sim.stations); }

  async load() {
    const ticket = Symbol('load');
    const { a, b } = this.pick;
    const run = this.run;
    const from = this.data.a && this.loadedRun === run && this.data.a.seed === this.seed() ? this.now() : this.resumeAt ?? null;
    const played = this.playing;
    this.loading = ticket;
    this.failed = null;
    this.tell('loading', { names: [this.nameOf('a'), this.nameOf('b')].filter(Boolean) });
    try {
      const [da, db] = await Promise.all([this.shift(a), b ? this.shift(b) : null]);
      if (this.loading !== ticket) return;
      Object.assign(this, { data: { a: da, b: db }, loadedRun: run, plain: null });
      this.parts = db ? firstSplit(da.states, db.states, da.timeline.start) : null;
      if (!db) this.pick.view = 'a';
      this.tell('data');
      await this.opened; // the first 3D view: the shift starts in front of you
      if (this.loading !== ticket) return;
      this.resumeAt = null;
      await this.restage({ at: from, play: from === null || played });
      if (this.loading !== ticket) return;
      this.loading = null;
      this.tell('ready');
      if (this.moment) { const { moment } = this; this.moment = null; this.goToMoment(moment); }
    } catch (error) {
      if (this.loading !== ticket) return;
      this.loading = null;
      this.failed = error.message;
      this.tell('failed', { message: error.message });
    }
  }

  /** The side a view shows: in one view the one chosen, in two A at the left and B at the right. */
  side(index = 0) { return this.split && this.data.b ? 'ab'[index] ?? 'a' : this.pick.view === 'b' && this.data.b ? 'b' : 'a'; }

  /** What a view's line moves as: its own configuration if the 3D can build it, else one it can. */
  motionOf(side) {
    const own = this.choice(this.pick[side]);
    if (own.playable) return own;
    const other = side === 'a' ? this.pick.b && this.choice(this.pick.b) : this.choice(this.pick.a);
    if (other?.playable && !this.split) return other;
    const base = this.choice('base');
    return base.playable ? base : { id: 'as-built', name: 'it was built', kind: 'base', playable: true };
  }

  /** What the 3D can't show of a side, in one sentence, or null. */
  cannotShow(side) {
    const own = this.choice(this.pick[side]);
    const what = unbuildable({ ...this.sim.lineSet, ...own.set }, this.sim.stations);
    if (!what) return null;
    const as = this.motionOf(side);
    return `The 3D can't show ${what}, so it moves as ${as.id === 'base' ? 'the line now' : as.name}. The colours and numbers are right.`;
  }

  /** Every view on its configuration, at one second. */
  async restage({ at = this.now(), play = this.playing } = {}) {
    if (!this.data.a) return;
    const wanted = await Promise.all(this.views.map((_, i) => this.shift(this.motionOf(this.side(i)).id)));
    let fresh = false;
    this.views.forEach(({ player }, i) => {
      if (!player || player.log === wanted[i]?.log) return;
      player.pause();
      player.load(wanted[i].log);
      player.setSpeed(this.speed);
      fresh = true;
    });
    this.clock?.setSpeed(this.speed);
    if (fresh || at === null || !this.views.length) await this.jump(at ?? this.start(), { play });
  }

  /** A or B on screen, at the same second. */
  view(side) {
    if (side === this.pick.view || (side === 'b' && !this.data.b)) return;
    this.pick.view = side;
    this.tell('data');
    this.restage();
  }

  set(change) {
    Object.assign(this.pick, change);
    if (this.pick.b === this.pick.a) this.pick.b = null;
    if (this.isReady()) { this.tell('data'); return this.restage(); }
    return this.load();
  }

  show({ a, b, which, seed, moment, station = null } = {}) {
    const change = {};
    if (a) change.a = a;
    if (b !== undefined) change.b = b;
    if (which) Object.assign(change, { which, seed: null });
    if (seed) change.seed = seed;
    if (a || b !== undefined) change.view = 'a';
    Object.assign(this.pick, change);
    this.moment = moment ? { kind: moment, station } : null;
    if (!this.results) return;
    if (!this.isReady()) this.load();
    else {
      this.tell('data');
      this.restage().then(() => { if (this.moment) { const { moment: next } = this; this.moment = null; this.goToMoment(next); } });
    }
  }

  goToMoment({ kind, station }) {
    const shift = this.data[this.side()];
    const moment = shift && momentFor(kind, shift.timeline, { station });
    this.tell('moment', moment);
    if (!moment) return;
    this.speed = moment.t > this.start() ? 10 : 1;
    this.clock?.setSpeed(this.speed);
    this.jump(moment.t, { play: true });
  }

  /** Everything that is true at this second. → { t, a: { hud, states }, b } */
  at(t = this.now()) {
    const read = (shift) => shift && { hud: hudAt(shift.timeline, shift.states, t), states: statesAt(shift.states, t), shift };
    return { t, a: read(this.data.a), b: read(this.data.b) };
  }

  dispose() {
    this.loading = null;
    this.seeking = null;
    this.tell = () => {};
    this.views.forEach((view) => view.dispose());
    this.views = [];
  }
}
