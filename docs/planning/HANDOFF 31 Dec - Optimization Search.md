# Handoff, 31 December 2026: Optimization Search with Optuna and a genetic algorithm

For the Claude Code chat that builds [the plan](Optimization%20Search%20Plan.md). To open that chat, the user can paste:

> Read "docs/planning/HANDOFF 31 Dec - Optimization Search.md" and its plan, and do steps 1 to 3. Stop after the benchmark and show me the results. Everything free; ask me before any paid run.

## Where it stands

| What | State |
| --- | --- |
| The plan | All six steps are built, not committed (1 Jan 2027) |
| Branch | `Optimization-Search`, made from `main` at `bd28abd` "Simulation UI changes" |
| The tab's name | Changed from "Find the best settings" to "Optimization Search". The big button inside still says "Find the best settings" |
| Tests on `bd28abd` | 98 Python and 178 page and simulation tests passed. The server and agent tests were stopped before they ended: **run them once before changing anything** |

## Your first actions

1. Read this file and the plan. Where they disagree with the code, trust the code and tell the user.
2. Run `git status` and `git branch --show-current`. You should be on `Optimization-Search`.
3. In a folder of its own (see below), set it up: `npm ci`, then `python3 -m venv sim/.venv && sim/.venv/bin/pip install -r sim/requirements.txt`.
4. Run the tests as they are, so that you know what was failing before you started.
5. Do step 1, then 2, then 3. **Stop and show the user the benchmark** before steps 4 to 6.

## Decided with the user

- A professional, recognised algorithm replaces our own search: Optuna with NSGA-II.
- It doesn't guarantee the best possible configuration, and that is fine for an optimization algorithm. We say "best found".
- The three ways on Improve stay: Change it myself, Ask the Analyst, Optimization Search.
- Tuning and an extra machine stay apart: tuning = tuned − now, the machine = both − tuned. The search itself never buys anything.
- The benchmark comes before the page.

**Proposed in the plan, not yet confirmed by the user:** the second goal and its trade-off curve, longer belts by default, and the starting numbers (population 40, 5 generations
without improvement, 1,000 configurations at most). Show them with the benchmark.

## Two chats at once

Another chat may be changing the look of the page meanwhile. Two chats in one folder share its files and its branch, so each needs its own folder.

| | This chat | The UI chat |
| --- | --- | --- |
| Folder | a separate one, `../FactoryMAS-optuna` | the usual one, `FactoryMAS` |
| Branch | `Optimization-Search` | its own, from `main` |
| Changes | `sim/`, `agent/sim/optimizer.mjs`, `agent/sim/python.mjs`, the search part of `agent/server/simulation.mjs`, `scripts/`, `results/` | `src/station-builder/` |
| Leaves alone | the page, until step 5 | `optimizer.js`, `optimizer-model.js` and the `ag-opt` styles |
| Ports | 5176 and 5174 | 5175 and 5173, as always |

- To run this folder's own page: `TWINGEN_AGENT_PORT=5176 npm run agent`, and `TWINGEN_AGENT_URL=http://127.0.0.1:5176 npm run dev -- --port 5174 --strictPort`.
- Before step 5, merge `main` into this branch, once the UI chat's work is there.
- Both folders share the sandbox image `twingen-pilot`. Restarting `npm run agent` in the folder without the new Dockerfile puts the old image back. See the plan's risks.
- `agent/builds`, `agent/config/crew.json`, `sim/.venv` and `node_modules` aren't in git, so a new folder starts without them.
- Don't run the benchmark or all tests in both chats at the same time: the computer has 8 cores and slows down for both.

## How to work here

- **Ask before every paid run.** The search itself is free. The Analyst and the Editor Agent may be set to a real model in the user's own crew: don't press their buttons there. Use the mock agents.
- Commit or push only when the user asks. Never name Claude or Anthropic in a commit or pull request, also not as co-author.
- The repository is **public**. Don't add `docs/Committe file/`, `docs/output diagrams/` or the PDFs in `docs/planning/`; leave the deleted `.pptx` alone too.
- Write to the user in plain, short words. The 30 are called "runs". A price without a source says "assumed".
- Stop only programs you started yourself.
- Keep commands short: run tests in parts, long ones in the background. Leave `agent/pilot/runs` and `agent/review/runs` out; they hold old copies whose tests fail.

```bash
sim/.venv/bin/python -m pytest sim/tests/test_optimize.py -q         # the search (all of sim/tests took over 6 minutes)
npx vitest run src/station-builder src/sim                           # the page and the simulation's own code
npx vitest run agent/sim agent/server --exclude '**/runs/**'         # the server's part
npm run improve -- toy-car-line-sonnet --goal leadTime               # a whole search from the command line, writes to results/
```

## Progress

| Step | State |
| --- | --- |
| 1 Setup | done: optuna 5.1.0 and numpy 2.4.6, sandbox image rebuilt. The heaviest search takes 74 s in the sandbox |
| 2 The search | done (the search used before was removed on 1 Jan 2027, its description is in the benchmark's report): `sim/twinsim/search_nsga2.py`, used by `optimize.py`. With one goal, only the goal is compared, and changes that do nothing are undone at the end |
| 3 Benchmark, then stop for the user | done, results in `results/search-benchmark/2026-12-31.md`. The user asked for steps 1 to 5 in one go, so it did not stop. No method was clearly better, so NSGA-II stays; it stops after 8 generations without a gain, at most 1,000 configurations. Run again on 1 Jan after a correction (today's line, the smallest and the largest never became parents): the one to use is `2027-01-01.md` |
| 4 Server | done: second goal, live points, taking another point of the curve (`sim/optimize/pick`) |
| 5 Page | done: second goal, live chart, trade-off curve, how it was found |
| 6 Documents | done (1 Jan 2027). The PDF is `docs/planning/Factory MAS - Optimization Search Explained.pdf`, its source `docs/planning/optimization-search-pdf/`. The user reads it before anyone else |
