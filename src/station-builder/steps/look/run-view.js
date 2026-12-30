// One finished station, or the line so far, running live in the look room (docs/planning/Scene and
// Review Plan.md, part 2): play, pause, how fast, step by step, and any moment on the time bar. Problems
// stand on the time bar at their moment; "Show in 3D" goes there, stops, marks what it is about and
// finds a side from which it is seen. A click on a part opens the Editor Agent on it.
//
//   const view = new RunView(room, 'st2')          or 'line'
//   await view.open(address) · view.enter() / view.leave() · view.update(seconds)
//   await view.seek(time) · await view.showProblem(problem)
import * as THREE from 'three';
import { SelectionHighlight } from '../../../engine/scene/SelectionHighlight.js';
import { partPath } from '../../../part-editor/partPath.js';
import { findClearView } from '../../../verify/ClearView.js';
import { h, icon } from '../../common/dom.js';
import { problemList } from '../build/problem-list.js';
import { clock, isLeft, lengthOf, markersOf, namesIn, stepBefore } from './run-model.js';

const STEP = 1 / 30; // the clock the checks run on, so their moments are the same here
const FRAME_MS = 11; // of each frame at most for the run: a big line then runs slower than asked, and says so
const PIECE_MS = 24;
const STEP_SEARCH = 240; // seconds to look for the next step
const SPEEDS = { station: [1, 2, 4, 8], line: [1, 4, 16, 32] };

const rest = () => new Promise((resolve) => { setTimeout(resolve); });

/** A station or a line on a clock of its own, hung in a group, as the Editor Agent works on it. */
class LiveRun {
  constructor(runtime, whole) {
    Object.assign(this, { runtime, whole, time: 0, latest: { running: false, status: {} } });
    runtime.listen((status, running) => { this.latest = { status, running }; });
    this.root = new THREE.Group();
    this.root.name = 'Look';
  }

  async begin() {
    await this.runtime.show();
    // A line is its own top: its stations hang right under it, where the Editor Agent looks for them.
    if (this.whole) this.root = this.runtime.root;
    else this.root.add(this.runtime.root);
    this.restart();
  }

  get stationRoots() { return this.whole ? this.runtime.stationRoots : [this.runtime.root]; }

  restart() {
    this.runtime.reset();
    this.runtime.setSpeed(1);
    this.runtime.start();
    this.time = 0;
  }

  update(seconds) {
    for (let left = seconds; left > 1e-6; left -= STEP) {
      const step = Math.min(left, STEP);
      this.runtime.update(step);
      this.time += step;
    }
  }

  // What PartEditor and LinePreview ask of a line.
  listen() {}
  start() { if (!this.latest.running) this.runtime.start(); }
  reset() { this.restart(); }
  setSpeed() {}
  async show() {}
  hide() {}
}

export class RunView {
  constructor(room, at) {
    Object.assign(this, { room, at, whole: at === 'line', playing: false, seeking: null, steps: [], moving: 0 });
    this.line = room.state.build.spec.current;
    this.speeds = SPEEDS[this.whole ? 'line' : 'station'];
    this.speed = this.speeds[this.whole ? 1 : 0];
    this.mark = new SelectionHighlight({ color: 0xff5a5a, opacity: 0.5 });
    this.glow = new SelectionHighlight({ color: 0x7ff5ec, opacity: 0.28 });
    this.build();
  }

  // ---- What it is about -------------------------------------------------------------------------

  /** The stations in it, as the server knows them. */
  stationsOf(list = null) {
    if (!list && this.room.otherStations) return this.whole ? this.room.otherStations : this.room.otherStations.filter((station) => station.folder === this.at);
    list ??= this.room.view?.stations ?? [];
    if (!this.whole) return list.filter((station) => station.folder === this.at);
    const joined = new Set(this.room.view.parts.filter((part) => part.joined).map((part) => part.folder));
    return list.filter((station) => joined.has(station.folder));
  }

  get step() {
    const { steps } = this.room.state.build.build;
    return this.whole ? steps.at(-1) : steps.find((step) => step.folder === this.at);
  }

  get problems() {
    return this.step?.review?.problems ?? [];
  }

  /** What the editor works on: these stations only. */
  scope(state) {
    const { job } = state;
    return { stations: this.stationsOf(state.stations), job: job && { ...job, stations: job.stations ? this.stationsOf(job.stations) : null } };
  }

