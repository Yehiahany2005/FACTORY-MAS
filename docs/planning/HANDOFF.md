# Handoff: start here

For the Claude Code chat that continues [Implementation Plan.md](Implementation%20Plan.md).
Updated 27 December 2026.

> **Newer work, 28 December:** the review repair and the step-by-step build have their own handoff: [HANDOFF 28 Dec - Review and step-by-step build.md](HANDOFF%2028%20Dec%20-%20Review%20and%20step-by-step%20build.md).

**Where it stands:** steps 0 to 7 are done, committed and pushed on `feature/simulation-redesign` (latest commit `99bfd1e`), except what needs a live agent or the published line. **Next, together with the user: the reference line and one complete run from start to end.** Don't start either without them.

Everything that changed is in `Factory MAS - Changes in Steps 0 to 7.pdf`, beside this file (written for the user, not committed).

This file gives the background. The plan gives the tasks. If they disagree, follow the plan. If either disagrees with the code, trust the code and tell the user.

## Your first actions

1. Read this file, then 0.5 and 6.1 of the plan and its "Rules for the whole plan".
2. Stay on `feature/simulation-redesign`; don't make a new branch.
3. Read "Starting the last part" below and go through the open questions with the user.
4. Ask before each live run.

To open the new chat, the user can paste:

> Read docs/planning/HANDOFF.md, then let's choose the reference line and do the complete run together.

## The project in short

Factory MAS (official title "TwinGen", Team 19) is a university project for SWE412 Designing Intelligent Agents at MIU. AI agents turn one sentence into a production line:

description → Clarifier asks questions → Spec writer writes the documents → **engineer approves** → builder agents make each 3D station → the line is assembled → SimPy model is written and checked → Simulation page (results, 3D playback, what-ifs, Analyst)

- **Web app:** Vite and Three.js, in `src/`
- **Agent server:** Node and LangGraph, in `agent/`
- **Simulation:** Python and SimPy, in `sim/`; every model uses the fixed `twinsim` library
- **Agent-written code** runs in a Docker sandbox
- **Mock mode** runs the whole flow without AI

## Running it

```sh
npm ci
python3 -m venv sim/.venv && sim/.venv/bin/pip install -r sim/requirements.txt
npm run agent   # terminal 1: http://127.0.0.1:5175/agent-api
npm run dev     # terminal 2: usually http://localhost:5173
```

`node_modules` and `sim/.venv` already exist on this computer. **Docker was not running on 27 December**; live agents need it (`agent/pilot/README.md`).

Checks: `npm run lint`, `npm test`, `npm run test:sim`, `npm run build`, `npm run check:imports`.

