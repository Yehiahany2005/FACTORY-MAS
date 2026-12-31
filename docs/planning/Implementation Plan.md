# Factory MAS: simulation modes, line editing, Analyst, Optimizer and final tests

## Context

The project turns a sentence into documents, a 3D line and a SimPy simulation. Checked against the official discussion criteria, five things are missing:

- **Repeatable single runs.** The Simulation page always runs one shift 30 times with random seeds. That is already reproducible, but there is no plain "set numbers, one answer" mode.
- **Changing a finished line.** Approved documents are locked, the station list is fixed, buffer capacity can't be set, and the Part editor changes only looks and part shapes.
- **An optimizer.** The Analyst tests ideas, but nothing searches for the best configuration.
- **A decision after an experiment.** No change can be built, compared with the original and made the default.
- **Measured evidence.** There is no accuracy score against a reference line, no size test, and no saved trial records.

Outcome: all of these work in the app, each result can be traced to its run, and every non-documentation criterion has a saved test result. The report and slides come later, built from the saved records.

## What approving this plan does in this chat

Only this, then stop:
1. Save this plan as `docs/planning/Implementation Plan.md`.
2. Write the separate `docs/planning/HANDOFF.md` for the new chat.
3. Update the saved memory with the final Optimizer decisions.

No code is changed and nothing is committed. The new chat starts at step 0.2.

## Order and dependencies

| Step | What | Needs | Why here |
|---|---|---|---|
| 0 | Handoff files, baseline, five risk checks | – | Finds blockers before work depends on them |
| 1 | Two modes, input fixes, trial records | 0 | Every later number depends on it |
| 2 | Line versions, Edit line, document revision | 1 | Analyst and Optimizer results are built as versions |
| 3 | Analyst + what-ifs + upgrades | 1, 2 | Shares the change format and versions |
| 4 | Optimizer | 1, 2, 3 (results list) | Searches the values that step 2 makes editable |
| 5 | Tracing and whole-line checks | 1–4 | Must cover versions and all result types |
| 6 | Tests, with the reference line first among them | 1–5 finished | Tests the final system |
| 7 | Check against the gap analysis and the criteria | 6 | Closes the work |

**If time runs short, drop in this order:** electricity goal and CO₂ figure → second machine in 3D (stays "simulation only") → guided search for large optimizer searches → the 24-station size. Never drop: modes, trial records, buffer edit, remove station, versions with approval, Optimizer with paired seeds, reference-line test.

## Rules for the whole plan

- Work on a feature branch from `main` (there is no `develop`). Commit or push only when the user asks. **No Claude attribution in commits or PRs**; check `git log --format=%B` before a push.
- **Ask before every live agent run.** A station took about 25–37 minutes in past builds and uses the Claude allowance. Use Mock mode first.
- Leave the 30-seed maths and the existing lines' files unchanged. Changes go into copies.
- Every new behaviour gets a Vitest or pytest test beside the existing ones. A step is finished only when lint, tests and build pass.
- Labels in the app use plain words, and every result shows its mode.
- Leave alone the user's untracked PDFs, `agent/edits/`, and the deleted pptx shown in git status.

---

## Step 0: Handoff, baseline and risk checks

**0.1 Files for the new chat (done in the planning chat, on approval).** Copy this plan to `docs/planning/Implementation Plan.md`. Write `docs/planning/HANDOFF.md` separately: what the project is, how to run it, agreed decisions, code map, facts already measured, traps, working rules, progress checklist. Update the saved memory with the final Optimizer decisions.

**0.2 Baseline.** Run and record `npm run lint`, `npm test`, `npm run test:sim`, `npm run build`, `npm run check:imports`. None has been run during planning. Check that Docker is running and the sandbox image exists. Fix or list existing failures before changing code.

**0.3 Check that the Part editor (our editor agent) works.** It is wired end to end in the code. Its local log shows only one live attempt, which was stopped. The other eleven ran in Mock mode: 5 ready, 5 refused, 1 stopped, and none was kept. Those refusals don't tell us how the live agent behaves.
1. Run its four test files in `agent/editor/`.
2. In the app, Mock mode: select a part, edit, preview, keep, undo, save, reload, and confirm the saved look returns.
3. With the user's OK, live: one colour change, one part replacement, and one request it must refuse ("make the belt faster").
4. Fix what fails, and make the Mock's refusal text say it is a Mock limitation.

