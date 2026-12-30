// The product page of the look room (docs/planning/Scene and Review Plan.md, part 3): the product on
// its turntable with its sizes, "Spread the parts" with a slider, its stages from raw to finished as a
// strip of pictures you can play, and a card for each part: its picture, how many, its size, its
// colours and the station it comes from. Pointing at a card lights the part up, and the other way
// round; choosing one opens the Editor Agent on it.
//
//   const view = new ProductView(room)
//   await view.open(address) · view.enter() / view.leave() · view.update(seconds)
import * as THREE from 'three';
import { h, icon } from '../../common/dom.js';
import { cardsOf, lengthText, madeIn, sizeText, spoken } from './product-parts.js';
import { ProductScene } from './product-scene.js';

const HOLD_MS = 1100; // each stage, when they are played
const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

export class ProductView {
  constructor(room) {
    this.room = room;
    this.line = room.state.build.spec.current;
    this.product = this.line.product;
    this.scene = new ProductScene(room.stage, this.product);
    this.scene.onStage = () => this.drawStage();
    this.pictures = new Map(); // `${address}/${stage}` or a part's key → its picture
    this.cards = [];
    this.build();
  }

  // ---- The page ---------------------------------------------------------------------------------

  build() {
    this.name = h('h1', {}, this.product.name);
    this.facts = h('p', { class: 'lk-facts' });
    this.caption = h('p', { class: 'lk-caption', 'aria-live': 'polite' });
    this.head = h('div', { class: 'lk-title' }, h('span', { class: 'lk-eyebrow' }, 'The product'), this.name, this.facts, this.caption);

    this.slider = h('input', { type: 'range', min: '0', max: '100', value: '0', 'aria-label': 'How far the parts are spread', oninput: () => this.scene.spreadTo(this.slider.value / 100, { now: true }) });
    this.spreadBtn = h('button', { type: 'button', class: 'lk-spread-btn', 'aria-pressed': 'false', onclick: () => this.toggleSpread() }, icon('unfold-horizontal', 17), h('span', {}, 'Spread the parts'));
    this.spreadBox = h('div', { class: 'lk-spread' }, this.spreadBtn, h('div', { class: 'lk-spread-range' }, this.slider));

    this.playBtn = h('button', { type: 'button', class: 'lk-play', onclick: () => this.play() });
    this.strip = h('ol', { class: 'lk-stages', 'aria-label': 'Stages, from raw to finished' });
    this.partRow = h('ul', { class: 'lk-parts', 'aria-label': 'Parts' });
    this.partsHead = h('p', { class: 'lk-parts-head' });
    this.dock = h('div', { class: 'lk-dock' },
      this.spreadBox,
      h('div', { class: 'lk-dock-in' },
        h('div', { class: 'lk-stagebar' }, this.playBtn, this.strip),
        h('div', { class: 'lk-partbar' }, this.partsHead, this.partRow)));
    this.sizeTags = Object.fromEntries(['x', 'y', 'z'].map((axis) => [axis, h('span', { class: 'lk-size', 'aria-hidden': 'true' })]));
    this.tag = h('div', { class: 'lk-tag', hidden: true, 'aria-hidden': 'true' });
    this.el = h('div', { class: 'lk-view lk-product' }, this.head, ...Object.values(this.sizeTags), this.tag, this.dock);
    this.drawPlay();
  }

  drawPlay() {
    this.playBtn.replaceChildren(icon(this.playing ? 'pause' : 'play', 16));
    this.playBtn.setAttribute('aria-label', this.playing ? 'Stop here' : 'Play the stages from raw to finished');
    this.playBtn.title = this.playing ? 'Stop here' : 'From raw to finished';
    this.el?.classList.toggle('is-playing', Boolean(this.playing));
  }

  /** The station that hands on a stage, or null. */
  givenBy(stage) {
    return this.line.stations.find((station) => station.gives === stage) ?? null;
  }

  /** The station a stage is made in, also one on the way inside it; null for what comes in raw. */
  madeBy(stage) {
    const { stages } = this.product;
    const at = stages.findIndex((one) => one.stage === stage);
    return at <= 0 ? null : stages.slice(at).map((one) => this.givenBy(one.stage)).find(Boolean) ?? null;
  }

  nameOf(id) {
    for (const station of this.room.view?.stations ?? []) {
      const part = station.spec.products.flatMap((product) => product.parts ?? []).find((one) => one.id === id);
      if (part) return part.name;
    }
    return null;
  }

  // ---- What is shown ----------------------------------------------------------------------------

  async open(address) {
    const first = !this.scene.runtime;
    if (this.address === address) return;
    const runtime = await this.scene.open(address, this.room.stampOf?.(address));
    this.address = address;
    await this.show(runtime);
    if (first) {
      this.room.stage.camera.position.copy(this.scene.whole.getCenter(new THREE.Vector3())).add(new THREE.Vector3(-1.4, 0.9, 1.2).multiplyScalar(this.scene.whole.getSize(new THREE.Vector3()).length() * 2.2));
      this.room.stage.fit(this.scene.whole, { home: true, seconds: calm() ? 0.01 : 2 });
    }
  }