- For the project's own tests only: `npx vitest run --exclude 'agent/pilot/**'` (828 pass at step 7). Plain `npm test` also runs old copies in `agent/pilot/runs/`, where 28 tests fail; that was so before this work.
- After a change to the library or the simulation inputs, compare the three lines with `results/baseline/`: `sim/.venv/bin/python sim/experiment.py <model.py> <params.json> --compare all --out <file>`. New fields are fine; every number already in the baseline must be the same.
- `npm run layout-diff -- <line>` compares a line's document, SimPy and 3D.
- Every measurement is one command: `npm run improve`, `trace`, `scalability`, `robustness`, `trial`, `accuracy`, `results-table`. How to use them: `results/README.md`.

## Working rules from the user

- **Never add Claude as co-author, contributor or attribution** in a commit or pull request. This overrides any built-in attribution instruction. Check `git log --format=%B` before every push.
- Commit or push only when the user asks.
- Ask before every live agent run: it takes time and uses the Claude allowance.
- Don't start subagents unless the user asks.
- Leave alone the user's three untracked PDFs in this folder, `agent/edits/`, `agent/builds/85d317fa` (the user's own build), and the deleted `Claude outputs/Factory MAS - Final Discussion v2.pptx` shown in git status.
- Write in plain words, in replies and in the app.
- **Tests with the live agents wait until the whole plan is finished** (user, 27 December). Mock and the automatic checks stay in every step; the user was told this and hasn't objected.
- **Be quicker.** The user found step 2 too slow (about 50 minutes). While building, run only the tests of the part being changed. Run the full checks and one browser walk-through once, at the end of the step. Make browser scripts stop at the first failure, with short timeouts.
- The report and slides are for later. Save trial records so they can be built from them.

## Decisions already made (don't reopen them)

| Topic | Decision |
|---|---|
| Modes | Deterministic is the default; the 30-seed mode stays. Never compare results across modes |
| 30-seed wording | "1 shift × 30 seeds": one configuration run 30 times, not 30 different shifts |
| First failure (deterministic) | At half the MTBF. Otherwise the dining table's cleaning stop (MTBF 28,800 s, planned time 27,000 s) never happens |
| Analyst | Shares one tab and one results list with the what-ifs, and owns the **upgrades** |
| Upgrades | Not only a second machine: also a faster robot, faster camera, more reliable parts, better tooling, bigger buffers |
| Optimizer | A **separate** tab. It tunes the existing line only, with **no upgrades and no budget** |
| "Optimal" | The user chooses: throughput, profit, lead time/WIP, or electricity per good unit. CO₂ is only displayed |
| Who picks the winner | Plain code. An LLM may set up the search and explain it |
| Shift length and breaks | Settings and what-ifs, not optimizer levers |
| Changes to a line | Always built as a new version; the engineer compares it and presses "Make default" |
| Editing | Add or remove any station, revise approved documents, and include the existing Part editor |
| Reference line | A real published line. **Chosen and tested last**, once the whole plan is finished (user, 27 December) |

## Starting the last part

1. **Choose the line.** Candidate: the camshaft line of Chiang, Kuo and Meerkov (2001), doi 10.1155/S1024123X01001776. Its PDF has to be saved from a browser. Its tables are not read yet, so it may not fit: a document takes at most 12 stations, one after another.
2. **Write the expected values down before the run**, so they can't be fitted to the result.
3. **The complete run**, live, from the description to the Simulation page. Docker must be running. A station took about 25 to 37 minutes in earlier builds.
4. **Score it** with `npm run accuracy`, then `npm run results-table`, and update `docs/RUBRIC_CHECK.md`.
5. Then the shorter live tests, listed near the end of this file.

## Code map

| Area | Where | What to know |
|---|---|---|
| Randomness and modes | `sim/twinsim/params.py`, `blocks.py` | A library change covers all three generated models |
| Experiments | `sim/twinsim/experiment.py`, `stats.py` | `--mode seeds` needs at least 2 runs; an exact shift is always 1 |
| Simulation inputs | `agent/sim/params.mjs`, `inputs.mjs`, `documents.mjs` | `buildParams`, `applyOverrides`, `idealCycle`, `DEFAULT_RATES`, `TARGET_SHARE` 0.85 |
| Changes to a line | `agent/sim/changes.mjs`, `read-change.mjs` | One format, explained at the top of `changes.mjs` |
| Versions | `agent/server/versions.mjs`, `active-version.mjs` | `activeVersion(build)` decides which line, model and documents every page uses |
| Model checks | `agent/sim/validator.mjs` | `hasRandomness` requires two seeds to differ; `throughputBound` |
| What-ifs and upgrades | `agent/sim/what-if.mjs`, `upgrades.mjs`, `src/sim/worth.js` | Several changes at once; the catalogue by equipment; "worth it" |
| Analyst | `agent/sim/analyst.mjs`, `mock-analyst.mjs` | It never computes a number; code runs the plan and checks its report |
| Simulation service | `agent/server/simulation.mjs` | Each mode's results are kept apart (`setMode`, `record.parked`) |
| Allowed actions | `agent/server/graph.mjs` | `GATES`, `NODE_OF`. `spec/*` stops at approval; later changes go through `version/*` |
| Building | `agent/server/line-build.mjs` | `buildStation`, `checkLine`, `simulate`; retry works only for failed or stopped steps |
| Line documents | `agent/spec-writer/line-writer.mjs`, `line-fields.mjs`, `patch.mjs` | Stations are matched by id, not by position |
| Line files | `agent/line-builder/line-files.mjs`, `version-files.mjs` | A belt holds what the document says, else floor(length / pitch) |
| Part editor | `agent/editor/`, `src/part-editor/` | Looks and part replacement only; a saved look joins the version list |
| 3D line | `src/station/kit/Line.js`, `LineLayout.js` | Strictly one station after another, so no two machines side by side |
| 3D timing | `src/station/kit/StepSequencer.js` | `stretch(step, queued)` returns a step's duration |
| Checks | `src/spec/validateSpec.js`, `validateLineSpec.js`, `lineLinks.js`, `src/sim/conformance.js` | A phase can't be shorter than its 3D steps |
| Simulation page | `src/station-builder/steps/simulation/` | `sim-view.js`, `lab.js`, `lab-model.js`, `sim-parts.js`, `edit-line.js`, `versions-model.js`, `sim-model.js`, `theatre-model.js`, `sim-theatre.js` |
| Documents page | `src/station-builder/steps/documents/` | `line-docs.js` ("Revise"), `spec-cards.js` |

## Facts already measured

These came from scratch scripts, not project code. Measure them again before putting them in the report.

**Units per shift, 27 December:**

| Line | 30-seed mean | Deterministic prototype | Payback of a second machine, in shifts (30 seeds / deterministic) |
|---|---|---|---|
| Toy car (`toy-car-line-sonnet`) | 1666 | 1678 | 9.5 / 9.8 |
| Speaker (`bluetooth-speaker-line-opus`) | 802 | 811 | 21.4 / 20.9 |
| Dining table (`dining-table-line-sonnet`) | 420 | 424 | 159.5 / 169.5 |

- The prototype started its first stop after a **full** MTBF; the built mode starts at half, so its numbers differ slightly.
- The 30-seed experiment gave identical results when repeated, in about 2–6 seconds per line.
- **Tuning throughput has little room.** With no breakdowns at all, the lines gain about 19, 38 and 6 units a shift; a second machine adds about 428, 189 and 25.
- **Lead time looks more promising.** A toy car spends about 742 s in the line, against about 110 s when it is empty. That smaller buffers fix this is a guess until step 0.4 tests it.
- Cutting one belt to 1 place (belt 1 / belt 2) gives: toy car 686 / 712, dining table 419 / 413, speaker 537 / 798.
- Belt capacities today: toy car 23 and 22, dining table 2 and 3, speaker 46 and 23.
- A camera twice as fast would take toy car station 3 from 15 to 13.5 s, by calculation.

## Step 0 results (27 December 2026, branch `feature/simulation-redesign`)

**Baseline.** All 40 project test files (625 tests), 59 Python tests, build and imports pass. Lint failed only on Vite's cache folder, now ignored. `npm test` still exits red: it also picks up 101 old test files in `agent/pilot/runs/` (git-ignored copies), where 28 tests fail. The 30-seed results of the three lines are saved in `results/baseline/`, to compare after step 1 and before step 6.

**Part editor.** Its 43 tests pass. In the app on Mock, on the dining table line: refuse, edit, keep, undo, edit, save and reload all work with no page errors. The saved colour is in the saved line's code, and that line opens; the reloaded sign itself was hidden behind an overlay in the screenshot. A Mock refusal now says it is a Mock limit. Live edits: not tested.

**Risk checks.**

| Check | Answer |
|---|---|
| Step pace | **Works.** Shortening `camera-check` where the sequencer queues it took toy car ST3 from 15 to 13.5 s, matched SimPy, and stayed within 0.012 s of a played log |
| Parallel machines | **Not possible today** (read from the code, no prototype). `Line.js` and `LineLayout.js` chain stations one after another, and `SimLineDriver` tracks one held unit per station. Second machine stays "simulation only" |
| Optimizer room | **Lead time has a lot, output little** (table below) |
| Station order | Safe: folders (named by code), scene, belts. Must change: `lineOwnFields` and `checkLine` (ids matched by position), `LineSpecWriter`'s writers, `meta.line.order`, `turnAfter`, and saved what-ifs, whose `/stations/2/...` paths would point at the wrong station |

Best settings found, 30 paired seeds, average change against today:

| Line | Buffers + repairs | Units a shift | Lead time |
|---|---|---|---|
| Toy car | belts 3 and 3 | +5 | 742 → 145 s |
| Speaker | belts 2 and 1 | +15 | 1580 → 187 s |
| Dining table | belts 1 and 1 | +2 | 499 → 323 s |

These assume repair times halved and, where it helped, one planned stop moved into the break; no cost of change was subtracted. **Smaller buffers alone cut lead time too, but can cost output:** the toy car's best deterministic choice (3 and 5) looked free, then lost 18 units a shift with seeds. So the Optimizer must check the output limit on seeds as well.

**Also found.** The 3D view says "good cars" on the dining table line. A breakdown during a hand-over makes the 3D recorder report a longer output phase than SimPy, with or without a faster camera.

## Step 1 results (27 December 2026)

Checks: 653 project tests, 80 Python tests, lint and build pass; the 30-seed results of the three lines are the same as `results/baseline/`; the 28 failures in `agent/pilot/runs/` are unchanged. The page was tried in a browser on Mock, on the dining table line.

| What | Where |
|---|---|
| Exact shift (`deterministic`) and `seeds` | `sim/twinsim/`, explained in `sim/KPIS.md`, "Two ways to run". No mode named means `seeds`; the page starts on `deterministic` |
| Each mode's results kept apart | `agent/server/simulation.mjs` (`setMode`, `record.parked`) |
| Documents' target and prices | `agent/sim/documents.mjs`; new lines use the line spec's `production` section |
| Table of a line's numbers | `agent/sim/inputs.mjs`, `lineForm` in `sim-view.js`. They change the simulation only, never the documents (step 2 makes versions) |
| Trials | `agent/sim/trials.mjs`, `npm run trial`, "Save as trial" |

- Running cost is paid every planned hour; the downtime cost is only the extra on top. Payback still uses the contribution.
- Energy (kWh) shows once every station has a power; no document gives one yet.
- A new server action also needs a line in `NODE_OF` (`agent/server/graph.mjs`), or its button is always refused; a test now checks this.

## Step 2 results (27 December 2026)

Checks: 726 project tests, 81 Python tests, lint and build pass; the 30-seed results of the three lines are the same as `results/baseline/`; the 28 failures in `agent/pilot/runs/` are unchanged. Edit line was walked through in a browser on Mock, on the dining table line.

| What | Where |
|---|---|
| One change format, its labels, what a change affects | `agent/sim/changes.mjs`; words to a change: `read-change.mjs` |
| The version list, draft, test, keep, default | `agent/server/versions.mjs`, `active-version.mjs`; tests `versions.test.mjs` |
| A version's files; the team's inspection station (Mock) | `agent/line-builder/version-files.mjs`, `inspection-station.mjs` |
| Its SimPy model | the parent's while the stations are the same, else `agent/sim/chain-model.py` (gives identical events to the three lines' own models) |
| Links check, shared by documents, SimPy and 3D | `src/spec/lineLinks.js` |
| Document, SimPy and 3D compared | `npm run layout-diff -- <line>`, `agent/sim/layout-diff.mjs` |
| The screen | `src/station-builder/steps/simulation/edit-line.js`, `versions-model.js` |

- Stations are matched by id everywhere; a station's code is never used again in its line.
- A new product stage looks like the stage before it, so the stations after a new one are not rebuilt.
- Mock adds only the camera inspection station; the speaker line refuses it (its 10 × 8 m floor is too small).
- Settings and saved what-ifs follow their station to another version; what no longer fits is dropped and listed.
- Library bug fixed: a full belt could take one unit too many at the start of a break (`Belt.held` in `blocks.py`).
- In development, keeping a version reloads the page (Vite sees new files); it comes back to the same tab.
- Found just before the commit: the version tests write temporary `drafts-test-*` folders in `src/station/`, and other tests running at that moment sometimes picked them up. The scene list, lint and the dev server now skip every `drafts*` folder.
- Not tried: the machine-speed fields in a browser (their unit tests pass), and any live agent.

## Step 3 results (27 December 2026)

Checks: 749 project tests, 81 Python tests, lint and build pass; the 30-seed results of the three lines are the same as `results/baseline/`; the 28 failures in `agent/pilot/runs/` are unchanged. The new tab was walked through in a browser on Mock, on a copy of the app with the toy car line, in both modes.

| "Done when" | What happened, toy car line |
|---|---|
| A camera upgrade, a buffer change and a combined change run in both modes | Exact shift: +183 units, ±0, and both together. 30 shifts: camera +182.4 (180.9 to 183.9), both +181.3 |
| The camera changes only the checking time | 3 → 1.5 s for the check; the station's other steps and every other station stay |
| An unavailable upgrade is refused | "ST3 has no robot to make faster." |
| One Analyst suggestion becomes a compared version | The camera became version 2: 0 mismatches in 16 comparisons, 1,670 → 1,853 units |

| What | Where |
|---|---|
| Several changes at once, a machine's own speed, belts, shift length and breaks | `agent/sim/what-if.mjs`, `overridesOf` in `changes.mjs` |
| Upgrade catalogue, prices, sources, payback limit | `agent/sim/upgrades.mjs`, `saveUpgrade` in `agent/server/simulation.mjs`, `src/sim/worth.js` |
| The Analyst's plan: upgrades by id, a reason for each experiment, no made-up prices | `agent/sim/analyst.mjs` (`checkPlan`, 9 checks) |
| One results list, side by side, trial, "Build this version" | `agent/server/simulation.mjs` (`record.whatIfs`), `lab.js`, `lab-model.js` |

- New label **Simulation only**: the simulation can try it, the 3D line can't show it, so it can't become a version (a second machine; a faster robot where the station would have to be built again).
- Every price and every effect of an upgrade starts as a guess, marked "assumed" until its source is written in. Added power is never guessed and counts only where the station's own power is known.
- When the shift's length changes together with a purchase, the longer shift is part of the gain, so its payback looks better than the purchase alone. The result says so.
- On the toy car line even better tooling (13 shifts) and quicker repair (37.5 shifts) come out as "worth it". That rests on assumed prices and effects: don't quote it before there are sources.
- Fixed on the way: a kept 3D run could be reused for another what-if that had got the same id.
- The list keeps the last 12 results of each mode. Prices moved from Settings to the upgrades.
- Not tried: the Analyst's new prompt with a live agent.

## Steps 4 to 7 (27 December 2026)

The numbers are in `results/RESULTS.md` and how to read them is in `results/README.md`; they are not repeated here.

| Step | What | Where |
|---|---|---|
| 4 | Optimizer: search on an exact shift, best five on 30 shifts, winner on 30 new ones | `agent/sim/optimizer.mjs`, `src/station-builder/steps/simulation/optimizer.js` |
| 5 | Where a number comes from, units that add up, matching report, line sketch, impossible inputs refused | see `CHANGELOG.md` |
| 6 | Evaluation scripts, trials, traces, one results table | `scripts/`, `results/`, `agent/sim/results-table.mjs` |
| 7 | Each criterion marked met, partly or missing | `docs/RUBRIC_CHECK.md` |
| 7 | How it decides, and what the engineer approves | `docs/architecture/DECISIONS_AND_APPROVALS.md` |
| 7 | Mock case that ends with a person looking | `toy-car-needs-attention`, for the Sim modeller and Sim fixer |

Checks: 828 project tests, lint, build and imports pass on the step 7 code; the 105 Python tests passed in step 6 and no Python changed after. The 28 failures in `agent/pilot/runs/` are unchanged.

- "As built" gives the same units and times as `results/baseline/`. The speaker's money differs, because its prices are now read from its documents.
- Weak results, to say openly: the throughput goal finds nothing for the toy car and the dining table, and the toy car's small gain in cars from tuning did not hold on the second check.
- Quote the first robustness runs on unseen inputs (2 of 18 wrong ones accepted), not only the clean final ones.
- Still partly: core accuracy, scalability, presentation, documentation.

## Traps

- Prices, including the €20,000 machine, are assumptions with no source. The project has no energy or CO₂ data.
- Deterministic results can jump when a change moves one stop in or out of the shift. That's why the Optimizer confirms its best five with seeds.
- `src/station/drafts*/` and `agent/builds/` are ignored by git. A kept version must go to `src/station/generated/` to be saved.
- On this computer the Part editor's log has one live edit, which was stopped; the rest are Mock. The design notes mention 28 live test edits with 26 right, which was not checked again.
- The gap analysis says a toy car belt holds 4. It holds 23.
- The first PDF's file name starts with a space: `docs/planning/ Discussion Criteria.pdf`.
- In zsh, quote patterns such as `--include='*.js'`.

## Open questions for the user

1. Which published reference line? It is time to ask.
2. Has Antoni started an optimizer (design note D39, issue #49)? Asked, not answered; step 4 was built without it.
3. Are there sources for upgrade prices, power and CO₂? Until there are, they stay "assumed".
4. May `npm test` skip the old copies in `agent/pilot/runs/`? Asked, not answered.
5. Should this file and the plan be committed? They are only on this computer. Asked, not answered.
6. Three crews or four? The README says three, the slides said four.

## Live tests kept for the end

Each needs Docker running and the user's OK:

- three Part editor requests (0.3)
- the new prompts of step 1
- the Analyst with the upgrades (step 3): one question about ST3 on the toy car line
- one added station (step 2), on a copy of the toy car line, timed, for the generation time at two sizes
- the Optimizer's sentence and "Explain this result" (step 4)
- the original toy car description again
- an agent-written model of the toy car line against the hand-written one

## Progress

- [x] 0.1 Plan and handoff files
- [x] 0.2 Baseline checks (Docker still off)
- [ ] 0.3 Part editor check: Mock done, the three live edits wait for the end
- [x] 0.4 Four risk checks
- [ ] 0.5 Reference line: moved to the very end by the user. Candidate: the camshaft line of Chiang, Kuo and Meerkov (2001), doi 10.1155/S1024123X01001776; its PDF must be saved from a browser, its tables are not read yet
- [x] 1 Modes, inputs, trial records (committed `853c16d`; live agents not tried with the new prompts)
- [x] 2 Versions, Edit line, document revision (committed `74d203e`; the live added station waits for the end)
- [x] 3 Analyst, what-ifs, upgrades (committed `b3c2ed3`; the Analyst's new prompt waits for the live tests)
- [x] 4 Optimizer (committed `e1706e5`; its sentence and "Explain" wait for the live tests)
- [x] 5 Tracing and whole-line checks (committed `993732d`)
- [x] 6 Tests (committed `3cc45bc` to `a6ea851`), except:
- [ ] 6.1 Reference line and the complete run **(next, with the user)**
- [x] 7 Check against the gap analysis and criteria (committed `99bfd1e`)
- [ ] Report, slides, each member's contribution

## Appendix: the deterministic prototype

History only: the throwaway script used before step 1. The real mode is in `twinsim`; ignore this code.

```python
import sys, json, copy, time, hashlib
R=sys.argv[1]; sys.path.insert(0,R+'/sim'); sys.dont_write_bytecode=True
from twinsim.params import Params
from twinsim.run import simulate
from twinsim.kpis import kpis
from twinsim import blocks
from twinsim.experiment import experiment, default_scenarios