  // ---- The page ---------------------------------------------------------------------------------

  build() {
    // A version may have a station the build never had: then the room says who it is.
    const entry = this.whole ? null : this.line.stations.find((station) => station.id === this.step?.key) ?? this.room.partFor(this.at);
    this.name = h('h1', {}, this.whole ? this.line.meta.name : entry?.name ?? this.at);
    this.facts = h('p', { class: 'lk-facts' });
    this.head = h('div', { class: 'lk-title' }, h('span', { class: 'lk-eyebrow' }, this.whole ? (this.room.view.building ? 'The line so far' : 'The line') : entry?.code ?? ''), this.name, this.facts, h('p', { class: 'lk-caption' }, this.whole ? this.line.meta.summary : entry?.does ?? ''));

    this.playBtn = h('button', { type: 'button', class: 'lk-play is-big', onclick: () => this.setPlaying(!this.playing) });
    const small = (name, label, onclick) => h('button', { type: 'button', class: 'lk-tool', title: label, 'aria-label': label, onclick }, icon(name, 17));
    this.stepText = h('strong', {});
    this.stateText = h('span', {});
    this.timeText = h('time', {});
    this.bar = h('input', { type: 'range', min: '0', max: '1000', step: '1', value: '0', 'aria-label': 'The moment shown', oninput: () => this.drag(), onchange: () => this.drop() });
    this.ticks = h('div', { class: 'lk-ticks', 'aria-hidden': 'true' });
    this.pins = h('div', { class: 'lk-pins' });
    this.speedBox = h('div', { class: 'lk-speeds', role: 'group', 'aria-label': 'How fast' }, this.speeds.map((speed) => h('button', { type: 'button', 'data-speed': speed, onclick: () => this.setSpeed(speed) }, `${speed}×`)));
    this.dock = h('div', { class: 'lk-dock' }, h('div', { class: 'lk-dock-in lk-transport' },
      h('div', { class: 'lk-tools' }, small('rotate-ccw', 'From the start', () => this.seek(0)), this.playBtn, small('step-forward', 'To the next step', () => this.nextStep())),
      h('div', { class: 'lk-now' },
        h('div', { class: 'lk-now-top', 'aria-live': 'off' }, this.stepText, this.stateText, this.timeText),
        h('div', { class: 'lk-bar' }, this.ticks, this.bar, this.pins)),
      this.speedBox));

    this.tag = h('div', { class: 'lk-tag', hidden: true, 'aria-hidden': 'true' });
    this.pin = h('div', { class: 'lk-found', hidden: true, role: 'status' }, h('i', {}), h('p', {}));
    this.signs = h('div', { class: 'lk-signs' });
    this.wait = h('div', { class: 'lk-going', hidden: true, role: 'status' }, h('span', {}), h('em', {}));
    this.side = h('aside', { class: 'lk-side', hidden: true, 'aria-label': 'Problems' });
    this.el = h('div', { class: 'lk-view lk-run' }, h('div', { class: 'lk-shade' }), this.head, this.signs, this.pin, this.tag, this.wait, this.side, this.dock);
    this.setSpeed(this.speed);
    this.drawPlay();
  }

  drawPlay() {
    this.playBtn.replaceChildren(icon(this.playing ? 'pause' : 'play', 20));
    this.playBtn.setAttribute('aria-label', this.playing ? 'Pause' : 'Play');
  }

  setSpeed(speed) {
    this.speed = speed;
    this.speedBox.querySelectorAll('button').forEach((button) => button.setAttribute('aria-pressed', String(Number(button.dataset.speed) === speed)));
  }

  setPlaying(playing, { fromEditor = false } = {}) {
    if (playing) this.unmark();
    this.playing = playing;
    this.drawPlay();
    const { editor } = this.room;
    if (!fromEditor && editor?.active && editor.running !== playing) editor.setRunning(playing);
  }

