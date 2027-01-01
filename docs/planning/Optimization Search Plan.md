# Optimization Search: Optuna and the genetic algorithm

Plan of 31 December 2026. The chat that builds it starts from [its handoff](HANDOFF%2031%20Dec%20-%20Optimization%20Search.md).

## The goal

Replace our own guided search on the **Optimization Search** tab with a recognised optimization algorithm: **NSGA-II**, a genetic
algorithm, from the **Optuna** library. Let the user optimize one goal or two at once, stop when the search stops improving instead of
at a fixed 400, and prove with a benchmark that it works.

The user asked for this because the current search "feels like we wrote just a python script". They also have to defend it in front of a
committee, so every choice below needs a reason or a measurement behind it.

## Words to use

- The method is **simulation-based optimization**; NSGA-II is a **metaheuristic**. It is an optimization algorithm, but it doesn't guarantee
  the best possible answer.
- On the page and in the docs: **"best found"**. Never "optimal", "guaranteed", or "near-optimal" unless the benchmark shows it.
- No AI model takes part in the search. Don't call it AI on the page.

## What exists now

| Part | Where |
| --- | --- |
| The search: every combination up to 400, else a multi-start local search; 5 runs each (seeds 401–405) | `Search` in `sim/twinsim/optimize.py` |
| Check of the best five on seeds 1–30, then confirmation on seeds 101–130 | `optimize()` in the same file |
| What may change, its limits and costs, and the study the search reads | `agent/sim/optimizer.mjs` |
| Starting it in the sandbox (2 workers, 1 GB, no network, 20 minutes at most), progress, stop | `runOptimizer()` in `agent/sim/python.mjs` |
| The server's step, and "Tuning or an extra machine?" | `optimize()` and `optimizeUpgrade()` in `agent/server/simulation.mjs` |
| The page | `optimizer.js`, `optimizer-model.js` in `src/station-builder/steps/simulation/` |
| The same from the command line, for `results/` | `scripts/improve.mjs` |

**These stay as they are:** the paired seeds, the 30-run check, the confirmation on new runs, the production target and "no fewer units than
now", the 1 % rule (the cheaper of two equals wins), "change nothing" as a possible answer, and stopping at any time.

## Tried out before this plan was written

| Question | Answer |
| --- | --- |
| Does Optuna install? | Yes: 5.1.0, on the Mac (Python 3.14) and in the sandbox image (3.11). About 84 MB for the whole environment |
| Is the same seed the same search in both places? | Yes: 400 choices were identical, although the two have different numpy versions (2.6.0 and 2.4.6) |
| Limits (constraints)? | Work through `trial.set_constraint(name, value)`: above 0 means broken. `constraints_func` is deprecated since 5.0, so don't use it |
| Does it try the same configuration twice? | Yes: 25 of 400 in one test. Keep the present cache, and count only different configurations |
| Can today's line be put in the first generation? | Yes, with `study.enqueue_trial(...)` |

Time for one simulated shift, on one core with little else running:

| Line | Stations | One shift | 400 configurations × 5 runs, one core |
| --- | --- | --- | --- |
| Rims | 2 | 18 ms | 0.6 min |
| Dining table | 3 | 37 ms | 1.2 min |
| Speakers | 3 | 87 ms | 2.9 min |
| BMX | 5 | 28 ms | 0.9 min |
| MIU 01 | 8 | 56 ms | 1.9 min |

So simulating is cheap enough to go past 400. The sandbox was not timed; step 1 does that.

## The design

### The algorithm

- **One gene per thing that may change.** Its value is the position in the list of allowed values (`suggest_int`), which is already in order.
- **First generation:** today's line, the smallest and the largest values, then random ones.
- **Each generation:** Optuna proposes one population, our code runs those not seen yet on seeds 401–405 with the workers it has now, and
  gives back the score and how far each is outside the limits.
- **Limits** go in as constraints, from the same `shortfall()` as today.
- **Small problems** (few enough combinations) still try everything. That is exact on those runs, so no algorithm beats it.
- **It repeats:** fixed seed, pinned versions. The same study gives the same winner.
- `import optuna` only inside the function that needs it. The other simulation commands must work without it.

Starting values, all to be settled by the benchmark: population 40; stop after 5 generations without improvement; at most 1,000 different
configurations. Improvement means a better feasible score with one goal, and a larger area under the trade-off curve (hypervolume) with two.

### One goal or two

- **One goal:** the same goals as today, and one winner.
- **Two goals:** the first goal plus a second one: the cost of the changes, or another of the four goals. The answer is a **trade-off curve**:
  configurations where one goal can't get better without the other getting worse.
- From the curve, at most 8 points spread along it go to the 30-run check. Those that break a limit or are beaten there are dropped. The rest are
  confirmed on seeds 101–130, each against today's line.