**0.4 Risk checks (small throwaway prototypes):**

| Check | Question | If it fails |
|---|---|---|
| Step pace | Can `StepSequencer.stretch` run one equipment item's steps faster without a rebuild, on toy ST3's `camera-check`, alongside `SimLineDriver`'s own stretch? | Speed upgrades need a station rebuild |
| Parallel machines | Can one belt feed two copies of a station and merge again in `Line.js` and `LineLayout.js`? | Second machine stays "simulation only" |
| Optimizer room | Trying all buffer and repair choices on the three generated lines, how much does each goal gain? | Report the small gain honestly; lead with lead time/WIP |
| Station order | Which code assumes a station's id equals its position? | Sets the size of step 2.4 |

**0.5 Choose the reference line (moved: the very last thing, after the rest of the plan is finished; user, 27 December).** Offer the user 2–3 published lines with stated station times, buffers, failure rates and output. Store the source, never the agents' input, in `results/reference/`.

**Done when:** the files exist, the baseline is written down, the editor has a pass/fail list, and each risk has an answer.

---

## Step 1: Simulation modes, inputs and trial records

**1.1 Deterministic mode (default).** Add `mode: 'deterministic' | 'seeds'` to `DEFAULT_OPTIONS` in `sim/twinsim/params.py`, and use it in `blocks.py`:

| Input | Deterministic | 30 seeds (unchanged) |
|---|---|---|
| Runs | one shift, once | the same shift, seeds 1–30 ("1 shift × 30 seeds") |
| Phase time | mean of its distribution; triangular = (min + typical + max) / 3 | random |
| Failure | every MTBF of working time; the first at half the MTBF | random |
| Repair | exactly MTTR | random |
| Scrap | running total starts at 0.5, adds the rate per unit, scraps at 1 | random |

- `experiment.py`: allow one run in this mode, with no ranges. Differences are direct subtractions.
- `agent/sim/validator.mjs`: deterministic runs with two seeds must match exactly. Keep the existing "seeds must differ" check for the other mode.
- `agent/server/simulation.mjs`: put the mode in cached log names and result keys, so neither mode overwrites the other.
- `sim-view.js`, `sim-model.js`, `theatre-model.js`: a mode switch, a mode label on every result, no ranges or typical/worst/best picker in deterministic mode. Refuse comparisons across modes.
- Update `sim/KPIS.md`, `sim/FORMAT.md`, `sim/twinsim/HANDBOOK.md`, and the Analyst's text about "30 runs".

**1.2 Inputs.** In `agent/sim/params.mjs` (`buildParams`, `economicsFor`):
- Read target, margin, scrap cost and running cost per hour from the approved spec, and use the defaults only when absent. Test case: the speaker line says 800 units, €12, €9 and €150/h, but the simulation uses 765, 5, 2 and no running cost.
- Add running cost per hour, and state how it combines with the existing downtime cost so nothing is counted twice.
- Add belt capacity as an input, and a `planned` mark on stops such as cleaning, so they can be placed in a break.
- Extend the Settings tab into an editable table: phase times, MTBF, MTTR, scrap, buffers, power and prices, each marked "you set this" or "assumed".
- Clarifier (`agent/clarifier/checklist.mjs`, topic `variation`): ask one short question about stops and scrap, with suggested values to accept.
- `checkSettings`: refuse a target above the ideal maximum and name the limiting station (reuse `idealCycle`, `throughputBound`).

**1.3 Trial records.** New `scripts/record-trial.mjs` plus a "Save as trial" button, writing `results/trials/<date>-<name>.json` with: date, commit, line and version, mode, seeds, shift, settings, hashes of model/params/spec, results, source (generated, hand-built, optimized), agent cost, time, outcome.

**Done when:** two deterministic runs give identical logs; the 30-seed results match those before the change; the speaker uses its own prices; a saved trial can be rerun to the same numbers.

---

## Step 2: Line versions and Edit line

**2.1 One change format.** New `agent/sim/changes.mjs`: a list of `{ target, field, from, to, source }`, used by Edit line, what-ifs, Analyst, upgrades and Optimizer. It applies several changes at once, builds on `applyOverrides`, and gives each a feasibility label:

