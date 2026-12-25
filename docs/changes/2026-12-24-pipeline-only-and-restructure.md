# 2026-12-24 · Pipeline only, and a clearer repository

**In short:** Factory MAS is now one product, the Station Builder pipeline (Crew → Brief →
Documents → Build → Simulation). The old home page (the Machine and Scene tabs, the drag-and-drop
scene editor, model import) is gone. A small **Station viewer** takes over the one job of that page
the pipeline depends on. The code and the docs are regrouped so the folder names say what is
inside. Where everything is now: [../STRUCTURE.md](../STRUCTURE.md).

---

## 1. The home page is removed

### What the user sees

| Before | Now |
|---|---|
| `/` opened the 3D app: Machine tab (one model, joints, animations, Reach, GLB export) and Scene tab (built-in scenes, "New scene", drag and drop, DXF floor plans, programs, physics, `.dtscene` files) | `/` opens the **Station Builder** (`/agent.html#/crew`) |
| A built station was "in the app under Scene" | The Build step links an accepted station straight to the **Station viewer** (`/station.html?scene=<id>`) |
| The Station Builder logo linked back to the 3D app | It goes back to step 1 (Crew) |
| `/?station=…` and `/?scene=…` opened the 3D app | They still work: `/` forwards them to `/station.html` |

### Why the Station viewer exists

The pipeline used the old home page in one hidden but essential way: the **test address**. The
Builder (in its sandbox) and the reviewer's screenshot step run `npm run verify`, which opens a
station in headless Chromium at `/?station=<id>&t=<s>&cam=<view>`, holds its clock, takes
screenshots and reads the station's live read-out. Removing the page outright would have broken
every build and every review.

`station.html` (`src/station-viewer/`) keeps exactly that: the shared 3D view, CAD / Holo,
Studio / Factory hall, the run panel (Start, Reset, Speed, read-out) and `window.__station`.
`scripts/verify-station.mjs` now opens `/station.html?station=…`. Nothing in it edits a scene.

### Removed code

| Removed | It was |
|---|---|
| `src/main.js`, `src/style.css`, the old `index.html` body | the 3D app's shell, its 3 200 lines of styles and its markup |
| `src/app/` | `MachineTab.js`, `SceneTab.js` |
| `src/studio/` (except three files kept in `src/engine/`) | the drag-and-drop scene editor: catalog, programs, physics, DXF floor plans, scene documents and bundles |
| `src/ui/` | the Machine tab's panels (joint setup, animation setup, Reach, asset picker, menus) |
| `src/scenes/` | scene files saved from the editor |
| `src/assets/ImportStore.js`, `db.js` | imported models kept in the browser |
| `src/engine/motion/RigStore.js`, `AnimationExport.js`, `surfaceAnalysis.js`, `rigs/abbIrb6730s.js` | saved user rigs, animated GLB export, joint-axis detection: Machine tab only |
| 6 models (≈ 160 MB): depalletizer, item picker, Unitree humanoid, robotic arm, forklift, the KayKit person | models for the Machine tab and the scene catalog; no station uses them |
| `src/assets/twingen-*.png`, `TWINGEN.png` | the old logo |
| `scripts/check-floor-plan.mjs`, `docs/samples/sample-hall.dxf`, `npm run check:floor-plan` | the scene editor's DXF test |
| the `save-scenes-to-project` plugin in `vite.config.js` | the scene editor's "Save to project" |
| `docs/media/machine.jpg`, empty `docs/api|diagrams|meetings` | a picture of the removed tab; placeholder folders |

### Kept, and why

- **All stations and lines** (`src/station/`: kit, examples, hand-written lines, generated ones):
  the Builder reads the kit and copies the examples; the simulation plays generated lines.
- **`ModelTemplates.js`, `mergeStatic.js`, `SelectionHighlight.js`** (from the studio, now in
  `src/engine/`): station 3 and the factory load the ABB robot through ModelTemplates, and the Part
  editor outlines the chosen part with SelectionHighlight.
- **The ABB IRB 6760 model** (`src/assets/robot.glb`) and its rig: station 3 and the factory use it.

### Small behaviour changes

- Robots now always load with their built-in rig. Before, a rig saved in the Machine tab could
  silently replace the rig a station was written against.
- The Part editor no longer remembers a "last scene" for the removed Scene tab.

