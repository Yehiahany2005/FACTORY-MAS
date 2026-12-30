# The saved runs (Mock in the code, D18)

Runs that the Station Builder page (agent.html) replays when a role is on **Saved Runs** in Crew: no Claude
call, no cost, no Docker. The real checks still run on what is replayed (the clarifier's turn checks,
the document checks, the Sim validator, the comparison with the 3D line), so a replay exercises
everything but the model.

There are four, each a whole line from the first message to the simulation:

| Saved run | Recorded | The line it opens |
| --- | --- | --- |
| `miu-01-line`: the MIU 01 sports car line, 8 stations (the default) | live run of 2026-12-27, Opus. Four stations and the line were corrected by hand on 2026-12-28; those steps say what was changed (`fixedAfter`) | `src/station/generated/miu-01-line-opus/` |
| `dining-table-line`: the wooden dining table line, 3 stations | live run of 2026-12-20: Haiku clarifier, Sonnet spec writer and builder | `src/station/generated/dining-table-line-sonnet/` |
| `bmx-bike-line`: the BMX bike line, 5 stations | live run of 2026-12-28, Sonnet. The product, all five stations and the line were corrected by hand the same day; the steps say what was changed (`fixedAfter`) | `src/station/generated/bmx-bike-line-sonnet/` |
| `rim-line`: the car wheel rim line, 2 stations | live run of 2026-12-30, Sonnet. ST1's document and cycle were corrected by hand the same day (`fixedAfter`). It plays with Version 2, clear door glass (`edits.json`) | `src/station/generated/rim-line-sonnet/` |

| Role | What it replays |
| --- | --- |
| Clarifier | the conversation (`clarifier/`). Keep its suggested messages, so the documents and the build match |
| Spec writer | the line's document and one for each station (`spec-writer/`), through the real `LineSpecWriter` |
| Builder | every step with its transcript, result, notes and screenshots (`builder/`) |
| Visual reviewer, Fixer | nothing: no line has a saved review, so the steps say "Not reviewed" |
| Sim modeller, Sim fixer | the model beside the line (`sim/`); it is checked and run for real (needs `sim/.venv`) |
| Analyst | no saved answers: plain rules plan and report on any line (`agent/sim/mock-analyst.mjs`). Its report is written only from the results, so the number check passes |
| Part editor | no saved edits: plain rules change looks on any line (`agent/editor/mock.mjs`, `looks.mjs`): a colour, darker or lighter, shiny or matte, a size, hiding a part, the belts between stations. The real checks run on it |

Everything after the build is not a replay: the simulation, what-ifs, upgrades, the Optimizer and
new versions of the line run for real on all of them.

**Live on Saved Runs:** choosing a saved run on Meet the crew puts every role on it but the **Part
editor and the Analyst**: they stay live on your subscription, since they answer what you ask now about a
line that is already built (`LIVE_ON_MOCK` in `src/station-builder/common/model.js`). Either can still be put
on Replay by hand.

`manifest.json` and `sim/manifest.json` list the sets, and `OFFERED` in `agent/server/mock.mjs` the runs the page offers.
The older runs (pizza topping, car paint, toy car, the ST2 review loop) were taken out on
2026-12-28. Their recordings, without pictures, are test data in `agent/server/test-data/recordings/`.

## Remaking them

```bash
node --import ./agent/spec-writer/register-json.mjs agent/mock/make-mock-set.mjs miu-01-line     # the sports car line
node --import ./agent/spec-writer/register-json.mjs agent/mock/make-mock-set.mjs bmx-bike-line   # the BMX bike line
node --import ./agent/spec-writer/register-json.mjs agent/mock/make-mock-set.mjs rim-line        # the car wheel rim line
node scripts/save-dining-table-mock.mjs                                            # the dining table line
```

The first needs the page build it was recorded from (`agent/builds/e479a001`) and the pictures of the
corrected stations (`agent/pilot/runs/miu-01-line-opus-corrected-20261228`), both git-ignored. The BMX line needs `agent/builds/e1bb2bc5`, the rim line `agent/builds/fff93477` and `agent/pilot/runs/rim-line-sonnet-corrected-20261230`. The dining table needs
`agent/builds/76ad84f2`; `snapshots/dining-table-line/` is the copy it makes of it.