| Label | Changes | What happens |
|---|---|---|
| Ready now | failures, repair, scrap, target, prices | new parameters, simulation reruns |
| Updates the scene | buffer capacity, remove a station, pace of an equipment item (if 0.4 passed) | line files rewritten, no agent |
| Needs a station build | add a station, change what a station does | builder agent for that station only |
| Not possible | anything that breaks a rule | refused with a reason |

**2.2 Versions.** Extend `LineVersions` (`agent/editor/versions.mjs`) from looks only to spec + simulation + 3D:
- Flow: change → test numbers in SimPy → **Build this version** on a copy → checks → side-by-side comparison → **Make default**.
- Test copies stay in `src/station/drafts/`. A kept version is saved as `src/station/generated/<line>-v<n>`. The build record holds the list, the parent and the default; making one default only moves that pointer, so going back always works.
- Saved looks are carried into later versions, or the user is told which could not be.
- Checks: `validateLineSpec`, layout fits, SimPy validation, and SimPy/3D conformance (`src/sim/conformance.js`).
- Add version actions to `GATES` in `agent/server/graph.mjs`, to `pipeline.mjs` and to `server.mjs`. "Make default" is an explicit engineer approval, saved with date and reason.

**2.3 Quick edits.** Failures, scrap, repair, targets and **buffer capacity**:
- Add an optional per-belt `capacity` to `src/spec/line-spec.schema.json`, no greater than what the belt length holds (`floor(length / pitch)`). A larger one needs a longer belt, checked by `checkLayout`.
- Pass it through `lineData` in `agent/line-builder/line-files.mjs` to the SimPy params and to `Line.js`, which already enforces a capacity.
- Phase times: refuse a time shorter than the 3D motion unless the equipment's pace changes (`src/spec/validateSpec.js`).

**2.4 Remove any station.**
- Re-chain belts, `takes`/`gives` and upstream/downstream. Keep the other stations' ids: never renumber. Fix the code found in 0.4 and in `LineSpecWriter`.
- If the next station can work with the earlier product stage, only the line files change. If it can't, say so and offer to rebuild that station or cancel.
- The first or last station can go too: its neighbour takes over the line's input or output. A line keeps at least one station.

**2.5 Add any station**, at any position:
- `LineSpecWriter` proposes the new station's document and its neighbours' changed connections; the user reviews and approves.
- Build only the new and affected stations with the existing `buildStation` in `agent/server/line-build.mjs`, then the line check and simulation. Today's retry covers only failed or stopped steps, so add a "build these stations" path.
- Prove it in Mock first, then one live build with the user's OK. That run also counts for Scalability.

**2.6 Revise the generated documents after approval.** "Revise" on the Documents step opens a new version; the approved one stays unchanged. The request goes through the existing `propose` / `accept` / `reject` / `revert` and `describeChanges`. The app shows what each accepted change affects (values, scene, or named stations), then implements exactly that through 2.2.

**2.7 Edit line screen with the editor agent.** One "Edit line" entry on the Simulation page:
- Direct controls for buffers, values, add and remove.
- A text request, routed by kind: looks and part replacement go to the **existing Part editor**; behaviour, values and stations go to the document revision in 2.6. The Part editor keeps its rule of never changing timing or steps.
- Every edit ends in the same version list.

**2.8 Wrong connections and mismatches.**
- Refuse a link to a missing station, a loop, a duplicated or missing link, and incompatible product stages, each with a plain reason. Both the SimPy and the 3D side must use the same check.
- New `scripts/layout-diff.mjs`: compares spec, SimPy params and built scene, and counts differences in stations, order, links, capacities and positions. Its count appears on each version.

**Done when:** on the toy car line, a buffer change and a removed station each appear in the document, SimPy and 3D with 0 mismatches; a bad link is refused everywhere; an added station works in Mock and once live; a revised document is implemented; Make default and going back both work.

---

## Step 3: Analyst tab (questions, what-ifs, upgrades)

- Merge the "What-ifs" and "Ask the Analyst" tabs into one with **one results list**. What-ifs stay instant and use no AI.
- The what-if form gets buffer capacity, shift length and breaks, and several changes at once (it takes one today).
- Results from either route can be compared side by side, saved as a trial, or sent to "Build this version".
- **Upgrade catalogue** (new `agent/sim/upgrades.mjs`), shown only where the equipment exists:

