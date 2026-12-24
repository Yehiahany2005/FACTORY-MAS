// Meet the crew, step 1: three views, one screen each. On a desktop they page with a GSAP jump.
//   1 Welcome (hero.js)        the mark as headquarters (LangGraph), the three crews around it as
//                              departments of agents, what Factory MAS does
//   2 Meet the crew            one crew at a time (tabs), every agent with what it does and its
//                              settings: preset, Advanced, saved runs, model, Runs on, effort
//   3 Ready to build           how the crew works (approve or Autopilot), the machine's checks,
//                              what was spent, and only then the way on to the Brief
// The footer's Next follows the view on screen. Choices are saved through PUT /agent-api/crew
// into agent/config/crew.json; Claude runs in the sandbox on the subscription (D28), with no key here.
import gsap from 'gsap';
import { ScrollToPlugin } from 'gsap/ScrollToPlugin';
import { api, ApiUnavailable, money } from '../../common/api.js';
import { botHead } from '../../common/bots.js';
import { h, icon, notice, toast } from '../../common/dom.js';
import { GROUPS, PRESET_ICONS, crewMembers, mockAllCrew, mockMode, mockProblems, mockScenarios, presetCrew, savedRunSections, withRole } from '../../common/model.js';
import { approvalsMode, setApprovalsMode, setAutopilotHeld } from '../../common/autopilot.js';
import { crewBench, crewLine, makeupLine } from './crew-bay.js';
import { CREW_BLURB, hero } from './hero.js';
import './crew.css';

gsap.registerPlugin(ScrollToPlugin);

const CREW_KEY = 'twingen.agent.crewStage'; // the crew on screen, for the session (cleared by Start over)
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** What each crew takes in and hands on. */
const HANDOFF = {
  spec: ['Your sentence', 'An approved spec'],
  scene: ['The approved spec', 'A reviewed 3D station'],
  simulation: ['The built line', 'A proven model and answers'],
};

