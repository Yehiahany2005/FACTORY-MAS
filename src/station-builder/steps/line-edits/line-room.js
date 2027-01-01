// Line Edits (docs/planning/Scene and Review Plan.md, part 5b): the finished line over the whole window,
// with the Editor Agent beside it. It is the look room (../look/look-room.js) with three sections, the
// product, each station by itself and the whole line, and other rules: the editor is always open, any
// parts together or none at all, and requests about anything.
//
//   openLineEdits(state, actions, { at })     at: 'product', 'stations', a station's folder or 'line'
//   syncLineEdits(state, actions)             on every repaint of the simulation; opens it again where it
//                                             stood when the dev server reloaded the page (new files)
//   closeLineEdits()                          the simulation was left
import { isShown } from '../../../part-editor/PartEditor.js';
import { h, icon, toast } from '../../common/dom.js';
import { LookRoom } from '../look/look-room.js';
import { goTo } from '../simulation/places.js';
import { LineChat } from './line-chat.js';
import { inStation, showsBest, turnOf } from './line-model.js';
import './line-edits.css';

const FIND_SECONDS = 1500; // of the line's own time, to wait for a part that isn't on the line yet
const LOOK_EVERY = 3; // seconds of the line's time between two looks at how much of a product is there
const STORE = 'twingen.lineEdits.open';
export const SECTIONS = [
  ['product', 'package', 'Product', 'View and edit the product'],
  ['stations', 'factory', 'Stations', 'View and edit each station individually'],
  ['line', 'route', 'Whole line', 'View and edit the line'],
];
const sectionOf = (at) => (at === 'product' || at === 'line' ? at : 'stations');

let current = null;
const kept = () => { try { return JSON.parse(sessionStorage.getItem(STORE)); } catch { return null; } };
const keep = (value) => { try { if (value) sessionStorage.setItem(STORE, JSON.stringify(value)); else sessionStorage.removeItem(STORE); } catch { /* private mode */ } };

export function openLineEdits(state, actions, { at = 'line', text = '' } = {}) {
  if (current) { current.goTo(at); return; }
  current = new LineRoom(state, actions, () => { current = null; });
  current.text = text;
  current.start(at, {});
}

export function syncLineEdits(state, actions) {
  if (current && current.buildId !== state.build.id) current.close();
  if (current) { current.sync(state, actions); return; }
  const last = kept();
  if (last && last.build === state.build.id && state.build.versions) openLineEdits(state, actions, last);
}

export function closeLineEdits() {
  current?.close();
}

class LineRoom extends LookRoom {
  // ---- The room ---------------------------------------------------------------------------------

  build() {
    super.build();
    this.showing = 'now';
    this.el.classList.add('le', 'is-editing');
    this.el.setAttribute('aria-label', 'Line Edits, with the Editor Agent');
    this.el.querySelector('.lk-back span').textContent = 'Back to the simulation';
    this.tabs.setAttribute('aria-label', 'What to view and edit');
    this.tabs.classList.add('le-sections');
    this.chips = h('nav', { class: 'le-stations', 'aria-label': 'Stations', hidden: true });
    this.el.insertBefore(this.chips, this.note);
    this.loading.lastChild.textContent = 'Opening Line Edits';
  }

  /** 'stations' is the station looked at last, else the first. */
  goTo(at) {
    if (at === 'stations') at = sectionOf(this.at ?? 'line') === 'stations' ? this.at : this.lastStation ?? this.stationParts[0]?.folder ?? 'line';
    return this.go(at);
  }

  get stationParts() {
    return this.view?.parts.filter((part) => part.key !== 'product') ?? [];
  }

  async go(at, options) {
    if (at === 'stations') at = this.stationParts[0]?.folder ?? 'line';
    if (this.at === at && this.view3d) return super.go(at, options);
    const pending = (job) => ['running', 'ready'].includes(job?.status);
    // A preview may be about parts of several places: only the whole line has them all.
    if (!this.view3d && pending(this.view.job)) at = 'line';
    if (at !== 'line' && pending(this.editor?.job)) { toast(this.editor.job.status === 'ready' ? 'Keep the change or discard it first.' : 'The Editor Agent is still at work on this. Wait for it, or stop it.', 'error'); return undefined; }
    const { showing } = this;
    this.text = this.editor?.request.value ?? this.text ?? '';
    this.showing = 'now';
    this.moving = true;
    try { await super.go(at, options); } finally { this.moving = false; }
    if (this.gone || !this.view3d || this.editor) return undefined;
    if (sectionOf(this.at) === 'stations') this.lastStation = this.at;
    this.view3d.setPlaying?.(false);
    await this.openEditor();
    if (this.gone || !this.editor) return undefined;
    if (this.text && !this.editor.closed) { this.editor.request.value = this.text; this.editor.renderActions(); }
    this.measure();
    this.frame({ fly: false });
    if (showing === 'draft') await this.show('draft');
    this.draw();
    this.chat?.draw();
    this.remember();
    return undefined;
  }