class Every:
    """scrap: random() replaced by an accumulator; offset 0.5 so the first scrap is mid-interval"""
    def __init__(s, rate): s.a=.5; s.rate=rate
    def random(s):
        s.a+=s.rate
        if s.a>=1-1e-12: s.a-=1; return -1.0
        return 2.0
def run(model,data,mode,overrides=None,seed=1,meantimes=False):
    data=copy.deepcopy(data)
    opts={'shift':True}
    if mode=='nominal': opts.update(variability=False,breakdowns=False,scrap=False)
    if mode=='scheduled': opts['variability']=meantimes
    p=Params.from_data(data,seed=seed,overrides=overrides,options=opts)
    if mode=='scheduled':
        p.expovariate=lambda mean,rng: mean
        orig=p.sample
        if meantimes:
            p.sample=lambda ph,rng: ph['typical'] if ph['distribution']=='fixed' else ((ph['min']+ph['typical']+ph['max'])/3 if ph['distribution']=='triangular' else (ph['min']+ph['max'])/2)
        rng0=p.rng
        def rng(name):
            if name.endswith('/scrap'):
                return Every(p.station(name[:-6]).get('scrapRate') or 0)
            return rng0(name)
        p.rng=rng
    log=simulate(model,p); k=kpis(log,p)
    h=hashlib.sha256(json.dumps(log['events']).encode()).hexdigest()[:10]
    return k,h
