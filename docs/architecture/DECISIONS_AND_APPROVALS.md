# How it decides, and what waits for the engineer

Five decisions are made on the way from a description to a better line. Each picture shows one, and names the file
that holds the rule. A model may propose; plain code or the engineer decides.

## 1. A number is missing from the description

```mermaid
flowchart TD
  A[A topic of the checklist] --> B{Did the engineer say it?}
  B -- yes --> U[Written as the engineer's]
  B -- no --> C{What kind of topic?}
  C -- always ask --> Q[Asked, with a suggestion]
  C -- ask if unclear --> Q
  C -- usually assume --> G[Written as a guess]
  Q -- answered --> U
  Q -- the suggestion is fine --> S[Written as accepted]
  B -- two things can't both be true --> X[Shown as a conflict and asked] --> Q
  G --> L[Listed under Things I guessed]
  L --> P{Engineer approves the documents}
```

| Rule | Where |
|---|---|
| Which topics are always asked, and never guessed | [checklist.mjs](../../agent/clarifier/checklist.mjs) |
| Every turn is checked: no guess where asking is required, at most 5 questions a reply and 10 in all | [turn.mjs](../../agent/clarifier/turn.mjs) |
| Numbers that still can't be true together are refused, with how to fix them | [validateSpec.js](../../src/spec/validateSpec.js), [validateLineSpec.js](../../src/spec/validateLineSpec.js) |
| Shift, money and power that were never given are marked "assumed" wherever they are shown | [inputs.mjs](../../agent/sim/inputs.mjs) |

## 2. How the line is simulated

There is one template: the `twinsim` blocks (Source, Belt, Station, Sink) joined in line order. Every line made
so far uses it. The choice is only whether something in the documents does not fit it.

```mermaid
flowchart TD
  A[Approved documents] --> B{Units pass the stations one by one, in a row?}
  B -- yes --> C[The standard blocks, one Station per station]
  B -- "no: batches, flows that join, a shared robot" --> D[The Sim modeller writes that part itself, the rest stays blocks]
  C --> V[Sim validator]
  D --> V
  E[A changed line] --> F{Still the same stations?}
  F -- yes --> G[The same model on the new numbers]
  F -- "no: one added or removed" --> H[Standard blocks, written by the program]
  G --> V
  H --> V
```

| Rule | Where |
|---|---|
| When the modeller may write its own process | [the twinsim handbook, section 3](../../sim/twinsim/HANDBOOK.md) |
| No number may be typed into a model; only three libraries are allowed | [lint.py](../../sim/twinsim/lint.py) |
| Which model a changed line gets | [version-files.mjs](../../agent/line-builder/version-files.mjs), `modelFor` |

## 3. Is the model right?

```mermaid
flowchart TD
  M[model.py] --> L{Lint} -- problem --> F
  L -- fine --> R[Five runs, twelve checks, and the 3D line's own run] --> O{Any problem?}
  O -- no --> A[Accepted]
  O -- yes --> F{Fixed twice already?}
  F -- no --> X[The Sim fixer gets the problems] --> L
  F -- yes --> N[Needs attention: a person looks]
```

Documents go the same way with at most 3 repairs, and a built station with at most 2 fix rounds.

| Rule | Where |
|---|---|
| The checks | [validator.mjs](../../agent/sim/validator.mjs) |
| Two fixes, then "needs attention" | [modeller.mjs](../../agent/sim/modeller.mjs), `MAX_FIX_ROUNDS` |
| Three document repairs, then a person | [writer.mjs](../../agent/spec-writer/writer.mjs), `MAX_REPAIRS` |

## 4. Which experiment answers the question?

```mermaid
flowchart TD
  Q[The engineer's question] --> K{Clear enough to test?}
  K -- no --> B[The Analyst asks back] --> Q
  K -- yes --> P[A plan: what changes, what is measured, and why each experiment]
  P --> C{Eight checks by code}
  C -- fail --> R{Repaired twice?}
  R -- no --> P
  R -- yes --> E[Said to the engineer]
  C -- pass --> G{Engineer presses Run it} --> X[The program runs it]
  X --> W[The Analyst writes the report] --> N{Every number in the results?}
  N -- no, at most twice --> W
  N -- yes --> S[Shown]
```

The checks hold a plan to what the line can take: changes it can have, upgrades from the catalogue at the
catalogue's price, each run 30 times. The code is
[analyst.mjs](../../agent/sim/analyst.mjs) (`checkPlan`, `numberCheck`), with the changes in
[changes.mjs](../../agent/sim/changes.mjs) and the prices in [upgrades.mjs](../../agent/sim/upgrades.mjs).

## 5. What does the Optimizer recommend?

The Optimizer buys nothing: it changes buffers, repair times and when planned stops happen.