| Upgrade | Effect |
|---|---|
| Faster robot | that robot's steps only |
| Faster inspection camera | the checking time only |
| Second machine | parallel capacity ("simulation only", Make default disabled, until 3D supports it) |
| Bigger buffer | belt capacity |
| More reliable part / faster repair | MTBF / MTTR |
| Better tooling | scrap rate |

- Each has an editable price, power and equipment kind, marked "assumed" until a source is given. This includes the current €20,000 machine.
- Show the gain, payback and "worth it" or "doesn't pay back in time" (limit 500 shifts, editable).
- Give the Analyst the catalogue and feasibility labels in `analystPrompt`. Code enforces both in `checkPlan`; it may not invent prices. Update `mock-analyst.mjs`.
- Record why the Analyst chose each experiment, for the Decision Strategy criterion.

**Done when:** a camera upgrade, a buffer change and a combined change each run in both modes; the camera changes only the checking time; an unavailable upgrade is refused; one Analyst suggestion becomes a compared version.

---

## Step 4: Optimizer tab (separate from the Analyst)

Ask Antoni about design note D39 / issue #49 before starting, to avoid doing the same work twice.

- **Tunes the existing line only: no upgrades, no budget.** Levers: buffer sizes, repair times, planned stops moved into breaks. The user picks which may change, and their limits.
- **The user chooses what "optimal" means**, one goal at a time: highest throughput, highest profit, shortest lead time/WIP, lowest electricity per good unit. The production target must always be met. Build electricity last; CO₂ is a displayed figure, not a goal, and both need power inputs marked "assumed".
- **Cost of change:** each change has a small editable cost, subtracted from the gain. For goals not in money, show the cost beside the gain. Within 1% of the best, prefer the cheaper configuration.
- **Search** (`sim/twinsim/optimize.py`), plain code: try all combinations when few, guided search when many → deterministic first → best five on seeds 1–30 → the winner against the current line on fresh, paired seeds 101–130 with 95% ranges. If the fresh seeds don't confirm a gain, say so.
- **The agent's part:** an LLM may turn a sentence into settings, which the user confirms, and may explain the result. It never chooses the winner.
- **Screen:** goal, levers, limits, progress, stop; then the winner, gain, cost, runners-up and why they lost. Call it "best configuration found within your choices and limits". Add "Explain this result" (opens the Analyst), "Save as trial" and "Build this version".
- It can start from any version. The four-way comparison (current, current optimized, upgraded, upgraded + optimized) separates tuning gains from machine gains. *Changed on 31 December 2026:* it tests an extra machine at the slowest station by default, never a repair or a belt (those are tuning), and gives each part its own 95% range and cost: tuning = tuned − current, machine = both − tuned. See "Decided on 31 December" in `HANDOFF 31 Dec - Simulation page look.md`.

**Done when:** a small search matches a brute-force check; the same search gives the same winner; no result misses the target; the winner has fresh-seed ranges; an optimized version can be made the default.

---

## Step 5: Tracing and whole-line checks

- **"Where does this number come from?"** on every main result: line version, configuration, mode, seeds, shift length, run, model and commit.
- **Whole-line sketch** on the Documents step, before building, reusing `layoutStations` and the drawing approach of `layoutPlan` in `spec-cards.js`.
- **Matching at every stage:** one report comparing IDs, links, capacities, units and counts across document, params, SimPy and scene, built on `layout-diff.mjs`.
- **Unit balance:** started = finished good + scrapped + still in the line, for every run in both modes.
- **Impossible inputs:** contradictory rates, overlapping layouts, impossible targets and missing links are refused with a reason and a suggested fix. Repairs stay capped, then go to a person.
- Record repairs, retries and outcomes per spec, for step 6.4.

**Done when:** a throughput figure can be followed back to its run, and one version passes the matching report through all stages.

---

## Step 6: Tests (last)

Freeze features first. Save every result as a trial; fix what fails, then rerun the affected tests.

**6.1 Core Accuracy: the reference line.** Hand-build the published line in SimPy from its source, and check that it reproduces the published output. Give the agents only a text description. `scripts/accuracy.mjs` then scores field accuracy, routing, bottleneck, output/h, WIP, utilisation and cycle minutes. Every row says generated, hand-built or published.

