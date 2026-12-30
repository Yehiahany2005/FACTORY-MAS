// The Crew step: four views, one screen each. On a desktop they page with a GSAP jump.
//   1 Welcome (hero.js)        the mark as headquarters (LangGraph), the three crews around it as
//                              departments of agents, what Factory MAS does
//   2 How to start (start-view.js)  a saved run (free, a finished line replayed) or a new line
//                              (every agent live): the one place that sets it for the whole crew
//   3 Meet the crew            set up the crew: one crew at a time (tabs), every agent with what it
//                              does and its settings: preset, Advanced, model, Runs on, effort.
//                              Each crew is checked once opened; until all are, Next goes on
//                              to the next crew, and Ready to build names the one still to check.
//   4 Ready to build           how the crew works (approve or Autopilot), the machine's checks,
//                              what was spent, and only then the way on to the Brief
// The footer's Next follows the view on screen. Choices are saved through PUT /agent-api/crew
// into agent/config/crew.json; Claude runs in the sandbox on the subscription (D28), with no key here.
import gsap from 'gsap';
import { ScrollToPlugin } from 'gsap/ScrollToPlugin';
import { api, ApiUnavailable, money } from '../../common/api.js';
import { botHead } from '../../common/bots.js';
import { h, icon, notice, toast } from '../../common/dom.js';
import { GROUPS, PRESET_ICONS, crewMembers, liveCrew, mockAllCrew, mockMode, mockProblems, mockScenarios, withRole } from '../../common/model.js';
import { approvalsMode, setApprovalsMode, setAutopilotHeld } from '../../common/autopilot.js';
import { crewBench, crewLine, makeupLine } from './crew-bay.js';
import { CREW_BLURB, hero } from './hero.js';
import { linePicture, playsWith, runTitle, startView } from './start-view.js';
import './crew.css';

gsap.registerPlugin(ScrollToPlugin);

const CREW_KEY = 'twingen.agent.crewStage'; // the crew on screen, for the session (cleared by Start over)
const SEEN_KEY = 'twingen.agent.crewSeen'; // the crews opened so far, for the session (cleared by Start over)
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** What each crew takes in and hands on. */
const HANDOFF = {
  spec: ['Your sentence', 'An approved spec'],
  scene: ['The approved spec', 'A reviewed 3D station'],
  simulation: ['The built line', 'A proven model and answers'],
};

const VIEWS = [
  { id: 'welcome', label: 'Welcome' },
  { id: 'start', label: 'How to start' },
  { id: 'crew', label: 'Meet the crew' },
  { id: 'launch', label: 'Ready to build' },
];
/** Where each view stands: AT.crew is 2. */
const AT = Object.fromEntries(VIEWS.map(({ id }, i) => [id, i]));