  async start(at, options) {
    await super.start(at, options);
    if (this.gone || !this.view3d) return;
    // A preview waits from before: its part is brought before the user again.
    const { editor } = this;
    const { turn } = this.state.build.lineEdits ?? {};
    const { job } = editor ?? {};
    if (job && turn?.status === 'visual' && turn.find) {
      this.followed = turn.at;
      const items = await this.locate(turn.find);
      if (this.editor === editor && items.length) { editor.setItems(items); this.ownChoice = editor.path; editor.job = job; editor.renderPanel(); editor.selectTint.clear(); }
    }
    await this.sync(this.state, this.actions);
  }

  /** All of what is shown, in the space the dock leaves. */
  frame({ fly = true } = {}) {
    const { view3d } = this;
    if (!view3d) return;
    if (view3d.scene) this.stage.fit(view3d.scene.closed, { home: true, fly });
    else this.stage.fit(view3d.box, { exact: true, home: !fly, fly });
  }

  get editable() {
    return true;
  }

  partFor(at) {
    return at === 'line' ? null : super.partFor(at);
  }

  get joined() {
    return this.view?.stations.length ?? 0;
  }

  draw() {
    const { versions } = this.state.build;
    const inUse = versions?.list.find(({ n }) => n === versions.default);
    const section = sectionOf(this.at ?? 'line');
    this.tabs.replaceChildren(h('span', { class: 'le-sections-say', 'aria-hidden': 'true' }, 'View and edit'), ...SECTIONS.map(([id, name, label, title]) => h('button', {
      type: 'button', role: 'tab', title, 'aria-label': title, 'aria-selected': String(section === id), disabled: !this.view || this.moving, onclick: () => this.goTo(id),
    }, icon(name, 16), h('span', {}, label))));
    const stations = this.stationParts;
    this.chips.hidden = section !== 'stations' || !this.view;
    this.chips.classList.toggle('is-many', stations.length > 4);
    this.chips.replaceChildren(...stations.map((part) => h('button', { type: 'button', title: part.name, 'aria-pressed': String(part.folder === this.at), disabled: this.moving, onclick: () => this.go(part.folder) }, h('b', {}, part.code), h('span', {}, part.name))));
    this.right.replaceChildren(this.showing === 'now'
      ? h('span', { class: 'le-inuse' }, icon('git-compare-arrows', 14), h('span', {}, !inUse ? '' : inUse.n === 1 ? 'The original, in use' : `${inUse.name}, in use`))
      : h('span', { class: 'le-inuse is-new' }, icon('scan-eye', 14), h('span', {}, `You see version ${versions?.draft?.n ?? ''}, not kept yet`)));
  }

  measure() {
    const dock = this.view3d?.dock;
    const wide = this.el.clientWidth > 900;
    this.stage.setInsets({ top: this.chips.hidden ? 84 : 128, bottom: (dock?.offsetHeight ?? 0) + 8, left: 0, right: wide ? 420 : 0 });
  }

  key(event) {
    if (!this.view3d || event.defaultPrevented) return;
    if (event.key === 'Escape' && !this.editor?.path && !event.target.matches?.('textarea, input')) { event.preventDefault(); this.close(); return; }
    if (!event.target.matches?.('textarea, input:not([type="range"]), button')) this.view3d.key?.(event);
  }

  remember() {
    keep(this.gone ? null : { build: this.buildId, at: this.at, text: this.editor?.request.value ?? '' });
  }

  pointAtParts() {}

  /** renewAll() does it, with the editor. */
  async renew() {}

  /** The stations of the version shown, when it isn't the line in use. */
  get otherStations() {
    return this.showing === 'draft' ? this.view.draft?.stations ?? null : null;
  }

  // ---- The Editor Agent -------------------------------------------------------------------------

  get unsaved() {
    return this.editor?.state?.edits?.length ?? 0;
  }

  editorOptions() {
    return { sort: (body) => this.sort(body), onSave: () => { this.state.cmpOther = false; this.close(); goTo('compare'); } };
  }