  /** The page behind changed: the list of problems, and how long the line is by now. */
  refresh() {
    const stations = this.stationsOf();
    this.length = lengthOf(stations.map((station) => station.spec));
    const steps = stations.reduce((sum, station) => sum + station.spec.process.steps.length, 0);
    this.facts.textContent = this.whole ? `${stations.length} stations, ${steps} steps` : `${steps} steps, ${clock(this.length)} for one unit`;
    const { step } = this;
    const list = step?.review?.problems ? problemList({ step, review: step.review, record: this.room.state.build.build, state: this.room.state, actions: this.room.actions, onShow: (problem) => this.showProblem(problem) }) : null;
    if (!this.side.contains(document.activeElement) || !this.side.childElementCount) this.side.replaceChildren(...(list ? [list] : []));
    this.side.hidden = !list || Boolean(this.room.editor);
    this.drawPins();
  }

  /** How many problems are left: the room's tab shows it. */
  get left() {
    return this.problems.filter(isLeft).length;
  }

  drawPins() {
    this.pins.replaceChildren(...markersOf(this.problems, this.span).map(({ problem, at, left }) => h('button', {
      type: 'button', class: left ? 'is-left' : '', style: { left: `${at * 100}%` }, title: problem.what, 'aria-label': `Show in 3D: ${problem.what}`, onclick: () => this.showProblem(problem),
    })));
  }

  /** The time bar's length: one unit's way through, and longer once the run is past it. */
  get span() {
    const { time = 0 } = this.run ?? {};
    const length = this.length || 60;
    return time <= length ? length : length * 2 ** Math.ceil(Math.log2(time / length));
  }

  // ---- The run ----------------------------------------------------------------------------------

  async load(address) {
    const { default: manifest } = await import(/* @vite-ignore */ `${address}/${this.at}/manifest.js${this.room.stampOf?.(address) ?? ''}`);
    // A scene of its own: the room keeps its light. The camera stays where the user put it.
    const run = new LiveRun(await manifest.create({ scene: new THREE.Scene(), renderer: null, cameraManager: null, controls: null }), this.whole);
    await run.begin();
    return run;
  }

  async open(address) {
    if (this.address === address) { this.refresh(); return; }
    const run = await this.load(address);
    const { time = 0 } = this.run ?? {};
    const first = !this.run;
    this.address = address;
    await this.show(run);
    this.refresh();
    if (!first) await this.seek(time);
  }

  /** Another version in place of the one shown. */
  async show(run) {
    this.unmark();
    this.run = run;
    this.steps = [];
    this.box = this.boxOf(run.root);
    if (this.shown) this.room.stage.show(run.root, this.box, { plinth: false });
    this.note();
    this.drawSigns();
  }

  get runtime() {
    return this.run;
  }