**6.2 Continuous Improvement.** On the generated lines: current vs optimized vs upgraded vs both, on paired fresh seeds. Give 95% ranges, change after equipment cost, units and sample size, plus a second independent rerun. Compare with a dated earlier trial or the published result (`scripts/compare-trials.mjs`).

**6.3 Scalability.** Synthetic lines of 3, 6, 12 and 24 stations for simulation time; wrong links and misplaced stations at two sizes in 3D; generation time from the live added station; then rerun the original description to show it still works.

**6.4 Robustness.** A fixed set of bad inputs covering each kind in step 5, plus valid ones. Report invalid models accepted, valid models refused, repair success rate and retries per spec.

**6.5 One table.** `scripts/results-table.mjs` turns the trials into a table with source, seeds, run length and equipment cost, ready for the report and slides.

**Done when:** all four areas have saved, rerunnable results, including the weak ones.

---

## Step 7: Final check against the gap analysis and criteria

Reopen all three PDFs in `docs/planning/`. Go through every line and mark it met, partly met or missing, with a link to the evidence. Fix gaps or report them to the user. The table below is the starting point, not the proof.

| Criterion (gap analysis today) | Covered by | Evidence |
|---|---|---|
| Core Accuracy (50%) | 0.5, 6.1 | Scores against the reference line |
| Decision Strategy (55%) | 1.2, 2.2, 3, 4 | Assumed-value labels, reasons for experiments, cost of change, approval record. *Explain* the template choice: all models use the `twinsim` Station block |
| Dynamic Adjustments (35%) | 2.3, 2.4, 2.8 | Buffer and removal traced through SimPy and 3D; bad link refused; mismatch count |
| Continuous Improvement (55%) | 4, 6.2 | Paired seeds, ranges, rerun, tuning vs machines, dated comparison |
| User Interaction (70%) | 1.2, 2.6, 2.7, 3, 5 | Requirement corrected, layout sketch, two versions compared, number traced |
| System Integration (75%) | 2.2, 5 | One version matched through all stages; unit balance |
| Scalability (20%) | 2.5, 6.3 | Added station, four sizes, original rerun |
| Invalid Input (70%) | 1.2, 2.8, 5, 6.4 | Refusals, capped repairs, three rates |
| Presentation (50%) and Documentation (55%) | later; 1.3 and 6.5 prepare them | Results table; contributions and buffer explanation still to write |

---

## Critical files

- **Simulation:** `sim/twinsim/{params,blocks,experiment,stats}.py`, new `optimize.py`; `agent/sim/{params,validator,analyst,mock-analyst,python}.mjs`, new `changes.mjs`, `upgrades.mjs`
- **Server:** `agent/server/{simulation,pipeline,graph,line-build,server,crew}.mjs`
- **Documents and versions:** `agent/spec-writer/{line-writer,patch,checks}.mjs`, `agent/editor/{versions,editor}.mjs`, `agent/line-builder/line-files.mjs`, `agent/clarifier/checklist.mjs`
- **Spec and 3D:** `src/spec/{line-spec.schema.json,validateLineSpec.js,validateSpec.js}`, `src/station/kit/{Line,LineLayout,StepSequencer}.js`, `src/sim/{SimLineDriver,conformance}.js`
- **Screens:** `src/station-builder/steps/simulation/{sim-view,sim-model,theatre-model,sim-theatre}.js`, `line-docs.js`, `spec-cards.js`, `src/part-editor/`
- **Results:** new scripts in `scripts/`, new `results/{trials,reference}/`

## Verification

**After every step:** `npm run lint`, `npm test`, `npm run test:sim`, `npm run build`, `npm run check:imports`; run independent ones in parallel. Then open the app (`npm run agent` and `npm run dev`) and try the step's "Done when" list by hand.

**After step 1 and again before step 6:** compare 30-seed results on the three generated lines with the baseline from 0.2. They must be identical, apart from differences explained by the corrected targets and prices.

**End to end, on the toy car line:** run both modes → change a buffer → remove a station → build and compare the version → try a camera upgrade → optimize for lead time → build the winner → make it default → trace its throughput to the run → go back to the original and confirm its numbers are unchanged.

## Needs the user

- Choosing the reference line (step 0.5)
- An OK before each live run: the Part editor check, the added station, the reference line, and the original description rerun
- A source, or acceptance as an assumption, for upgrade prices, power and CO₂ figures
- Asking Antoni about issue #49