  /** One version of the product in place of another, at the same stage (the Editor Agent's before and after). */
  async show(runtime) {
    await this.scene.use(runtime);
    this.drawStrip();
  }

  /** A version for the Editor Agent's before and after. */
  load(address) {
    return this.scene.open(address, this.room.stampOf?.(address));
  }

  /** What the editor works on here: the product, named as the line's document names it. */
  scope(state) {
    const own = { code: '', name: this.product.name, folder: null, spec: { equipment: [], products: [{ id: this.product.id, name: this.product.name, parts: state.stations?.flatMap((station) => station.spec.products.flatMap((product) => product.parts ?? [])) ?? [] }] } };
    return { stations: [own], job: state.job && { ...state.job, stations: state.job.stations ? [own] : null } };
  }

  key(event) {
    const { stages, stageName } = this.scene;
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (step && !event.target.matches?.('input') && !this.scene.busy) {
      const next = stages[stages.indexOf(stageName) + step];
      if (next) { this.stop(); this.scene.setStage(next, { sweep: !calm() }); }
    }
  }

  get runtime() {
    return this.scene.runtime;
  }

  drawStrip() {
    const { scene } = this;
    this.strip.replaceChildren(...this.product.stages.map((entry, i) => {
      const from = this.givenBy(entry.stage);
      const picture = h('span', { class: 'lk-stage-pic' });
      this.draw(picture, `${entry.stage}`, () => [scene.make(scene.runtime, entry.stage).root]);
      return h('li', { 'data-stage': entry.stage, style: { '--i': i } },
        i > 0 && h('span', { class: 'lk-stage-by', title: from ? `${from.code} ${from.name}` : '' }, from?.code ?? ''),
        h('button', { type: 'button', onclick: () => { this.stop(); this.scene.setStage(entry.stage, { sweep: !calm() }); }, title: entry.description ?? '' },
          picture, h('span', { class: 'lk-stage-name' }, spoken(entry.stage.replace(/-/g, ' ')))));
    }));
    this.markStage();
  }

  /** A small picture, drawn once for each version of the product. */
  draw(slot, key, make) {
    const runtime = this.scene.runtime;
    const store = (runtime.pictures ??= new Map());
    if (!store.has(key)) store.set(key, this.room.portraits.of(make));
    store.get(key).then((url) => { if (url) slot.append(h('img', { src: url, alt: '' })); });
  }

  markStage() {
    const at = this.scene.stages.indexOf(this.scene.stageName);
    [...this.strip.children].forEach((item, i) => {
      item.classList.toggle('is-done', i < at);
      item.classList.toggle('is-now', i === at);
      item.querySelector('button').setAttribute('aria-current', i === at ? 'step' : 'false');
      if (i === at) this.strip.scrollTo({ left: item.offsetLeft - this.strip.clientWidth / 2 + item.offsetWidth / 2, behavior: 'smooth' });
    });
  }

  drawStage() {
    const { scene } = this;
    const stage = this.product.stages[scene.stages.indexOf(scene.stageName)];
    this.markStage();
    this.facts.textContent = sizeText(scene.whole.getSize(new THREE.Vector3()).toArray());
    this.caption.textContent = stage.description ?? '';
    this.spreadBtn.disabled = !scene.canSpread;
    this.spreadBtn.title = scene.canSpread ? '' : 'One piece at this stage: there is nothing to spread';
    this.slider.disabled = !scene.canSpread;
    this.syncSpread();

    const history = scene.history();
    this.cards = cardsOf(scene.parts, (id) => this.nameOf(id));
    const count = scene.parts.length;
    this.partsHead.replaceChildren(h('strong', {}, String(count)), count === 1 ? ' part' : ' parts');
    this.partRow.replaceChildren(...this.cards.map((card, i) => {
      const indices = card.parts.map((part) => scene.parts.indexOf(part));
      const made = madeIn(card.parts[0].name, history, (name) => this.madeBy(name));
      const picture = h('span', { class: 'lk-part-pic' });
      const objects = card.parts[0].objects;
      this.draw(picture, `${scene.stageName}/${card.parts[0].name}`, () => objects);
      const point = (on) => { this.point(on ? indices : []); };
      return h('li', { style: { '--i': i } }, h('button', {
        type: 'button', class: 'lk-part', 'data-parts': indices.join(), onpointerenter: () => point(true), onpointerleave: () => point(false), onfocus: () => point(true), onblur: () => point(false),
        onclick: () => this.choose(card.parts.map((part) => part.objects[0])),
        title: made?.station ? `${made.station.code} ${made.station.name}` : 'Comes in raw',
      },
      picture,
      card.count > 1 && h('span', { class: 'lk-part-count' }, `×${card.count}`),
      h('span', { class: 'lk-part-name' }, card.name),
      h('span', { class: 'lk-part-size' }, sizeText(card.size).replace(/ × /g, '×')),
      h('span', { class: 'lk-part-foot' },
        h('span', { class: 'lk-part-colours' }, card.colours.map((colour) => h('i', { style: { '--c': colour }, title: colour }))),
        h('span', { class: 'lk-part-by' }, made?.station ? made.station.code : 'raw'))));
    }));
    this.room.measure();
  }