## 2. The repository is regrouped

### Code

| Before | Now | Why |
|---|---|---|
| `src/agent-ui/` (29 files, flat) | `src/station-builder/` with `common/` and `steps/crew/`, `steps/documents/`, `steps/build/`, `steps/simulation/` | named after the page; the folders follow the five steps on screen |
| `src/agent-ui/new-view.js` | `src/station-builder/steps/brief-to-build.js` | it renders steps 2–4; "new" was a leftover of the old `#/new` route |
| `src/agent-ui/agent.css` | `src/station-builder/station-builder.css` | named after its page |
| `src/scene/`, `src/loaders/`, `src/motion/`, `src/rigs/` | `src/engine/scene/`, `…/loaders/`, `…/motion/`, `…/rigs/` | one home for the 3D plumbing, apart from product code |
| `src/studio/ModelTemplates.js`, `mergeStatic.js` | `src/engine/models/` | |
| `src/studio/SelectionHighlight.js` | `src/engine/scene/SelectionHighlight.js` | |
| – | `src/station-viewer/` | the new viewer page |
| – | `src/brand/` | the logo (added in the rebrand) |

Unchanged on purpose: `src/station/`, `src/sim/`, `src/spec/`, `src/verify/` and all of
`agent/`. Agent prompts, the kit handbook, the import rules of generated code and the sandbox
exclude lists name these paths; moving them would change what the agents are told.

### Documentation

| Before | Now |
|---|---|
| `SimPlan.md`, `ROADMAP.md` at the root | `docs/planning/` |
| `docs/STATION_BUILDER_AGENT.md`, `docs/PROJECT_OVERVIEW.md`, `docs/STATIONS_TECHNICAL.md` | `docs/architecture/` |
| `docs/SIMPY_INTEGRATION.md`, `docs/LUBRICANT_LINE.md` (local only) | `docs/planning/` (still local only) |
| `docs/IK_PLAN.md`, `docs/SCENE_PLAN.md` (local only, about removed features) | `docs/archive/` (still local only) |
| – | `docs/README.md` (index), `docs/STRUCTURE.md` (the map), `docs/changes/` (this file) |

At the root stay only the files tools and GitHub look for there: `README.md`, `CHANGELOG.md`,
`CONTRIBUTING.md`, `SECURITY.md`, and the config files. Every reference to a moved file or folder
(code comments, prompts, schemas, READMEs) was updated.

## 3. How this was checked

- `npm run lint`: clean (one unused import in the untracked `scripts/save-dining-table-mock.mjs`,
  not part of this change).
- `npm test`: 40 files, 625 tests pass (the removed code took its own tests with it).
- `npm run build`: the three pages build.
- `npm run verify -- printer-st1`: passes through the new `station.html` test address (screenshot,
  read-out, 9 spec checks). `toy-car-line-sonnet` and `station-3` give the **same** results as on
  the last commit before this change (their open findings are not caused by it).
- In a browser: `/` → Station Builder; `/?scene=…` → Station viewer; the viewer runs a line,
  switches to Holo and shows an empty state with no station; the Simulation step's 3D theatre
  plays a shift with no console errors.

## For teammates with open branches

Imports from `src/agent-ui/…`, `src/scene/…`, `src/loaders/…`, `src/motion/…`, `src/rigs/…` need
the new paths above. Anything that used the Machine or Scene tab is gone; open the Station viewer
(`/station.html?scene=<id>`) to look at a station.

## Later the same day: Meet the crew, redesigned as three views

Step 1 is now three full-screen views, one under the other, that snap into place as you scroll.
The footer's **Next** follows the view on screen: *Meet the crew* → *Ready to build* → *Next: Brief*.
Its pips jump straight to a view. The way to the Brief comes only after the crew, so the crew can't be
skipped from the welcome.

1. **Welcome** (`steps/crew/hero.js`, `hero.css`). The Factory MAS mark sits in a core of turning
   rings in the middle of a tilted orbit. The crews circle it as their bots, and each beams pulses
   into the core. A crew in front grows and passes over the core; one behind dims and passes under
   it. Hovering a crew stops the orbit, and clicking it opens that crew in view 2. Under the orbit:
   the headline, a one-line pitch, the journey (Describe → Spec → Build in 3D → Review → Simulate)
   with a light running along it, and **Meet the crew**.
