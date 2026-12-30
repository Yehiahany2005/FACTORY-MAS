// The "agent at work" views.
// readingView fills the Brief step while the Clarifier reads a new description, with a live clock: its bot
//   over a drawing floor, and your own words passing under it, each lit as the reading gets to it (a long
//   description scrolls by itself). The sizes, times and machines in them are found by plain matching in
//   the page; nothing here claims to show the model's inside or how far it is.
// thinkingCard is the same signal in a smaller space, over the questions while answers are read.
import './reading.css';
import { h } from './dom.js';
import { botHead } from './bots.js';

/** Seconds since `since`, kept up to date while the element is on the page. */
function liveClock(since) {
  const el = h('span', { class: 'ag-clock', 'aria-hidden': 'true' }, '0:00');
  const start = since ?? Date.now();
  const tick = () => {
    const s = Math.max(0, Math.floor((Date.now() - start) / 1000));
    el.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };
  tick();
  const timer = setInterval(() => (el.isConnected || Date.now() - start < 1500 ? tick() : clearInterval(timer)), 1000);
  return el;
}

/** One line that changes every few seconds, so a long wait never looks frozen. */
function rotatingLine(lines, every = 2800) {
  const el = h('span', { class: 'ag-rotate' }, lines[0]);
  let at = 0;
  const start = Date.now();
  const timer = setInterval(() => {
    if (!el.isConnected && Date.now() - start > 1500) return clearInterval(timer);
    at = (at + 1) % lines.length;
    el.classList.remove('is-in');
    void el.offsetWidth;
    el.textContent = lines[at];
    el.classList.add('is-in');
  }, every);
  return el;
}

/** The agent's mark: its bot inside two slow rings, the signal that it is working. */
const agentOrb = (kind = 'spec', size = '') => h('span', { class: `ag-orb ${size}`.trim(), 'aria-hidden': 'true' },
  h('span', { class: 'ag-orb-ring' }), h('span', { class: 'ag-orb-ring is-2' }), botHead(kind, 'is-small'));

/** The same signal in a card: the agent is reading what you sent. */
export function thinkingCard({ who = 'The Clarifier', title, lines, since = null }) {
  return h('article', { class: 'ag-thinking', role: 'status', 'aria-live': 'polite' },
    agentOrb('spec'),
    h('div', { class: 'ag-thinking-body' },
      h('strong', {}, title ?? `${who} is thinking`),
      h('p', {}, rotatingLine(lines ?? ['Reading your answers', 'Fitting them into the brief', 'Looking for anything that conflicts', 'Deciding what is still open'])),
      h('div', { class: 'ag-work-bar is-inline', 'aria-hidden': 'true' }, h('span'))),
    liveClock(since));
}

// ---------- the brief being read ----------

const THINGS = ['six-axis arm', '6-axis arm', 'scara', 'gantry', 'cobot', 'robot', 'arm', 'conveyor', 'belt', 'turntable', 'press', 'camera', 'vision', 'label', 'printer',
  'feeder', 'gripper', 'vacuum cup', 'pallet', 'fixture', 'screwdriver', 'screws', 'bearing', 'shaft', 'carton', 'box', 'bottle', 'tray', 'pusher', 'chute', 'laser', 'stop pin',
  'agv', 'buffer', 'operator', 'panel'];

/**
 * The sizes, times and machines a description names, as { start, end, kind } over the text
 * (kind 'size' | 'time' | 'thing'), in order and never overlapping. Found by plain matching in the
 * page, so the page says so: it marks your words, it doesn't claim the agent picked them.
 */
