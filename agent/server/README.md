# The agent server

The local process behind the **Station Builder** page (`agent.html`, `src/station-builder/`: the
wizard from Yehia's `Agentic-Workflow` branch, D38; five steps since the Simulation step, D48; four in the header since D50, the digital twin opening from the notch). It runs the pipeline built so far (clarifier,
spec writer, builder, automatic checks, review loop, and for a line the simulation crew, its
experiments and the Analyst) and keeps
the crew settings (D17). The page
only shows the work and sends what you decide: it never holds a key or calls a model itself. See
`docs/architecture/STATION_BUILDER_AGENT.md`, sections 13 and 23, and D38.

```bash
npm run agent      # http://127.0.0.1:5175/agent-api; then npm run dev and open the Station Builder
```

The Vite dev server forwards `/agent-api` to it. Open http://localhost:5173/ (it forwards to
`agent.html`): `#/crew`, `#/brief`, `#/documents`, `#/build` open one step.
The page keeps the build it is on in the browser; the builds themselves stay on the server.

## The orchestrator (LangGraph, D51)

Which step runs when is decided by a LangGraph `StateGraph` (`graph.mjs`), one thread per build.
A build waits at the gate of its stage (describe, spec, build, review, done: each an
`interrupt()`); an action the gate doesn't allow gets a 409 ("Not now"). The action's step runs
in its node (clarifier, specWriter, approval, builder, reviewer, simulation), then the graph
routes again. Progress is saved in `agent/builds/<id>/graph.json`, so a restart resumes each
build at its gate. Stop goes straight to the running step.

```bash
curl -s http://127.0.0.1:5175/agent-api/graph                 # the graph as a Mermaid flowchart
curl -s http://127.0.0.1:5175/agent-api/builds/<id>/graph     # where one build waits
```

## What runs where

| Role | Runs | How |
| --- | --- | --- |
| Clarifier | a chat container per build, `twingen-agent-<id>` (1 core, 1 GB) | `sandbox-worker.mjs` inside it, kept for 10 idle minutes; the Claude session is saved in `agent/builds/<id>/claude-home` so a conversation survives a restart |
| Spec writer | the same container, one call at a time | the spec writer's own checks and repairs run in the server |
| Builder | `agent/pilot/run-pilot.sh` (4 cores, 6 GB, 45 min) | needs 7 GB of free memory; the transcript is followed live |
| Fixer and visual reviewer | `agent/review/run-loop.sh` | one review, then fixes while they help, within 6, 12 or 15 minutes, from one list of problems (`agent/review/README.md`); what the user added meanwhile gets one try before the line is joined. The line goes on with the best version when something stays open. A build waits for the user after the product, and before the line while an edit is open (`build/go-on`); `stops: false` skips both. `build/skip-review` ends the running review |
| Automatic checks | inside the build (`npm run verify`) | local, free |
| Sim modeller and Sim fixer (batch 5) | the build's chat container, one call at a time, text only | after a line passes: `agent/sim/modeller.mjs`, at most 2 fix rounds; provisional on Sonnet (not benchmarked yet) |
| Sim validator | plain code in the server; the model itself in the sandbox image with **no network** (1 core, 512 MB, 60 s) | a Mock's team-made model runs in `sim/.venv` instead; the 3D line's own run is recorded on this computer (`npm run sim -- <line> --record-3d --twin-out`) |

Only one live build or review runs at a time. Every container is the pilot's sandbox image:
offline except for api.anthropic.com, signed in with the subscription token in
`~/.config/twingen-pilot/token.env` (agent/pilot/README.md has the one-time setup).

