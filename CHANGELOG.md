# Changelog

Notable project changes are recorded here.

## Unreleased

- **A new look for the Line and Improve pages.** The line's name hangs as a sign from the emblem, the four
  figures each have a picture of their own, and Money is a stream you can follow. "Change it myself" is a
  workbench: pick a station, a belt or the shift on the line itself, then its numbers (as sliders), tuning,
  better equipment or an extra machine. The Analyst is someone you talk to, and "Find the best settings"
  opens on its four goals. Nothing that could be done before is gone, and no number changed.
- **Tuning kept apart from an extra machine.** Under a search's result, "Tuning or an extra machine?" splits
  the gain in two parts that add up, each with its 95 % range and cost: what better settings give, and what one
  more machine at the slowest station adds after that. `npm run improve` keeps the same split in its trials.
  "Change it myself" sorts its upgrades into tuning, better equipment and extra machine.
- **One kind of result.** The exact shift is gone, and so is its switch: every number is the average of
  one shift run 30 times, with its 95 % range. The Optimizer searches on 5 runs for each configuration
  (it was one exact shift) and tries at most 400 of them. Lines saved before keep their 30-run results.
- **Everything measured, in one table** (`results/`): improvement (as it is, tuned, upgraded, both, on
  two sets of fresh shifts), lines of 3 to 24 stations, and a fixed set of wrong and right inputs. Each
  is one command that keeps its result, and `npm run results-table` puts them in one table. The
  scorer for a published line is ready (`npm run accuracy`).
- **One version followed through every stage.** `npm run trace` takes a line, or one change to it, from the
  documents through the model, the validator, the 3D line and 30 shifts, plants a wrong link on the way and
  writes a page of what matched. The five decisions and everything that waits for the engineer are drawn in
  `docs/architecture/DECISIONS_AND_APPROVALS.md`.
- **A lost unit is caught** when a run says it finished: every unit must have left the line.
- **Five more impossible inputs are refused**, found by that set: more units an hour than the station's
  own pace, a target that forgets the scrap, breaks that leave no shift, outcomes that add up to more
  than every unit, and a product more than twice as wide as its belt.
- **Every number can be followed back to its run.** "Where do these numbers come from?" under each
  result shows the line version, the change, the mode, seeds, shift, unit balance, model and commit,
  and "Run it again and compare" checks that the same run gives the same numbers.
- **One matching report for every stage.** `npm run layout-diff` and the Edit line tab compare ids,
  links, capacities, units and counts across the documents, params.json, a SimPy run and the 3D line.
- **The whole line drawn on the Documents step**, from above and to scale, before anything is built.
- **Units add up.** Every run is checked: started = good + scrapped + still in the line.
- **Impossible inputs are refused with a way out**: two rates for one station, repairs longer than the
  time between breakdowns, everything scrapped, overlapping stations, a target no shift reaches,
  missing links. How each document got through the checks is kept and shown.
- **Optimizer.** A new tab on the Simulation page finds the best settings of a line you already have:
  belts, repair times and planned stops. You choose the goal, what may change, its limits and what a
  change costs, in a form or in a sentence you confirm. Plain code searches, checks the best on 30
  random shifts and confirms the winner on 30 fresh ones, and says so when they don't. The winner can
  be explained by the Analyst, saved as a trial, built as a version, or set beside an upgrade.
- **One Analyst tab: questions, what-ifs, upgrades.** "What-ifs" and "Ask the Analyst" are one tab
  with one list of results. A what-if can make several changes at once and now covers belts, a
  machine's own speed, the shift's length and breaks. Upgrades (faster robot or camera, second
  machine, bigger buffer, more reliable parts, quicker repair, better tooling) are offered only where
  the equipment exists, with prices marked "assumed" until you give a source, and each result says
  whether it pays back in time. The Analyst says why it chose each experiment and can't make up a
  price. Results can be compared side by side, saved as a trial, or built as a version of the line.
- **Edit line: versions of a line.** A new tab on the Simulation page changes a built line: numbers,
  machine speeds, belts, taking any station out, adding one, or a request in words. Every change says
  what it affects, and a set of changes becomes a new version with its own documents, simulation and
  3D, tested beside the version it came from. Any version can be made the default, with a reason, and
  going back works the same way. "Revise" on the approved documents leads there; looks saved in the
  Part editor join the same list. `npm run layout-diff` compares a line's document, SimPy and 3D.
- **A full belt stays full through a break.** A station that waited for a unit could take one during a
  break, which let one unit too many onto a full belt in SimPy. The three lines' results are unchanged.
- **Simulation: exact shift, own inputs, trials.** The Simulation page now starts on one exact
  shift worked out from the averages; the 30 random shifts are one click away and unchanged. The
  target and prices come from the approved documents, every number of a line can be set on the
  Settings tab, and "Save as trial" keeps results in `results/trials/` to run again.
- **Factory MAS.** The project is now Factory MAS, *Intelligent Multi-Agent Factory Simulation*,
  with an animated logo (`src/brand/`). The TwinGen and "digital twin" wording is gone from every
  page; the see-through view is now called **Holo**.
- **Pipeline only.** `/` opens the Station Builder. The old 3D app (Machine and Scene tabs, the
  drag-and-drop scene editor, model import) is removed; the new **Station viewer**
  (`station.html`) shows one built station and serves the automatic checks' test address.
- **Restructure.** `src/agent-ui/` → `src/station-builder/` (grouped by step), the 3D plumbing →
  `src/engine/`, the docs → `docs/architecture/`, `docs/planning/`, `docs/changes/`. Map:
  `docs/STRUCTURE.md`. Details: `docs/changes/2026-12-24-pipeline-only-and-restructure.md`.
- Initial changelog setup.