  // ---- Spreading and playing --------------------------------------------------------------------

  toggleSpread() {
    this.stop();
    this.scene.spreadTo(this.scene.spread.to > 0.5 ? 0 : 1, { now: calm() });
    this.room.stage.touchedAt = performance.now() - 3000;
    this.syncSpread();
  }

  syncSpread() {
    const { now, to } = this.scene.spread;
    const open = to > 0.5;
    this.spreadBox.classList.toggle('is-open', to > 0.01 || now > 0.01);
    this.spreadBtn.setAttribute('aria-pressed', String(open));
    this.spreadBtn.lastChild.textContent = open ? 'Put it together' : 'Spread the parts';
    if (document.activeElement !== this.slider || now !== to) this.slider.value = String(Math.round(now * 100));
    this.slider.style.setProperty('--at', `${now * 100}%`);
  }

  stop() {
    this.playing = null;
    this.drawPlay();
  }

  /** From raw to finished, each stage growing through the one before. */
  async play() {
    if (this.playing) { this.stop(); return; }
    const run = {};
    this.playing = run;
    this.drawPlay();
    const { scene } = this;
    if (scene.spread.to) { scene.spreadTo(0); await pause(700); }
    const at = scene.stages.indexOf(scene.stageName);
    const from = at === scene.stages.length - 1 ? 0 : at + 1;
    for (const stage of scene.stages.slice(from === 1 && at === 0 ? 1 : from)) {
      if (this.playing !== run) return;
      await scene.setStage(stage, { sweep: !calm() });
      await pause(HOLD_MS);
    }
    if (this.playing === run) this.stop();
  }

  // ---- Pointing and choosing --------------------------------------------------------------------

  point(indices) {
    // A preview is about the very colours the light would cover.
    this.scene.highlight(this.room.editor?.job?.status === 'ready' ? [] : indices);
    this.partRow.querySelectorAll('.lk-part').forEach((card) => card.classList.toggle('is-lit', indices.length > 0 && card.dataset.parts.split(',').some((i) => indices.includes(Number(i)))));
  }

  hover(object, event) {
    const at = object ? this.scene.partAt(object) : -1;
    this.point(at < 0 ? [] : [at]);
    this.tag.hidden = at < 0;
    if (at < 0) return;
    const part = this.scene.parts[at];
    this.tag.replaceChildren(h('strong', {}, this.nameOf(part.name) ?? spoken(part.name)), h('span', {}, sizeText(part.box.getSize(new THREE.Vector3()).toArray())));
    const frame = this.room.el.getBoundingClientRect();
    this.tag.style.transform = `translate(${event.clientX - frame.left + 16}px, ${event.clientY - frame.top + 18}px)`;
  }

  /** The whole part a click is about, not the bolt that was hit. */
  partOf(object) {
    const at = this.scene.partAt(object);
    if (at < 0) return object;
    const { objects } = this.scene.parts[at];
    for (let node = object; node; node = node.parent) if (objects.includes(node)) return node;
    return object;
  }

  choose(objects) {
    this.stop();
    this.room.edit(objects);
  }

  // ---- In and out -------------------------------------------------------------------------------

  enter() {
    this.el.hidden = false;
    this.scene.enter();
    this.room.stage.turning = !calm();
    if (this.scene.product) this.room.stage.fit(this.scene.closed, { home: true });
  }

  leave() {
    this.stop();
    this.el.hidden = true;
    this.scene.leave();
  }

  update(seconds) {
    const { scene } = this;
    scene.update(seconds);
    if (!scene.product) return;
    this.syncSpread();
    // It stands still while a part is being chosen or changed.
    this.room.stage.turning = !calm() && !this.room.editor?.path && !scene.lit;
    const { clientWidth: w, clientHeight: height } = this.room.stage.container;
    scene.sizes().forEach(({ axis, value, shown, x, y, visible }) => {
      const tag = this.sizeTags[axis];
      const text = lengthText(value);
      if (tag.textContent !== text) tag.textContent = text;
      const on = visible && shown > 0.05 && x > 0 && x < w && y > 0 && y < height;
      tag.style.opacity = on ? String(shown) : '0';
      tag.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) translate(-50%, -50%)`;
    });
  }

  dispose() {
    this.stop();
  }
}
