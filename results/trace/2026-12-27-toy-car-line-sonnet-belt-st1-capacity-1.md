# Wooden toy car line: one version through every stage

Written by `npm run trace` on 2026-12-27 at commit `5a8c4ab`. Don't edit it by hand.

## What changed

- **Belt ST1 → ST2: 23 → 1 place.**

## A wrong link, planted first

ST3 leads back to ST1: **refused**. Line: /stations: ST1 → ST2 → ST3 → ST1 is a loop: a product would never leave the line. To fix it: let each station hand on to the next one only, and the last one to none

With the right link the documents have 0 problems, and go on:

## The chain

| Stage | What it is | Result |
|---|---|---|
| Documents | revision 1, hash cbd05f6b1a | 0 problems |
| params.json | hash f35b01d6e7 | made from the documents by code |
| Model | hash 1af3e7a0c8 | the same model, on the new numbers |
| Sim validator | seven runs, twelve checks | passed; 14 of 14 timings agree with the 3D line |
| 3D line | built and run once | finished its run |
| 30 random shifts | model 1af3e7a0c8, params f35b01d6e7 | seeds 1–30 |

## Units: started = good + scrapped + still in the line

| Stage | Started | Good | Scrapped | Still in the line | Adds up |
|---|---|---|---|---|---|
| The run its documents ask for | 20 | – | – | – | – |
| SimPy, one run | 20 | 20 | 0 | 0 | yes |
| 3D line, the same run | 20 | 20 | 0 | 0 | yes |
| SimPy, one exact shift | 729 | 690 | 36 | 3 | yes |
| SimPy, 30 random shifts | 21758 | 20562 | 1088 | 108 | yes |

## What the change does (30 shifts, the same seeds)

| Measure | Before | After | Change | 95 % range | Clear |
|---|---|---|---|---|---|
| Good units a shift (units) | 1666.2 | 685.4 | -980.8 | -988.8 to -972.7 | yes |
| Good units an hour (1/h) | 222.2 | 91.4 | -130.8 | -131.9 to -129.7 | yes |
| OEE (share) | 0.93 | 0.38 | -0.54 | -0.55 to -0.54 | yes |
| Scrapped a shift (units) | 88 | 36.3 | -51.7 | -56 to -47.4 | yes |
| Lead time (s) | 742 | 144.7 | -597.3 | -601.3 to -593.4 | yes |
| Units in the line (units) | 45.8 | 3.64 | -42.1 | -42.2 to -42.1 | yes |
| Stopped (min) | 26.2 | 10.8 | -15.4 | -18.1 to -12.8 | yes |
| Contribution a shift (money) | 8154.9 | 3354.5 | -4800.4 | -4842.9 to -4758 | yes |
| Profit a shift (money) | 8067.5 | 3318.4 | -4749.1 | -4801 to -4697.2 | yes |

| Station | Working | Blocked | Waiting | Share of the time it is the bottleneck |
|---|---|---|---|---|
| ST1 Drill axle holes | 80.6 % (80.3 to 80.9) → 32.5 % (32.4 to 32.5) | 18.7 % (18.4 to 19.1) → 67.2 % (67.1 to 67.3) | 0.0 % (0.0 to 0.0) → 0.0 % (0.0 to 0.0) | 0.5 % (0.4 to 0.6) → 22.6 % (22.4 to 22.8) |
| ST2 Insert axles | 66.7 % (66.4 to 66.9) → 27.1 % (27.1 to 27.2) | 28.4 % (28.0 to 28.9) → 0.0 % (0.0 to 0.0) | 0.8 % (0.7 to 0.9) → 71.2 % (71.0 to 71.4) | 0.0 % (0.0 to 0.0) → 2.4 % (2.1 to 2.7) |
| ST3 Check wheels | 98.5 % (98.2 to 98.9) → 40.6 % (40.5 to 40.6) | 0.0 % (0.0 to 0.0) → 0.0 % (0.0 to 0.0) | 0.4 % (0.4 to 0.4) → 59.0 % (58.8 to 59.3) | 99.5 % (99.4 to 99.6) → 40.1 % (39.8 to 40.4) |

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
| Capacities | ST1 → ST2: places | 1 | 1 | 1 | 1 | yes |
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