  /** What the editor knows here: of a version being made, also only this product or station. */
  scoped(view, state) {
    const scope = view.scope(state);
    if (this.at === 'line' || !state.draft) return scope;
    return { ...scope, draft: { ...state.draft, stations: view.scope({ stations: state.draft.stations }).stations } };
  }

  makeHud(editor) {
    this.chat = new LineChat({ host: this.el, editor, room: this, section: sectionOf(this.at) });
    return this.chat;
  }

  /** A request, before anything is made: resolves to true when it is a look of the chosen parts. */
  async sort(body) {
    await this.show('now');
    const { editor } = this;
    if (!(await this.actions.lineAsk({ ...body, request: this.about(body) })) || this.gone || !this.editor) return false;
    this.editor.request.value = '';
    const look = await this.follow();
    // It went on in another section: the editor there makes it.
    if (look && this.editor !== editor) { this.editor.sendLook(this.state.build.lineEdits.turn.request); return false; }
    return look;
  }

  /** On a station's own page words without a chosen part are about that station: it is said with them. */
  about({ request, parts }) {
    const { part } = this;
    if (!part?.folder || parts.length) return request;
    return inStation(request, part.code, this.view.stations);
  }

  /** The server's word on the request: a look goes on at once, with the parts it found. */
  async follow() {
    const { turn } = this.state.build.lineEdits ?? {};
    if (turn?.status !== 'visual' || this.followed === turn.at) return false;
    this.followed = turn.at;
    if (turn.find) {
      if (!this.holds(turn.find)) await this.go('line');
      if (this.gone || !this.editor) return false;
      const items = await this.locate(turn.find);
      if (!items.length) {
        this.editor.say(`I couldn't find ${turn.find.map(({ name }) => name).slice(0, 3).join(', ')} on the line. Click it in the 3D view, and say it again.`, 'warn');
        this.editor.request.value = turn.request;
        return false;
      }
      this.editor.setItems(items);
      this.ownChoice = this.editor.path;
    }
    this.editor.request.value = turn.request;
    // Its parts were chosen in a section that was left meanwhile.
    return Boolean(this.editor.path);
  }

  /** Whether these parts can be brought before the user in the section that is open. */
  holds(find) {
    if (this.at === 'line') return true;
    if (this.at !== 'product') return find.every(({ product, station }) => !product && station === this.at);
    const names = new Set();
    this.view3d.runtime.root.traverse((object) => names.add(object.name));
    return find.every(({ product, id }) => product && names.has(id));
  }

  /** The named parts in the line shown, brought before the user: the product where it is finished. */
  async locate(find) {
    const { editor, view3d } = this;
    if (this.at === 'product') {
      return find.flatMap(({ id }) => {
        const object = editor.runtime.root.getObjectByName(id);
        const path = object && editor.describe(object);
        const level = path ? path.levels.findIndex((one) => one.object === object) : -1;
        return level < 0 ? [] : [{ path, level, all: false }];
      });
    }
    const last = new Map(find.filter(({ product }) => product).map(({ id }) => [id, showsBest(editor.stations, id)]));
    const look = () => find.flatMap(({ station, product, id }) => {
      const folder = product ? last.get(id) : station;
      const top = editor.stations.find((item) => item.folder === folder)?.root;
      let found = null;
      let meshes = 0;
      top?.traverse((object) => {
        if (object.name !== id || !isShown(object)) return;
        let own = 0;
        object.traverseVisible((node) => { if (node.isMesh) own += 1; });
        if (own > meshes) { meshes = own; found = object; }
      });
      const path = found && editor.describe(found);
      const level = path ? path.levels.findIndex(({ object }) => object === found) : -1;
      return level < 0 ? [] : [{ path, level, all: false, meshes }];
    });
    const count = () => look().reduce((sum, item) => sum + item.meshes, 0);
    view3d.setPlaying(false);
    if (last.size) {
      // On until it leaves that station, then back to when all of it was last there.
      const saying = 'Running to where you see it best';
      let best = { time: view3d.run.time, meshes: 0 };
      let next = 0;
      await view3d.seek(view3d.run.time + FIND_SECONDS, { saying, until: () => {
        if (view3d.run.time < next) return false;
        next = view3d.run.time + LOOK_EVERY;
        const meshes = count();
        if (meshes && meshes >= best.meshes) best = { time: view3d.run.time, meshes };
        return meshes < best.meshes / 2;
      } });
      if (best.meshes && count() < best.meshes) await view3d.seek(best.time, { saying });
    } else if (!look().length) await view3d.seek(view3d.run.time + FIND_SECONDS, { until: () => look().length > 0 });
    const items = look();
    if (items.length) view3d.lookAt(items.map(({ path, level }) => path.levels[level].object));
    return items;
  }

