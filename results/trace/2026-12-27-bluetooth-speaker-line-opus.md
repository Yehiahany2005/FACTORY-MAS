# Bluetooth speaker assembly line: one version through every stage

Written by `npm run trace` on 2026-12-27 at commit `5a8c4ab`. Don't edit it by hand.

## What changed

Nothing: the line as it was built.

## A wrong link, planted first

ST3 leads back to ST1: **refused**. Line: /stations: ST1 → ST2 → ST3 → ST1 is a loop: a product would never leave the line. To fix it: let each station hand on to the next one only, and the last one to none

With the right link the documents have 0 problems, and go on:

## The chain

| Stage | What it is | Result |
|---|---|---|
| Documents | revision 1, hash bbfa4b6a5f | 0 problems |
| params.json | hash 80538255a1 | made from the documents by code |
| Model | hash bd806332ac | the same model, on the new numbers |
| Sim validator | seven runs, twelve checks | passed; 14 of 14 timings agree with the 3D line |
| 3D line | built and run once | finished its run |
| 30 random shifts | model bd806332ac, params 80538255a1 | seeds 1–30 |

## Units: started = good + scrapped + still in the line

| Stage | Started | Good | Scrapped | Still in the line | Adds up |
|---|---|---|---|---|---|
| The run its documents ask for | 30 | – | – | – | – |
| SimPy, one run | 30 | 30 | 0 | 0 | yes |
| 3D line, the same run | 30 | 30 | 0 | 0 | yes |
| SimPy, one exact shift | 878 | 804 | 25 | 49 | yes |
| SimPy, 30 random shifts | 26316 | 24051 | 772 | 1493 | yes |

## The same line at every stage: 0 mismatches in 48 comparisons

|  |  | documents | params | SimPy run | 3D | Match |
|---|---|---|---|---|---|---|
| IDs | Station ids | bluetooth-speaker-line-st1, bluetooth-speaker-line-st2, bluetooth-speaker-line-st3 | bluetooth-speaker-line-st1, bluetooth-speaker-line-st2, bluetooth-speaker-line-st3 | bluetooth-speaker-line-st1, bluetooth-speaker-line-st2, bluetooth-speaker-line-st3 | – | yes |
| IDs | Stations, in order | ST1, ST2, ST3 | ST1, ST2, ST3 | ST1, ST2, ST3 | ST1, ST2, ST3 | yes |
| IDs | ST1: what can stop it | Missed pick or empty tray swap | Missed pick or empty tray swap | – | – | yes |
| IDs | ST2: what can stop it | Screw feeder jam | Screw feeder jam | – | – | yes |
| IDs | ST3: what can stop it | Short stop (jam or sensor fault) | Short stop (jam or sensor fault) | – | – | yes |
| Links | Belts, in order | ST1 → ST2, ST2 → ST3 | ST1 → ST2, ST2 → ST3 | ST1 → ST2, ST2 → ST3 | ST1 → ST2, ST2 → ST3 | yes |
| Links | ST1: its neighbours | start, ST2 | start, ST2 | – | start, ST2 | yes |
| Links | ST1: takes and gives | open-housing, loaded | open-housing, loaded | – | open-housing, loaded | yes |
| Links | ST2: its neighbours | ST1, ST3 | ST1, ST3 | – | ST1, ST3 | yes |
| Links | ST2: takes and gives | loaded, capped | loaded, capped | – | loaded, capped | yes |
| Links | ST3: its neighbours | ST2, end | ST2, end | – | ST2, end | yes |
| Links | ST3: takes and gives | capped, tested | capped, tested | – | capped, tested | yes |
| Capacities | ST1 → ST2: places | 46 | 46 | 46 | 46 | yes |
| Capacities | ST2 → ST3: places | 23 | 23 | 23 | 23 | yes |
| Capacities | ST1: units at a time | 1 | 1 | 1 | – | yes |
| Capacities | ST2: units at a time | 1 | 1 | 1 | – | yes |
| Capacities | ST3: units at a time | 1 | 1 | 1 | – | yes |
| Units | Belt speed (m/s) | 0.2 | 0.2 | – | – | yes |
| Units | Belt height (m) | 0.9 | 0.9 | – | 0.9 | yes |
| Units | ST1 → ST2: length (m) | 9.38 | 9.38 | – | 9.38 | yes |
| Units | ST1 → ST2: ride (s) | 46.9 | 46.9 | 46.9 | 47 | yes |
| Units | ST2 → ST3: length (m) | 4.6 | 4.6 | – | 4.6 | yes |
| Units | ST2 → ST3: ride (s) | 23 | 23 | 23 | 23 | yes |
| Units | ST1: intake (s) | 4 | 4 | 4 | 4 | yes |
| Units | ST1: work (s) | 14.3 | 14.3 | 14.3 | 14.3 | yes |
| Units | ST1: output (s) | 3.65 | 3.65 | 3.65 | 3.65 | yes |
| Units | ST1: Missed pick or empty tray swap, every and for (s) | 14400, 120 | 14400, 120 | – | – | yes |
| Units | ST1: scrapped (share) | 0 | 0 | – | – | yes |
| Units | ST2: intake (s) | 4.3 | 4.3 | 4.3 | 4.3 | yes |
| Units | ST2: work (s) | 21.9 | 21.9 | 21.9 | 21.9 | yes |
| Units | ST2: output (s) | 3.8 | 3.8 | 3.8 | 3.8 | yes |
| Units | ST2: Screw feeder jam, every and for (s) | 5400, 240 | 5400, 240 | – | – | yes |
| Units | ST2: scrapped (share) | 0 | 0 | – | – | yes |
| Units | ST3: intake (s) | 2.5 | 2.5 | 2.5 | 2.5 | yes |
| Units | ST3: work (s) | 20.4 | 20.4 | 20.4 | 20.4 | yes |
| Units | ST3: output (s) | 2.1 | 2.1 | 2.1 | 2.1 | yes |
| Units | ST3: Short stop (jam or sensor fault), every and for (s) | 14400, 120 | 14400, 120 | – | – | yes |
| Units | ST3: scrapped (share) | 0.03 | 0.03 | – | – | yes |
| Counts | Stations | 3 | 3 | 3 | 3 | yes |
| Counts | Belts | 2 | 2 | 2 | 2 | yes |
| Counts | Units in a run | 30 | 30 | 30 | 30 | yes |
| Counts | Units that came out | 30 | – | 30 | 30 | yes |
| Floor | ST1: where it stands (m) | 0, 0 | – | – | 0, 0 | yes |
| Floor | ST1: the way it faces (°) | 0 | – | – | 0 | yes |
| Floor | ST2: where it stands (m) | 0, 4.4 | – | – | 0, 4.4 | yes |
| Floor | ST2: the way it faces (°) | 180 | – | – | 180 | yes |
| Floor | ST3: where it stands (m) | -5.5, 4.4 | – | – | -5.5, 4.4 | yes |
| Floor | ST3: the way it faces (°) | 180 | – | – | 180 | yes |
