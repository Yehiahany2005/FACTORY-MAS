# Wooden toy car line: one version through every stage

Written by `npm run trace` on 2026-12-27 at commit `5a8c4ab`. Don't edit it by hand.

## What changed

- **Belt ST1 → ST2: 23 → 4 places.**

## A wrong link, planted first

ST3 leads back to ST1: **refused**. Line: /stations: ST1 → ST2 → ST3 → ST1 is a loop: a product would never leave the line. To fix it: let each station hand on to the next one only, and the last one to none

With the right link the documents have 0 problems, and go on:

## The chain

| Stage | What it is | Result |
|---|---|---|
| Documents | revision 1, hash 2bc60acaa6 | 0 problems |
| params.json | hash e8de770957 | made from the documents by code |
| Model | hash 1af3e7a0c8 | the same model, on the new numbers |
| Sim validator | seven runs, twelve checks | passed; 14 of 14 timings agree with the 3D line |
| 3D line | built and run once | finished its run |
| 30 random shifts | model 1af3e7a0c8, params e8de770957 | seeds 1–30 |

## Units: started = good + scrapped + still in the line

| Stage | Started | Good | Scrapped | Still in the line | Adds up |
|---|---|---|---|---|---|
| The run its documents ask for | 20 | – | – | – | – |
| SimPy, one run | 20 | 20 | 0 | 0 | yes |
| 3D line, the same run | 20 | 20 | 0 | 0 | yes |
| SimPy, one exact shift | 1787 | 1670 | 88 | 29 | yes |
| SimPy, 30 random shifts | 53481 | 49984 | 2639 | 858 | yes |

## What the change does (30 shifts, the same seeds)

| Measure | Before | After | Change | 95 % range | Clear |
|---|---|---|---|---|---|
| Good units a shift (units) | 1666.2 | 1666.1 | -0.03 | -0.1 to 0.03 | no |
| Good units an hour (1/h) | 222.2 | 222.2 | 0 | -1.49 to 1.48 | no |
| OEE (share) | 0.93 | 0.93 | 0 | 0 to 0 | no |
| Scrapped a shift (units) | 88 | 88 | 0 | -5.03 to 5.03 | no |
| Lead time (s) | 742 | 454.9 | -287.1 | -291.7 to -282.5 | yes |
| Units in the line (units) | 45.8 | 27.9 | -17.9 | -18 to -17.7 | yes |
| Stopped (min) | 26.2 | 26.2 | -0.05 | -3.2 to 3.1 | no |
| Contribution a shift (money) | 8154.9 | 8154.7 | -0.17 | -0.51 to 0.17 | no |
| Profit a shift (money) | 8067.5 | 8067.5 | 0 | -68.1 to 68.1 | no |

| Station | Working | Blocked | Waiting | Share of the time it is the bottleneck |
|---|---|---|---|---|
| ST1 Drill axle holes | 80.6 % (80.3 to 80.9) → 79.8 % (79.5 to 80.1) | 18.7 % (18.4 to 19.1) → 19.6 % (19.2 to 19.9) | 0.0 % (0.0 to 0.0) → 0.0 % (0.0 to 0.0) | 0.5 % (0.4 to 0.6) → 0.4 % (0.4 to 0.5) |
| ST2 Insert axles | 66.7 % (66.4 to 66.9) → 66.7 % (66.4 to 66.9) | 28.4 % (28.0 to 28.9) → 27.2 % (26.6 to 27.7) | 0.8 % (0.7 to 0.9) → 2.1 % (1.9 to 2.3) | 0.0 % (0.0 to 0.0) → 0.0 % (0.0 to 0.1) |
| ST3 Check wheels | 98.5 % (98.2 to 98.9) → 98.5 % (98.2 to 98.9) | 0.0 % (0.0 to 0.0) → 0.0 % (0.0 to 0.0) | 0.4 % (0.4 to 0.4) → 0.4 % (0.4 to 0.4) | 99.5 % (99.4 to 99.6) → 99.6 % (99.5 to 99.6) |

The bottleneck stays ST3.

## The same line at every stage: 0 mismatches in 48 comparisons