2. **Meet the crew** (`crew-view.js`, `crew.css`). One crew at a time: four tabs (bot, name, what
   it is made of) with a lit plate gliding to the chosen one. ← and → also change the crew. The
   crew's stage shows what it takes **In** and hands **Out**, then its agent cards. Each card now
   has a short line saying what the agent does (`TAGLINE` in `crew-bay.js`). Every setting is still
   there: preset, Advanced (effort), and each agent's model and Runs on. On Mock, the saved runs
   fold into one chip in the header and open into the same run cards as before.
3. **Ready to build**: approve each step or Autopilot, the machine checks (Docker, sandbox,
   memory), what was spent, and **Describe your factory →**, which opens the Brief.

Also:

- `botHead` moved from `crew-view.js` to `common/bots.js`, since four other steps draw the bots.
- The old walkthrough (the stage pages, roster, "How a station gets built" strip, crew bay header,
  makeup chips) is gone, along with its styles in `station-builder.css`.
- Each view fits a 1440×900 window (the Scene crew, with five cards, is about 25px over).
  Checked at 1920, 1440, 1280, 820 and 390 px wide with no sideways scroll. Reduced motion shows
  every view still, with no snapping.

## Last pass: departments, no Pipeline crew, GSAP jumps, and the lag fixed

**Welcome, redrawn as a company** (`hero.js`, `hero.css`). The orbit is gone. The Factory MAS mark
is now headquarters in the middle (an orchestrator tag under it was later dropped). The three crews sit around
it as departments: Spec on the left, Scene below, Simulation on the right. Each department card
shows its bot, its name ("Department 01"), what it does, and its **team**: one avatar per member
(AI agents solid, plain-code checks dashed) and a count such as "4 AI agents · 1 check". One
avatar at a time lights up as "at work". Dashed spokes join headquarters to each department, and
dashed arrows show the work going Spec → Scene → Simulation. Now and then a spark leaves
headquarters down a spoke. The lines are drawn from where the cards really are (again on resize,
never per frame). Clicking a department still opens that crew in view 2. Under 1000px the
departments sit in a row under headquarters; on a phone they stack.

**The Pipeline is no longer a crew.** It was shown as a fourth team of agents, but it is the
LangGraph graph that hands the work between the crews: plain code with nothing to set. So
`crew-view.js` shows only the three crews (`group 'running'` is left out), `pipelineView` is gone
from `crew-bay.js`, and its styles (`.ag-pipeline`, `.ag-module`, `.ag-ledger`) are gone from
`station-builder.css`. LangGraph is named on headquarters and in Meet the crew's lede ("3 crews,
11 members, orchestrated by a LangGraph graph that hands the work from one to the next").
No setting was lost: the Pipeline had none.

**Jumping between the views** (`crew-view.js`, GSAP 3 with `ScrollToPlugin`, added to
`package.json`). On a desktop (at least 901px wide and 600px tall, without reduced motion) the
views page. A turn of the wheel, a trackpad swipe, Page Down/Up, Space, ↓/↑, the footer's
Back/Next, the pips and the department cards all use one timeline. (The first version was only a
band of teal light with the next view's name sweeping the screen while the views faded; it read
like a slide change. The band is still there, now under the pieces that travel below.)

The move is one continuous shot: nothing goes blank and no title card comes up. Pieces the two
views share travel between them as copies in a fixed layer on `<body>` (`.cv-fly`), while the
window glides (`power3.inOut`, 0.95s):

- Welcome ↔ Meet the crew: each department card flies to its crew tab and turns into it (the card
  fades as the tab appears on the same path). The mark at the centre docks into the medallion in
  the top bar, which gives a small bounce as it arrives; going back up it comes out again.
- Meet the crew ↔ Ready to build: each crew's robot lifts off its tab, swells and tilts on the
  way, and settles into a new "3 crews ready" pill beside the launch button.
- Around them, the rest moves with depth: the rows you leave run ahead of the scroll (the lower
  ones further), and the next view's rows rise in behind it one after another.
- A pip jump from Welcome to Ready to build (or back) shares no pieces, so it uses only the depth
  move.
- Under it all, the signpost: a band of light crosses the screen the way you go, and in it the next
  view's number rolls over from the last one like a counter (01 → 02), its name rising under it.
  It sits over the bars and the flying pieces, and the band crosses the whole window.

