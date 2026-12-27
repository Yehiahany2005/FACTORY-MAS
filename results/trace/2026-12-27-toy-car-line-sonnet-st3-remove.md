# Wooden toy car line: one version through every stage

Written by `npm run trace` on 2026-12-27 at commit `5a8c4ab`. Don't edit it by hand.

## What changed

- **ST3 Check wheels taken out.** The line now ends at ST2, with the product at stage "axled".

## A wrong link, planted first

ST2 leads back to ST1: **refused**. Line: /stations: ST1 → ST2 → ST1 is a loop: a product would never leave the line. To fix it: let each station hand on to the next one only, and the last one to none

With the right link the documents have 0 problems, and go on:

## The chain

| Stage | What it is | Result |
|---|---|---|
| Documents | revision 1, hash 09d88830f6 | 0 problems |
| params.json | hash 8f9182cb63 | made from the documents by code |
| Model | hash 09267e158f | written by the program for the new list of stations |
| Sim validator | seven runs, twelve checks | passed; 10 of 10 timings agree with the 3D line |
| 3D line | built and run once | finished its run |
| 30 random shifts | model 09267e158f, params 8f9182cb63 | seeds 1–30 |

## Units: started = good + scrapped + still in the line

| Stage | Started | Good | Scrapped | Still in the line | Adds up |
|---|---|---|---|---|---|
| The run its documents ask for | 20 | – | – | – | – |
| SimPy, one run | 20 | 20 | 0 | 0 | yes |
| 3D line, the same run | 20 | 20 | 0 | 0 | yes |
| SimPy, one exact shift | 2212 | 2207 | 0 | 5 | yes |
| SimPy, 30 random shifts | 66501 | 66286 | 0 | 215 | yes |

## What the change does (30 shifts, the same seeds)

| Measure | Before | After | Change | 95 % range | Clear |
|---|---|---|---|---|---|
| Good units a shift (units) | 1666.2 | 2209.5 | 543.4 | 534 to 552.7 | yes |
| Good units an hour (1/h) | 222.2 | 294.6 | 72.4 | 71.3 to 73.6 | yes |
| OEE (share) | 0.93 | 0.98 | 0.06 | 0.05 to 0.06 | yes |
| Scrapped a shift (units) | 88 | 0 | -88 | -91.5 to -84.4 | yes |
| Lead time (s) | 742 | 75.8 | -666.2 | -670.3 to -662.1 | yes |
| Units in the line (units) | 45.8 | 5.83 | -40 | -40.1 to -39.8 | yes |
| Stopped (min) | 26.2 | 26.5 | 0.31 | -2.49 to 3.12 | no |
| Contribution a shift (money) | 8154.9 | 11047.7 | 2892.8 | 2841.6 to 2943.9 | yes |
| Profit a shift (money) | 8067.5 | 10959.2 | 2891.7 | 2837.5 to 2945.9 | yes |

| Station | Working | Blocked | Waiting | Share of the time it is the bottleneck |
|---|---|---|---|---|
| ST1 Drill axle holes | 80.6 % (80.3 to 80.9) → 99.2 % (99.0 to 99.4) | 18.7 % (18.4 to 19.1) → 0.0 % (0.0 to 0.0) | 0.0 % (0.0 to 0.0) → 0.0 % (0.0 to 0.0) | 0.5 % (0.4 to 0.6) → 99.8 % (99.3 to 100.2) |
| ST2 Insert axles | 66.7 % (66.4 to 66.9) → 82.9 % (82.7 to 83.0) | 28.4 % (28.0 to 28.9) → 0.0 % (0.0 to 0.0) | 0.8 % (0.7 to 0.9) → 12.0 % (11.7 to 12.3) | 0.0 % (0.0 to 0.0) → 0.2 % (-0.2 to 0.7) |

The bottleneck moves from toy-car-line-check to ST1.

## The same line at every stage: 0 mismatches in 34 comparisons

|  |  | documents | params | SimPy run | 3D | Match |
|---|---|---|---|---|---|---|
| IDs | Station ids | toy-car-line-drill, toy-car-line-axle | toy-car-line-drill, toy-car-line-axle | toy-car-line-drill, toy-car-line-axle | – | yes |
| IDs | Stations, in order | ST1, ST2 | ST1, ST2 | ST1, ST2 | ST1, ST2 | yes |
| IDs | ST1: what can stop it | Bit change | Bit change | – | – | yes |
| IDs | ST2: what can stop it | Jammed insertion | Jammed insertion | – | – | yes |
| Links | Belts, in order | ST1 → ST2 | ST1 → ST2 | ST1 → ST2 | ST1 → ST2 | yes |
| Links | ST1: its neighbours | start, ST2 | start, ST2 | – | start, ST2 | yes |
| Links | ST1: takes and gives | body, drilled | body, drilled | – | body, drilled | yes |
| Links | ST2: its neighbours | ST1, end | ST1, end | – | ST1, end | yes |
| Links | ST2: takes and gives | drilled, axled | drilled, axled | – | drilled, axled | yes |
| Capacities | ST1 → ST2: places | 23 | 23 | 23 | 23 | yes |
| Capacities | ST1: units at a time | 1 | 1 | 1 | – | yes |
| Capacities | ST2: units at a time | 1 | 1 | 1 | – | yes |
| Units | Belt speed (m/s) | 0.1 | 0.1 | – | – | yes |
| Units | Belt height (m) | 0.9 | 0.9 | – | 0.9 | yes |
| Units | ST1 → ST2: length (m) | 3.7 | 3.7 | – | 3.7 | yes |
| Units | ST1 → ST2: ride (s) | 37 | 37 | 37 | 37 | yes |
| Units | ST1: intake (s) | 3.6 | 3.6 | 3.6 | 3.6 | yes |
| Units | ST1: work (s) | 5.2 | 5.2 | 5.2 | 5.2 | yes |
| Units | ST1: output (s) | 3.2 | 3.2 | 3.2 | 3.2 | yes |
| Units | ST1: Bit change, every and for (s) | 3000, 30 | 3000, 30 | – | – | yes |
| Units | ST1: scrapped (share) | 0 | 0 | – | – | yes |
| Units | ST2: intake (s) | 1.2 | 1.2 | 1.2 | 1.2 | yes |
| Units | ST2: work (s) | 7.6 | 7.6 | 7.6 | 7.6 | yes |
| Units | ST2: output (s) | 1.2 | 1.2 | 1.2 | 1.2 | yes |
| Units | ST2: Jammed insertion, every and for (s) | 500, 30 | 500, 30 | – | – | yes |
| Units | ST2: scrapped (share) | 0 | 0 | – | – | yes |
| Counts | Stations | 2 | 2 | 2 | 2 | yes |
| Counts | Belts | 1 | 1 | 1 | 1 | yes |
| Counts | Units in a run | 20 | 20 | 20 | 20 | yes |
| Counts | Units that came out | 20 | – | 20 | 20 | yes |
| Floor | ST1: where it stands (m) | 0, 0 | – | – | 0, 0 | yes |
| Floor | ST1: the way it faces (°) | 0 | – | – | 0 | yes |
| Floor | ST2: where it stands (m) | 4.1, 0 | – | – | 4.1, 0 | yes |
| Floor | ST2: the way it faces (°) | 0 | – | – | 0 | yes |