|  |  | documents | params | SimPy run | 3D | Match |
|---|---|---|---|---|---|---|
| IDs | Station ids | toy-car-line-drill, toy-car-line-axle, toy-car-line-check | toy-car-line-drill, toy-car-line-axle, toy-car-line-check | toy-car-line-drill, toy-car-line-axle, toy-car-line-check | – | yes |
| IDs | Stations, in order | ST1, ST2, ST3 | ST1, ST2, ST3 | ST1, ST2, ST3 | ST1, ST2, ST3 | yes |
| IDs | ST1: what can stop it | Bit change | Bit change | – | – | yes |
| IDs | ST2: what can stop it | Jammed insertion | Jammed insertion | – | – | yes |
| IDs | ST3: what can stop it | Bin full, waiting to be emptied | Bin full, waiting to be emptied | – | – | yes |
| Links | Belts, in order | ST1 → ST2, ST2 → ST3 | ST1 → ST2, ST2 → ST3 | ST1 → ST2, ST2 → ST3 | ST1 → ST2, ST2 → ST3 | yes |
| Links | ST1: its neighbours | start, ST2 | start, ST2 | – | start, ST2 | yes |
| Links | ST1: takes and gives | body, drilled | body, drilled | – | body, drilled | yes |
| Links | ST2: its neighbours | ST1, ST3 | ST1, ST3 | – | ST1, ST3 | yes |
| Links | ST2: takes and gives | drilled, axled | drilled, axled | – | drilled, axled | yes |
| Links | ST3: its neighbours | ST2, end | ST2, end | – | ST2, end | yes |
| Links | ST3: takes and gives | axled, checked | axled, checked | – | axled, checked | yes |
| Capacities | ST1 → ST2: places | 4 | 4 | 4 | 4 | yes |
| Capacities | ST2 → ST3: places | 22 | 22 | 22 | 22 | yes |
| Capacities | ST1: units at a time | 1 | 1 | 1 | – | yes |
| Capacities | ST2: units at a time | 1 | 1 | 1 | – | yes |
| Capacities | ST3: units at a time | 1 | 1 | 1 | – | yes |
| Units | Belt speed (m/s) | 0.1 | 0.1 | – | – | yes |
| Units | Belt height (m) | 0.9 | 0.9 | – | 0.9 | yes |
| Units | ST1 → ST2: length (m) | 3.7 | 3.7 | – | 3.7 | yes |
| Units | ST1 → ST2: ride (s) | 37 | 37 | 37 | 37 | yes |
| Units | ST2 → ST3: length (m) | 3.55 | 3.55 | – | 3.55 | yes |
| Units | ST2 → ST3: ride (s) | 35.5 | 35.5 | 35.5 | 35.5 | yes |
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
| Units | ST3: intake (s) | 5 | 5 | 5 | 5 | yes |
| Units | ST3: work (s) | 5 | 5 | 5 | 5 | yes |
| Units | ST3: output (s) | 5 | 5 | 5 | 5 | yes |
| Units | ST3: Bin full, waiting to be emptied, every and for (s) | 14400, 120 | 14400, 120 | – | – | yes |
| Units | ST3: scrapped (share) | 0.05 | 0.05 | – | – | yes |
| Counts | Stations | 3 | 3 | 3 | 3 | yes |
| Counts | Belts | 2 | 2 | 2 | 2 | yes |
| Counts | Units in a run | 20 | 20 | 20 | 20 | yes |
| Counts | Units that came out | 20 | – | 20 | 20 | yes |
| Floor | ST1: where it stands (m) | 0, 0 | – | – | 0, 0 | yes |
| Floor | ST1: the way it faces (°) | 0 | – | – | 0 | yes |
| Floor | ST2: where it stands (m) | 4.1, 0 | – | – | 4.1, 0 | yes |
| Floor | ST2: the way it faces (°) | 0 | – | – | 0 | yes |
| Floor | ST3: where it stands (m) | 8.2, 0 | – | – | 8.2, 0 | yes |
| Floor | ST3: the way it faces (°) | 0 | – | – | 0 | yes |
