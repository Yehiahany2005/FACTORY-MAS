// One 3D view of the line in the theatre: the stage (src/sim/ShiftStage.js), the player that moves it, and a
// small tag over each station: its code and what it is doing. Two of them side by side are the split.
import { h, icon } from '../../common/dom.js';
import { ShiftPlayer } from '../../../sim/ShiftPlayer.js';
import { capacityBadges } from './theatre-model.js';

export const STATE_WORDS = { working: 'Working', starved: 'Waiting', blocked: 'Blocked', down: 'Stopped', break: 'Break', idle: 'Standing' };
export const set = (el, text) => { if (el.textContent !== text) el.textContent = text; };

export class TheatreView {
  constructor({ onPick = null, onLead = null }) {
    this.host = h('div', { class: 'tr-3d' });
    this.tags = h('div', { class: 'tr-tags', 'aria-hidden': 'true' });
    this.title = h('p', { class: 'tr-side', hidden: true });
    this.cannot = h('p', { class: 'tr-cannot', role: 'status', hidden: true });
    this.el = h('div', { class: 'tr-view' }, this.host, this.tags, this.title, this.cannot);
    // Who has the view can change (line-stage.js lends its own): they are asked for at the moment itself.
    Object.assign(this, { onPick, onLead });
    ['pointerdown', 'wheel'].forEach((kind) => this.host.addEventListener(kind, () => this.onLead?.(this), { passive: true, capture: true }));
  }

  /** The line's own 3D files. False when they can't be shown here: the numbers still play. */
  async open(line) {
    try {
      const { ShiftStage } = await import('../../../sim/ShiftStage.js');
      const stage = await ShiftStage.open(this.host, line, { tone: '#0d1719' });
      if (this.gone) { stage.dispose(); return false; }
      this.stage = stage;
      stage.onPick = (index) => this.onPick?.(index);
      stage.labelAt = (x, y) => this.tagAt(x, y);
      this.player = new ShiftPlayer(stage.line);
      this.el.classList.add('is-ready');
      return true;
    } catch (error) {
      if (this.gone) return false;
      this.failed = true;
      this.host.replaceChildren(h('div', { class: 'tr-flat' }, icon('box', 24), h('strong', {}, 'The 3D view can\'t open here'), h('p', {}, `${error.message} The numbers and the timeline still play.`)));
      return false;
    }
  }

  /** What this view shows: { side, name, color } when there are two or one of a pair, and what it can't. */
  label(name, side, cannot) {
    this.title.hidden = !name;
    this.title.className = `tr-side is-${side}`;
    if (name) this.title.replaceChildren(h('b', {}, side.toUpperCase()), h('span', {}, name));
    this.cannot.hidden = !cannot;
    if (cannot) this.cannot.replaceChildren(icon('info', 14), h('span', {}, cannot));
  }

  /** The shift's stations at this second, painted and drawn. */
  draw({ dt, stations, states, differs, picked, badges, neck = null, like = null }) {
    const { stage } = this;
    if (!stage) return;
    stage.paint({ states, differs, dt });
    stage.render(dt, { like: like?.stage ?? null });
    if (this.tags.childElementCount !== stations.length) this.tags.replaceChildren(...stations.map((station) => h('div', { class: 'tr-tag' }, h('i'), h('b', {}, station.code ?? station.id), h('span'))));
    const more = capacityBadges(badges);
    const anchors = stage.anchors();
    // Close together there is only room for the codes: the dot's colour says the rest.
    const gap = Math.min(...anchors.slice(1).map((anchor, i) => Math.hypot(anchor.x - anchors[i].x, (anchor.y - anchors[i].y) * 3.5)));
    this.tags.classList.toggle('is-tight', gap < (this.tags.classList.contains('is-tight') ? 134 : 122));
    anchors.forEach((anchor, i) => {
      const tag = this.tags.children[i];
      if (!tag) return;
      tag.hidden = !anchor.visible;
      tag.style.transform = `translate(${anchor.x.toFixed(1)}px, ${anchor.y.toFixed(1)}px) translate(-50%, -100%)`;
      if (tag.dataset.state !== states[i]) tag.dataset.state = states[i];
      tag.classList.toggle('is-picked', picked === i);
      tag.classList.toggle('is-other', differs.includes(i));
      tag.classList.toggle('is-neck', neck === i);
      set(tag.lastChild, `${STATE_WORDS[states[i]] ?? ''}${more[i] ? `, ${more[i]}` : ''}`);
    });
  }

  /** The station whose tag is at this point of the page: tags let the pointer through to the 3D. */
  tagAt(x, y) {
    const at = [...this.tags.children].findLastIndex((tag) => {
      if (tag.hidden) return false;
      const box = tag.getBoundingClientRect();
      return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
    });
    return at < 0 ? null : at;
  }

  dispose() {
    this.gone = true;
    this.player?.dispose?.();
    this.stage?.dispose();
    this.el.remove();
  }
}
