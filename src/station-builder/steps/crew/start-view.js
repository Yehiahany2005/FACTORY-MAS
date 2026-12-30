// View 2 of the Crew step: how to start. Two large tabs, each a place of its own:
//   Saved run   the finished lines, photographed; one click chooses one. Every agent of a build
//               replays it, free; the changes you ask for afterwards are made live. A line you
//               changed says which version it plays with, and any earlier one is a click away.
//   New line    your own product, built live: the same line as a drawing and as it was built, the
//               one turning into the other, and what happens next.
// The tab on is the choice: it is kept in the crew's settings (crew-view.js saves it). Going from
// one to the other, a band of light crosses the picture and leaves the other place behind it.
//
// Under the picture stand the three crews with how each will work. They are what flies here from
// the welcome and on to the tabs of Meet the crew (crew-view.js, flights).
import gsap from 'gsap';
import { botHead } from '../../common/bots.js';
import { money } from '../../common/api.js';
import { h, icon } from '../../common/dom.js';
import { mockMode, mockScenarios, sandboxProblem } from '../../common/model.js';
import { CREW_BLURB } from './hero.js';
import './start.css';

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The picture of each saved line, by its id: lines/<id>.webp. One without a picture gets the drawing. */
const PICTURES = import.meta.glob('./lines/*.webp', { eager: true, import: 'default' });
/** What each saved line makes, finished, on a clear background: products/<id>.webp. */
const PRODUCTS = import.meta.glob('./products/*.webp', { eager: true, import: 'default' });
export const linePicture = (id) => PICTURES[`./lines/${id}.webp`] ?? PICTURES['./lines/new-line-drawing.webp'];

const EXAMPLES = [
  'A line that welds BMX frames, paints them red and puts the bikes together',
  'Wooden dining tables, 40 a shift, sprayed walnut and inspected',
  'A line that paints toy cars in two colours and packs them in boxes',
];
const STEPS = [
  ['Describe it', 'One sentence is enough'],
  ['Answer a few questions', 'Only what matters for the line'],
  ['Approve the documents', 'Nothing is built before you do'],
  ['See it built and run', 'In 3D, then simulated'],
];

