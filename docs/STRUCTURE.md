# Repository structure

A map of Factory MAS, folder by folder: what lives where, which page or process uses it, and
where to start reading. If you only read one section, read **"Following one request through the
code"** at the end.

```
FactoryMAS/
├── index.html              forwards "/" to the Station Builder (old ?station= / ?scene= links go to the viewer)
├── agent.html              PAGE 1 · Station Builder: the whole pipeline (src/station-builder/)
├── station.html            PAGE 2 · Station viewer: one station in 3D (src/station-viewer/)
│
├── src/                    the web app (browser code, built by Vite)
│   ├── station-builder/    the Station Builder page, grouped by pipeline step
│   ├── station-viewer/     the Station viewer page
│   ├── brand/              the Factory MAS logo: mark, badge, lockup, hero, and their animations
│   ├── engine/             the shared 3D foundation (Three.js): view, loaders, robot motion, models
│   ├── station/            every station and line: the kit, hand-written ones, generated ones
│   ├── sim/                the 3D side of the simulation: SimPy logs played on the 3D line
│   ├── part-editor/        "click a part, say how it should look": used in the Simulation step
│   ├── spec/               JSON schemas of the station and line specs, and their validators
│   ├── verify/             the automatic checks and the test address
│   └── assets/             3D models and textures the stations load
│
├── agent/                  the agents and the server that runs them (Node.js)
├── sim/                    the SimPy library and each line's simulation model (Python)
├── scripts/                command-line tools behind the npm scripts
├── results/                everything measured, and the one table made from it (README.md: how to read it)
├── tests/                  repository-level smoke test
├── public/                 files served as they are (favicon, Draco decoder)
│
├── docs/                   documentation (indexed in docs/README.md)
│
├── README.md  CHANGELOG.md  CONTRIBUTING.md  SECURITY.md     the conventional root documents
└── package.json  vite.config.js  eslint.config.mjs  Dockerfile  docker-compose.yml  vercel.json
```

Tests sit **next to the code they test** (`foo.js` + `foo.test.js`); `npm test` finds them all.

---

## The two pages

### `agent.html` → `src/station-builder/` (Station Builder)

The pipeline the user goes through. The folder is laid out like the page:

```
src/station-builder/
├── main.js                   page shell: the top bar with the five steps, routing (#/crew … #/simulation), the footer
├── station-builder.css       all of the page's styles
├── common/                   shared by every step
│   ├── api.js                the only way the page talks to the agent server (/agent-api)
│   ├── dom.js                h() element builder, icons, toasts, notices
│   ├── model.js              what the page shows, worked out from server data (no DOM, unit-tested)
│   ├── autopilot.js          "the crew works without you": takes each next step itself
│   ├── controls.js           the crew console in the footer (status, Autopilot, Start over)
│   ├── thread.js             the chat thread + composer (Clarifier, Spec writer, Analyst)
│   ├── reading.js            the "agent at work" views
│   ├── ask.js                the page's own questions: yes or no, a name, something to do first
│   ├── waiting-looks.js      looks kept in the Editor Agent that wait to be saved on Compare
│   ├── gallery.js            screenshot strips and their full-size viewer
│   ├── spotlight.js          the soft light that follows the pointer over panels
│   ├── brand.js              the badge in the top bar's medallion (from src/brand/)
│   └── bots.js               the crew bots' faces (botHead), used on every step
├── steps/
│   ├── crew/                 STEP 1 · Meet the crew, three full-screen views: crew-view.js (the page, views 2 and 3, saving,
│                             the GSAP jump between views), hero.js + hero.css (view 1: the mark as headquarters, the crews
│                             around it as departments), crew-bay.js (one crew's agent cards), crew.css (the views, the
│                             crew tabs, Ready to build, the fly layer the shared pieces travel in)
│   ├── brief-to-build.js     STEPS 2–4 for one build: Brief, Documents and Build, on the server's build record
│   ├── documents/            STEP 3 · spec-cards.js (the spec in tabs), spec-writing.js (while it is written), line-docs.js (a line's documents), check-notices.js (what the checks found, in plain words, with "Try to fix again" and "Tell it how"), line-sketch.js / line-plan.js (the whole line from above)
│   ├── build/                STEP 4 · run-view.js (one station: build, checks, review), line-build-view.js (a line, station by station)
│   └── simulation/           STEP 5 · sim-view.js (the frame: the line's name on its sign, the places, the notices), places.js (the way between them), workspace.css, improve.css, art.js (the drawings).
│                             Line: line-home.js, line-stage.js (the line in 3D at its top; it lends its picture to the 3D view), kpi-cards.js (the four figures), station-dials.js (Station Analysis: a dial for each station), line-map.js (a station's picture and its shift as a bar), why-charts.js (Line Analysis) · Improve: improve-view.js, lab.js (change it yourself: the workbench), bench-values.js (its sliders),
│                             analyst-view.js, report-view.js, report-model.js and report.css (its report), optimizer.js and search-chart.js (the Optimization Search) · Compare, the only place a change is saved: compare-view.js, compare-figures.js (the full table), compare-parts.js (what folds), compare.css · config-shelf.js (My configurations, at the foot) ·
│                             Versions: edit-line.js · Settings: settings-view.js · 3D view, full screen: theatre-room.js (the room), sim-theatre.js (what plays, on one clock),
│                             theatre-view.js (one 3D view; two are the split), theatre-numbers.js, theatre-timeline.js, theatre.css, shift-data.js (whole shifts, kept).
│                             Their logic, unit-tested: workspace-model.js, sim-model.js, lab-model.js, optimizer-model.js, theatre-model.js, versions-model.js,
│                             source-model.js · editor-hud.js (the Part editor's HUD)
└── test-data/                saved server responses the tests read
```