The server brings that image up to date as it starts, in the background (`docker build`, from
Docker's cache in seconds). After a change to `package.json` or `package-lock.json` the build
reinstalls the packages and Chromium, which takes several minutes. The server keeps answering
meanwhile; a chat that arrives before the image is ready waits for the same build, and the page
says "Preparing the sandbox" until it is done.

## Saved Runs (Mock in the code, D18)

There are four saved runs: the MIU 01 sports car line, the wooden dining table line, the BMX bike line and the car wheel rim line (`OFFERED` in
mock.mjs, the first is the default). Recordings of older runs, which only the tests use, are in
`agent/server/test-data/recordings/`.

Any role can be put on **Saved Runs** in Crew: it replays a saved run from `agent/mock/` instead of
calling Claude, for free, and the real checks still run on what it replays. Mock needs no Docker
and no token, so the whole flow can be tried (and demonstrated) on any machine. (The simulation
crew on Mock needs `sim/.venv`, since its saved model is run and checked for real.) The saved runs are
listed and remade in `agent/mock/README.md`.

## Files

| Path | What it is | In git |
| --- | --- | --- |
| `agent/config/crew.json` | the crew settings, written by the Crew screen | no (per machine) |
| `agent/config/prices.json` | API prices used for every cost shown | yes |
| `agent/builds/<id>/build.json` | one build: conversation, spec revisions, build and review records, a ledger of every call with its model, effort and cost | no |
| `agent/builds/<id>/spec.approved.json` | the spec as approved, what the builder gets | no |
| `agent/builds/<id>/sim/` | a line's simulation: `round-<n>.model.py`, `model.py`, `params.json`, `twin-nominal.log.json`, `MODEL-NOTES.md`, `validation.json`; from the Simulation step, `analyst/report-<n>.json` and `results-<n>.json` (each Analyst report with the results it was checked against), `what-ifs/<mode>-<id>.json` (each result of the list with what it ran on, so it can be saved as a trial) and `logs/` (runs played in 3D, and whole shifts with their timelines, `r<rev>-<scenario>-<hash of its changes>-shift2-seed<n>.json`, no hash for the base case; `shift2` since the timeline carries each station's KPIs so far, D50) | no |
| `agent/builds/<id>/versions/v<n>/` | a version of the line being edited or kept (`versions.mjs`): `sim/` (its `model.py`, `params.json`, 3D run and validation) and `layout-diff.json` | no |
| `src/station/drafts/<line>-v<n>/` | the line files of a version while it is edited and tested; kept, they move to `src/station/generated/<line>-v<n>/` | no; kept: yes |
| `src/station/generated/<line>/sim/` | an accepted model from a live run, beside its line (`npm run sim -- <line>` finds it) | with the line |

## The API