  boxOf(root) {
    root.updateMatrixWorld(true);
    const box = new THREE.Box3();
    const one = new THREE.Box3();
    root.traverseVisible((mesh) => {
      if (!mesh.isMesh || mesh.userData.helper || !mesh.geometry?.attributes.position) return;
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      box.union(one.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld));
    });
    return box;
  }

  /** The step it is in, with when it began (for the marks on the time bar and going back). */
  note() {
    const { status } = this.run.latest;
    const step = String(status.step ?? '');
    if (this.steps.at(-1)?.step === step) return;
    this.steps = this.steps.filter(({ at }) => at < this.run.time);
    this.steps.push({ step, at: this.run.time });
  }

  advance(seconds) {
    this.run.update(seconds);
    this.note();
  }

  /** To another moment: on from here, or again from the start when it is past. */
  async seek(time, { until = null, saying = until ? 'Running to the next step' : `Running to ${clock(time)}` } = {}) {
    const ticket = {};
    this.seeking = ticket;
    const { run } = this;
    if (time < run.time - 1e-3) { run.restart(); this.steps = []; this.note(); }
    this.unmark();
    const from = run.time;
    let since = performance.now();
    while (run.time < time - STEP / 2) {
      this.advance(Math.min(STEP, time - run.time));
      if (until?.() || (this.whole && run.latest.running === false)) break;
      if (performance.now() - since < PIECE_MS) continue;
      this.wait.hidden = false;
      this.wait.lastChild.textContent = saying;
      this.wait.firstChild.style.setProperty('--at', `${Math.min(100, ((run.time - from) / (time - from)) * 100)}%`);
      await rest();
      if (this.seeking !== ticket || this.run !== run) return false;
      since = performance.now();
    }
    this.wait.hidden = true;
    this.seeking = null;
    return true;
  }

  async nextStep() {
    this.setPlaying(false);
    const { step } = this.steps.at(-1) ?? {};
    await this.seek(this.run.time + STEP_SEARCH, { until: () => this.steps.at(-1).step !== step });
  }

  async lastStep() {
    this.setPlaying(false);
    await this.seek(stepBefore(this.steps, this.run.time));
  }

  drag() {
    this.dragging = (Number(this.bar.value) / 1000) * this.dragSpan();
    this.timeText.textContent = clock(this.dragging);
  }

  dragSpan() {
    this.barSpan ??= this.span;
    return this.barSpan;
  }

  async drop() {
    const time = this.dragging;
    this.dragging = null;
    this.barSpan = null;
    if (time != null) await this.seek(time);
  }

  // ---- Problems ---------------------------------------------------------------------------------

  async showProblem(problem) {
    this.setPlaying(false);
    if (problem.time != null && !(await this.seek(problem.time))) return;
    this.room.stage.render(0);
    const objects = namesIn(problem).reduce((found, names) => (found.length ? found : this.find(names)), []);
    this.found = { problem, objects };
    this.mark.set(objects);
    this.pin.hidden = false;
    this.pin.classList.toggle('is-lost', !objects.length);
    this.pin.lastChild.textContent = problem.what;
    if (objects.length) this.lookAt(objects);
  }

  /** The things of these names that are drawn now; of several alike, the ones nearest to each other. */
  find(names) {
    const all = names.map((name) => {
      const found = [];
      this.run.root.traverseVisible((object) => { if (object.name === name && !object.userData.helper) found.push(object); });
      return found;
    }).filter((found) => found.length);
    if (!all.length) return [];
    const centre = (object) => this.boxOf(object).getCenter(new THREE.Vector3());
    const near = [...all].sort((a, b) => a.length - b.length)[0][0];
    const place = centre(near);
    return [...new Set(all.map((found) => (found.length === 1 ? found[0] : found.map((object) => ({ object, far: centre(object).distanceTo(place) })).sort((a, b) => a.far - b.far)[0].object)))];
  }

  lookAt(objects) {
    const { stage } = this.room;
    const box = new THREE.Box3();
    // Of a big machine and a small part, the picture is of the small one.
    const boxes = objects.map((object) => this.boxOf(object)).sort((a, b) => a.getSize(new THREE.Vector3()).length() - b.getSize(new THREE.Vector3()).length());
    box.copy(boxes[0]);
    if (boxes[1] && boxes[1].getSize(new THREE.Vector3()).length() < boxes[0].getSize(new THREE.Vector3()).length() * 4) box.union(boxes[1]);
    const size = Math.max(0.25, box.getSize(new THREE.Vector3()).length());
    const centre = box.getCenter(new THREE.Vector3());
    const wide = new THREE.Box3().setFromCenterAndSize(centre, new THREE.Vector3().setScalar(size * 0.95));
    const small = objects.find((object) => this.boxOf(object).equals(boxes[0])) ?? objects[0];
    const clear = findClearView(this.run.root, small, { place: (back, closer) => centre.clone().addScaledVector(new THREE.Vector3(...back).normalize(), size * 2.2 * closer) });
    stage.fit(wide, { from: clear ? new THREE.Vector3(...clear.back).normalize() : null });
  }

  unmark() {
    if (!this.found) return;
    this.found = null;
    this.mark.clear();
    this.pin.hidden = true;
  }

  // ---- The stations' signs in the line ----------------------------------------------------------

  drawSigns() {
    if (!this.whole) return;
    const stations = this.stationsOf();
    this.places = this.run.stationRoots.map((root) => this.boxOf(root));
    this.signs.replaceChildren(...stations.map((station, i) => h('button', { type: 'button', title: `Go to ${station.code}`, onclick: () => this.room.stage.fit(this.places[i], { exact: true }) }, h('b', {}, station.code), h('span', {}, station.name))));
    this.signs.classList.toggle('is-many', stations.length > 4);
  }

  placeSigns() {
    if (!this.whole) return;
    const { stage } = this.room;
    const { clientWidth: w, clientHeight: height } = stage.container;
    [...this.signs.children].forEach((sign, i) => {
      const box = this.places[i];
      if (!box) return;
      const { x, y, visible } = stage.onScreen(new THREE.Vector3((box.min.x + box.max.x) / 2, box.max.y + 0.35, (box.min.z + box.max.z) / 2));
      const on = visible && x > 0 && x < w && y > 60 && y < height - 120;
      sign.style.visibility = on ? '' : 'hidden';
      sign.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) translate(-50%, -100%)`;
    });
  }

  // ---- Pointing and choosing --------------------------------------------------------------------

  describe(object) {
    const roots = this.run.stationRoots;
    return partPath(object, { root: this.run.root, stations: this.stationsOf().map((station, i) => ({ ...station, root: roots[i] })) });
  }

  hover(object, event) {
    const path = object && this.describe(object);
    if (this.lit !== (path ? object : null)) {
      this.lit = path ? object : null;
      this.glow.set(path ? [object] : []);
    }
    this.tag.hidden = !path;
    if (!path) return;
    const part = path.levels.at(-1);
    const machine = path.levels.findLast((level) => level.kind !== 'part' && level.kind !== 'station' && level !== part);
    this.tag.replaceChildren(h('strong', {}, part.name), machine && h('span', {}, machine.name));
    const frame = this.room.el.getBoundingClientRect();
    this.tag.style.transform = `translate(${event.clientX - frame.left + 16}px, ${event.clientY - frame.top + 18}px)`;
  }

  partOf(object) {
    return object;
  }

  choose(objects) {
    this.setPlaying(false);
    this.room.edit(objects);
  }

  // ---- In and out -------------------------------------------------------------------------------

  enter({ play = true } = {}) {
    this.shown = true;
    this.el.hidden = false;
    const { stage } = this.room;
    stage.turning = false;
    stage.show(this.run.root, this.box, { plinth: false });
    stage.fit(this.box, { home: true, exact: true, fly: false });
    this.refresh();
    if (play) this.setPlaying(true);
  }

  leave() {
    this.setPlaying(false);
    this.seeking = null;
    this.wait.hidden = true;
    this.unmark();
    this.hover(null);
    this.shown = false;
    this.el.hidden = true;
  }

  key(event) {
    if (event.target.matches?.('input, button') && event.key === ' ') return;
    const does = { ' ': () => this.setPlaying(!this.playing), ArrowRight: () => this.nextStep(), ArrowLeft: () => this.lastStep() }[event.key];
    if (!does || event.target.matches?.('input')) return;
    event.preventDefault();
    does();
  }

  update(seconds) {
    const { run } = this;
    if (!run) return;
    if (this.playing && !this.seeking && this.dragging == null) {
      const until = performance.now() + FRAME_MS;
      let left = seconds * this.speed;
      while (left > 0 && performance.now() < until) { this.advance(Math.min(STEP, left)); left -= STEP; }
      // How fast it really goes, evened out: said when this computer can't keep up.
      this.moving += ((this.speed * (1 - Math.max(0, left) / (seconds * this.speed || 1))) - this.moving) * 0.03;
      if (this.whole && !run.latest.running) this.setPlaying(false);
    }
    this.draw();
  }

  draw() {
    const { run, span } = this;
    const { status } = run.latest;
    const text = (node, value) => { if (node.textContent !== value) node.textContent = value; };
    text(this.stepText, String(status.step ?? ''));
    text(this.stateText, String(status.state ?? '').replace(/_/g, ' ').toLowerCase());
    if (this.dragging == null) {
      text(this.timeText, `${clock(run.time)} / ${clock(span)}`);
      this.bar.value = String(Math.round((run.time / span) * 1000));
    }
    this.bar.style.setProperty('--at', `${Number(this.bar.value) / 10}%`);
    if (this.drawn !== `${this.steps.length}/${span}`) {
      this.drawn = `${this.steps.length}/${span}`;
      this.ticks.replaceChildren(...this.steps.slice(-120).map(({ at }) => h('i', { style: { left: `${(at / span) * 100}%` } })));
      this.drawPins();
    }
    this.placeSigns();
    if (this.found?.objects.length) {
      const { x, y } = this.room.stage.onScreen(this.boxOf(this.found.objects[0]).getCenter(new THREE.Vector3()));
      this.pin.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    } else if (this.found) this.pin.style.transform = '';
  }

  dispose() {
    this.playing = false;
    this.seeking = null;
    this.run?.root.traverse((object) => object.geometry?.dispose());
  }
}