def row(k): return dict(out=k['output']['good'],scrap=k['output']['scrap'],oee=k['oee']['oee'],down=round(k['downtime']['seconds']/60,1),stops=k['downtime']['stops'],contrib=k['money']['contribution'],lead=k['leadTime']['mean'],hit=k['output']['hit'])
if __name__=='__main__':
  for folder in sys.argv[2:]:
    m=R+'/'+folder+'/model.py'; d=json.load(open(R+'/'+folder+'/params.json')); print('\n==',folder)
    t=time.time(); r=experiment(m,d,default_scenarios(d,['all']),runs=30); el=time.time()-t
    r2=experiment(m,d,default_scenarios(d,['all']),runs=30)
    print('30 runs repeated identical:',r==r2,f'{el:.1f}s')
    b=r['scenarios'][0]; k=b['kpis']
    for n in ('output','scrap','oee','downtimeMinutes','stops','contribution','leadTimeMean','hit'): print('  ',n,{x:k[n][x] for x in('mean','low','high','min','max')})
    inv=r['scenarios'][1]; print('  invest output gain',inv['vsBase']['output']['mean'],'payback',inv['payback'])
    print('  breakdown cost units',r['breakdownCost'] and r['breakdownCost']['unitsPerShift']['mean'])
    for mode,mt in (('nominal',0),('scheduled',0),('scheduled',1)):
        t=time.time(); a,h=run(m,d,mode,meantimes=mt); el=time.time()-t; _,h2=run(m,d,mode,seed=99,meantimes=mt)
        i,_=run(m,d,mode,overrides=d['economics']['investments'][0]['set'],meantimes=mt)
        print(' ',mode,'meantimes' if mt else 'typical',row(a),'same for any seed',h==h2,f'{el:.2f}s','invest gain',i['output']['good']-a['output']['good'], 'payback', round(d['economics']['investments'][0]['price']/max(1e-9,i['money']['contribution']-a['money']['contribution']),1))

