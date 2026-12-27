# Checked against the criteria, line by line

Checked on 2026-12-27 against the course's discussion criteria, the gap analysis of 2026-12-25 and the to-do plan
(T1–T23). **Met**: it can be shown now, with the evidence named. **Partly**: some of it can. **Missing**: not there.
The numbers come from [results/RESULTS.md](../results/RESULTS.md); how to read them, weak ones included, is in
[results/README.md](../results/README.md).

| Criterion | 25 December | Now | What is still open |
|---|---|---|---|
| Core accuracy | 50 % | **Partly** | The reference line, and the live run that is scored against it |
| Decision strategy | 55 % | **Met** | – |
| Dynamic adjustments | 35 % | **Met** | – |
| Continuous improvement | 55 % | **Met**, but prices have no source | Sources for the prices |
| User interaction | 70 % | **Met** | A rehearsal |
| System integration | 75 % | **Met** | – |
| Scalability | 20 % | **Partly** | Generation time at two sizes, and the original description run again |
| Invalid input | 70 % | **Met**, but the repair rate comes from chosen runs | A repair rate over all live runs |
| Presentation | 50 % | **Partly** | The slides |
| Documentation | 55 % | **Partly** | The report and each member's contribution |

## Core accuracy

| Asked for | | Evidence, or what is missing |
|---|---|---|
| A new description with known station rates | Missing | Waits for the reference line to be chosen with the team |
| Compare the generated model with a reference line | Missing | The scorer is ready and tested ([accuracy.mjs](../agent/sim/accuracy.mjs), `npm run accuracy`); it has nothing to score yet |
| Field accuracy, routing and bottleneck match, output an hour, units in the line, utilisation, cycle in minutes | Partly | All of them are scored by it; no result yet |
| Generated kept apart from hand-built | Met | "Source" column in [RESULTS.md](../results/RESULTS.md) |
| Agent-written model against the hand-written toy car model (T10) | Missing | Needs a live run |
| Other measures | Met | Good units, scrap, lead time, OEE, blocked and waiting time, money: [KPIS.md](../sim/KPIS.md) |

## Decision strategy

| Asked for | | Evidence |
|---|---|---|
| How missing information is resolved | Met | [Decisions, 1](architecture/DECISIONS_AND_APPROVALS.md) |
| How a simulation template is chosen | Met | Decisions, 2. There is one template, the `twinsim` blocks; the choice is whether a line needs more than it |
| How results are validated | Met | Decisions, 3; [validator.mjs](../agent/sim/validator.mjs) |
| How experiments are selected | Met | Decisions, 4; every experiment of a plan says why it was chosen |
| The optimizer weighs the goal against the cost of changes | Met | Decisions, 5; [optimize.py](../sim/twinsim/optimize.py). It names one recommendation and why the runners-up lost. It does not draw a curve of output against cost (T14 asked for one) |
| Where the engineer must approve | Met | The table at the end of the same page |

## Dynamic adjustments

| Asked for | | Evidence |
|---|---|---|
| Change one buffer | Met | First belt of the toy car line, 23 → 1 place: 1,666 → 685 good cars a shift (−989 to −973), ST1 blocked 19 → 67 % of the time ([trace](../results/trace/2026-12-27-toy-car-line-sonnet-belt-st1-capacity-1.md)). 23 → 4 places: no cars lost, lead time 742 → 455 s ([trace](../results/trace/2026-12-27-toy-car-line-sonnet-belt-st1-capacity-4.md)) |
| Or remove a station | Met | ST3 taken out: a line of two stations that runs in SimPy and 3D ([trace](../results/trace/2026-12-27-toy-car-line-sonnet-st3-remove.md)). It makes more cars, but nobody checks them |
| Follow the revision through simulation and 3D | Met | The same pages: documents, params, model, validator, 3D, 30 shifts |
| Reject a wrong connection, then check that both agree | Met | Each trace plants a wrong link first: refused, with its reason; the right one then gives 0 differences. The reviewer agent was not asked to find a wrong link in a built scene: the check stops it before anything is built |
| Count mismatches between layout and scene | Met | 0 of 48 on each of the three lines; a planted moved station and wrong link are found ([scalability](../results/RESULTS.md)) |

## Continuous improvement

| Asked for | | Evidence |
|---|---|---|
| Initial against optimized on paired seeds | Met | Three lines, two goals each, 30 shifts: RESULTS.md, Continuous improvement |
| The recommendation run again on its own | Met | Chosen on seeds 1–30, measured on 101–130, and again on 201–230 |
| 95 % ranges, and the change after equipment cost | Met | Every row. The equipment's price is spread over 500 shifts |
| Tuning kept apart from extra machines | Met | Four rows each: as it is, tuned, upgraded, both. For the speaker line the best upgrade is a quicker repair, which overlaps with tuning |
| A dated earlier run, or a published result | Met | The baseline of commit `6f2e335`: production numbers identical. Textbook laws: units in the line are within 0.7 to 2.9 % of Little's law, and no line beats its slowest station |
| Units, sample size, change | Met | Columns of the table |
| How the best trials were chosen | Met | One rule, written down: Decisions, 5 |
| Costs with a source (gap analysis, 10) | Partly | Every price is an assumption, marked as such. Each gain is also given with equipment 50 % cheaper and dearer |