- One point is suggested, with its reason; the user can choose another. The chosen point becomes `winner`, so "Build this version", the
  Analyst's explanation and "Tuning or an extra machine?" keep working.
- With several points confirmed at once, one can look good by luck more easily. Say how many were tested beside the result.

### Longer belts

Today the highest value for a belt is what it has now, so the search can only shorten belts. The default becomes twice today's places, at least
4 more and at most 200. More places than fit make the belt, and so the line, physically longer, so:

- each longer belt goes through `resolveChanges` like any change, and is left out if the line can't have it;
- the page says how many metres the line grows;
- the price per change stays a round number marked "assumed". Check with the user whether a longer belt should cost per place.

### "Tuning or an extra machine?"

It runs two searches and subtracts them. If the second search happens to do worse, the machine looks worse than it is. So put the first search's winner
in the second search's first generation, and use the same settings for both.

### File formats

Only additions, so saved results still open:

- study: `secondGoal` (or none), `algorithm` (`nsga2`, or `local` for the old search), `limit`, `patience`, `population`, `seed`, `starts`;
- result: `search.algorithm`, `search.generations` (for each: tried, best so far, within limits), `search.stopped` (`every`, `converged`, `limit`),
  `search.points` (what the chart draws), `front` (two goals only);
- progress lines: the generation and the best so far, beside `stage`, `done` and `of`.

Results made before this have none of these: the page must still show them.

## The steps

| # | Step | Done when |
| --- | --- | --- |
| 1 | **Setup.** Pin `optuna==5.1.0` and one numpy version that supports both Pythons in `sim/requirements.txt` and `agent/pilot/Dockerfile`. Rebuild the image. Time a search in the sandbox | It imports in both places with no network; the same seed gives the same search in both; today's Python tests pass |
| 2 | **The search.** `sim/twinsim/search_nsga2.py`, chosen by the study's `algorithm`; the old search stays as `local`. One goal first, then two | The new tests below pass, and the old ones still do |
| 3 | **Benchmark.** See the next section. **Stop here and show the user** | A table and charts in `results/`, and the user's decision |
| 4 | **Server.** The new settings with their checks, progress by generation, longer belts, the shared start for the four-line comparison, the chosen point, `scripts/improve.mjs` | A search with one goal and one with two work through the server, stop and all; old saved results open |
| 5 | **Page.** See below | Looked at on 2, 5 and 8 stations at 1440, 1280 and 390 px; no sideways scrolling, no page errors |
| 6 | **Documents.** `sim/README.md`, `sim/FORMAT.md`, `docs/STRUCTURE.md`, `CHANGELOG.md`, `results/README.md`, a decision in `docs/architecture/DECISIONS_AND_APPROVALS.md`, and **a detailed PDF for the committee**: see below | They describe what was built, with the benchmark's numbers. Every number and claim in the PDF can be traced to the code or to a file in `results/` |

### Tests for step 2

- The same study and seed give the same answer.
- On a small study it finds what trying everything finds.
- No winner breaks a limit; a target out of reach gives no winner.
- Today's line is always among those tried, and "change nothing" can win.
- A configuration is never run twice, and the limit counts different ones.
- It stops when nothing improves, when the limit is reached, and when the user stops it.
- With two goals, no point on the curve is beaten by another on the curve.
- Without Optuna installed, the other commands still run.

## The benchmark (step 3)

**Question:** does NSGA-II find better configurations than the alternatives with the same number of tries, and when can it stop?