```mermaid
flowchart TD
  G[Goal and limits set by the engineer] --> S[Search on 5 runs each: every combination, or NSGA-II when there are more than 1,000]
  S --> L{Target reached, and no fewer units if that was asked?}
  L -- no --> D[Dropped]
  L -- yes --> T[The best five on 30 runs]
  T --> E{Within 1 % of the best?}
  E -- several --> C[The cheapest, then the fewest changes]
  E -- one --> W[That one]
  C --> F[Checked on 30 new runs against the line as it is]
  W --> F
  F --> V{Gain clear?}
  V -- yes --> R[Recommended, waits for the engineer]
  V -- no --> N[Says that it did not hold up]
```

**The goal against the cost of changes.** Every change has a one-off cost. For the profit goal it is spread over 500
shifts and taken off the profit. For the other goals, results within 1 % count as equal and the cheapest
wins, so a costly change has to earn more than 1 %. The line as it is takes part all the way, so "change
nothing" is a possible answer.

**The algorithm.** Above 1,000 combinations the search is NSGA-II, a genetic algorithm, from the Optuna library (decided by the
engineer on 31 December 2026, in place of a home-made local search). The reasons:

- it is published and recognised, and it takes one goal or two: with two it gives the whole trade-off curve;
- measured on three lines it finds the best as reliably as the search before it. It isn't faster, and no method was
  clearly the best ([the benchmark](../../results/search-benchmark/));
- its numbers are measured or taken from the library: 40 configurations a generation, the end after 8 generations without a
  gain, 1,000 tries at most. It repeats exactly: fixed seed, pinned versions.

It gives the best found, not a proof that nothing is better. No AI model takes part.

With two goals the engineer weighs them: a curve of at most 8 confirmed points, one of them suggested. The code is
[search_nsga2.py](../../sim/twinsim/search_nsga2.py) and [optimize.py](../../sim/twinsim/optimize.py); what may change and its cost is in
[optimizer.mjs](../../agent/sim/optimizer.mjs).

**The rule for the best run**, in one line: reaches the limits by the low end of its 95 % range;
then best by the goal; then cheapest; then fewest changes; then confirmed on runs it was not chosen on.
An upgrade is chosen the same way for every line: of those whose gain is clear on seeds 1–30, the one that
pays back soonest ([evaluate.mjs](../../agent/sim/evaluate.mjs), `pickUpgrade`).

## What waits for the engineer

The order of the steps is a LangGraph graph written in code ([graph.mjs](../../agent/server/graph.mjs)); no model chooses what
runs next. At each step the graph stops (`interrupt()`) until a person sends one of the actions that step allows.

| What | Who | What holds it | If refused, or not there yet |
|---|---|---|---|
| The summary of the description | Engineer confirms it in the chat | "describe" gate; the writer won't start without it (`pipeline.mjs`) | The chat goes on; nothing is written |
| **The documents**, with everything guessed | Engineer: *Approve* | "spec" gate; `writer.approve()` refuses while a check still fails. A model can't approve: the program owns that field | Stays a draft. Building answers "Approve the spec first" |
| Every change to the documents | Engineer: *Accept* or *Reject*, before and after side by side | One proposal at a time (`writer.propose`, `accept`, `reject`) | Rejected: the document stays as it was |
| Starting a build | Engineer | "build" gate | Nothing runs |
| A model or station that still fails after its fixes | Engineer | Status "needs attention"; the Simulation page stays closed ([how it looks](../media/needs-attention.png)) | Try again, or change the documents |
| An Analyst's plan | Engineer: *Run it* | `sim/analyst/run`; a plan with a failed check is refused | Nothing is run |
| Keeping a changed line | Engineer: *Keep* | `versions.mjs`: only a version that passed its test, at the same revision | "Test the version first" |
| Making a version the default | Engineer, with a written reason | `versions.mjs`, `makeDefault`; kept with its date | "Say why"; the old default stays |
| Using what the Optimizer found | Engineer: it becomes a version, and passes the two rows above | [simulation.mjs](../../agent/server/simulation.mjs), `versions.mjs` | The line stays as it is |

**Autopilot** is off unless the engineer switches it on. It then presses the buttons up to the review for them: it
confirms the summary, approves the documents and starts the build. It sends the same actions through the
same gates, so what a check refuses stays refused; it asks for a fix twice at most, then pauses and hands back
([autopilot.js](../../src/station-builder/common/autopilot.js)). A build made this way was not read by a person before
it started.

## The graph

Drawn by the program from its own code (`GET /agent-api/graph` on the agent server). `describe`, `spec`, `build`, `review`
and `done` are the gates; the others are the steps, and each comes back to `route`.

```mermaid
graph TD
  start([start]) --> route
  route -.-> describe & spec & build & review & done
  describe -.-> clarifier
  spec -.-> clarifier & specWriter & approval
  build -.-> builder & simulation
  review -.-> reviewer & builder
  done -.-> reviewer & builder & simulation & specWriter & approval
  clarifier & specWriter & approval & builder & reviewer & simulation --> route
```