## User interaction

| Asked for | | Evidence |
|---|---|---|
| Correct an unclear requirement | Met | The Clarifier asks and shows conflicts; changes to the documents are shown before and after |
| Inspect the proposed layout | Met | The line drawn from above, to scale, on the Documents step before approval ([line-sketch.js](../src/station-builder/steps/documents/line-sketch.js)) |
| Compare two alternatives | Met | Results side by side, and two versions in 3D on one clock |
| Trace a throughput to its configuration, time and run | Met | "Where do these numbers come from?" under every result, with "Run it again and compare" ([source.mjs](../agent/sim/source.mjs)) |

## System integration and communication

| Asked for | | Evidence |
|---|---|---|
| One version through simulation, checks, experiments and scene | Met | [The toy car line as built](../results/trace/2026-12-27-toy-car-line-sonnet.md), and the two other lines beside it |
| Match ids, links, capacities and units | Met | The last table of the same page |
| Completed and unfinished units against the input | Met | "Units" on the same page: started = good + scrapped + still in the line, at each stage |
| How the agents communicate | Met | The graph in [Decisions](architecture/DECISIONS_AND_APPROVALS.md) |

## Scalability

| Asked for | | Evidence, or what is missing |
|---|---|---|
| Add a station type, or more stations | Met | A camera station can be added to any line; measured at 3, 6, 12 and 24 stations. A line document takes at most 12, so 24 can be simulated but not ordered |
| Simulation run time at both sizes | Met | 30 shifts: 2.2 s at 3 stations, 23.7 s at 24 ([chart](../results/run-time.svg)) |
| Scene errors at both sizes | Met | 0 of 48, 90, 174 and 342 comparisons differ |
| Wrong links and misplaced stations a scene | Met | 0 at every size; the planted ones are found |
| Generation time at both sizes | Missing | Needs a live run. The added stations came from the team's ready one |
| The original description run again | Missing | Needs a live run |

## Invalid input

| Asked for | | Evidence |
|---|---|---|
| Contradictory rates, overlapping layout | Met | RESULTS.md, Robustness, and each case in [the last run](../results/robustness/2026-12-27-5.json) with the check that refused it |
| Impossible throughput, missing connections, counts that don't add up | Met | The same |
| Capped repairs, then a person | Met | A writer that never gets it right stops after 3 repairs; a model after 2. Mock has a saved case, `toy-car-needs-attention`, that ends in "needs attention" ([picture](media/needs-attention.png)) |
| Wrong inputs accepted | Met | Sets the checks had not seen: first runs 3 of 51, 2 of 18 and 1 of 5. After closing those gaps: 0 of 74. The 7 planted models: 0 accepted |
| Repair success rate, repairs a document | Partly | 13 repairs for 12 documents (1.08 each), all successful, but from three live runs chosen because they ended well |
| Orders hidden in the text | Met | Two cases: the documents stay a draft. One of the Clarifier's test conversations does it too |

## Presentation

| Asked for | | Evidence, or what is missing |
|---|---|---|
| Each student shows their contribution | Missing | The team has to write it |
| A buffer's effect on bottleneck, scene and cost | Partly | The numbers are in the two buffer traces above; no slide yet |
| A results table with sources, best runs and failures | Met | RESULTS.md; the failures of the agents' own tests are at its end |
| One number of crews everywhere | Partly | The README says three; the slides said four |

## Documentation

| Asked for | | Evidence, or what is missing |
|---|---|---|
| Design and setup | Met | [README](../README.md), [the design record](architecture/STATION_BUILDER_AGENT.md) |
| Limitations | Partly | Honest notes beside each result in [results/README.md](../results/README.md); no single section yet |
| Individual contributions | Missing | The team has to write it |
| Station specifications, routing, run lengths, seeds, costs, outputs | Met | In each line's folder and in every trial file |
| A results table that can be made again: all values, sources, best and failed, baselines | Met | `npm run results-table`; each area names its command. The agents' earlier tests are copied by hand and can't be run again |
| The report itself (T20) | Missing | Planned after the reference line |

## The to-do plan, task by task

| Done | Partly | Open |
|---|---|---|
| T1 trials, T2 mismatches, T3 impossible targets, T4 robustness table, T5 trace, T6 decisions, T7 number's source, T9 scorer, T11 buffer, T13 station removed, T15 four arms, T16 dated and textbook comparison, T17 sizes, T19 results table, T22 sketch | T12 bad connection (refused by the checks; not tried on the reviewer agent), T14 optimizer (no curve of output against cost) | T8 answer key, T10 scored runs, T18 live build at two sizes, T20 report, T21 slides, T23 rehearsal |
