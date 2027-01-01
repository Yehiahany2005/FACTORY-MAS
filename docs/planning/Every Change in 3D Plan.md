# Every proposed change can be built in 3D

Plan of 1 January 2027, approved the same day.

**Progress:** all eight steps are built (1 January 2027). Nothing is committed yet.

| What was asked | How it is now |
| --- | --- |
| One more machine at a station | Copies A, B, C… side by side with their own lanes, made by the program at no AI cost |
| Each machine stops on its own (1b) | Yes, in the simulation, its figures and the 3D. Stations with one machine give the same numbers as before |
| Whole station or one machine faster | Yes. The 3D finds a step by its name, or by its time where the station's code uses other names |
| Scrap at a station that never rejects | A pusher and a red bin behind the station, one for each copy |
| The way to the build | One route for all three tools, and a red note when the Editor Agent proposes something else than was asked |

**How it was proved**

- `agent/sim/buildable.test.mjs` tries every offer of the three tools on every line. `agent/sim/played-speed.test.mjs` plays every faster machine in 3D.
- Every kind of change, and several together, went all the way (result, version, 3D run, comparison, keep, one more on top) on the toy, rim,
  table, speaker, MIU and BMX lines. Each version gave the same numbers as the result it was built from.
- On the page, with saved answers in place of the live agents: versions from Change it myself, the Analyst and Optimization Search, built on top of each other.

**What can't be built, and so is not offered or is refused with the reason**