```

## 28 Dec 2026: the MIU 01 toy car line (build e479a001), not committed

- **Packing.** ST5 packs 4 cars into a carton and ST6 16 cartons onto a pallet. The line spec says it with `packs`; the run size is a multiple of 64 (320). The 3D line, the line check, params.json, twinsim (`pack` event, `OpenPacks`), the KPIs, the validator, the layout check and the 3D player all count in cars. A run is finished when only a pack that can't be filled is left. The four older lines give the same parameters and results as before.
- **Checked without agents** (team's `chain-model.py`): validator passes locally and in the sandbox; SimPy 39,292 s against 3D 39,335 s; 116 of 116 layout rows; one shift 256 good cars (4 pallets) in both modes.
- **Reviews.** All 8 station reviews of this build crashed at $0: `$GPU_NOTE…` without braces in `agent/review/take-shots.sh`. Fixed; screenshots and packet work again. The stations are still unreviewed.
- **Still open.** The build's line step shows failed until Try again is pressed; the Sim modeller must then run live. `validateSpec.test.js` fails on this line's ST8 document (3 warnings). A station with 2 machines can show "blocked" over 100 % (ST2: 129 %). The 3D line doesn't end its own run when scrap leaves too few cars for a pallet. The Spec writer isn't told about `packs` yet.