### `station.html` → `src/station-viewer/` (Station viewer)

One built station or line in 3D, with Start / Reset / Speed and the live read-out, CAD or Holo
view, Studio or Factory hall. Two uses:

- **People**: the Build step links an accepted station here (`/station.html?scene=<id>`).
- **The pipeline**: the automatic checks (`npm run verify`, run by the Builder in its sandbox and by
  the reviewer's screenshot step) open `/station.html?station=<id>&t=<s>&cam=<view>`. The clock is
  held and moved by the harness through `window.__station` (see `src/verify/TestAddress.js`).
  **Changing this page changes what the Builder and the Reviewer see**: keep the test address working.

```
src/station-viewer/
├── main.js        builds the 3D view, opens the scene through src/station/BuiltInScenes.js, frame loop
└── viewer.css     the page's styles (bar, run panel, empty state, loading cover)
```

---

## Shared browser code

### `src/brand/`: the logo
`mark.js` draws the logo as SVG: `mark()` (the hexagon cell with three linked agents round a gear),
`badge()` (mark + "FACTORY MAS"), `lockup()` (mark + wordmark, for a bar) and `hero()` (the big one
with orbiting agents). `brand.css` holds every animation; `public/favicon.svg` is the static icon.

### `src/engine/`: the 3D foundation
Plain Three.js plumbing both pages and the stations build on. Nothing in here knows about agents.

| Folder | What it holds |
|---|---|
| `scene/` | renderer, camera, lights, the CAD / **Holo** view (`HoloView.js`: what hides a robot or the product fades), Studio / **Factory hall** (`EnvironmentManager.js`, `FactoryHall.js`), floor fitting, selection outline, viewport picking |
| `loaders/` | `ModelLoader.js` reads GLB, STEP/IGES (through the OpenCascade worker), STL, OBJ… |
| `motion/` | `Rig.js` (how a robot's joints are described), `InverseKinematics.js` (reach a point), `MotionPlayer.js` |
| `rigs/` | ready-made rigs for the ABB robot the stations use |
| `models/` | `ModelTemplates.js`: load a model once, hand out copies with their rig and animations |

### `src/station/`: every station and line

| Path | What it is |
|---|---|
| `kit/` | **the station kit**: the building blocks every generated station must use (conveyors, robots, ports, step sequencer, control panels…). `kit/HANDBOOK.md` is what the Builder agent reads. What the program adds to a line without an agent is here too: the same station several times side by side (`MachineGroup.js`, its places and lanes in `GroupLayout.js`), the reject gate with its bin (`RejectGate.js`) and a machine's own speed (`StepPace.js`). |
| `generated/<slug>/` | **stations and lines the Builder agent wrote**. A line has `line/`, `product/` and one folder per station. Generated code may import only `kit/`, its own folder and `three` (`importRules.js`, checked by `npm run check:imports`). |
| `examples/` | small reference stations the Builder copies patterns from (an arm, a pick-and-place cell, a demo line with its product) |
| `printer-line/` | the hand-written 6-station 3D printer assembly line (ST2's spec is the pilot's test case) |
| `station-1/` `station-2/` `station-3/` `factory/` | the hand-written lubricant line: filling, case packing, palletizing, and the whole factory |
| `registry.js` | finds every `manifest.js` at start-up: the list of all stations and lines |
| `BuiltInScenes.js` | opens one scene and runs it (Start, Reset, Speed, read-out); used by the viewer and the checks |
| `LoadingScreen.js` | the cover shown while a scene is built |
| `drafts/` | versions of a line being edited, by the Part editor or in Edit line (git-ignored) |

### `src/sim/`: the 3D side of the simulation
SimPy (in `sim/`) says how a line **performs**; this folder makes the 3D line **show** it.
`ShiftStage.js` (the theatre's 3D stage), `ShiftPlayer.js` / `SimLineDriver.js` (play a SimPy log
on the 3D stations), `TwinRecorder.js` (record what the 3D line does, in the same log format),
`conformance.js` (SimPy vs 3D: do they match?), `headless.js` (run a line in Node, no browser),
`twinlog.schema.json` (the shared event-log format), `improvement-groups.js` (which improvement is
tuning, better equipment or an extra machine; the page, the server and the scripts share it).

### `src/part-editor/`
Click a part of a line in Line Edits and say how it should look; the Editor
agent changes it and saves a new version of the line. `PartEditor.js` is the controller;
`editorApi.js` talks to `agent/editor/` through the server.

### `src/spec/` and `src/verify/`
`spec/`: the JSON schemas of a station spec and a line spec, and the validators the Spec writer,
the server and the page all use. `checkMovement.js` walks the product through a station's steps
and finds what can't physically happen; `timetable.js` says the same steps in plain words. `verify/`: `StationChecks.js` (automatic checks: names, triangle
budget, the line finishes its run…), `SpecChecks.js` (a spec's code-checkable acceptance
criteria), `TestAddress.js` (the `?station=` address and `window.__station`).

### `src/assets/`
The ABB IRB 6760 robot (`robot.glb`), the STEP file station 3 wraps, and two textures.
`AssetRegistry.js` lists the models the stations load by id.

---

## `agent/`: the agents and their server

One folder per **agent role**, each with its prompt (`*.md`), its code and its tests. The prompts
are read by the code at run time: keep their names and places.

| Folder | Role | Start reading |
|---|---|---|
| `server/` | the **agent server** (`npm run agent`): HTTP API under `/agent-api`, the LangGraph orchestrator (`graph.mjs`), the build pipeline (`pipeline.mjs`, `line-build.mjs`), the simulation step (`simulation.mjs`), line versions (`versions.mjs`), sandboxes, spend | `server/README.md` |
| `clarifier/` | **Clarifier**: chat that turns a description into a brief (`CLARIFIER.md`) | `clarifier/README.md` |
| `spec-writer/` | **Spec writer**: brief → station spec / line spec (`SPEC_WRITER.md`, `LINE_SPEC_WRITER.md`) | `spec-writer/README.md` |
| `pilot/` | **Builder**: Claude Code in an offline Docker sandbox writes the station (`PROMPT*.md`, `run-pilot.sh`) | `pilot/README.md` |
| `review/` | **Visual reviewer** and **Fixer**: judge screenshots against the spec, fix, repeat (`REVIEWER.md`, `FIXER*.md`) | `review/README.md` |
| `line-builder/` | plain code that lays out a line's files and its review criteria, writes a version's files (`version-files.mjs`) and the team's inspection station (`inspection-station.mjs`) | – |
| `sim/` | **simulation crew**: Sim modeller / fixer (`modeller.mjs`, `prompt.mjs`), the plain-code Sim validator, the **Analyst**, the Optimizer's settings (`optimizer.mjs`; the search is `sim/twinsim/optimize.py`, its genetic algorithm `search_nsga2.py`); the one format for a change to a line (`changes.mjs`) and the matching report over documents, params, SimPy run and 3D (`layout-diff.mjs`); where a result came from (`source.mjs`); two tests that everything Improve offers can be built, on every line (`buildable.test.mjs`), and that a faster machine is faster in 3D (`played-speed.test.mjs`); the evaluation's plain code (`evaluate.mjs`, `accuracy.mjs`, `results-table.mjs`) | – |
| `editor/` | **Part editor** agent: one sentence about one part → a new version of the line | – |
| `mock/` | saved runs every role can replay for free (**Mock** in step 1) | `mock/README.md` |
| `config/` | `prices.json` (model prices); `crew.json` is this machine's crew choice (git-ignored) | – |
| `builds/` `edits/` | this machine's builds and edit history (git-ignored) | – |

## `sim/`: the SimPy library (Python)

`sim/twinsim/` is the fixed library every line model is written on (blocks, recorder, KPIs,
experiments, lint; `HANDBOOK.md` is what the Sim modeller reads). `sim/models/<line>/` holds one
line's `model.py` and `params.json`. Tests in `sim/tests/` (`npm run test:sim`). Details:
`sim/README.md`, the log format in `sim/FORMAT.md`, the KPIs in `sim/KPIS.md`.

## `scripts/`

| Script | npm script | What it does |
|---|---|---|
| `verify-station.mjs` | `npm run verify -- <id>` | opens stations at the test address in headless Chromium, screenshots, runs every check, writes a report |
| `check-imports.mjs` | `npm run check:imports` | generated code imports only what its folder allows |
| `check-product.mjs` | `npm run check:product` | a line's product passes its checks before stations are built on it |
| `sim.mjs` | `npm run sim` / `npm run test:sim` | the simulation from the terminal |
| `layout-diff.mjs` | `npm run layout-diff -- <line>` | counts where a line's documents, params, SimPy run and 3D line differ |
| `record-trial.mjs` | `npm run trial -- <line>` | keeps a run in `results/trials/`; `--check <file>` runs one again and compares |
| `improve.mjs` | `npm run improve -- <line>` | the line as it is, tuned, with an upgrade, and both, twice on fresh shifts |
| `benchmark-search.mjs` | `npm run benchmark-search` | the genetic algorithm beside random search and TPE, on three lines (`sim/benchmark_search.py`, `benchmark_report.py`). By hand: `sim/benchmark_parameters.py` (the algorithm's own numbers and its stopping rule) and `sim/trace_search.py` (one search written down) |
| `trace.mjs` | `npm run trace -- <line>` | follows one version, or one change, through every stage |
| `scalability.mjs` | `npm run scalability` | lines of 3 to 24 stations: run times, wrong links, misplaced stations |
| `robustness.mjs` | `npm run robustness` | a fixed set of wrong and right inputs (`robustness-cases.mjs`) through the checks |
| `accuracy.mjs` | `npm run accuracy` | a generated line against a published one |
| `compare-trials.mjs` | `npm run compare-trials` | two kept results, measure by measure |
| `results-table.mjs` | `npm run results-table` | everything in `results/` as one table |

## `docs/`

| Folder | What goes there |
|---|---|
| `docs/README.md` | the index of all documentation |
| `docs/STRUCTURE.md` | this file |
| `docs/RUBRIC_CHECK.md` | the project against the course's criteria: met, partly, missing, with the evidence |
| `docs/architecture/` | how the system is designed: the Station Builder design record (decisions D1–D52), the project overview, the stations' technical notes |
| `docs/planning/` | plans and roadmaps (the simulation plan, the roadmap) |
| `docs/changes/` | records of larger changes, one file each, newest first by date |
| `docs/archive/` | plans for features that were removed (kept for reference, local only) |
| `docs/media/` `docs/design/` | pictures used by the docs |

Documentation that belongs to one folder stays in that folder (`agent/*/README.md`,
`sim/README.md`, `src/station/kit/HANDBOOK.md`): it is found where the code is.

---

## Following one request through the code

1. The user types a description in **Brief** → `src/station-builder/steps/brief-to-build.js` →
   `common/api.js` → `POST /agent-api/builds/<id>/…` → `agent/server/server.mjs`.
2. The orchestrator (`agent/server/graph.mjs`) routes it to the **Clarifier** node →
   `agent/clarifier/` (prompt `CLARIFIER.md`), then the **Spec writer** → `agent/spec-writer/`.
3. The user approves the spec (`steps/documents/spec-cards.js`); the **Builder** runs
   `agent/pilot/run-pilot.sh`, which writes `src/station/generated/<slug>/` with the kit
   (`src/station/kit/`) and checks itself with `npm run verify` → **`station.html`** test address.
4. The **Reviewer / Fixer** loop (`agent/review/`) judges screenshots taken the same way.
5. For a line, the **simulation crew** (`agent/sim/`) writes `sim/models/<line>/model.py`; the
   validator compares it with the 3D line (`src/sim/conformance.js`). The **Simulation** step
   (`steps/simulation/`) shows the results and plays shifts on the 3D line (`src/sim/ShiftStage.js`).