- Scrap where two stations touch (MIU ST7): there is no belt for the pusher.
- A second machine where the floor has no room (the speaker line, 10 × 8 m).
- Hurrying a wait for units (the infeed belts of MIU's packing stations): it isn't the machine's own time.

**Still open**

- Results of stations with several machines from before 1 January (BMX, MIU, and every what-if with an extra machine) use the old rule, where a stop
  halted all machines. Run them again before comparing.
- On the BMX line the 3D playback falls behind the simulation's log by up to 745 s. It did so before this plan too.
- Not tried with the live agents, which cost money.

The rest of this page is the plan as it was approved.

## The goal

Every change that **Change it myself**, **Ask the Analyst** or **Optimization Search** can propose can become a version of the line:
documents, simulation and 3D, tested and kept. "Simulation only" disappears as an answer. What can never be built is not offered.

## Where we stand: the audit

Every change the three tools offer was put through the code that writes a version's documents, on the 13 lines in
`src/station/generated` (some are edited copies of the same line). The counts are changes tried, not different problems.

| Change | Offered by | Accepted today | Refused today |
| --- | --- | --- | --- |
| One more machine at a station | all three (the search through "Tuning or an extra machine?") | 0 | **59 of 59** |
| Whole station faster | Change it myself, Analyst | 0 | **59 of 59** |
| Scrap at a station that never rejects | Change it myself, Analyst | 33 | **42 of 75** |
| A faster robot (as an upgrade) | Change it myself, Analyst | 32 | **8 of 40** |
| A machine's speed | Change it myself, Analyst | 458 | 0 |
| A faster camera (as an upgrade) | Change it myself, Analyst | 14 | 0 |
| Whole station slower | Change it myself, Analyst | 51 | 0 |
| Places on a belt | all three | all | 0 |
| Stops, repairs, tooling, shift, break | all three | all | 0 |

And two faults on the way to the build:

- **Upgrades that come with the line's own run.** Their card in Compare sends only the numbers of the simulation, not the change. For
  a faster robot or camera those numbers read as "whole station faster", so all 46 tried were refused, although the same upgrade
  sent as a change is accepted (`own` in `lab-model.js`; the server leaves `changes` out in `simulation.mjs`).
- **"Tuning or an extra machine?"** shows the line with both, but has no button to build it.

**What the audit does not prove.** "Accepted" means the documents take the change. The full test (3D run, simulation, comparison) was only
run for a longer belt and faster machines, on the rim line. Part 6 runs it for every kind.

## 1. One more machine at a station

### Why an AI agent should not write it

The try of 1 January on the rim line showed it. The documents mark every rim after ST1 as "machined", so the writer turned "a second
machining station" into an *inspection* station: about $0.94 spent, and half the rims would have reached painting unmachined. A second machine is
a copy of the first, so the program can make it: the same every time, with no AI cost.

### How it works

The line keeps **one** station ST1. Inside it stand two copies of the whole station, with a split before and a merge after:

```
                 ┌─ ST1 machine A ─┐
belt ── split ───┤                 ├─── merge ── belt ── ST2
                 └─ ST1 machine B ─┘
```

- **Documents.** The line's entry for ST1 gets `machines: 2`. Its own document doesn't change, so the "already machined" problem can't
  come up: a rim goes to one machine only, and every rim that leaves is machined.
- **3D.** A new kit part, `MachineGroup`, holds the copies and the transfer belts, and looks like one station to the line. No station code changes.
- **Who gets the next unit.** The first free machine, as in the simulation. With equal times that is one rim here, the next rim there.
- **Up to 6 machines**, on both sides of the belt, as the what-if allows. Signs read ST1 A, ST1 B.

### What is there already

- The simulation models several machines in one station, with their waits and blocks counted by the machine (`blocks.py`, `kpis.py`).
- The player and the recorder of the 3D line follow several machines in one station (`cycle.sequencers`; MIU's two paint booths use it).

### The hard parts

| Difficulty | What to do |
| --- | --- |
| **The way to the second machine takes time.** ST1 is 5 m deep, so the side way is about 6 m: 30 s at the belt's 0.2 m/s. Today's what-if counts 0 s | Each machine gets a waiting place on its own lane, so it doesn't stand idle while a rim rides to it. The simulation gets the same lanes, so the what-if and the 3D say the same. **The gain of 353 → 526 may come out a little lower, and more honest** |
| **A stop.** Today a stop halts every machine of the station | Each machine stops on its own: part 1b |
| **Stations with several machines built in** (BMX ST2 with 3 and ST4 with 4, MIU ST2 with 2) | A copy of the station adds all of them: 2 → 4, not 2 → 3. The tools offer only such numbers there |
| **Lines with no normal belt beside the station** (BMX: overhead rail; MIU: a shuttle, and two stations that touch) | The lanes use the same kind of transport as the line. Two stations that touch get a short belt between them first |
| **Packing stations** (MIU ST5 takes 4, ST6 takes 16) | A whole pack goes to one machine, as in the simulation |
| **Floor** | The layout grows sideways. A floor limit in the documents (the speaker line has 10 × 8 m) can refuse it, with the size it needs |
| **First and last station** | The split sits at the line's supply, the merge before its end |

## 1b. Each machine stops on its own

Added at the user's request on 1 January 2027.

**Today**, all machines of a station share one clock for each stop. The clock counts the working seconds of all of them, so a station with two
machines stops about twice as often, and each stop halts both. That counts too much against a second machine.

**New:** each machine has its own clock, its own repair and its own random draws. While A is repaired, B goes on and takes the units that come.

| Part | What changes |
| --- | --- |
| Simulation (`blocks.py`) | Clocks, repairs and maintenance (also in a break) for each machine. Machine A keeps today's random draws, so **a station with one machine gives exactly the same numbers as before** |
| The run's log | `down` and `up` say which machine. Old logs without it are read as "the whole station" |
| Figures (`kpis.py`, `summary.py`, `timeline.py`) | One of two machines stopped for 10 minutes counts as 5 station minutes, as waits and blocks are counted already. OEE, lost units, money and the slowest station follow from it |
| 3D | Only the machine that stopped stands still, with its own red light. The other one works on |
| The page | Stops read "ST1 B, Machine stop" |
| Documents | A stop may be marked as one of the whole station, for something the machines share, such as the power. Unmarked means one machine |

**Which results change:** only stations with more than one machine: BMX ST2 (3) and ST4 (4), MIU ST2 (2), and every what-if with an extra
machine. All others stay the same to the last digit, and a test proves it. Results of the old kind are marked "run again"; they are never mixed with new ones
in one comparison. Saved trials and the benchmark in `results/` stay as they are, with a note on which rule they used.

## 2. Whole station faster

Refused today because "its machines need that time to move". The program can already make a whole station *slower* by stretching all
its steps. The same works the other way: every step of the station gets faster by the same share, up to 4 times.

Tried on a scratch copy of the code: a 20 % shorter time was accepted at 53 of 59 stations, half the time at 52, and about a quarter at 44. The
rest need these fixes:

- the rate that a station with several machines is accepted at has to move along (MIU ST2, BMX);
- a ride on a belt can't be hurried, so the form's lowest value becomes what is really possible at that station.

The page keeps "Machine by machine" as the first choice, since that is what one buys.

## 3. Scrap at a station that never rejects

The station has nowhere to put a bad unit. The program adds a **reject gate** at its exit: a pusher and a bin from the kit, on the same
wrapper as the machine group. It is added to the documents too, as an outcome with its share. No AI is needed.

A tooling upgrade (less scrap) already works, because it is only offered where there is scrap.

## 4. A faster robot whose work is several movements

At three stations (speaker ST2, table ST2, MIU ST4) one document step, such as "Fit leg 2", is several movements in the 3D, mixed with others.
The program then can't find them by name. It can change the pace of the whole state they are in, by the share that gives the right total. The
time is exact; other movements in that state also go a little faster or slower, and the change says so.

## 5. The way to the build

- **One route.** Every result carries its real changes, never only the simulation's numbers. This repairs the robot and camera upgrades.
- **A build button** for "tuning and the extra machine" in Optimization Search.
- **The Editor Agent uses it too.** "Add a second ST1 machine" in words becomes this change, not a new station by an AI.
- **A guard for stations that an AI does write.** The document is compared with what was asked (its machines and what it does). When they
  differ, the approval card says so in red at the top, before the money is spent.

## 6. Proof that it holds

1. **The audit becomes a test.** It fails when any tool offers a change that can't be built, on every line. A new kind of change can't be forgotten.
2. **The full test for every kind of change**, on the rim, BMX, MIU and speaker lines: version made, 3D run, simulation equal to the 3D, comparison.
   A stop at one machine while the other works on is one of the cases. Several kinds together as well, such as a second machine with a longer belt and a faster arm.
3. **By eye**, in screenshots: no copy inside a fence, belt or another station; units don't jump at the split and the merge.
4. **From all three tools**, by clicking: propose, build, keep, and one more change on top.

## The order

| Step | What | Size |
| --- | --- | --- |
| 1 | The one route, and the build button in Optimization Search (part 5) | small |
| 2 | Whole station faster, and the robot with several movements (parts 2 and 4) | small |
| 3 | Each machine stops on its own, in the simulation and its figures (part 1b) | medium |
| 4 | **Trial:** two ST1 on the rim line, 3D and simulation side by side, stops included. Go on only when they match | medium |
| 5 | The machine group for every station and line, with the hard parts above | large |
| 6 | The reject gate (part 3) | medium |
| 7 | The Editor Agent's words and the guard (part 5) | small |
| 8 | The audit as a test, the full tests, the look, the documents | medium |

After step 4 you see your own rim line with two machines, and can still change the design before the large step.

## What is not part of this

- Two *different* machines side by side, or a line that splits into two routes with different work.
- A new kind of station. That stays the work of the Editor Agent and the Builder.