export function highlights(text) {
  const words = String(text ?? '');
  const found = [];
  const free = (start, end) => !found.some((f) => start < f.end && end > f.start);
  const add = (start, end, kind) => { if (free(start, end)) found.push({ start, end, kind }); };
  for (const m of words.matchAll(/(\d+(?:[.,]\d+)?)\s*(?:mm|cm|m)?\s*[x×]\s*(\d+(?:[.,]\d+)?)\s*(?:mm|cm|m)?(?:\s*[x×]\s*(\d+(?:[.,]\d+)?))?\s*(mm|cm|m)(?![a-z])/gi)) add(m.index, m.index + m[0].length, 'size');
  for (const m of words.matchAll(/(\d+(?:[.,]\d+)?)\s*(mm|cm|m|kg|%|s|secs?|seconds?|min(?:utes?)?|per hour|an hour)(?![a-z])/gi)) {
    add(m.index, m.index + m[0].length, /^(mm|cm|m|kg|%)$/i.test(m[2]) ? 'size' : 'time');
  }
  const lower = words.toLowerCase();
  for (const thing of THINGS) {
    for (const m of lower.matchAll(new RegExp(`\\b${thing.replace(/-/g, '[- ]')}s?\\b`, 'g'))) add(m.index, m.index + m[0].length, 'thing');
  }
  return found.sort((a, b) => a.start - b.start);
}

const PACE = [90, 210]; // ms a word takes: a long description goes faster, a short one is not over at once
const REST = 1800; // ms all of it stays lit before it is read again
let first = { text: null, at: 0 }; // when this description was first shown: a repaint goes on from there

/** Who is working, and how long it usually takes. */
function whoIsWorking(who) {
  if (who?.runsOn === 'mock') return `Saved run “${who.mockName ?? 'saved run'}”, a second or two`;
  return `${who?.modelName ?? 'Claude'}${who?.runsOn === 'subscription' ? ', on your plan' : ''}, usually 20 to 50 seconds`;
}

/** Your words, one span each, so the reading can light them; what they name is a mark. */
function wordsOf(text) {
  const spans = [];
  const put = (part) => part.split(/(\s+)/).filter(Boolean).map((bit) => {
    if (!bit.trim()) return bit;
    const el = h('span', {}, bit);
    spans.push(el);
    return el;
  });
  const parts = [];
  let at = 0;
  for (const m of highlights(text)) {
    parts.push(put(text.slice(at, m.start)), h('mark', {}, put(text.slice(m.start, m.end))));
    at = m.end;
  }
  parts.push(put(text.slice(at)));
  return { parts, spans };
}

/** The Brief step while the Clarifier reads a new description. */
export function readingView(text, { title = 'Reading your brief', lede = null, since = null, who = null } = {}) {
  const words = String(text ?? '').trim();
  if (first.text !== words) first = { text: words, at: Date.now() };
  const { parts, spans } = wordsOf(words);
  const page = h('p', {}, parts);
  const window_ = h('div', { class: `rd-words${words.length > 420 ? ' is-long' : ''}` }, page);
  const view = h('section', { class: 'ag-work rd', 'aria-busy': 'true' },
    h('div', { class: 'rd-floor', 'aria-hidden': 'true' }),
    h('div', { class: 'rd-bot', 'aria-hidden': 'true' }, h('i'), h('i'), botHead('spec')),
    h('h1', {}, title),
    h('p', { class: 'rd-status', role: 'status' }, h('span', {}, 'The Clarifier is working'), liveClock(since), h('small', {}, whoIsWorking(who))),
    lede && h('p', { class: 'rd-lede' }, lede),
    window_,
    h('p', { class: 'rd-next' }, 'Next: a few questions, each with a suggested answer'));

  if (!spans.length || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    view.classList.add('is-still');
    return view;
  }
  const pace = Math.min(PACE[1], Math.max(PACE[0], 26000 / spans.length));
  const round = spans.length * pace + REST;
  let shown = -1;
  const read = () => {
    const now = Math.min(spans.length, Math.floor(((Date.now() - first.at) % round) / pace) + 1);
    if (now === shown) return;
    if (now < shown) spans.forEach((el) => el.classList.remove('is-read'));
    for (let i = now < shown ? 0 : Math.max(0, shown); i < now; i++) spans[i].classList.add('is-read');
    shown = now;
    // The line being read stays in the middle of the window.
    const over = page.offsetHeight - window_.clientHeight;
    const el = spans[now - 1];
    page.style.translate = over > 0 ? `0 ${-Math.max(0, Math.min(over, el.offsetTop + el.offsetHeight / 2 - window_.clientHeight / 2))}px` : '';
  };
  const timer = setInterval(() => (view.isConnected || Date.now() - first.at < 1500 ? read() : clearInterval(timer)), 60);
  return view;
}
