// The look room (docs/planning/Scene and Review Plan.md, parts 2 and 3): the product and every
// finished station of a line, large and live, over the whole window. The product can be changed here,
// with the Editor Agent beside it; the stations and the line are to look at (Line Edits, in the
// simulation, changes them: ../line-edits/line-room.js). It opens from the Build step, also while the next station is being built, and stays open
// while the page behind it is drawn again.
//
//   openLook(state, actions, { at })    at: 'product', a station's folder ('st2') or 'line'
//                                       version: one of the finished line's, to look at only when
//                                       it isn't the one in use
//   syncLook(state, actions)            on every change of the build (line-build-view.js)
import { PartEditor } from '../../../part-editor/PartEditor.js';
import { LinePreview } from '../../../part-editor/LinePreview.js';
import { buildApi } from '../../../part-editor/editorApi.js';
import { h, icon, toast } from '../../common/dom.js';
import { lineRetryQuestion } from '../../common/model.js';
import { noteLooks, openCompare } from '../../common/waiting-looks.js';
import { EditorHud, botMark } from '../simulation/editor-hud.js';
import { LookStage } from './look-stage.js';
import { Portraits } from './portraits.js';
import { isLeft } from './run-model.js';
import { ProductView } from './product-view.js';
import { RunView } from './run-view.js';
import './look.css';

/** What the Editor Agent is here: the look of the product. The stations and the line have Line Edits. */
const VISUAL = {
  id: 'visual',
  title: 'Product look',
  line: 'Colours, shapes and finishes of the product. The stations and the line are changed in Line Edits, after the build.',
  hello: 'What should look different?',
  greeting: 'Click a part in the 3D view, then say it in your words: "make it matt black", "round the corners", "twice as tall". I show you a preview before anything is kept.',
  placeholder: 'How should it look? "Make it red"',
  wait: 'Click a part in the 3D view to start',
};
const STORE = 'twingen.look';
const HUD_WIDTH = 408;

let room = null;
/** The dev server reloads the page when a build writes a file: the room opens again where it was. */
const kept = () => { try { return JSON.parse(sessionStorage.getItem(STORE)); } catch { return null; } };
const keep = (value) => { try { if (value) sessionStorage.setItem(STORE, JSON.stringify(value)); else sessionStorage.removeItem(STORE); } catch { /* private mode */ } };

export function openLook(state, actions, { at = 'product', editing = false, text = '', problem = null, version = null } = {}) {
  if (room) { room.go(at, { problem }); return; }
  room = new LookRoom(state, actions, () => { room = null; }, version);
  room.start(at, { editing, text, problem });
}

/** The page was left. */
export function closeLook() {
  room?.close({ forget: false });
}

export function syncLook(state, actions) {
  if (room) { room.sync(state, actions); return; }
  const last = kept();
  if (last?.build && last.build === state.build?.id) openLook(state, actions, last);
}

/** The versions of an edit in the room: before and after, and what was kept last. */
class RoomPreview extends LinePreview {
  constructor(host) {
    super({ builtIn: host });
    this.host = host;
    this.folder = host.folder;
    this.loaded = new Map([[host.folder, this.original]]);
  }

  async load(folder) {
    if (!this.loaded.has(folder)) this.loaded.set(folder, await this.host.load(folder));
    return this.loaded.get(folder);
  }

  /** The room itself goes back to what is kept: that may be a newer one than it opened with. */
  close() {
    this.closed = true;
    [...this.loaded.keys()].forEach((folder) => { if (folder !== this.folder) this.loaded.delete(folder); });
    this.host.closed(this.folder);
  }

  forget(folder) {
    if (folder !== this.folder) this.loaded.delete(folder);
  }
}

export class LookRoom {
  constructor(state, actions, onClosed, version = null) {
    Object.assign(this, { state, actions, onClosed, version, buildId: state.build.id, views: new Map() });
    this.api = buildApi(this.buildId, () => this.version);
    this.build();
    this.stage = new LookStage(this.host);
    this.portraits = new Portraits();
    this.onKey = (event) => this.key(event);
    document.addEventListener('keydown', this.onKey);
    let last = performance.now();
    const frame = (now) => {
      if (this.gone) return;
      this.raf = requestAnimationFrame(frame);
      const seconds = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (document.hidden || this.asleep) return;
      this.view3d?.update(seconds);
      this.editor?.update();
      this.hud?.sync();
      this.stage.render(seconds);
    };
    this.raf = requestAnimationFrame(frame);
  }