/** "MIU 01 sports car line, 8 stations (live run of 2026-12-27)" → { name, stations }. */
export function runTitle(scenario) {
  const name = String(scenario?.name ?? '').split(/[,(:]/)[0].trim();
  const stations = Number(/(\d+) stations?/.exec(scenario?.name ?? '')?.[1]) || null;
  return { name, stations };
}
const day = (at) => (at ? new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '');
/** What a saved run plays with: "The original", "Your version 3". */
export function playsWith(saved) {
  const now = saved?.versions.find((v) => v.n === saved.current);
  return !now || now.n === 1 ? 'The original' : `Your version ${now.n}`;
}

/**
 * The view.
 *   crews, members: as the welcome takes them
 *   onSaved(id): play the saved run `id`; onNew(): every agent live; onVersion(id, n)
 *   onCrew(id): go on to Meet the crew, with that crew picked
 * .paint(data, health) shows the crew's settings as they are now.
 */
export function startView({ crews, members, onSaved, onNew, onVersion, onCrew }) {
  let shown = null; // the tab on screen: 'saved' or 'new'
  let data = null;
  let moving = null;

  const tab = (id, title, line) => h('button', {
    type: 'button', role: 'tab', class: `st-tab is-${id}`, id: `st-tab-${id}`, 'aria-controls': `st-${id}`, 'data-tab': id,
    onclick: () => choose(id),
  }, h('strong', {}, title), h('span', {}, line));
  const tabs = h('div', { class: 'st-tabs', role: 'tablist', 'aria-label': 'How to start' },
    tab('saved', 'Saved run', 'A finished line, replayed step by step. Free.'),
    tab('new', 'New line', 'Your own product, built live by the crew.'),
    h('span', { class: 'st-tabs-light', 'aria-hidden': 'true' }));

  // ---- Saved run: the lines, side by side; the chosen one opens ----
  const runs = h('div', { class: 'st-runs', role: 'radiogroup', 'aria-label': 'Saved runs' });
  const saved = h('div', { class: 'st-panel is-saved', id: 'st-saved', role: 'tabpanel', 'aria-labelledby': 'st-tab-saved' }, runs);

  // ---- New line: the drawing becomes the line ----
  const typed = h('span', { class: 'st-typed' });
  const live = h('div', { class: 'st-live' });
  const fresh = h('div', { class: 'st-panel is-new', id: 'st-new', role: 'tabpanel', 'aria-labelledby': 'st-tab-new' },
    h('div', { class: 'st-draw', 'aria-hidden': 'true' },
      h('img', { src: PICTURES['./lines/new-line-drawing.webp'], alt: '', decoding: 'async' }),
      h('div', { class: 'st-built' }, h('img', { src: PICTURES['./lines/new-line-built.webp'], alt: '', decoding: 'async' })),
      h('div', { class: 'st-edge' })),
    h('div', { class: 'st-new-text' },
      h('h3', {}, 'From a sentence', h('br'), 'to a running line'),
      h('p', { class: 'st-prompt', 'aria-label': `For example: ${EXAMPLES[0]}` }, h('span', { 'aria-hidden': 'true' }, typed, h('i', { class: 'st-caret' }))),
      live),
    h('ol', { class: 'st-steps' }, STEPS.map(([name, line]) => h('li', {}, h('strong', {}, name), h('span', {}, line)))));

  const sweep = h('div', { class: 'st-sweep', 'aria-hidden': 'true' });
  const stage = h('div', { class: 'st-stage' }, saved, fresh, sweep);

  const chips = h('div', { class: 'st-crews', role: 'group', 'aria-label': 'The crews' }, crews.map((g) => h('button', {
    type: 'button', class: `st-crew is-${g.id}`, onclick: () => onCrew(g.id),
  }, h('span', { class: 'st-crew-bot' }, botHead(g.id, 'is-small')), h('span', { class: 'st-crew-text' }, h('strong', {}, CREW_BLURB[g.id]?.name ?? g.name), h('span', { 'data-how': g.id })))));

  const root = h('section', { class: 'cv-view cv-start', 'aria-labelledby': 'cv-start-title' },
    h('div', { class: 'cv-in' },
      h('header', { class: 'cv-head' }, h('div', { class: 'cv-head-text' }, h('h2', { id: 'cv-start-title' }, 'How do you want to start?'))),
      tabs, stage, chips));

  // ---- Moving between the two ----
  /** Puts `id` on screen; with the light when the page is up and it is a change. */
  function show(id, animate) {
    if (id === shown) return;
    const first = shown === null;
    shown = id;
    root.dataset.tab = id;
    for (const button of tabs.querySelectorAll('.st-tab')) {
      const on = button.dataset.tab === id;
      button.setAttribute('aria-selected', String(on));
      button.tabIndex = on ? 0 : -1;
    }
    const [coming, leaving] = id === 'new' ? [fresh, saved] : [saved, fresh];
    moving?.progress(1);
    coming.inert = false;
    leaving.inert = true;
    const settle = () => {
      gsap.set([coming, leaving, sweep, ...coming.querySelectorAll('[data-in]')], { clearProps: 'all' });
      coming.classList.add('is-on');
      leaving.classList.remove('is-on');
      stage.classList.remove('is-moving');
    };
    type();
    if (first || !animate || reduced()) { settle(); return; }

    // The light enters from the side of the tab you pressed; what it passes is the other place.
    const dir = id === 'new' ? -1 : 1;
    const width = stage.clientWidth;
    const open = { at: 0 };
    const clip = () => { coming.style.clipPath = dir < 0 ? `inset(0 0 0 ${(1 - open.at) * 100}%)` : `inset(0 ${(1 - open.at) * 100}% 0 0)`; };
    stage.classList.add('is-moving');
    coming.classList.add('is-on');
    gsap.set(coming, { zIndex: 2 });
    clip();
    const parts = [...coming.querySelectorAll(id === 'new' ? '.st-new-text > *, .st-steps > li' : '.st-run-text')];
    parts.forEach((part) => part.setAttribute('data-in', ''));
    moving = gsap.timeline({ onComplete: () => { settle(); moving = null; } });
    moving
      .to(open, { at: 1, duration: 0.95, ease: 'power3.inOut', onUpdate: clip }, 0)
      .fromTo(sweep, { x: dir < 0 ? width : 0, opacity: 1 }, { x: dir < 0 ? 0 : width, duration: 0.95, ease: 'power3.inOut' }, 0)
      .to(sweep, { opacity: 0, duration: 0.25 }, 0.8)
      .to(leaving, { x: dir * width * 0.06, scale: 1.03, duration: 0.95, ease: 'power3.inOut' }, 0)
      .from(coming.querySelector(id === 'new' ? '.st-draw' : '.st-runs'), { x: -dir * width * 0.07, duration: 1.1, ease: 'power3.out', clearProps: 'transform' }, 0.05)
      .from(parts, { y: 26, opacity: 0, duration: 0.6, ease: 'power3.out', stagger: 0.06 }, 0.45);
  }

  function choose(id) {
    if (id === shown) return;
    show(id, true);
    if (id === 'new') onNew();
    else onSaved(lastRun());
  }

  /** The saved run the crew replays, or replayed last. */
  function lastRun() {
    const all = mockScenarios(data);
    const kept = mockMode(data).scenario ?? data.crew.roles.clarifier?.mock;
    return (all.find((x) => x.id === kept) ?? all.find((x) => x.complete) ?? all[0])?.id ?? null;
  }

  // ---- The example being typed (only while its tab and the page are on screen) ----
  let typing = 0;
  function type() {
    clearTimeout(typing);
    if (shown !== 'new' || reduced()) { typed.textContent = EXAMPLES[0]; return; }
    let [which, at] = [0, 0];
    const step = () => {
      if (!root.isConnected) return;
      if (shown !== 'new') return;
      if (!root.classList.contains('is-active')) { typing = setTimeout(step, 400); return; }
      const text = EXAMPLES[which];
      at += 1;
      typed.textContent = text.slice(0, at);
      if (at < text.length) { typing = setTimeout(step, 26 + (text[at] === ' ' ? 34 : 0)); return; }
      typing = setTimeout(() => { which = (which + 1) % EXAMPLES.length; at = 0; step(); }, 3600);
    };
    typing = setTimeout(step, 700);
  }

  // ---- Painting ----
  function runCard(x, on) {
    const { name, stations } = runTitle(x);
    const product = PRODUCTS[`./products/${x.id}.webp`];
    const own = data.savedRuns?.[x.id];
    const versions = own?.versions ?? [];
    const now = versions.find((v) => v.n === own.current);
    return h('div', { class: `st-run${on ? ' is-on' : ''}`, 'data-run': x.id },
      h('img', { class: product ? null : 'is-line', src: product ?? linePicture(x.id), alt: '', decoding: 'async', draggable: false }),
      h('button', { type: 'button', role: 'radio', class: 'st-run-pick', 'aria-checked': String(on), tabindex: on ? 0 : -1, 'aria-label': `${name}, ${stations ? `${stations} stations, ` : ''}${playsWith(own)}`, onclick: () => pick(x.id) }),
      h('span', { class: 'st-run-check', 'aria-hidden': 'true' }, icon('check', 16)),
      h('div', { class: 'st-run-text' },
        h('strong', { class: 'st-run-name' }, name),
        h('span', { class: 'st-run-facts' }, stations && h('span', {}, `${stations} stations`), h('span', { class: now?.n > 1 ? 'is-own' : null }, now?.n > 1 ? `${playsWith(own)}, ${day(now.at)}` : 'The original')),
        h('div', { class: 'st-run-more' },
          versions.length > 1
            ? h('div', { class: 'st-versions', role: 'group', 'aria-label': 'Plays with' },
              versions.map((v) => h('button', {
                type: 'button', 'aria-pressed': String(v.n === own.current), tabindex: on ? 0 : -1,
                title: v.n === 1 ? 'As the crew built it' : `Saved ${day(v.at)}${v.changes?.length ? `: ${v.changes.join('; ')}` : ''}`,
                onclick: () => v.n !== own.current && onVersion(x.id, v.n),
              }, v.n === 1 ? 'Original' : `Version ${v.n}`)))
            : h('p', {}, 'What you change is saved with this line, as a version you can always go back from.'))));
  }

  function pick(id) {
    if (runs.querySelector('.st-run.is-on')?.dataset.run === id && mockMode(data).mode === 'mock') return;
    markRun(id);
    onSaved(id);
  }
  function markRun(id) {
    for (const card of runs.children) {
      const on = card.dataset.run === id;
      card.classList.toggle('is-on', on);
      const radio = card.querySelector('.st-run-pick');
      radio.setAttribute('aria-checked', String(on));
      radio.tabIndex = on ? 0 : -1;
      card.querySelectorAll('.st-versions button').forEach((b) => { b.tabIndex = on ? 0 : -1; });
    }
  }

  let drawn = '';
  /** The settings as they are now. The cards are kept while only the choice changes, so they glide. */
  root.paint = (next, health) => {
    data = next;
    const { mode, onMock } = mockMode(data);
    const on = mode === 'live' || (mode === 'mixed' && !onMock.includes('clarifier')) ? 'new' : 'saved';
    const scenarios = mockScenarios(data);
    const key = JSON.stringify([scenarios.map((x) => x.id), data.savedRuns]);
    if (key !== drawn) {
      const focus = runs.contains(document.activeElement) ? document.activeElement.textContent : null;
      drawn = key;
      runs.replaceChildren(...scenarios.map((x) => runCard(x, x.id === lastRun())));
      if (focus) [...runs.querySelectorAll('.st-run.is-on button')].find((b) => b.textContent === focus)?.focus();
    }
    markRun(lastRun());

    // What a live run needs, and what it runs on.
    const agents = members.filter((m) => m.llm);
    const models = [...new Set(agents.map((m) => data.crew.roles[m.id]?.model))].map((id) => data.prices?.models?.[id]?.name ?? id);
    const cost = agents.reduce((sum, m) => sum + (m.tested?.[data.crew.roles[m.id]?.model]?.perStation ?? 0), 0);
    const problem = sandboxProblem(health);
    live.replaceChildren(
      h('p', {}, `Runs on ${models.join(', ').replace(/, ([^,]*)$/, ' and $1')}${cost ? `, about ${money(cost)} a station at API prices` : ''}.`),
      ...(problem ? [h('p', { class: 'st-problem', role: 'status' }, icon('triangle-alert', 15), `${problem}. A live crew needs it before you start.`)] : []));

    for (const g of crews) {
      const team = members.filter((m) => m.group === g.id && m.llm && !['partEditor', 'analyst'].includes(m.id));
      const replays = team.filter((m) => data.crew.roles[m.id]?.runsOn === 'mock').length;
      const how = replays === 0 ? 'Works live' : replays < team.length ? 'Some live, some replaying' : { spec: 'Replays the brief and the spec', scene: 'Replays the build, live for your changes', simulation: 'Replays the model, answers live' }[g.id] ?? 'Replays';
      const line = chips.querySelector(`[data-how="${g.id}"]`);
      if (line && line.textContent !== how) line.textContent = how;
      chips.querySelector(`.st-crew.is-${g.id}`)?.classList.toggle('is-live', replays === 0);
    }
    show(on, root.classList.contains('is-active'));
  };

  // Left and right: between the tabs, and between the lines, wherever the keyboard is.
  root.addEventListener('keydown', (e) => {
    const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!by) return;
    if (e.target.closest('.st-tabs')) {
      choose(shown === 'saved' ? 'new' : 'saved');
      tabs.querySelector('[aria-selected="true"]').focus();
    } else if (e.target.matches('.st-run-pick')) {
      const cards = [...runs.children];
      const at = (cards.indexOf(e.target.parentElement) + by + cards.length) % cards.length;
      pick(cards[at].dataset.run);
      cards[at].querySelector('.st-run-pick').focus();
    } else return;
    e.preventDefault();
    e.stopPropagation();
  });
  return root;
}