export async function renderCrew(root, { refreshSpend, setNav = () => {} }) {
  root.append(skeleton());
  let data;
  let health = null;
  try {
    [data, health] = await Promise.all([api('/crew'), api('/health').catch(() => null)]);
  } catch (error) {
    root.replaceChildren(notice({
      iconName: error instanceof ApiUnavailable ? 'cloud' : 'circle-alert',
      title: 'The crew could not be loaded',
      body: error.message,
    }));
    return;
  }

  const state = { saving: Promise.resolve(), at: 0 };
  const members = crewMembers(data.roles);
  const presetTiles = [...data.presets,
    { id: 'custom', name: 'Custom', detail: 'Pick the model and effort of each agent on its card.' }];
  /** A saved run's short name: "Bearing press, with two injection attempts" → "Bearing press". */
  const scenarioName = (id) => runTitle(mockScenarios(data).find((x) => x.id === id)).name || id;

  async function save(next, message = `Saved to ${data.savedTo}`) {
    data = { ...data, crew: next };
    paint();
    state.saving = state.saving.then(async () => {
      try {
        data = await api('/crew', { method: 'PUT', body: next });
        toast(message);
        refreshSpend();
      } catch (error) {
        toast(error.message, 'error');
        data = await api('/crew');
      }
      paint();
    });
  }

  const setRole = (id, patch) => save(withRole(data.crew, id, patch));
  /** A saved run: every agent of a build replays it; the ones who make your changes stay live. */
  const useSaved = (scenarioId) => scenarioId && save(mockAllCrew(data, scenarioId), `${scenarioName(scenarioId)}: replayed from start to finish`);
  /** A new line: every agent live, on the model it was set to. */
  const useNew = () => save(liveCrew(data), 'New line: every agent works live');

  /** One change of the crew the server makes itself: a preset, or the version a saved run plays with. */
  function ask(path, options, message) {
    state.saving = state.saving.then(async () => {
      try {
        data = await api(path, options);
        toast(message());
      } catch (error) {
        toast(error.message, 'error');
      }
      paint();
    });
  }
  const useVersion = (id, n) => ask(`/saved-runs/${id}/version`, { method: 'POST', body: { n } }, () => `${scenarioName(id)}: ${playsWith(data.savedRuns?.[id]).toLowerCase()}`);

  /** A preset sets every agent's model; who replays and who works live stays as it is. */
  function choosePreset(id) {
    if (id === data.preset) return;
    if (id === 'custom') { toast('Custom: change any agent’s model or Runs on'); return; }
    ask('/crew', { method: 'PUT', body: { preset: id } }, () => `${presetTiles.find((t) => t.id === id).name} applied`);
  }

  // The crews: the three teams of agents. The Pipeline (group 'running') is not one: it is the
  // LangGraph graph that hands the work between them, plain code with nothing to set, so it is not
  // shown as a crew. A crew with no members on this server (an older agent server) isn't shown.
  const crews = GROUPS.filter((g) => g.id !== 'running' && members.some((m) => m.group === g.id));
  const crewCount = members.filter((m) => m.built && crews.some((g) => g.id === m.group)).length;
  const kept = crews.findIndex((g) => g.id === sessionStorage.getItem(CREW_KEY));
  state.crew = kept >= 0 ? kept : 0;
  let enter = '';

  // The crews opened in Meet the crew: each is checked once seen there.
  let pillStale = false;
  const seen = new Set((() => { try { return JSON.parse(sessionStorage.getItem(SEEN_KEY)) ?? []; } catch { return []; } })());
  const unseen = () => crews.filter((g) => !seen.has(g.id));
  const crewName = (g) => CREW_BLURB[g.id]?.name ?? g.name;
  /** The crew still to check that comes next: after the one on screen, else the first. */
  const nextUnseen = () => {
    const left = unseen();
    return left.find((g) => crews.indexOf(g) > state.crew) ?? left[0] ?? null;
  };
  /** The crew on screen is seen (while Meet the crew is up): its tab, the meter, Next and Ready to build follow. */
  function markSeen() {
    const id = crews[state.crew]?.id;
    if (state.at !== AT.crew || !id || seen.has(id)) return;
    seen.add(id);
    sessionStorage.setItem(SEEN_KEY, JSON.stringify([...seen]));
    showSeen();
    paintNav();
  }

  function pickCrew(i) {
    if (i < 0 || i >= crews.length || i === state.crew) return;
    enter = i > state.crew ? 'is-enter-next' : 'is-enter-back';
    state.crew = i;
    sessionStorage.setItem(CREW_KEY, crews[i].id);
    paintCrew();
    markSeen();
    paintNav();
  }
  /** Go to a crew in Meet the crew, from anywhere on the page. */
  function openCrew(g) {
    pickCrew(crews.indexOf(g));
    go(AT.crew);
  }

  // ---- The four views ----
  const welcome = hero({
    crews,
    members,
    onStart: () => go(AT.start),
    onCrew: (id) => openCrew(crews.find((g) => g.id === id)),
  });
  const start = startView({ crews, members, onSaved: useSaved, onNew: useNew, onVersion: useVersion, onCrew: (id) => openCrew(crews.find((g) => g.id === id)) });
  const crewView = h('section', { class: 'cv-view cv-crew', 'aria-labelledby': 'cv-crew-title' });
  const launchView = h('section', { class: 'cv-view cv-launch', 'aria-labelledby': 'cv-launch-title' });
  const views = [welcome, start, crewView, launchView];
  // The layer the shared pieces fly in while the page glides from one view to the next (above the bars).
  // It hangs on <body> only during a move: inside the page an ancestor would carry it along with the scroll.
  const flyLayer = h('div', { class: 'cv-fly', 'aria-hidden': 'true' });
  // Over it all: a band of light crossing the whole window the way you go, and in it the next view's
  // number rolling over from the last one, and its name.
  const warpRoll = h('span', { class: 'cv-warp-roll' });
  const warpName = h('span', { class: 'cv-warp-name' });
  const warpBand = h('div', { class: 'cv-warp-band' });
  const warpTag = h('div', { class: 'cv-warp-tag' }, h('span', { class: 'cv-warp-num' }, warpRoll), h('span', { class: 'cv-warp-mask' }, warpName));
  const warp = h('div', { class: 'cv-warp', 'aria-hidden': 'true' }, warpBand, warpTag);
  const page = h('div', { class: 'cv' }, ...views);
  root.replaceChildren(page);

  // While this page is up the document knows it (crew.css), in place of a :has() rule the browser
  // would have to check on every change.
  const html = document.documentElement;
  html.classList.add('cv-on');

  // The bars' heights (the top one is two rows on a phone): views fit between them, and a view
  // scrolled to stops just under the top one.
  const barH = () => document.querySelector('.ag-bar')?.offsetHeight ?? 64;
  const footH = () => document.querySelector('[data-stepfoot]')?.offsetHeight ?? 64;
  const fitBars = () => {
    html.style.setProperty('--cv-bar', `${barH()}px`);
    html.style.setProperty('--cv-foot', `${footH()}px`);
  };

  // One view, one screen, whatever it holds (a warning, the effort rows) and however low the window:
  // what is still taller than its screen is drawn smaller until it fits (its width stays: --fit in
  // crew.css). How to start has a height of its own and always fits.
  const LEAST = 0.68; // smaller can't be read; past it the view scrolls to its end first
  function fitViews() {
    for (const view of [welcome, crewView, launchView]) {
      const inner = view.firstElementChild;
      if (!inner) continue;
      const room = window.innerHeight - barH() - footH();
      let fit = 1;
      inner.style.removeProperty('--fit');
      for (let k = 0; paged && k < 5; k++) {
        const tall = inner.getBoundingClientRect().height;
        if (tall <= room + 0.5 || fit === LEAST) break;
        fit = Math.max(LEAST, Math.floor((fit * room / tall) * 1000) / 1000);
        inner.style.setProperty('--fit', String(fit));
      }
    }
  }
  const onResize = () => {
    fitBars();
    fitViews();
    if (paged && !busy) window.scrollTo({ top: yOf(state.at), behavior: 'instant' }); // the same view, whole
  };
  const refit = new ResizeObserver(() => { if (!busy) fitViews(); });
  requestAnimationFrame(() => { fitBars(); fitViews(); });
  window.addEventListener('resize', onResize);

  // ---- Moving between the views ----
  // On a desktop the views page: a turn of the wheel, a swipe on the trackpad, Page Down or the
  // footer moves to the next view in one continuous GSAP move, not a slide change. The window
  // glides, and what the two views share travels between them while it does: the three
  // departments of the welcome fly and reshape into the crews of How to start and on into the three
  // crew tabs, the big mark docks into
  // the bar's medallion, and going on to Ready to build the crews' bots fly down and line up as
  // the crew that is ready. Everything else moves with depth: what you leave runs ahead of the
  // scroll, what comes rises in behind it, layer after layer. Nothing goes blank, and backwards
  // it all runs the other way. Each view is one whole screen: fitViews sees to it. On a
  // phone, a short window or with reduced motion, the page just scrolls. Only transform and
  // opacity move.
  let paged = false;
  const paging = gsap.matchMedia();
  paging.add('(min-width: 901px) and (min-height: 600px) and (prefers-reduced-motion: no-preference)', () => {
    paged = true;
    html.classList.add('cv-paged');
    fitViews();
    return () => { paged = false; html.classList.remove('cv-paged'); fitViews(); };
  });
  let busy = false; // a jump is under way: input waits until the window has arrived
  let jump = null; // the last jump's timeline (its entrance may still be finishing)
  let quietUntil = 0; // the trackpad's glide after a jump is not a new swipe
  let wheelSum = 0;
  let wheelAt = 0;

  /** Only the view on screen keeps its animations running (crew.css; the welcome's dispatches too). */
  function setActive(i) {
    views.forEach((v, k) => v.classList.toggle('is-active', k === i));
    welcome.cvPause?.(i !== AT.welcome);
    if (i === AT.crew) queueMicrotask(markSeen); // once the move has measured what it moves
  }

  /** How far the window scrolls to show view i: its top under the bar, or, coming up into a view
   *  taller than the window, its end. */
  function yOf(i, up) {
    const v = views[i];
    const top = window.scrollY + v.getBoundingClientRect().top - barH();
    const room = window.innerHeight - barH() - footH();
    return up && v.offsetHeight > room + 2 ? top + v.offsetHeight - room : top;
  }

  const GLIDE = 0.95; // seconds the window takes; the shared pieces travel with it

  /** A copy of `el` in the fly layer, at its own size, its animations settled (a loop at rest). */
  function ghost(el) {
    const base = el.getBoundingClientRect();
    const copy = el.cloneNode(true);
    copy.removeAttribute('id');
    copy.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
    copy.classList.add('cv-ghost-el');
    copy.style.zoom = el.currentCSSZoom ?? 1; // as it is drawn in its view
    const lift = h('div', { class: 'cv-ghost-lift' }, copy);
    const box = h('div', { class: 'cv-ghost' }, lift);
    box.style.width = `${base.width}px`;
    box.style.height = `${base.height}px`;
    flyLayer.append(box);
    for (const a of copy.getAnimations({ subtree: true })) {
      try {
        if (Number.isFinite(a.effect?.getTiming().iterations)) a.finish(); else a.pause();
      } catch { a.cancel(); }
    }
    return { box, lift, w: base.width, h: base.height };
  }
  /** Where `el` is on screen now, or (shift) once the window has glided by that much. */
  const rectOf = (el, shift = 0) => {
    const r = el.getBoundingClientRect();
    return { x: r.left, y: r.top + shift, w: r.width, h: r.height };
  };
  /** The transform that lays a ghost over a box: stretched to it, or (uniform) scaled to its width and centred. */
  const lay = (g, r, uniform) => {
    if (!uniform) return { x: r.x, y: r.y, scaleX: r.w / g.w, scaleY: r.h / g.h };
    const k = r.w / g.w;
    return { x: r.x + (r.w - g.w * k) / 2, y: r.y + (r.h - g.h * k) / 2, scaleX: k, scaleY: k };
  };

  /** One element becomes another: both ghosts ride the same path, the first fading as the second appears. */
  function morph(tl, src, dst, sr, dr, at) {
    const a = ghost(src);
    const b = ghost(dst);
    gsap.set(a.box, lay(a, sr));
    gsap.set(b.box, { ...lay(b, sr), opacity: 0 });
    tl.to(a.box, { ...lay(a, dr), duration: GLIDE, ease: 'power3.inOut' }, at)
      .to(a.box, { opacity: 0, duration: GLIDE * 0.45, ease: 'power1.in' }, at + GLIDE * 0.15)
      .to(b.box, { ...lay(b, dr), duration: GLIDE, ease: 'power3.inOut' }, at)
      .to(b.box, { opacity: 1, duration: GLIDE * 0.5, ease: 'power1.out' }, at + GLIDE * 0.3);
  }
  /** A piece flies from one place to another along a gentle arc (x and y on different curves); a
   *  small one (lift) swells and tilts on the way, as if picked up, and settles into its seat. */
  function travel(tl, el, sr, dr, at, { fadeOut = false, lift = 0 } = {}) {
    const g = ghost(el);
    const end = lay(g, dr, true);
    gsap.set(g.box, lay(g, sr, true));
    tl.to(g.box, { x: end.x, duration: GLIDE, ease: 'power3.inOut' }, at)
      .to(g.box, { y: end.y, scaleX: end.scaleX, scaleY: end.scaleY, duration: GLIDE, ease: 'power2.inOut' }, at);
    if (lift) {
      tl.to(g.lift, { keyframes: [
        { scale: 1 + lift, rotation: -10, duration: GLIDE * 0.45, ease: 'sine.out' },
        { scale: 1, rotation: 0, duration: GLIDE * 0.55, ease: 'back.in(1.4)' },
      ] }, at);
    }
    if (fadeOut) tl.to(g.box, { opacity: 0, duration: 0.18, ease: 'power1.in' }, at + GLIDE - 0.18);
  }

  /**
   * What travels between two views, as flights added to the timeline. Returns the real elements to
   * keep hidden while their ghosts fly (they show again when the ghosts land), and what to do on landing.
   */
  function flights(tl, from, to, shift) {
    const hide = [];
    const land = [];
    const ids = crews.map((g) => g.id);
    // What stands for each crew in every view: its department, its line under How to start, its tab.
    const piece = [
      (id) => welcome.querySelector(`.cv-dept.is-${id}`),
      (id) => start.querySelector(`.st-crew.is-${id}`),
      (id) => crewView.querySelector(`.cv-tab.is-${id}`),
    ];
    const tabBot = (id) => crewView.querySelector(`.cv-tab.is-${id} .cv-tab-bot`);
    const readyBot = (id) => launchView.querySelector(`.cv-ready-bot.is-${id}`);
    const core = welcome.querySelector('.cv-core');
    const disc = document.querySelector('.ag-hub-disc');
    if (from < AT.launch && to < AT.launch) {
      ids.forEach((id, k) => {
        const [src, dst] = [piece[from](id), piece[to](id)];
        if (!src || !dst) return;
        morph(tl, src, dst, rectOf(src), rectOf(dst, shift), k * 0.05);
        hide.push(src, dst);
      });
      if (core && disc && (from === AT.welcome || to === AT.welcome)) {
        // The mark docks into the medallion (which stays put: the bar doesn't scroll), or grows out of it.
        if (from === AT.welcome) { travel(tl, core, rectOf(core), rectOf(disc), 0, { fadeOut: true }); hide.push(core); land.push(() => gsap.fromTo(disc, { scale: 1.14 }, { scale: 1, duration: 0.6, ease: 'back.out(3)', clearProps: 'transform' })); }
        else { travel(tl, core, rectOf(disc), rectOf(core, shift), 0); hide.push(core); }
      }
    } else if (from >= AT.crew && to >= AT.crew) {
      const down = to > from;
      ids.forEach((id, k) => {
        const [src, dst] = down ? [tabBot(id), readyBot(id)] : [readyBot(id), tabBot(id)];
        if (!src || !dst) return;
        travel(tl, src, rectOf(src), rectOf(dst, shift), k * 0.06, { lift: 0.9 });
        hide.push(src, dst);
        land.push(() => gsap.fromTo(dst, { scale: 1.18 }, { scale: 1, duration: 0.5, ease: 'back.out(3)', delay: k * 0.06, clearProps: 'transform' }));
      });
    }
    return { hide, land };
  }

  /** A view's parts that move with depth: its rows, less the ones whose pieces fly (they only fade). */
  function layers(view) {
    const inner = view.firstElementChild;
    const parts = [...inner.children];
    const still = parts.filter((p) => p.matches('.cv-hq, .st-crews, .cv-tabs, .cv-go'));
    const go = inner.querySelector('.cv-go');
    const moving = parts.filter((p) => !still.includes(p));
    if (go) moving.push(...[...go.children].filter((c) => !c.matches('.cv-ready')));
    return { moving, still };
  }

  function go(i) {
    if (i < 0 || i >= views.length || busy) return;
    const from = state.at;
    const up = i < from;
    if (!paged) {
      views[i].scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'start' });
      return;
    }
    jump?.progress(1); // the last move, finished at once
    const y = Math.max(0, Math.min(yOf(i, up), document.documentElement.scrollHeight - window.innerHeight));
    if (i === from) { gsap.to(window, { scrollTo: { y, autoKill: false }, duration: 0.6, ease: 'power3.inOut' }); return; }
    const dir = up ? -1 : 1;
    const shift = window.scrollY - y; // how far everything on the page moves on screen by the end
    const leaving = layers(views[from]);
    const coming = layers(views[i]);
    state.at = i;
    setActive(i);
    paintNav();
    busy = true;

    let flown = { hide: [], land: [] };
    jump = gsap.timeline({
      onComplete: () => {
        gsap.set([...leaving.moving, ...leaving.still, ...coming.moving, ...coming.still, ...flown.hide], { clearProps: 'transform,opacity' });
        flyLayer.replaceChildren();
        flyLayer.remove();
        warp.remove();
        html.classList.remove('cv-jumping');
        if (pillStale) { pillStale = false; launchView.querySelector('.cv-ready')?.replaceWith(readyPill()); }
      },
    });
    // The pieces that travel (measured before anything moves), then the rest of the move around them.
    document.body.append(warp, flyLayer);
    flown = flights(jump, from, i, shift);
    html.classList.add('cv-jumping'); // the logo's SVG loops rest meanwhile (crew.css)
    gsap.set(flown.hide, { opacity: 0 });
    jump
      .to(window, { scrollTo: { y, autoKill: false }, duration: GLIDE, ease: 'power3.inOut' }, 0)
      .call(() => { busy = false; quietUntil = performance.now() + 240; }, null, GLIDE)
      .call(() => { gsap.set(flown.hide, { clearProps: 'opacity' }); flyLayer.replaceChildren(); flown.land.forEach((f) => f()); }, null, GLIDE + 0.14) // the last staggered flight lands at GLIDE + 0.12
      // What you leave runs ahead of the scroll, the deeper rows faster.
      .to(leaving.moving, { y: (k) => -dir * (70 + k * 28), opacity: 0, duration: GLIDE * 0.55, ease: 'power2.in', stagger: { each: 0.035, from: up ? 'end' : 'start' } }, 0)
      .to(leaving.still, { opacity: 0, duration: GLIDE * 0.4, ease: 'power1.in' }, 0.05)
      // What comes rises in behind it, row after row, and settles as the window stops.
      .from(coming.moving, { y: (k) => dir * (110 + k * 34), opacity: 0, duration: GLIDE * 0.8, ease: 'power3.out', stagger: { each: 0.05, from: up ? 'end' : 'start' }, immediateRender: true }, GLIDE * 0.3)
      .from(coming.still, { opacity: 0, duration: GLIDE * 0.5, ease: 'power1.out', immediateRender: true }, GLIDE * 0.35);
    signpost(jump, from, i, dir);
  }

  /** The band of light and the next view's number, rolling over from the last one, and its name. */
  function signpost(tl, from, to, dir) {
    const num = (k) => h('b', {}, String(k + 1).padStart(2, '0'));
    // The numbers stacked in the order they pass: going down the next one comes up from below.
    warpRoll.replaceChildren(...(dir > 0 ? [num(from), num(to)] : [num(to), num(from)]));
    warpName.textContent = VIEWS[to].label;
    // The band enters at one edge of the window and leaves by the other, at an even pace, over
    // everything (the bars included), so it reads as one sweep across the whole page.
    const band = warpBand.offsetHeight || window.innerHeight * 0.5;
    const [y0, y1] = dir > 0 ? [window.innerHeight, -band] : [-band, window.innerHeight];
    tl.fromTo(warpBand, { y: y0 }, { y: y1, duration: GLIDE + 0.1, ease: 'sine.inOut' }, 0)
      .fromTo(warpTag, { opacity: 0, scale: 0.9, y: dir * 30 }, { opacity: 1, scale: 1, y: 0, duration: 0.32, ease: 'power2.out' }, 0.08)
      .fromTo(warpRoll, { yPercent: dir > 0 ? 0 : -50 }, { yPercent: dir > 0 ? -50 : 0, duration: 0.5, ease: 'expo.inOut' }, 0.18)
      .fromTo(warpName, { yPercent: 115 }, { yPercent: 0, duration: 0.42, ease: 'power3.out' }, 0.3)
      .to(warpTag, { opacity: 0, scale: 1.05, y: -dir * 26, duration: 0.3, ease: 'power2.in' }, 0.7);
  }

  /** Something under the pointer that scrolls itself that way (a list, a menu) keeps the wheel. */
  const scrollsItself = (el, dir) => {
    for (let n = el; n && n !== page; n = n.parentElement) {
      if (n.scrollHeight <= n.clientHeight + 1) continue;
      if (!/(auto|scroll)/.test(getComputedStyle(n).overflowY)) continue;
      if (dir > 0 ? n.scrollTop + n.clientHeight < n.scrollHeight - 1 : n.scrollTop > 0) return true;
    }
    return false;
  };
  /** The view on screen is taller than the window and goes on that way: scroll it as usual. */
  const viewGoesOn = (dir) => {
    const r = views[state.at].getBoundingClientRect();
    return dir > 0 ? r.bottom > window.innerHeight - footH() + 4 : r.top < barH() - 4;
  };
  function onWheel(e) {
    if (!paged || e.ctrlKey || Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
    const dir = Math.sign(e.deltaY);
    const now = performance.now();
    if (busy || now < quietUntil) {
      e.preventDefault();
      if (!busy) quietUntil = now + 160; // still gliding: wait for it to stop
      return;
    }
    if (scrollsItself(e.target, dir) || viewGoesOn(dir)) return;
    e.preventDefault();
    if (now - wheelAt > 220) wheelSum = 0;
    wheelAt = now;
    wheelSum += e.deltaY * (e.deltaMode === 1 ? 32 : 1);
    if (Math.abs(wheelSum) < 30) return;
    wheelSum = 0;
    go(state.at + dir);
  }
  window.addEventListener('wheel', onWheel, { passive: false });

  // The view that crosses the middle of the window is the one on screen (a drag of the scroll
  // bar, a phone's scroll); during a jump the jump says which.
  const watch = new IntersectionObserver((entries) => {
    if (busy) return;
    for (const entry of entries) {
      const i = views.indexOf(entry.target);
      if (entry.isIntersecting && i !== state.at) { state.at = i; setActive(i); paintNav(); }
    }
  }, { rootMargin: '-45% 0px -45% 0px' });
  // Scrolled (not paged), a view comes in the first time a little of it shows (crew.css).
  const reveal = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add('is-seen');
      reveal.unobserve(entry.target);
    }
  }, { threshold: 0.12 });
  views.forEach((v) => { watch.observe(v); reveal.observe(v); });
  setActive(0);

  // Keys: Page Down / Up, Space and the up and down arrows go between the views (when paged);
  // left and right change the crew while Meet the crew is on screen. Not while typing or choosing.
  const onKey = (e) => {
    if (e.target.closest?.('input, select, textarea, [contenteditable]') || e.metaKey || e.ctrlKey || e.altKey) return;
    const by = { PageDown: 1, PageUp: -1, ArrowDown: 1, ArrowUp: -1, ' ': e.shiftKey ? -1 : 1 }[e.key];
    if (by && paged) {
      if (e.key === ' ' && e.target.closest?.('button, a, [role="radio"], [role="tab"]')) return;
      if (e.key.startsWith('Arrow') && e.target.closest?.('[role="radiogroup"], [role="tablist"], [role="listbox"]')) return;
      e.preventDefault();
      if (!busy && viewGoesOn(by)) {
        // The rest of a view taller than the window comes first, and no further than its end.
        const r = views[state.at].getBoundingClientRect();
        const rest = by > 0 ? r.bottom - (window.innerHeight - footH()) : barH() - r.top;
        window.scrollBy({ top: by * Math.min(rest, e.key.startsWith('Arrow') ? 80 : window.innerHeight * 0.7), behavior: 'smooth' });
        return;
      }
      go(state.at + by);
      return;
    }
    if (state.at !== AT.crew) return;
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    pickCrew(state.crew + step);
    if (document.activeElement?.closest?.('.cv-tabs')) crewView.querySelector('.cv-tab[aria-selected="true"]')?.focus();
  };
  document.addEventListener('keydown', onKey);

  // Leaving the page takes all of it away: listeners, the paging, the document's classes.
  const leave = () => {
    if (location.hash.startsWith('#/crew') && page.isConnected) return;
    jump?.kill();
    flyLayer.remove();
    warp.remove();
    gsap.killTweensOf(window);
    paging.revert();
    watch.disconnect();
    reveal.disconnect();
    html.classList.remove('cv-on', 'cv-paged', 'cv-jumping');
    window.removeEventListener('wheel', onWheel);
    window.removeEventListener('resize', onResize);
    refit.disconnect();
    window.removeEventListener('hashchange', leave);
    document.removeEventListener('keydown', onKey);
  };
  window.addEventListener('hashchange', leave);
  // The footer's Autopilot switch changes how the crew works: show it here at once.
  const onControl = () => (page.isConnected ? paint() : window.removeEventListener('twingen:control', onControl));
  window.addEventListener('twingen:control', onControl);

  function paint() {
    start.paint(data, health);
    paintCrew();
    paintLaunch();
    paintNav();
  }

  /** Back and Next in the footer: Next goes down the views, then (the step's own Next) to the Brief. */
  function paintNav() {
    // In Meet the crew, Next walks through the crews still to check before it goes on.
    const todo = nextUnseen();
    const next = {
      [AT.welcome]: { label: 'How to start', onClick: () => go(AT.start) },
      [AT.start]: { label: 'Meet the crew', onClick: () => go(AT.crew) },
      [AT.crew]: todo ? { label: `Next: ${crewName(todo)}`, onClick: () => openCrew(todo) } : { label: 'Ready to build', onClick: () => go(AT.launch) },
    }[state.at] ?? null;
    setNav({
      prev: state.at > 0 ? { label: VIEWS[state.at - 1].label, onClick: () => go(state.at - 1) } : null,
      next,
      pips: { labels: VIEWS.map((v) => v.label), at: state.at, onPick: go },
    });
  }

  // ---- View 3: Meet the crew ----
  function paintCrew() {
    const on = data.preset;
    const chosen = presetTiles.find((t) => t.id === on) ?? presetTiles.at(-1);
    crewView.replaceChildren(h('div', { class: 'cv-in' },
      h('header', { class: 'cv-head' },
        h('div', { class: 'cv-head-text' },
          h('div', { class: 'cv-kick-row' },
            h('p', { class: 'cv-kicker' }, h('b', {}, '03'), 'Meet the crew'),
            setupMeter()),
          h('h2', { id: 'cv-crew-title' }, 'Set up your crew'),
          h('p', {}, `Choose the model behind every agent: open each of the ${crews.length} crews and set how its ${crewCount} members run. LangGraph hands the work from crew to crew.`)),
        h('div', { class: 'cv-tools' },
          h('div', { class: 'cv-tools-row' },
            h('div', { class: 'ag-segment cv-presets', role: 'radiogroup', 'aria-label': 'Preset' },
              presetTiles.map((t) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(t.id === on), title: t.detail, onclick: () => choosePreset(t.id) },
                icon(PRESET_ICONS[t.id] ?? 'settings-2', 15), t.name))),
            h('button', {
              type: 'button', class: 'ag-switch', 'aria-pressed': String(Boolean(data.crew.advanced)),
              title: 'Show the effort level of every agent',
              onclick: () => save({ ...data.crew, advanced: !data.crew.advanced }, data.crew.advanced ? 'Effort hidden' : 'Effort shown'),
            }, h('span', { class: 'ag-switch-track' }, h('span', { class: 'ag-switch-thumb' })), 'Advanced')),
          chosenChip(chosen))),
      mixedAlert(),
      tabs(),
      stage(crews[state.crew])));
    enter = '';
    showSeen();
    fitViews();
    refit.disconnect();
    for (const view of [welcome, crewView, launchView]) if (view.firstElementChild) refit.observe(view.firstElementChild);
  }

  /** The crews as tabs along one wire: the work runs left to right, LangGraph carries it. */
  function tabs() {
    return h('nav', { class: 'cv-tabs', role: 'tablist', 'aria-label': 'The crews', style: { '--n': crews.length, '--at': state.crew } },
      h('span', { class: 'cv-tabs-glider', 'aria-hidden': 'true' }),
      crews.map((g, i) => {
        const list = members.filter((m) => m.group === g.id);
        const on = i === state.crew;
        return h('button', {
          type: 'button', role: 'tab', class: `cv-tab is-${g.id}${on ? ' is-on' : ''}${seen.has(g.id) ? ' is-seen' : ''}`, id: `cv-tab-${g.id}`,
          'aria-selected': String(on), 'aria-controls': 'cv-stage', tabindex: on ? 0 : -1, style: { '--i': i },
          onclick: () => pickCrew(i),
        },
        h('span', { class: 'cv-tab-bot' }, botHead(g.id, 'is-small')),
        h('span', { class: 'cv-tab-text' },
          h('small', {}, String(i + 1).padStart(2, '0')),
          h('strong', {}, CREW_BLURB[g.id]?.name ?? g.name),
          h('span', {}, makeupLine(list))),
        h('span', { class: 'cv-tab-state' },
          h('span', { class: 'is-done' }, icon('check', 13), 'Checked'),
          h('span', { class: 'is-todo' }, h('i', { 'aria-hidden': 'true' }), 'To check')));
      }));
  }

  /** How many crews are checked: one segment each, and the count. */
  function setupMeter() {
    return h('span', { class: 'cv-setup', role: 'status' },
      h('span', { class: 'cv-setup-bar', 'aria-hidden': 'true' }, crews.map((g) => h('i', { class: `is-${g.id}${seen.has(g.id) ? ' is-on' : ''}` }))),
      h('span', { class: 'cv-setup-text' }));
  }
  /** The checked crews, shown where they are (in place: a move may be measuring the views). */
  function showSeen() {
    const done = crews.filter((g) => seen.has(g.id)).length;
    for (const g of crews) {
      crewView.querySelector(`.cv-tab.is-${g.id}`)?.classList.toggle('is-seen', seen.has(g.id));
      crewView.querySelector(`.cv-setup-bar .is-${g.id}`)?.classList.toggle('is-on', seen.has(g.id));
    }
    const text = crewView.querySelector('.cv-setup-text');
    if (text) text.textContent = done === crews.length ? 'Every crew checked' : `${done} of ${crews.length} crews checked`;
    crewView.querySelector('.cv-setup')?.classList.toggle('is-done', done === crews.length);
    // The pill's bots may be flying in a move: it changes once the move is over.
    if (jump?.isActive()) pillStale = true;
    else launchView.querySelector('.cv-ready')?.replaceWith(readyPill());
  }

  /** On Ready to build: the crews, and (until every one is checked) the way back to the next one. */
  function readyPill() {
    const todo = nextUnseen();
    const left = unseen().length;
    return h('div', { class: `cv-ready${todo ? ' has-todo' : ''}`, 'aria-label': todo ? `${crews.length - left} of ${crews.length} crews checked` : `${crews.length} crews ready, ${crewCount} members` },
      h('span', { class: 'cv-ready-bots', 'aria-hidden': 'true' },
        crews.map((g) => h('span', { class: `cv-ready-bot is-${g.id}${seen.has(g.id) ? '' : ' is-unseen'}`, title: crewName(g) }, botHead(g.id, 'is-small')))),
      todo
        ? h('span', { class: 'cv-ready-text' },
          h('b', {}, `${crews.length - left} of ${crews.length} crews checked`),
          h('button', { type: 'button', class: 'cv-ready-link', onclick: () => openCrew(todo) }, `Check the ${crewName(todo)}`, icon('arrow-up-right', 12)))
        : h('span', { class: 'cv-ready-text' }, h('b', {}, `${crews.length} crews ready`), h('small', {}, `${crewCount} members`)));
  }

  /** One crew: who it is, what it takes in and hands on, then its members with their settings. */
  function stage(group) {
    const list = members.filter((m) => m.group === group.id);
    const ctx = { data, health, members, setRole, auto: approvalsMode() === 'auto' };
    const [input, output] = HANDOFF[group.id] ?? ['', ''];
    return h('section', { class: `cv-stage is-${group.id} ${enter}`.trim(), id: 'cv-stage', role: 'tabpanel', 'aria-labelledby': `cv-tab-${group.id}` },
      h('header', { class: 'cv-stage-head' },
        h('div', { class: 'cv-stage-bot' }, h('span', { class: 'cv-stage-halo', 'aria-hidden': 'true' }), botHead(group.id)),
        h('div', { class: 'cv-stage-title' },
          h('h3', {}, group.name),
          h('p', {}, group.summary),
          crewBench(list)),
        input && h('div', { class: 'cv-handoff', 'aria-label': `Takes ${input}, hands on ${output}` },
          h('span', { class: 'cv-handoff-in' }, h('small', {}, 'In'), input),
          h('span', { class: 'cv-handoff-wire', 'aria-hidden': 'true' }, h('i')),
          h('span', { class: 'cv-handoff-out' }, h('small', {}, 'Out'), output))),
      crewLine(group, list, ctx));
  }

  /** What was chosen in How to start, with its picture, and the way back to change it. */
  function chosenChip(preset) {
    const { mode, scenario } = mockMode(data);
    const live = mode === 'live';
    return h('button', { type: 'button', class: 'cv-chosen', title: live ? preset.detail : 'The models chosen here make the changes you ask for afterwards', onclick: () => go(AT.start) },
      h('img', { src: linePicture(live ? 'new-line-built' : scenario), alt: '' }),
      h('span', { class: 'cv-chosen-text' },
        h('strong', {}, live ? 'New line' : scenarioName(scenario)),
        h('span', {}, live ? 'Every agent works live' : `Saved run${mode === 'mixed' ? ', partly live' : `, ${playsWith(data.savedRuns?.[scenario]).toLowerCase()}`}`)),
      h('em', {}, 'Change'));
  }

  /** Red, when the saved runs no longer go together, as when one role is changed by hand. */
  function mixedAlert() {
    const problems = mockProblems(data);
    if (!problems.length) return null;
    const id = mockMode(data).scenario ?? mockScenarios(data)[0]?.id;
    return h('div', { class: 'ag-mock-alert', role: 'alert' },
      icon('triangle-alert', 15),
      h('div', {}, h('strong', {}, 'These saved runs don’t go together.'), problems.map((p) => h('p', {}, p.text))),
      h('button', { type: 'button', class: 'ag-btn is-small', onclick: () => useSaved(id) }, icon('rotate-ccw', 14), `All on “${scenarioName(id)}”`));
  }

  // ---- View 4: Ready to build ----
  function paintLaunch() {
    launchView.replaceChildren(h('div', { class: 'cv-in' },
      h('header', { class: 'cv-head is-center' },
        h('div', { class: 'cv-head-text' },
          h('p', { class: 'cv-kicker' }, h('b', {}, '04'), 'Ready to build'),
          h('h2', { id: 'cv-launch-title' }, 'How should the crew work?'),
          h('p', {}, 'Approve each step yourself, or let the crew run from your description to a reviewed station.'))),
      approvals(),
      totals(),
      h('div', { class: 'cv-go' },
        readyPill(),
        h('a', { class: 'cv-go-btn', href: '#/brief' }, icon('sparkles', 18), 'Describe your factory', icon('arrow-right', 18)),
        h('small', {}, 'Next: the Brief. The Clarifier starts by asking what matters.'))));
  }

  /**
   * How the crew works: you approve each step (the brief, the spec, the build) or Autopilot takes
   * every step itself (autopilot.js). Kept in this browser; the server is the same either way.
   */
  function approvals() {
    const mode = approvalsMode();
    const live = mockMode(data).mode !== 'mock';
    // What a station costs at API prices with the models chosen now (the benchmark's figures).
    const perStation = members.filter((m) => m.llm && data.crew.roles[m.id]?.runsOn !== 'mock')
      .reduce((sum, m) => sum + (m.tested?.[data.crew.roles[m.id].model]?.perStation ?? 0), 0);
    const pick = (next) => {
      if (next === mode) return;
      setApprovalsMode(next);
      setAutopilotHeld(false);
      window.dispatchEvent(new Event('twingen:control')); // the footer's switch follows (and repaints this view)
    };
    const option = (id, ic, title, lede, points, foot) => h('button', {
      type: 'button', role: 'radio', class: `ag-mode is-${id}`, 'aria-checked': String(mode === id), onclick: () => pick(id),
    },
      h('span', { class: 'ag-mode-check', 'aria-hidden': 'true' }, icon('check', 13)),
      h('span', { class: 'ag-mode-icon' }, icon(ic, 20)),
      h('strong', {}, title),
      h('span', { class: 'ag-mode-lede' }, lede),
      h('ul', {}, points.map((p) => h('li', {}, icon('circle-check', 13), p))),
      foot && h('small', { class: 'ag-mode-foot' }, foot));
    return h('section', { class: 'ag-modes cv-modes', 'aria-label': 'How the crew works' },
      h('div', { class: 'ag-modes-grid', role: 'radiogroup', 'aria-label': 'How the crew works' },
        option('manual', 'user', 'You approve each step', 'You stay in the loop at every gate.',
          ['Answer the Clarifier’s questions', 'Read the documents and approve the spec', 'Start the build and the visual review'], 'Nothing is built before you approve.'),
        option('auto', 'zap', 'Autopilot', 'Describe the station; the crew does the rest.',
          ['Takes the Clarifier’s suggested answers', 'Approves the spec once its checks pass', 'Builds and reviews the station by itself'],
          live ? `Runs on your plan without asking: about ${money(perStation)} a station at API prices.` : 'Free on a saved run: the whole of it, start to finish.')));
  }

  /** What was spent, and whether the sandbox can run a live role right now. */
  function totals() {
    const total = data.spent.totalUsd;
    const runs = Object.values(data.spent.roles).reduce((n, r) => n + (r.runs?.length ?? 0), 0);
    const check = (ok, label, help) => h('div', { class: `ag-cap ag-check${ok ? ' is-ok' : ok === false ? ' is-bad' : ''}` },
      h('span', { class: 'ag-cap-label' }, icon(ok ? 'circle-check' : ok === false ? 'circle-x' : 'circle-alert', 14), label),
      h('small', {}, help));
    const mem = health?.freeMemoryGb;
    return h('footer', { class: 'ag-totals cv-totals' },
      h('div', { class: 'ag-total' },
        h('span', { class: 'ag-total-label' }, 'Spent in total'),
        h('div', { class: 'ag-total-figure' }, h('strong', {}, money(total)), h('span', {}, 'at API prices')),
        h('small', {}, `${runs} agent run${runs === 1 ? '' : 's'} on this machine. On the subscription nothing is billed per token; each run's tokens are priced at the API rates (D28).`)),
      h('div', { class: 'ag-caps' },
        check(health?.docker, 'Docker', health?.docker ? 'Running: the sandbox can start' : 'Not running: live roles need it'),
        check(health ? health.image && health.token : null, 'Sandbox', !health ? 'Unknown' : !health.image ? (health.imageBuilding ? 'Image being built (a few minutes after a package change)' : 'Image not built (agent/pilot/README.md)') : health.token ? 'Image built, signed in' : `Not signed in: no token in ${health.tokenFile}`),
        check(mem == null ? null : mem >= health.needMemoryGb, 'Memory', mem == null ? 'Unknown' : `${mem} GB free; the Builder needs ${health.needMemoryGb} GB`)));
  }

  paint();
}

function skeleton() {
  return h('section', { class: 'ag-crew is-loading', 'aria-busy': 'true' },
    h('div', { class: 'ag-skel ag-skel-title' }), h('div', { class: 'ag-skel ag-skel-flow' }),
    h('div', { class: 'ag-skel-row' }, [0, 1, 2].map(() => h('div', { class: 'ag-skel ag-skel-tile' }))),
    h('div', { class: 'ag-skel ag-skel-bay' }));
}