  /** Not to be seen now: nothing is drawn. */
  get asleep() {
    return false;
  }

  build() {
    this.host = h('div', { class: 'lk-stage' });
    this.tabs = h('div', { class: 'lk-tabs', role: 'tablist', 'aria-label': 'What to look at' });
    this.right = h('div', { class: 'lk-actions' });
    this.note = h('div', { class: 'lk-note', role: 'status', hidden: true });
    this.loading = h('div', { class: 'lk-loading' }, h('span', {}), h('p', {}, 'Opening it in 3D'));
    this.el = h('section', { class: 'lk', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Look at the line' },
      this.host,
      h('header', { class: 'lk-top' },
        h('button', { type: 'button', class: 'lk-back', onclick: () => this.close() }, icon('arrow-left', 16), h('span', {}, 'Back to the build')),
        this.tabs, this.right),
      this.note, this.loading);
    document.body.append(this.el);
    document.body.classList.add('lk-open');
    this.behind = [...document.body.children].filter((node) => node !== this.el && !node.inert && !node.matches('script, [data-toast]'));
    this.behind.forEach((node) => { node.inert = true; });
  }

  // ---- What there is to look at -----------------------------------------------------------------

  async start(at, { editing, text, problem }) {
    try {
      this.view = await this.api.open();
    } catch (error) {
      toast(error.status === 404 ? 'The agent server is an older one. Stop it and start npm run agent again.' : error.message, 'error');
      this.close();
      return;
    }
    if (this.gone) return;
    await this.go(at, { problem });
    if (editing && !this.gone) {
      await this.edit();
      if (this.editor && text) { this.editor.request.value = text; this.editor.renderActions(); }
    }
  }

  /** Where the version shown is served from. */
  addressOf(folder) {
    return folder ? `/src/station/drafts/${folder}` : `/src/station/generated/${this.view.line}`;
  }

  partFor(at) {
    return this.view?.parts.find((part) => (at === 'product' ? part.key === 'product' : part.folder === at)) ?? null;
  }

  makeView(at) {
    return at === 'product' ? new ProductView(this) : new RunView(this, at);
  }

  /** Changes when what this view shows changes; another finished station doesn't restart it. */
  keyOf(at) {
    const { view } = this;
    const joined = at === 'line' ? view.parts.filter((part) => part.joined).map((part) => `${part.folder}@${part.at}`).join() : this.partFor(at)?.at;
    return `${view.building}/${view.line}/${view.current}/${view.edits.length}/${joined}`;
  }

  async go(at, { problem = null } = {}) {
    if (this.at === at && this.view3d) {
      if (problem) await this.view3d.showProblem?.(problem);
      return;
    }
    if (at !== 'product' && at !== 'line' && !this.partFor(at)?.ready) at = 'product';
    if (at === 'line' && !this.joined) at = 'product';
    this.closeEditor();
    const last = this.view3d?.runtime ? this.at : null;
    this.view3d?.leave();
    this.at = at;
    this.loading.hidden = false;
    if (!this.views.has(at)) {
      const view = this.makeView(at);
      this.views.set(at, view);
      this.el.insertBefore(view.el, this.note);
    }
    const view = this.views.get(at);
    this.view3d = view;
    this.el.classList.toggle('is-product', at === 'product');
    this.draw();
    try {
      view.key3d = this.keyOf(at);
      await view.open(this.addressOf(this.view.folder));
      if (this.view3d !== view || this.gone) return;
      view.enter({ play: !problem });
      this.pointAtParts();
      this.measure();
    } catch (error) {
      toast(`It can't be shown: ${error.message}`, 'error');
      this.views.delete(at);
      view.el.remove();
      if (this.view3d === view && !this.gone) { this.view3d = null; if (last) await this.go(last); else this.close(); }
      return;
    } finally {
      if (this.view3d === view) this.loading.hidden = true;
    }
    this.remember();
    if (problem && this.view3d === view) await view.showProblem?.(problem);
  }

  /** Something changed on the server: another step finished, or an edit was kept. */
  async sync(state, actions) {
    Object.assign(this, { state, actions });
    if (state.build?.id !== this.buildId || !state.build?.build) { this.close(); return; }
    this.draw();
    if (this.asking || !this.view) return;
    this.asking = true;
    try {
      const view = await this.api.state();
      if (this.gone) return;
      this.view = view;
      this.draw();
      if (!this.editor) await this.renew();
    } catch { /* the page behind says what is wrong */ } finally {
      this.asking = false;
    }
  }

  /** The version shown is an older one: the newer in its place, at the same moment. */
  async renew() {
    const { view3d: view, at } = this;
    if (!view || !this.loading.hidden) return;
    if (at === 'line' ? !this.joined : at !== 'product' && !this.part?.ready) { await this.go('product'); return; }
    const key = this.keyOf(at);
    if (view.key3d === key) { view.refresh?.(); return; }
    view.key3d = key;
    await view.open(this.addressOf(this.view.folder));
  }

  /** How many stations stand joined: a line is two or more. */
  get joined() {
    const count = this.view?.parts.filter((part) => part.joined).length ?? 0;
    return count > 1 ? count : 0;
  }

  // ---- The bar at the top -----------------------------------------------------------------------

  get part() {
    return this.partFor(this.at);
  }

  /** The version looked at, when it isn't the one in use: { n, name }, else null. */
  get older() {
    const versions = this.state.build.versions;
    if (!this.version || !versions || this.version === versions.default) return null;
    return versions.list.find(({ n }) => n === this.version) ?? null;
  }

  async useOlder() {
    const { older } = this;
    if (await this.actions.useVersion(older.n) && !this.gone) toast(`${older.n === 1 ? 'The original' : older.name} is in use now.`);
  }

  /** Whether the Editor Agent works on what is shown. */
  get editable() {
    return this.at === 'product';
  }

  draw() {
    const record = this.state.build.build;
    const { older } = this;
    const waits = record.status === 'waiting' ? record.waits : null;
    this.tabs.replaceChildren(...this.tabList());
    const why = older ? `${older.n === 1 ? 'The original' : older.name}, not in use now: to look at, not to change.` : this.editable ? this.part?.why ?? null : 'To look at. The product is changed here; stations and the line in Line Edits, after the build.';
    this.right.replaceChildren(...[
      older ? h('button', { type: 'button', class: 'ag-btn is-primary lk-goon', disabled: this.state.busy || this.state.sending, onclick: () => this.useOlder() }, icon('check', 16), older.n === 1 ? 'Go back to it' : 'Use this one')
        : this.editable && h('button', { type: 'button', class: `lk-edit${this.editor ? ' is-on' : ''}`, disabled: Boolean(why) && !this.editor, title: why ?? '', 'aria-pressed': String(Boolean(this.editor)), onclick: () => (this.editor ? this.closeEditor() : this.edit()) }, botMark(18), this.editor ? 'Close the editor' : 'Change its look'),
      waits && this.state.build.build.runsOn !== 'mock' && this.part?.ready && h('button', { type: 'button', class: 'lk-edit', disabled: this.state.busy, title: 'The Builder makes it again from the start, paid', onclick: () => this.rebuild() }, icon('refresh-ccw', 15), 'Rebuild'),
      waits && h('button', { type: 'button', class: 'ag-btn is-primary lk-goon', disabled: this.state.busy || record.steps[0].status !== 'passed', onclick: () => this.goOn() }, icon('arrow-right', 16), 'Looks good, go on'),
    ].filter(Boolean));
    this.note.hidden = !why;
    this.note.classList.toggle('is-calm', !older && !this.editable);
    if (why) this.note.replaceChildren(icon(older || this.editable ? 'lock' : 'scan-eye', 13), why);
  }

  tabList() {
    if (!this.view) return [];
    const { steps } = this.state.build.build;
    const tab = (at, label, { title, ready = true, works = false, left = 0 }) => h('button', {
      type: 'button', role: 'tab', class: works ? 'is-working' : '', 'aria-selected': String(this.at === at), disabled: !ready, title, onclick: () => this.go(at),
    }, works && h('i', { class: 'ag-wspin' }), label, left > 0 && h('em', { 'aria-label': `${left} problems left` }, String(left)));
    return [
      ...this.view.parts.map((part) => {
        const step = steps.find((one) => one.key === part.key);
        const works = step?.status === 'running' || step?.review?.status === 'running';
        const left = (step?.review?.problems ?? []).filter(isLeft).length;
        return tab(part.key === 'product' ? 'product' : part.folder, part.key === 'product' ? 'Product' : part.code, { ready: part.ready, works, left, title: part.ready ? part.name : works ? `${part.name}: being built` : `${part.name}: not built yet` });
      }),
      tab('line', this.view.building ? 'Line so far' : 'Line', { ready: this.joined > 0, title: this.joined ? `The first ${this.joined} stations, joined` : 'Once two stations are finished' }),
    ];
  }

  /** "Rebuild" while the build waits: what is looked at, once more, after the question it always asks. */
  rebuild() {
    const { state, actions, part } = this;
    const question = lineRetryQuestion(state.build.build, part.key);
    if (question && !window.confirm(question)) return;
    actions.stepRetry(part.key);
    this.close();
  }

  goOn() {
    const { actions } = this;
    if (this.editor?.job?.status === 'ready') { toast('Keep the change or discard it first.', 'error'); return; }
    this.close();
    actions.buildGoOn();
  }

  // ---- The Editor Agent -------------------------------------------------------------------------

  /** The parts light up and have their name under the pointer; a click opens the editor on one. */
  pointAtParts() {
    this.stage.picker.setHandler((hit) => { if (hit) this.view3d.choose([this.view3d.partOf(hit.object)]); }, () => this.view3d.runtime?.root, {
      owner: 'look', cursor: '', filter: (hit) => !hit.object.userData.helper && hit.object.visible, hover: (hit, event) => this.view3d.hover(hit?.object ?? null, event),
    });
  }

  /** Opens the Editor Agent, with these objects chosen. */
  async edit(objects = []) {
    if (!this.editable) return;
    if (this.older) { toast('Use this version first, then change it.', 'error'); return; }
    if (this.part?.why && !this.editor) { toast(this.part.why, 'error'); return; }
    this.view3d.hover(null);
    if (!this.editor) await this.openEditor();
    const { editor } = this;
    if (!editor?.active || editor.locked || !objects.length) return;
    const items = objects.map((object) => editor.describe(object)).filter(Boolean).map((path) => ({ path, level: path.levels.length - 1, all: false }));
    if (items.length) editor.setItems(items);
  }

  /** What the editor knows of the line, in the view that is open. */
  scoped(view, state) {
    return view.scope(state);
  }

  /** What Line Edits has otherwise (../line-edits/line-room.js). */
  editorOptions() {
    return {};
  }

  makeHud(editor) {
    return new EditorHud({ host: this.el, editor, place: VISUAL, onClose: () => this.closeEditor() });
  }

  async openEditor() {
    const view = this.view3d;
    const host = {
      active: { entry: { id: this.at, name: this.part?.name ?? this.view.line }, runtime: view.runtime },
      context: {},
      get held() { return !view.playing; },
      set held(held) { view.setPlaying?.(!held, { fromEditor: true }); },
      folder: this.view.folder,
      follow() {},
      load: (folder) => view.load(this.addressOf(folder)),
      swap: async (runtime) => { host.active.runtime = runtime; await view.show(runtime); },
      closed: (folder) => { view.address = this.addressOf(folder); },
    };
    const picker = Object.create(this.stage.picker, {
      // On the product a click means the whole part.
      setHandler: { value: (handler, target, options) => this.stage.picker.setHandler(handler && ((hit, event) => handler(hit && { ...hit, object: view.partOf(hit.object) }, event)), target, options && { ...options, hover: (hit, event) => options.hover(hit && { ...hit, object: view.partOf(hit.object) }, event) }) },
      owner: { get: () => this.stage.picker.owner },
    });
    const forView = (state) => ({ ...state, ...this.scoped(view, state) });
    const editor = new PartEditor({
      view: { container: this.el, cameraManager: { camera: this.stage.camera }, picker, status: { error: (message) => toast(message, 'error') } },
      builtIn: host,
      api: {
        open: async (id) => forView(await this.api.open(id)),
        state: async (id) => forView(await this.api.state(id)),
        act: async (id, action, body) => {
          const state = await this.api.act(id, action, body);
          if (state.saved) return state;
          this.view = state;
          this.draw();
          return forView(state);
        },
      },
      preview: () => new RoomPreview(host),
      onSave: () => this.toCompare(),
      ...this.editorOptions(),
    });
    this.editor = editor;
    this.host3d = host;
    this.hud = this.makeHud(editor);
    this.hud.open();
    editor.request.addEventListener('input', () => this.remember());
    this.el.classList.add('is-editing');
    this.draw();
    this.measure();
    await editor.enter();
    if (!editor.active) { this.closeEditor(); return; }
    editor.exit = ((leave) => () => { leave.call(editor); this.closeEditor(); })(editor.exit);
    this.remember();
  }

  closeEditor() {
    const { editor, hud } = this;
    if (!editor) return;
    this.editor = null;
    this.hud = null;
    PartEditor.prototype.exit.call(editor);
    hud.dispose();
    [editor.bar, editor.panel, editor.label, editor.stage].forEach((node) => node.remove());
    this.el.classList.remove('is-editing');
    if (this.gone) return;
    this.pointAtParts();
    this.draw();
    this.measure();
    this.remember();
    // What was tried and not kept is gone; what was kept shows.
    this.api.state().then((view) => { this.view = view; if (!this.editor && !this.gone) { this.draw(); this.renew(); } }).catch(() => {});
  }

  // ---- The room ---------------------------------------------------------------------------------

  /** What the cards cover, so that the thing stands in the middle of what is free. */
  measure() {
    const dock = this.view3d?.dock;
    const wide = this.el.clientWidth > 900;
    const side = this.view3d?.side;
    this.stage.setInsets({ top: 84, bottom: (dock?.offsetHeight ?? 0) + 8, left: 0, right: wide && (this.editor || (side && !side.hidden)) ? HUD_WIDTH : 0 });
  }

  remember() {
    keep(this.gone ? null : { build: this.buildId, at: this.at, editing: Boolean(this.editor), text: this.editor?.request.value ?? '' });
  }

  key(event) {
    if (event.target.matches?.('textarea, input:not([type="range"])')) return;
    if (event.key === 'Escape' && !this.editor && !event.defaultPrevented) { event.preventDefault(); this.close(); }
    if (!this.editor) this.view3d?.key?.(event);
  }

  /** Looks that were kept become a version on Compare only, beside the line you have. */
  toCompare() {
    if (!this.state.build.simulation?.ready) { toast('The line needs its simulation first: a version is saved on Compare.', 'error'); return; }
    this.close();
    openCompare();
  }

  /** What was kept here and not saved, for Compare. While the line is built its edits go into it, and wait for nothing. */
  noteLooks() {
    const { edits } = this.editor?.state ?? {};
    if (!edits || this.view.building || this.version) return;
    noteLooks(this.buildId, { edits: edits.map(({ request }) => request), before: this.addressOf(null), after: this.addressOf(this.view.folder), scene: /^st\d+$/.test(this.at) ? this.at : 'line' });
  }

  close({ forget = true } = {}) {
    if (this.gone) return;
    this.noteLooks();
    this.gone = true;
    // What was changed while the line is built shows on the page behind too (line-build-view.js).
    if (this.view?.building && this.view.folder) this.state.lookFolder = { folder: this.view.folder, startedAt: this.state.build.build?.startedAt };
    if (forget) keep(null);
    this.closeEditor();
    cancelAnimationFrame(this.raf);
    document.removeEventListener('keydown', this.onKey);
    this.behind.forEach((node) => { node.inert = false; });
    document.body.classList.remove('lk-open');
    this.el.classList.add('is-leaving');
    setTimeout(() => {
      this.views.forEach((view) => view.dispose());
      this.portraits.dispose();
      this.stage.dispose();
      this.el.remove();
    }, 260);
    this.onClosed();
    if (forget) this.state.live?.();
  }
}
