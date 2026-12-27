# Wooden dining table line: one version through every stage

Written by `npm run trace` on 2026-12-27 at commit `5a8c4ab`. Don't edit it by hand.

## What changed

Nothing: the line as it was built.

## A wrong link, planted first

ST3 leads back to ST1: **refused**. Line: /stations: ST1 → ST2 → ST3 → ST1 is a loop: a product would never leave the line. To fix it: let each station hand on to the next one only, and the last one to none

With the right link the documents have 0 problems, and go on:

## The chain

| Stage | What it is | Result |
|---|---|---|
| Documents | revision 1, hash 1dacd04f59 | 0 problems |
| params.json | hash fd11fe87d2 | made from the documents by code |
| Model | hash 24488a7a34 | the same model, on the new numbers |
| Sim validator | seven runs, twelve checks | passed; 14 of 14 timings agree with the 3D line |
| 3D line | built and run once | finished its run |
| 30 random shifts | model 24488a7a34, params fd11fe87d2 | seeds 1–30 |

## Units: started = good + scrapped + still in the line

| Stage | Started | Good | Scrapped | Still in the line | Adds up |
|---|---|---|---|---|---|
| The run its documents ask for | 10 | – | – | – | – |
| SimPy, one run | 10 | 10 | 0 | 0 | yes |
| 3D line, the same run | 10 | 10 | 0 | 0 | yes |
| SimPy, one exact shift | 442 | 421 | 13 | 8 | yes |
| SimPy, 30 random shifts | 13171 | 12587 | 354 | 230 | yes |

## The same line at every stage: 0 mismatches in 48 comparisons

|  |  | documents | params | SimPy run | 3D | Match |
|---|---|---|---|---|---|---|
| IDs | Station ids | dining-table-line-tabletop-prep, dining-table-line-leg-assembly, dining-table-line-paint-inspect | dining-table-line-tabletop-prep, dining-table-line-leg-assembly, dining-table-line-paint-inspect | dining-table-line-tabletop-prep, dining-table-line-leg-assembly, dining-table-line-paint-inspect | – | yes |
| IDs | Stations, in order | ST1, ST2, ST3 | ST1, ST2, ST3 | ST1, ST2, ST3 | ST1, ST2, ST3 | yes |
| IDs | ST1: what can stop it | Bit change | Bit change | – | – | yes |
| IDs | ST2: what can stop it | Leg rack refill stop | Leg rack refill stop | – | – | yes |
| IDs | ST3: what can stop it | Booth cleaning stop | Booth cleaning stop | – | – | yes |
| Links | Belts, in order | ST1 → ST2, ST2 → ST3 | ST1 → ST2, ST2 → ST3 | ST1 → ST2, ST2 → ST3 | ST1 → ST2, ST2 → ST3 | yes |
| Links | ST1: its neighbours | start, ST2 | start, ST2 | – | start, ST2 | yes |
| Links | ST1: takes and gives | bare-top, drilled | bare-top, drilled | – | bare-top, drilled | yes |
| Links | ST2: its neighbours | ST1, ST3 | ST1, ST3 | – | ST1, ST3 | yes |
| Links | ST2: takes and gives | drilled, upright | drilled, upright | – | drilled, upright | yes |
| Links | ST3: its neighbours | ST2, end | ST2, end | – | ST2, end | yes |
| Links | ST3: takes and gives | upright, finished | upright, finished | – | upright, finished | yes |
| Capacities | ST1 → ST2: places | 2 | 2 | 2 | 2 | yes |
| Capacities | ST2 → ST3: places | 3 | 3 | 3 | 3 | yes |
| Capacities | ST1: units at a time | 1 | 1 | 1 | – | yes |
| Capacities | ST2: units at a time | 1 | 1 | 1 | – | yes |
| Capacities | ST3: units at a time | 1 | 1 | 1 | – | yes |
| Units | Belt speed (m/s) | 0.15 | 0.15 | – | – | yes |
| Units | Belt height (m) | 0.85 | 0.85 | – | 0.85 | yes |
| Units | ST1 → ST2: length (m) | 4.9 | 4.9 | – | 4.9 | yes |
| Units | ST1 → ST2: ride (s) | 32.7 | 32.7 | 32.7 | 33 | yes |
| Units | ST2 → ST3: length (m) | 6.77 | 6.77 | – | 6.77 | yes |
| Units | ST2 → ST3: ride (s) | 45.1 | 45.1 | 45.1 | 45.5 | yes |
| Units | ST1: intake (s) | 7.2 | 7.2 | 7.2 | 7.2 | yes |
| Units | ST1: work (s) | 31 | 31 | 31 | 31 | yes |
| Units | ST1: output (s) | 6.8 | 6.8 | 6.8 | 6.8 | yes |
| Units | ST1: Bit change, every and for (s) | 9000, 120 | 9000, 120 | – | – | yes |
| Units | ST1: scrapped (share) | 0 | 0 | – | – | yes |
| Units | ST2: intake (s) | 4.8 | 4.8 | 4.8 | 4.8 | yes |
| Units | ST2: work (s) | 45.9 | 45.9 | 45.9 | 45.9 | yes |
| Units | ST2: output (s) | 4.3 | 4.3 | 4.3 | 4.3 | yes |
| Units | ST2: Leg rack refill stop, every and for (s) | 2200, 60 | 2200, 60 | – | – | yes |
| Units | ST2: scrapped (share) | 0 | 0 | – | – | yes |
| Units | ST3: intake (s) | 7 | 7 | 7 | 7.01 | yes |
| Units | ST3: work (s) | 46.7 | 46.7 | 46.7 | 46.7 | yes |
| Units | ST3: output (s) | 6.3 | 6.3 | 6.3 | 6.3 | yes |
| Units | ST3: Booth cleaning stop, every and for (s) | 28800, 180 | 28800, 180 | – | – | yes |
| Units | ST3: scrapped (share) | 0.03 | 0.03 | – | – | yes |
| Counts | Stations | 3 | 3 | 3 | 3 | yes |
| Counts | Belts | 2 | 2 | 2 | 2 | yes |
| Counts | Units in a run | 10 | 10 | 10 | 10 | yes |
| Counts | Units that came out | 10 | – | 10 | 10 | yes |
| Floor | ST1: where it stands (m) | 0, 0 | – | – | 0, 0 | yes |
| Floor | ST1: the way it faces (°) | 0 | – | – | 0 | yes |
| Floor | ST2: where it stands (m) | 7.5, 0 | – | – | 7.5, 0 | yes |
| Floor | ST2: the way it faces (°) | 0 | – | – | 0 | yes |
| Floor | ST3: where it stands (m) | 12.3, 5.8 | – | – | 12.3, 5.8 | yes |
| Floor | ST3: the way it faces (°) | 270 | – | – | 270 | yes |