const VIEWS = [
  { id: 'welcome', label: 'Welcome' },
  { id: 'crew', label: 'Meet the crew' },
  { id: 'launch', label: 'Ready to build' },
];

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

  const state = { saving: Promise.resolve(), at: 0, runsOpen: false };
  const members = crewMembers(data.roles);
  const presetTiles = [...data.presets,
    { id: 'mock', name: 'Mock', detail: 'The crew replays the same saved run for free; the Part editor and the Analyst still run live, on what you ask (D18).' },
    { id: 'custom', name: 'Custom', detail: 'Pick where each agent runs, its model and effort, on its card.' }];
  /** The tile that is on: Mock when every agent replays, Custom when only some do. */
  const currentTile = () => ({ mock: 'mock', mixed: 'custom' }[mockMode(data).mode] ?? data.preset);
  /** A saved run's short name: "Bearing press, with two injection attempts" → "Bearing press". */
  const scenarioName = (id) => (mockScenarios(data).find((x) => x.id === id)?.name ?? id ?? '').split(/[,(:]/)[0].trim();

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
  /** Every agent on Mock, all replaying the saved run of one station. */
  const useMock = (scenarioId) => save(mockAllCrew(data, scenarioId), `Saved run “${scenarioName(scenarioId)}”: the Part editor and the Analyst stay live`);

  async function choosePreset(id) {
    if (id === currentTile()) return;
    if (id === 'custom') return toast('Custom: change any agent’s model or Runs on');
    if (id === 'mock') return useMock(mockMode(data).scenario ?? mockScenarios(data).find((x) => x.complete)?.id ?? mockScenarios(data)[0]?.id);
    // From Mock (all or some), a preset puts every agent back on the subscription with its models.
    if (mockMode(data).mode !== 'live') return save(presetCrew(data, id), `${presetTiles.find((t) => t.id === id).name} applied: every agent runs live`);
    state.saving = state.saving.then(async () => {
      try {
        data = await api('/crew', { method: 'PUT', body: { preset: id } });
        toast(`${presetTiles.find((t) => t.id === id).name} applied`);
      } catch (error) {
        toast(error.message, 'error');
      }
      paint();
    });
  }

  // The crews: the three teams of agents. The Pipeline (group 'running') is not one: it is the
  // LangGraph graph that hands the work between them, plain code with nothing to set, so it is not
  // shown as a crew. A crew with no members on this server (an older agent server) isn't shown.
  const crews = GROUPS.filter((g) => g.id !== 'running' && members.some((m) => m.group === g.id));
  const crewCount = members.filter((m) => m.built && crews.some((g) => g.id === m.group)).length;
  const kept = crews.findIndex((g) => g.id === sessionStorage.getItem(CREW_KEY));
  state.crew = kept >= 0 ? kept : 0;
  let enter = '';

  function pickCrew(i) {
    if (i < 0 || i >= crews.length || i === state.crew) return;
    enter = i > state.crew ? 'is-enter-next' : 'is-enter-back';
    state.crew = i;
    sessionStorage.setItem(CREW_KEY, crews[i].id);
    paintCrew();
  }

  // ---- The three views ----
  const welcome = hero({
    crews,
    members,
    onCrew: (id) => {
      const i = crews.findIndex((g) => g.id === id);
      if (i >= 0) pickCrew(i);
      go(1);
    },
  });
  const crewView = h('section', { class: 'cv-view cv-crew', 'aria-labelledby': 'cv-crew-title' });
  const launchView = h('section', { class: 'cv-view cv-launch', 'aria-labelledby': 'cv-launch-title' });
  const views = [welcome, crewView, launchView];
  // The jump between views: a band of light that sweeps the screen, carrying the view's number.
  const warpNum = h('b');
  const warpLabel = h('span');
  const warpBand = h('div', { class: 'cv-warp-band' });
  const warpTag = h('div', { class: 'cv-warp-label' }, warpNum, warpLabel);
  const warp = h('div', { class: 'cv-warp', 'aria-hidden': 'true' }, warpBand, warpTag);
  const page = h('div', { class: 'cv' }, ...views, warp);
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
  requestAnimationFrame(fitBars);
  window.addEventListener('resize', fitBars);

  // ---- Moving between the views ----
  // On a desktop the views page: a turn of the wheel, a swipe on the trackpad, Page Down or the
  // footer jumps to the next view with one GSAP timeline. The window glides there, the view you
  // leave sinks back, a band of light sweeps across with the next view's number, and the next
  // view's parts rise in one after another. A view taller than the window scrolls as usual
  // until its end. On a phone, a short window, or with reduced motion, the page just scrolls.
  // Only transform and opacity move, and nothing in the page runs a CSS transition meanwhile.
  let paged = false;
  const paging = gsap.matchMedia();
  paging.add('(min-width: 901px) and (min-height: 600px) and (prefers-reduced-motion: no-preference)', () => {
    paged = true;
    html.classList.add('cv-paged');
    return () => { paged = false; html.classList.remove('cv-paged'); };
  });
  let busy = false; // a jump is under way: input waits until the window has arrived
  let jump = null; // the last jump's timeline (its entrance may still be finishing)
  let quietUntil = 0; // the trackpad's glide after a jump is not a new swipe
  let wheelSum = 0;
  let wheelAt = 0;

  /** Only the view on screen keeps its animations running (crew.css; the welcome's dispatches too). */
  function setActive(i) {
    views.forEach((v, k) => v.classList.toggle('is-active', k === i));
    welcome.cvPause?.(i !== 0);
  }

  /** How far the window scrolls to show view i: its top under the bar, or, coming up into a view
   *  taller than the window, its end. */
  function yOf(i, up) {
    const v = views[i];
    const top = window.scrollY + v.getBoundingClientRect().top - barH();
    const room = window.innerHeight - barH() - footH();
    return up && v.offsetHeight > room + 2 ? top + v.offsetHeight - room : top;
  }

  function go(i) {
    if (i < 0 || i >= views.length || busy) return;
    const from = state.at;
    const up = i < from;
    if (!paged) {
      views[i].scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'start' });
      return;
    }
    jump?.progress(1); // the last entrance, finished at once
    const y = yOf(i, up);
    if (i === from) { gsap.to(window, { scrollTo: { y, autoKill: false }, duration: 0.6, ease: 'power3.inOut' }); return; }
    const dir = up ? -1 : 1;
    const out = views[from].firstElementChild;
    const parts = [...views[i].firstElementChild.children];
    state.at = i;
    setActive(i);
    paintNav();
    warpNum.textContent = String(i + 1).padStart(2, '0');
    warpLabel.textContent = VIEWS[i].label;
    busy = true;
    html.classList.add('cv-jumping'); // the logo's SVG loops rest meanwhile (crew.css)
    const arrived = () => {
      busy = false;
      quietUntil = performance.now() + 240;
    };
    jump = gsap.timeline({
      onComplete: () => {
        gsap.set([out, ...parts], { clearProps: 'transform,opacity' });
        html.classList.remove('cv-jumping');
      },
    })
      .to(out, { y: -dir * 110, scale: 0.9, opacity: 0, duration: 0.45, ease: 'power2.in' }, 0)
      .fromTo(warpBand, { yPercent: dir > 0 ? 175 : -105 }, { yPercent: dir > 0 ? -105 : 175, duration: 1, ease: 'power2.inOut' }, 0)
      .fromTo(warpTag, { opacity: 0, y: dir * 40, scale: 0.9 }, { opacity: 1, y: 0, scale: 1, duration: 0.32, ease: 'power2.out' }, 0.16)
      .to(warpTag, { opacity: 0, y: -dir * 40, scale: 1.06, duration: 0.3, ease: 'power2.in' }, 0.56)
      .to(window, { scrollTo: { y, autoKill: false }, duration: 0.9, ease: 'expo.inOut' }, 0.06)
      .call(arrived, null, 0.96)
      .from(parts, { y: dir * 80, opacity: 0, duration: 0.65, ease: 'power3.out', stagger: 0.06 }, 0.52);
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
      if (!busy && viewGoesOn(by)) return;
      e.preventDefault();
      go(state.at + by);
      return;
    }
    if (state.at !== 1) return;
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
    gsap.killTweensOf(window);
    paging.revert();
    watch.disconnect();
    reveal.disconnect();
    html.classList.remove('cv-on', 'cv-paged', 'cv-jumping');
    window.removeEventListener('wheel', onWheel);
    window.removeEventListener('resize', fitBars);
    window.removeEventListener('hashchange', leave);
    document.removeEventListener('keydown', onKey);
  };
  window.addEventListener('hashchange', leave);
  // The footer's Autopilot switch changes how the crew works: show it here at once.
  const onControl = () => (page.isConnected ? paint() : window.removeEventListener('twingen:control', onControl));
  window.addEventListener('twingen:control', onControl);

  function paint() {
    paintCrew();
    paintLaunch();
    paintNav();
  }

  /** Back and Next in the footer: Next goes down the views, then (the step's own Next) to the Brief. */
  function paintNav() {
    const next = { 0: { label: 'Meet the crew', onClick: () => go(1) }, 1: { label: 'Ready to build', onClick: () => go(2) } }[state.at] ?? null;
    setNav({
      prev: state.at > 0 ? { label: VIEWS[state.at - 1].label, onClick: () => go(state.at - 1) } : null,
      next,
      pips: { labels: VIEWS.map((v) => v.label), at: state.at, onPick: go },
    });
  }

  // ---- View 2: Meet the crew ----
  function paintCrew() {
    const on = currentTile();
    const chosen = presetTiles.find((t) => t.id === on) ?? presetTiles.at(-1);
    crewView.replaceChildren(h('div', { class: 'cv-in' },
      h('header', { class: 'cv-head' },
        h('div', { class: 'cv-head-text' },
          h('p', { class: 'cv-kicker' }, h('b', {}, '02'), 'The crew'),
          h('h2', { id: 'cv-crew-title' }, 'Meet the crew'),
          h('p', {}, `${crews.length} crews, ${crewCount} members, orchestrated by a LangGraph graph that hands the work from one to the next. Pick a crew, see what each does, choose how it thinks.`)),
        h('div', { class: 'cv-tools' },
          h('div', { class: 'cv-tools-row' },
            h('div', { class: 'ag-segment cv-presets', role: 'radiogroup', 'aria-label': 'Preset' },
              presetTiles.map((t) => h('button', { type: 'button', role: 'radio', class: t.id === 'mock' ? 'is-mock' : null, 'aria-checked': String(t.id === on), title: t.detail, onclick: () => choosePreset(t.id) },
                icon(PRESET_ICONS[t.id] ?? 'settings-2', 15), t.name))),
            h('button', {
              type: 'button', class: 'ag-switch', 'aria-pressed': String(Boolean(data.crew.advanced)),
              title: 'Show the effort level of every agent',
              onclick: () => save({ ...data.crew, advanced: !data.crew.advanced }, data.crew.advanced ? 'Effort hidden' : 'Effort shown'),
            }, h('span', { class: 'ag-switch-track' }, h('span', { class: 'ag-switch-thumb' })), 'Advanced')),
          mockMode(data).mode === 'live' ? h('small', { class: 'cv-preset-line' }, chosen.detail) : replayChip())),
      mockPanel(),
      tabs(),
      stage(crews[state.crew])));
    enter = '';
  }

  /** The crews as tabs along one wire: the work runs left to right, LangGraph carries it. */
  function tabs() {
    return h('nav', { class: 'cv-tabs', role: 'tablist', 'aria-label': 'The crews', style: { '--n': crews.length, '--at': state.crew } },
      h('span', { class: 'cv-tabs-glider', 'aria-hidden': 'true' }),
      crews.map((g, i) => {
        const list = members.filter((m) => m.group === g.id);
        const on = i === state.crew;
        return h('button', {
          type: 'button', role: 'tab', class: `cv-tab is-${g.id}${on ? ' is-on' : ''}`, id: `cv-tab-${g.id}`,
          'aria-selected': String(on), 'aria-controls': 'cv-stage', tabindex: on ? 0 : -1, style: { '--i': i },
          onclick: () => pickCrew(i),
        },
        h('span', { class: 'cv-tab-bot' }, botHead(g.id, 'is-small')),
        h('span', { class: 'cv-tab-text' },
          h('small', {}, String(i + 1).padStart(2, '0')),
          h('strong', {}, CREW_BLURB[g.id]?.name ?? g.name),
          h('span', {}, makeupLine(list))));
      }));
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

  /** On Mock, in the header: the saved run every agent replays, and the way to change it. */
  function replayChip() {
    const { mode, scenario } = mockMode(data);
    const open = state.runsOpen;
    return h('button', {
      type: 'button', class: `cv-replay${mockProblems(data).length ? ' has-problem' : ''}`, 'aria-expanded': String(open), 'aria-controls': 'cv-runs',
      onclick: () => { state.runsOpen = !open; paintCrew(); },
    },
    h('span', { class: 'cv-replay-tape', 'aria-hidden': 'true' }, h('i'), h('i')),
    h('span', { class: 'cv-replay-label' }, h('small', {}, 'Every agent replays'), h('strong', {}, mode === 'mock' && scenario ? scenarioName(scenario) : 'Mixed saved runs')),
    h('span', { class: 'cv-replay-toggle' }, open ? 'Hide' : `${mockScenarios(data).length} saved runs`, icon('chevron-down', 14)));
  }

  /**
   * On Mock, under the header: the saved runs to pick from (one click puts every agent on it), and a
   * red alert when the saved runs no longer go together, as when one role is changed by hand.
   */
  function mockPanel() {
    const { mode, scenario } = mockMode(data);
    if (mode === 'live') return null;
    const scenarios = mockScenarios(data);
    const problems = mockProblems(data);
    if (!state.runsOpen && !problems.length) return null;
    // One saved run: its name, what it is (a station or a line) and the stages it saved.
    const stages = [['clarifier', 'Brief'], ['specWriter', 'Spec'], ['builder', 'Build'], ['simModeller', 'Sim']];
    const runCard = (x) => {
      const short = scenarioName(x.id);
      const detail = x.name.slice(x.name.indexOf(short) + short.length).trim().replace(/^[,:]\s*/, '').replace(/^\((.*)\)$/, '$1');
      return h('button', {
        type: 'button', role: 'radio', class: 'ag-run', 'aria-checked': String(mode === 'mock' && x.id === scenario && !problems.length),
        title: `${x.name}${x.other.length ? `. ${x.other.map((o) => `${o.name} replays “${o.set}”`).join('; ')}` : ''}`,
        onclick: () => useMock(x.id),
      },
      h('span', { class: 'ag-run-top' }, icon(x.kind === 'line' ? 'workflow' : 'factory', 13), h('strong', {}, short)),
      detail && h('small', { class: 'ag-run-detail' }, detail),
      h('span', { class: 'ag-run-stages', 'aria-label': `Saved: ${stages.filter(([id]) => x.own.includes(id)).map(([, label]) => label).join(', ')}` },
        stages.map(([id, label]) => h('i', { class: x.own.includes(id) ? 'is-on' : '' }, label))));
    };
    return h('div', { class: 'cv-runs', id: 'cv-runs' },
      state.runsOpen && h('div', { class: 'ag-mockbar' },
        h('div', { class: 'ag-mockbar-groups', role: 'radiogroup', 'aria-label': 'Saved Runs' },
          savedRunSections(scenarios).map((section) => h('section', { class: `ag-mockbar-group is-${section.id}` },
            h('header', { class: 'ag-mockbar-group-head' }, h('strong', {}, section.title), h('b', {}, section.runs.length), h('small', {}, section.note)),
            h('div', { class: 'ag-runs' }, section.runs.map(runCard)))))),
      problems.length > 0 && h('div', { class: 'ag-mock-alert', role: 'alert' },
        icon('triangle-alert', 15),
        h('div', {}, h('strong', {}, 'These saved runs don’t go together.'), problems.map((p) => h('p', {}, p.text))),
        h('button', { type: 'button', class: 'ag-btn is-small', onclick: () => useMock(scenario ?? scenarios[0]?.id) }, icon('rotate-ccw', 14), `All on “${scenarioName(scenario ?? scenarios[0]?.id)}”`)));
  }

  // ---- View 3: Ready to build ----
  function paintLaunch() {
    launchView.replaceChildren(h('div', { class: 'cv-in' },
      h('header', { class: 'cv-head is-center' },
        h('div', { class: 'cv-head-text' },
          h('p', { class: 'cv-kicker' }, h('b', {}, '03'), 'Ready to build'),
          h('h2', { id: 'cv-launch-title' }, 'How should the crew work?'),
          h('p', {}, 'Approve each step yourself, or let the crew run from your description to a reviewed station.'))),
      approvals(),
      totals(),
      h('div', { class: 'cv-go' },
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
          live ? `Runs on your plan without asking: about ${money(perStation)} a station at API prices.` : 'On Mock it is free: a whole saved run, start to finish.')));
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