  /** One of the answers to "which one do you mean?". */
  async pick(turn, option) {
    if (await this.actions.lineAsk(option.find ? { request: turn.request, find: option.find } : { request: option.request }) && await this.follow()) await this.editor.sendLook(turn.request);
  }

  /** Parts the agent found itself are let go once its look is kept or not: the next request is a new one. */
  letGo() {
    const { editor } = this;
    if (!this.ownChoice || !editor.active) return;
    if (editor.job) { this.answered = true; return; }
    if (!this.answered || editor.working) return;
    this.ownChoice = null;
    this.answered = false;
    editor.select(null);
  }

  /** The Editor Agent found that a look isn't enough: the same request, now for a plan. */
  bigger() {
    const { editor } = this;
    const { job } = editor;
    if (job?.status !== 'refused' || !job.bigger || this.passedOn === job.startedAt) return;
    this.passedOn = job.startedAt;
    const parts = editor.items.map((item) => editor.describeChoice(item));
    editor.job = null;
    editor.renderPanel();
    this.actions.lineAsk({ request: job.request, parts, bigger: true });
  }

  // ---- The version being made -------------------------------------------------------------------

  /** 'now': the line in use; 'draft': the version waiting to be kept. */
  async show(which) {
    const folder = which === 'draft' ? this.view?.draft?.folder : this.editor?.shownFolder;
    if (this.showing === which || !this.editor?.active || (which === 'draft' && !folder)) return;
    // The new version may do without this station.
    if (which === 'draft' && this.part?.folder && !this.view.draft.stations.some((station) => station.folder === this.at)) await this.go('line');
    if (!this.editor?.active) return;
    this.showing = which;
    this.editor.select(null);
    this.draw();
    try {
      await this.editor.showVersion(folder ?? null);
    } catch {
      // Its files didn't load: the line you have is what you still see.
      this.showing = 'now';
      this.draw();
      toast('The new version could not be opened in 3D. Refresh the page to see it.', 'error');
    }
    this.frame();
    this.view3d?.drawSigns?.();
    this.chat?.draw();
  }

  /** A version is tested again in the folder it has: the browser must not show the one it knows. */
  stampOf(address) {
    const { draft } = this.view ?? {};
    return draft && address.endsWith(`/${draft.folder}`) ? `?at=${Date.parse(draft.at)}` : '';
  }

  /** A version is saved on Compare only, beside the line you have. */
  compare() {
    this.state.cmpOther = false;
    this.close();
    goTo('compare');
  }

  async discard() {
    await this.show('now');
    await this.actions.lineDiscard();
  }

  // ---- With the page ----------------------------------------------------------------------------

  async sync(state, actions) {
    Object.assign(this, { state, actions });
    if (!this.view || !this.editor || this.asking) { this.chat?.draw(); return; }
    this.draw();
    this.chat.draw();
    const { versions } = state.build;
    const { draft } = turnOf(state.build);
    const key = JSON.stringify([versions?.default, versions?.line, versions?.list.length, draft?.test?.status, draft?.test?.at]);
    if (key === this.known) return;
    const first = this.known === undefined;
    this.known = key;
    if (first && !draft) return;
    this.asking = true;
    try {
      const view = await this.api.state();
      if (this.gone) return;
      const other = view.line !== this.view.line;
      this.view = view;
      if (other) await this.renewAll();
      else {
        Object.assign(this.editor.state, { draft: view.draft });
        // It is made: seen at once.
        if (draft?.test?.status === 'passed') await this.show('draft');
        else if (!draft) await this.show('now');
        this.chat?.draw();
      }
    } catch { /* the page behind says what is wrong */ } finally {
      this.asking = false;
    }
  }

  /** Another version is in use: the line in 3D and the editor start on it. */
  async renewAll() {
    if (this.renewing) return;
    this.renewing = true;
    try {
      this.showing = 'now';
      this.closeEditor();
      this.view = await this.api.state();
      if (this.gone) return;
      // The station looked at isn't in it any more.
      if (this.at !== 'line' && !this.part?.ready) { await this.go('line'); return; }
      await this.view3d.open(this.addressOf(this.view.folder));
      await this.openEditor();
      this.draw();
      this.chat?.draw();
    } finally {
      this.renewing = false;
    }
  }

  closeEditor() {
    this.chat = null;
    super.closeEditor();
    this.el.classList.add('is-editing');
  }

  close() {
    if (this.gone) return;
    keep(null);
    super.close({ forget: false });
  }
}