Input waits until the window arrives (about 1s), and
the glide a trackpad keeps sending after a swipe is not read as a new one, so one swipe moves
exactly one view. A view taller than the window (the Scene crew at 900px high) scrolls normally
to its end before the next jump. Something that scrolls by itself (a list, a menu) keeps the
wheel. On a phone, a short window, or with reduced motion, the page simply scrolls. CSS
scroll-snap is gone.

**Why the page was laggy, and what fixed it.** Measured in Chromium at 1440×900, idle on each view
for 3s, and over six jumps:

| | Before | After |
| --- | --- | --- |
| Welcome, idle | 38 fps, 65 of 113 frames over 20ms, worst 67ms | 60 fps, 0 slow frames |
| Meet the crew, idle | 60 fps, a style recalc every frame (163ms) | 60 fps, style 37ms |
| Ready to build, idle | 60 fps, style 178ms | 60 fps, style 23ms |
| Six jumps | (no jumps before) | 60 fps, 0 to 1 slow frames of about 470, on a quiet machine |

The causes, each fixed:

1. **The orbit ran a JavaScript loop that wrote styles every frame**, and a satellite's
   box-shadow transition restarted every frame. The new welcome has no loop: everything that
   moves is a CSS or Web Animations loop on `transform` and `opacity`, which the compositor runs.
2. **Full-screen backgrounds were animated** (star fields and the floor sliding by
   `background-position`, blurred blobs drifting). These repaint the whole screen each frame.
   The backgrounds are now still.
3. **Layout-property animations**: the journey's light animated `left`, its stops animated colours
   and shadows, the cue and the go button animated shadows, and the go button turned a conic
   border through an `@property` angle. All of these now move only transform or opacity: the
   light is a band sliding inside the track, the stops light up with an overlay, and the button
   sends out a ring.
4. **Views off screen kept animating.** Now only the view on screen runs its loops
   (`.cv-view:not(.is-active)` pauses the rest, and the welcome's sparks pause too).
5. **The top and bottom bars blurred what was behind them** (`backdrop-filter`). That blur is
   recomputed every frame anything moves under it, and it was the biggest cost during a jump
   (23 slow frames of 451 with it, 3 without). On this page the bars are opaque instead.
6. **`:has()` rules on `html` and `body`**, which the browser re-checks on every change, are
   replaced by classes the page sets (`html.cv-on`, `html.cv-paged`) and removes when you leave.
7. **The logo**: its agents' cores blinked by changing the circle's radius (geometry, so a layout
   every frame); they now swell by scale. The logo's loops also pause during a jump. Animations
   inside an SVG can only run on the main thread, so the logo still costs a little each frame
   (about 7% of the main thread at idle); it no longer drops frames.

## Follow-up: the title line, the signpost back, and setting up the crew

- **Welcome.** The "LangGraph orchestrator" tag under the mark is gone (the lede of Meet the crew
  still names LangGraph). The line over the mark, *Intelligent Multi-Agent Factory Simulation*,
  is now the page's title: a glass pill with a beam of light running round its rim (a conic sweep
  turning behind the glass, transform only), the words in the display font with *Multi-Agent* lit
  in a teal gradient, and a sheen crossing them every few seconds. On load the words blur in one
  after another (GSAP, once). (A first try, a mono line between two hairlines that decoded from
  noise, was dropped.) On a phone the words wrap inside the pill.
- **The signpost** is back in the move between views (see above), with the number rolling over.
  It sits over everything (the bars and the flying pieces included, so nothing hides it), and its
  band enters at one edge of the window and leaves by the other at an even pace, one sweep across
  the whole page.
- **Meet the crew is now a setup.** Its heading is *Set up your crew*, and the lede says what to
  do: choose the model behind every agent, crew by crew. Each crew tab says **Checked** once it was
  opened there, or **To check** with a waiting amber dot; a meter by the kicker counts them ("1 of
  3 crews checked", one segment a crew). Until all are checked, the footer's Next is *Next: Scene
  crew* (the next crew still to check) instead of *Ready to build*. Nothing is blocked: the wheel
  and the pips still go on, and on Ready to build the crews pill then reads "2 of 3 crews
  checked" with the unseen crew's bot greyed out and a link back to it (*Check the Simulation
  crew*). What was opened is kept for the session (`twingen.agent.crewSeen`), and Start over
  clears it.
