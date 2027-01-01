# Changelog

Notable project changes are recorded here.

## Unreleased

- **Every change is saved on Compare, and nowhere else.** Optimization Search, the Analyst, "Change it myself", the 3D view and
  the Editor Agent now all lead to Compare. "Make it a new version" there has the Editor Agent build and test the change; it then comes back to
  Compare beside the line you have, where "Save version" keeps it. A new look from the Editor Agent is shown there before and after, and saved there too.
- **Compare shows what decides, and no more.** Good units, money, the price or the time through the line, and the slowest station.
  The shift of each station and the table of all figures are closed under them, one click away.
- **The Analyst's report is made to be read at a glance.** The answer stands beside one large figure. Each option it tried is a bar with
  its 95 % range, which opens on its money, its payback and what the Analyst says of it. Its other findings are short cards, some with a
  small drawing, and what to keep in mind stands apart. The words and the number check are as before.
- **Station Analysis and Line Analysis.** On the Line page each station is now a dial in place of a 3D picture: its ring is the
  whole shift, and a switch makes all dials show working, waiting, blocked, stopped or standing. The chosen station's details stand in one strip under
  them. "Behind the numbers" is now called "Line Analysis". Both sections open and close with a click on their head.
- **More changes can be built in 3D.** A whole station can be made faster, up to four times, as far as its machines can go; so can a
  robot whose step is several movements in the 3D. An upgrade that came with the line's own run (a faster robot or camera) can be built
  from Compare too, and so can both halves of "Tuning or an extra machine?".
- **An extra machine can be built in 3D.** The program puts the same station beside the first, with belts that share out the
  units and bring them back; no builder agent is needed, so it costs nothing. Each machine stops and is repaired on its own, in
  the simulation and in 3D, so numbers of stations with several machines changed a little: run old results again. It works wherever
  the floor has room for it, and says so where it hasn't.
- **Scrap can be tried at a station that never rejects.** Building it puts a pusher and a red bin behind the station. Setting the
  scrap back to 0 takes them away. Not offered where two stations stand against each other, with no belt between them.
- **Everything Improve proposes can be built.** "Change it myself", the Analyst and Optimization Search offer only what the 3D line
  can have. A test tries every offer on every saved line, and a version gives the same numbers as the result it was built from.
- **The station before a group of copies can stand in the middle of them.** It used to stand in line with copy A always. Ask the
  Editor Agent for it in words, and for another code on a station's sign ("call ST3 ST0"). The program makes both, with no agent building anything.
- **The Editor Agent says when a proposal isn't what you asked for.** Asking for a second machine and getting a new kind of
  station shows a red note on top, and its button says "Approve it anyway".
- **A new look for the Line and Improve pages.** The line's name stands under the emblem between two fine rules, the four
  figures each have a picture of their own, and Money is a stream you can follow. "Change it myself" is a
  workbench: pick a station, a belt or the shift on the line itself, then read down its sections. The Analyst is someone you talk to, and "Optimization Search"
  opens on its four goals. Nothing that could be done before is gone, and no number changed.
- **"My configurations" is a tray in the footer.**
  It moved there from the bar at the bottom of the page.
- **Versions are only for your versions.** Each one is a card with a picture of what it changed (with the one before
  it on a click), what was asked, what its documents say now and said before, and what it did to a shift. One click makes a
  version the default; one you don't need can be deleted and brought back. The form for exact numbers is gone: Improve and
  the Editor Agent make new versions. The check of the line at every stage is gone from the page too: each new version is
  still checked before it is kept, and its card says the result.
- **Tuning kept apart from an extra machine.** Under a search's result, "Tuning or an extra machine?" splits
  the gain in two parts that add up, each with its 95 % range and cost: what better settings give, and what one
  more machine at the slowest station adds after that. `npm run improve` keeps the same split in its trials.
  "Change it myself" marks what can be bought as tuning, better equipment or an extra machine.
- **"Change it myself" has each number once.** Its four tabs are gone: a part shows its speed, stops, quality and
  machines as sections, each with a figure that follows what you set. What can be bought stands under the number it
  changes, and its price is counted only if you want it. A price is for one value: another value asks for its own.
  A station's time is set machine by machine or as a whole, never both.
- **The line in 3D opens the Line page.** The 3D view is no longer a place of its own: the whole line plays a shift at the
  top of Line, centred, every station in view, with the shift's clock and the four figures over it. Click a station
  to read about it. "Full screen" opens the 3D view over the whole window at the same second.
- **"Behind the numbers", and the page's own questions.** The charts under the line have a new title and one switch, and
  another chart opens in its place: the page no longer jumps to its top. Deleting a result, throwing a version away and
  naming a trial ask in the page's own dialog. When the agent server is older than the page, it says to restart it.
- **`npm run agent:restart`, and "Build it in 3D" every time.** The new command replaces an agent server that runs in the
  background, where Ctrl+C can't reach it, but not while an agent is at work. A change handed to the Editor Agent after a
  version was made opened an empty conversation; now it asks "Shall I make it" again. A change that can't be built says
  why in a dialog, and a result that can't be built in 3D has no button for it.
- **A change goes from "Change it myself" to the Editor Agent.** "Build it in 3D" hands over what you set, before or after
  running it; the agent makes a new version once you say yes.
- **A configuration that isn't worth it can be deleted**, on Compare and in "My configurations".
  So can the extra machine the program tries by itself: it stays away when the line runs again.
- **Stops say what they are.** Each one is a random failure or planned maintenance, as the documents have it. Planned
  maintenance has one switch: do it during the break. No number of the simulation changed.
- **Optimization Search runs on a recognised algorithm.** Above 1,000 combinations it is NSGA-II, a genetic algorithm from the
  Optuna library, in place of our own search, and it ends when nothing gets better instead of at a fixed 400. You can weigh the goal
  against a second one, or against the cost: then you get a trade-off curve, with one point suggested. You
  see every configuration appear while it runs. Belts can now get longer too. A benchmark against three other methods is in
  `results/search-benchmark/`: it finds the best as reliably as the old search, not faster.
- **One kind of result.** The exact shift is gone, and so is its switch: every number is the average of
  one shift run 30 times, with its 95 % range. The Optimizer searches on 5 runs for each configuration
  (it was one exact shift). Lines saved before keep their 30-run results.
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
  change costs. Plain code searches, checks the best on 30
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