`server.mjs` lists every route at the top. In short: `GET /health`, `GET|PUT /crew`,
`GET /stations`, `GET|POST /builds`, `GET|DELETE /builds/:id`, `POST /builds/:id/<action>`
(clarifier, spec, build and review actions; `build/sim-again` models a built line again; the
Simulation step's `sim/settings`, `sim/experiment`, `sim/what-if { changes, upgrades | saved }`,
`sim/upgrade { id, price, amount, powerKw, equipment, source | reset }` or `{ paybackLimit }`,
`sim/trial { name, notes, result | optimizer }` (one result of the list, the Optimizer's winner, or the overview without them),
`sim/optimize { settings, version }`, `sim/optimize/stop`, `sim/optimize/words { text | accept }` and
`sim/optimize/upgrade { id }` (the Optimizer), `sim/recheck { result }` (a result run again and compared),
`sim/match` (the matching report of the line in use), `sim/analyst/message`,
`sim/analyst/run` and `sim/analyst/restart`; batch 8's `sim/save { name, scenario | set }` and
`sim/forget { id }` for saved scenarios, in `simulation.mjs`; line versions, in `versions.mjs`:
`version/edit { changes | set }`, `version/request { text }`, `version/accept`, `version/reject`,
`version/undo`, `version/build`, `version/stop`, `version/test`, `version/keep { reason }`,
`version/discard` and `version/default { n, reason }`), `GET /builds/:id/sim/log?scenario=&seed=`
(a run of a scenario as a twinlog, for "Play in 3D"; only scenarios the 3D line can show),
`GET /builds/:id/sim/shift?scenario=&seed=` (batch 8: a whole shift's log and its KPIs minute by
minute, any scenario, gzipped when the page accepts it), `GET /lines/:line/sim/log` (the base
case's run of the newest build of the line with an accepted model: the twin plays it by default),
`GET /events?build=<id>` (server-sent events) and
`GET /file?path=` (screenshots and notes from run records, image and text files in the run folders only).
`view(build)` carries `simulation`: whether the step is open (`ready`) or why not, the settings
and what they come to, the what-if options, the upgrades and payback limit, the overview's
`results.json`, the results list (`whatIfs`, yours and the Analyst's), the Analyst's record, the Optimizer's form and last search (`optimizer`), the saved scenarios (`saved`) and every scenario the theatre can play or
compare (`scenarios`, each with `playable`). It also carries `versions` once a line has passed: the
default, the list, what a form can change (`options`) and the version being edited (`draft`). The
Simulation step, the documents, the trials and the 3D log all follow the default version
(`active-version.mjs`). A new action needs its line in `NODE_OF` (`graph.mjs`), or it is refused.
An action that would collide with work already running answers 409.

## Under docker compose

With Docker Desktop (Windows, macOS) `docker compose up` and `npm run agent` are all that is needed,
once the app container knows where the server is. Put this in `docker-compose.override.yml` beside
`docker-compose.yml` (compose reads it by itself; the polling is for Windows, where file changes don't
reach the container):

```yaml
services:
  app:
    environment:
      TWINGEN_AGENT_URL: "http://host.docker.internal:5175"
      CHOKIDAR_USEPOLLING: "true"
      CHOKIDAR_INTERVAL: "1000"
```

On Linux the container can't reach a server that listens on the host's 127.0.0.1. Either run
`npm run dev` on the host, or start the server on the Docker bridge address and point the dev server
at it:

```bash
TWINGEN_AGENT_HOST=172.17.0.1 npm run agent
# docker-compose.yml, service app: environment TWINGEN_AGENT_URL=http://172.17.0.1:5175
```

Never set `TWINGEN_AGENT_HOST=0.0.0.0`: anyone on the network could then start runs on your
subscription.

## The part editor

*Edit line* in the 3D view (D46, section 27 of docs/architecture/STATION_BUILDER_AGENT.md) works on any generated
line through `/agent-api/lines/<line>` (`agent/editor/`). It doesn't use the sandbox: it runs Claude
Code of this computer, with your own sign-in and without any tools. It looks for `claude` on the PATH,
in `~/.local/bin` and in the VS Code extension; `TWINGEN_CLAUDE=<path>` names another. Versions being
edited are in `src/station/drafts/`, the list of them and the log of every edit with its cost in
`agent/edits/` (both git-ignored).

Hold Shift to choose several similar parts (all belts, say) and change them with one request (D48, section 29).

"Make this gripper a suction tool" is a replacement (D47, section 28): the agent designs the new part
itself on a workbench, which takes several minutes and costs more than a change of looks. To see its work it draws
pictures with Playwright's Chromium or, without that, the Edge or Chrome of this computer; when there is
none it works by measuring alone.

## Looking at a build, and editing it

*Look at it in 3D* and *Open in 3D* on the build page open the product, each finished station and the line so far
(`GET /builds/:id/look`, `build-look.mjs`; the page is `src/station-builder/steps/look/`). What is shown is a copy in
`src/station/drafts/<line>-look-<hash>`, made again when its files change, at most 12 for a line. An edit goes through
the part editor above. On a saved run, the edited line is saved beside the original as `<line>-edited`. The part editor's setting on the Crew page counts here too: on *Subscription* an edit
uses your plan, also in a saved run.

What is saved on a saved run stays with it (`saved-edits.mjs`, `agent/mock/edits.json`): changed looks, kept versions
and the default one, and the numbers and scenarios of the Simulation page. Every later run of it loads them, also after
*Start over*. The recorded line is never written; *Play the original next time* on the build page switches them off.
Commit `edits.json` together with the lines it names in `src/station/generated/`.

To test with separate records, set `TWINGEN_SAVED_EDITS`, `TWINGEN_BUILDS_DIR`, `TWINGEN_EDITS_DIR` and `TWINGEN_CREW_FILE` (with
`TWINGEN_AGENT_PORT` for the server and `TWINGEN_AGENT_URL` for Vite). Drafts and saved lines still go to `src/station/`.

## Tests

`server.test.mjs` (in `npm test`): the crew rules, the record and transcript readers, the mock
replays through the real clarifier and spec checks, and the build stages; the line build's
simulation (its settings, the Mock answers, and with `sim/.venv` a whole replay with the real Sim
validator and "Model again"); the Simulation step (the settings and the upgrades checked by code,
which scenarios play in 3D, settling after a failure, and with `sim/.venv` the whole step on Mock:
overview, what-if, the Analyst's plan, Run it, the report and its number check, a played log).