**Compared:** NSGA-II, our current local search, random search, and TPE (Optuna's own default for one goal, so it costs almost nothing to add).

1. **Against the true best.** Studies cut down to a few thousand combinations at most, where everything can be tried. Measure how often each method
   finds the best, and how far off it is otherwise.
2. **Full size.** The real lines with all their settings. The best is unknown, so compare with the best that any method found, and say so.
3. **When to stop.** The best found after 50, 100, 200, 400, 800 and 1,600 tries. This replaces "why 400?" with a chart.
4. **How many runs each.** 3, 5 and 10 runs per configuration on one line: does the 30-run winner change?

**Fair:** the same configurations, limits, runs and number of tries for all. Methods that use chance repeat with 10 different seeds, and the table shows the
middle and the spread. Work out each configuration once and share the answer between the methods, but count it as a try for each of them.

**Lines:** rims, BMX and MIU 01 first (2, 5 and 8 stations), with highest throughput and shortest lead time. Two goals: throughput against cost
on BMX, comparing the area under the curve.

**Time:** measure a small part first and tell the user what the whole would take. Run it in the background on at most half the cores. If it would take over
40 minutes, use fewer lines or seeds and say what was left out.

**Decided before looking at the results:**

- NSGA-II is used for two goals in any case: the present search can't do that.
- For one goal, NSGA-II is used unless another method is clearly better on most of the lines. Then show the user and let them choose.
- The stopping rule is the smallest number of tries after which more than 95 % of the gain is there on every line.
- Publish what comes out, also when NSGA-II loses.

Files: `scripts/benchmark-search.mjs` or a Python script beside the search, `results/search-benchmark/<date>.json`, a table and charts.

## The page (step 5)

The goals stay the centre of the tab. In the style of the present page: pictures over text, sections that differ at one look.

- **Choosing:** the four goal cards. A second goal is an extra: "And weigh it against…", off at first.
- **While it runs:** the wow part. Each configuration appears as a dot, coloured by generation, those outside the limits faint. The best line climbs beside
  it. Generation, tried so far and best so far are written out.
- **One goal:** the winner as now, with "best found", the gain and its range, and how the search improved.
- **Two goals:** the trade-off curve as the main picture. Today's line is marked. Choosing a point shows its changes, cost and gain; a button uses it.
- **How it was found:** a small closed part naming the algorithm, how many were tried of how many there are, and why it stopped.
- Not by colour alone, usable with the keyboard, a table behind each chart, and calm with reduced motion.

At most 1,000 dots, and the page repaints as a whole: draw the chart on its own, and send progress once per generation.

## The committee's PDF (step 6)

One member of the committee is an expert in genetic algorithms. The PDF explains everything that was built, in enough detail to answer that person's
questions. File: `docs/planning/Factory MAS - Optimization Search Explained.pdf`, written after steps 1 to 5 from the code as it is then, not from this plan.

| # | Chapter | What it answers |
| --- | --- | --- |
| 1 | The problem | What is optimized, why simulation is needed, the size of the search space, why trying everything is not possible on real lines |
| 2 | Optuna | What it is, what a study, a trial and a sampler are, what it does for us and what our own code does, why a library, which version and why it is pinned |
| 3 | NSGA-II from the beginning | Population, generation, gene, dominance, non-dominated sorting, crowding distance, elitism; and how it behaves with only one goal |
| 4 | Our version, step by step | One generation followed on a real line, with a flow diagram and the numbers of that run |
| 5 | The encoding | One gene per setting, the position in an ordered list, a real chromosome written out and decoded |
| 6 | The operators | Selection, crossover and mutation exactly as Optuna 5.1.0 does them, with their probabilities, read from its source code |
| 7 | The score and the limits | Each goal's formula, the second goal, constraint handling, the production target |
| 8 | Luck in the simulation | Paired seeds, 5 runs to search, 30 to check, 30 new ones to confirm, 95 % ranges, the winner's curse |
| 9 | When it stops | Each stopping rule, the numbers in it, and the measurement behind them |
| 10 | Every choice and its reason | A table: the choice, the value, why, what else was considered, and whether it was measured, taken from a source or assumed |
| 11 | The benchmark | How it was made fair, all results, also where NSGA-II loses or ties |
| 12 | What it can't do | No guarantee of the best, assumed prices, few runs in the search, and what we would do next |
| 13 | Questions to expect | At least 25 with short answers: why not particle swarm, simulated annealing, TPE or NSGA-III, why this population size, how diversity is kept, what happens to duplicates, how it was validated |
| 14 | Glossary, code map and references | Where each part is in the code; only papers that were read in full are cited as support |

Rules for it: plain words first, then the exact term; pictures drawn from real runs; "best found", never "optimal"; nothing claimed that wasn't measured, read or marked
as assumed. The user reads it before it goes to anybody.

## Risks

| Risk | What to do |
| --- | --- |
| NSGA-II doesn't beat the present search with one goal | The benchmark says so; the user chooses. It still brings two goals |
| Two folders share one sandbox image name (`twingen-pilot`). `npm run agent` in a folder without the new Dockerfile puts the old image back, without Optuna | Bring step 1 to `main` early, and into both branches |
| A search takes over 20 minutes in the sandbox | Step 1 times it. Lower the limit before raising the time |
| Longer belts always win on throughput because places cost little | That is a result of assumed prices: say it, and offer cost as the second goal |
| Results kept from the old search differ from new ones | Keep the old files. Each new one names its algorithm |

## Papers to read before citing them

Only their summaries were read so far:

- [Multi-objective buffer allocation with NSGA-II and simulation, 2018](https://link.springer.com/10.1007/s10845-018-1435-6)
- [NSGA-II with discrete-event simulation for reconfigurable manufacturing, 2022](https://arxiv.org/pdf/2212.00581.pdf)
- [Energy-efficient buffer allocation, 2022](https://doaj.org/article/132896e4d46445a8a7a7ed0170925cf7): here another method beat NSGA-II
- [Survey of the buffer allocation problem](https://ouci.dntb.gov.ua/works/4EoGpDq9)
