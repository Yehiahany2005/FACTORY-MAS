# Simulation formats: params.json, twinlog v1, results.json and the shift timeline

Three JSON documents connect the simulation to the rest of Factory MAS:

- **`params.json`** (`twinsim-params` v1): the numbers a line's model reads. Written by plain
  code (`agent/sim/params.mjs`) from the line builder's files; never by hand, never by an agent.
- **twinlog** (`twinlog` v1): what happened, unit by unit, in time order. Written by a SimPy model
  through twinsim's `Recorder`, and recorded from the 3D line in the same format
  (`src/sim/TwinRecorder.js`), so the two can be compared and the 3D line can play a SimPy run
  (`src/sim/SimLineDriver.js`; README, "Playing a run in 3D").
- **`results.json`** (`twinsim-results` v1): an experiment's KPIs over many shifts with their 95 %
  ranges, per scenario. Written by `twinsim/experiment.py`; what the KPIs mean is in
  `sim/KPIS.md`. Schema:
  `src/sim/twinlog.schema.json`, checked by `checkTwinlog()` in `src/sim/twinlog.js`.

---

## params.json (twinsim-params v1)

```json
{
  "format": "twinsim-params",
  "formatVersion": 1,
  "line": "toy-car-line-sonnet",
  "name": "Wooden toy car line",
  "runSize": 20,
  "horizon": 6300,
  "options": { "variability": true, "breakdowns": true, "scrap": true },
  "operations": {
    "shift": { "lengthHours": 8, "breaks": [{ "name": "Break", "afterHours": 4, "minutes": 30 }] },
    "shiftsPerWeek": 10, "start": "empty", "warmupHours": 1,
    "target": { "perShift": 1530, "assumed": true },
    "assumed": true
  },
  "economics": {
    "currency": "EUR", "marginPerUnit": 5, "scrapCostPerUnit": 2, "downtimeCostPerHour": 200,
    "investments": [{ "id": "second-st3", "name": "Second ST3 Check wheels machine", "price": 20000,
                      "set": { "/stations/2/resources/cell/capacity": 2 } }],
    "assumed": true
  },
  "product": { "id": "ToyCar", "stages": ["body", "drilled", "axled", "checked"] },
  "belt": { "speed": 0.1, "pitch": 0.16, "width": 0.1, "height": 0.9 },
  "stations": [
    {
      "id": "toy-car-line-drill", "code": "ST1", "name": "Drill axle holes", "label": "ST1 Drill axle holes",
      "takes": "body", "gives": "drilled",
      "resources": { "drill": { "capacity": 1, "equipment": ["DrillUnit", "ClampHead", "StationBelt"] } },
      "phases": {
        "intake": { "resource": "drill", "distribution": "fixed", "min": 3.6, "typical": 3.6, "max": 3.6 },
        "work": { "resource": "drill", "distribution": "triangular", "min": 5.2, "typical": 5.2, "max": 5.46 },
        "output": { "resource": "drill", "distribution": "fixed", "min": 3.2, "typical": 3.2, "max": 3.2 }
      },
      "breakdowns": [{ "resource": "drill", "name": "Bit change", "mtbf": 3000, "mttr": 30 }],
      "scrapRate": 0,
      "stateToPhase": { "INFEED": "intake", "CLAMPING": "work", "DRILLING": "work", "OUTPUT": "output" }
    }
  ],
  "belts": [
    {
      "id": "belt-1", "from": "toy-car-line-drill", "to": "toy-car-line-axle",
      "length": 3.7, "capacity": 23, "travelSeconds": 37, "spacingSeconds": 1.6,
      "waiting": "Waiting for ST1 Drill axle holes"
    }
  ],
  "sources": { "lineJson": "...", "stationSpecs": ["..."] }
}
```

| Field | From | Meaning |
|---|---|---|
| `line`, `name`, `runSize`, `product`, `belt` | `line.json` | the line's id and name, units per run, the product's stages, the belt |
| `horizon` | 10 × `line.json` `expectedRunSeconds` | the run stops here even if units are stuck (`summary.finished` is then false) |
| `options` | default all `true` | `variability` false: every phase takes its `typical` time; `breakdowns` false: nothing breaks; `scrap` false: nothing is rejected. The run command's `--no-…` flags set them. `shift` true (`--shift`): the run lasts one shift of `operations` instead of `runSize` units, with an unlimited supply |
| `operations` | the documents, else defaults marked `assumed` until the user sets them ("Where the numbers come from") | the shift (KPIS.md, section 1): `shift.lengthHours`, `shift.breaks[]` (`name`, `afterHours` from the shift's start, `minutes`); `shiftsPerWeek` (for the per-week figures); `start` `empty` or `running` (a warm-up of `warmupHours` first); `target.perShift` (default: 85 % of planned time ÷ the bottleneck's ideal cycle). twinsim's `Calendar` (`twinsim/shift.py`) checks it: breaks inside the shift, not overlapping |
| `economics` | the documents, else defaults marked `assumed` | the money rates: `currency`, `marginPerUnit` (what a good unit contributes), `scrapCostPerUnit`, `runningCostPerHour` (every planned hour; 0 when left out), `downtimeCostPerHour` (only what an hour down costs on top); `investments[]`: `id`, `name`, `price`, and `set` (JSON pointer → value, the change the investment makes). By default one: one more machine at the bottleneck (its resources' capacity + 1) |
| `stations[]` | `line.json` order + each station's approved spec (`line/stations/<st>.json`) | `id` is the line's station id; `label` is what the 3D line shows (`ST1 Drill axle holes`) |
| `stations[].resources` | `spec.simulation.resources` | by resource id: how many units it works on at once, and the equipment it stands for |
| `stations[].lanes` | the line's layout (`groupOf()` in `line-files.mjs`) | only at a station the line has several times side by side: for each copy `in` and `out`, its lane from the belt and back (`travelSeconds`, `spacingSeconds`, `places`, and `mergeSeconds` on the way out), null where there is no belt. The resources' capacity counts all copies |
| `stations[].phases` | `spec.simulation.phases` | by phase (`intake`, `work`, `output`): the resource and the duration's distribution (`fixed`: always `typical`; `triangular`: min, max, mode `typical`; `uniform`: min..max). `validateSpec` keeps `min` at least the 3D cycle's own steps |
| `stations[].breakdowns` | `spec.simulation.breakdowns` | `mtbf`: mean seconds of **working** between failures; `mttr`: mean seconds to repair; both exponential. `planned`: a stop the crew chooses the time of; `inBreak` (only with `planned`): done in every break |
| `stations[].powerKw` | the user | power while the station works, for the energy KPIs; left out or null: not known |
| `stations[].scrapRate` | `spec.simulation.scrapRate` | the share of units the station rejects |
| `stations[].stateToPhase` | `spec.process.steps` (`stateToPhase()` in `params.mjs`) | which phase each of the 3D station's states belongs to: how the 3D side turns a state into a phase (the recorder's `start`/`finish`, the player's stretch). A state used in two phases is left out, so it is never guessed |
| `belts[]` | `line.json` `belts` + `belt` | what stands between two stations. `capacity` units at once; `travelSeconds` = `length / belt.speed`; `spacingSeconds` = `belt.pitch / belt.speed`; a join that isn't the line's belt has its `kind` (`src/spec/lineJoins.js`) and times of its own: `rollers` by their speed and pitch, `carried` one at a time with the way twice (the shuttle fetches it first), `direct` 0 s and one place; `waiting` is the text the next station shows while starved |
| `sources` | | the files it was built from |

**Where the numbers come from.** For the shift and the money, in this order:

1. what the user set on the Simulation page's Settings tab ("you set this");
2. the line document's `production` section (`src/spec/line-spec.schema.json`: `targetPerShift`,
   `marginPerUnit` and the rest), which the line spec writer fills from what the user said ("from the documents");
3. for lines written before that section, the station documents: a KPI that counts good units a
   shift is the target, and a sentence in `simulation.details` that names an amount ("A good speaker
   earns 12 EUR") is that amount. `agent/sim/documents.mjs` reads them with fixed rules, takes only a
   clause that says what its amount is, and never picks between two different values;
4. a default, marked `assumed`.

`operations.sources` and `economics.sources` name, for each number that is not a default, the words
it was read from or `you`. The program lays the documents' numbers over a stored params.json when it
reads it, so an older file needs no change. Each number of the line itself (times, stops, scrap,
belts) is marked the same way on the Settings tab: `agent/sim/inputs.mjs`; one that a document lists
as its own assumption shows as assumed, with the document's words.

**Why `travelSeconds` is not `line.json`'s.** `line.json` times a belt with the kit's trapezoid
(0.3 s ramp), but the 3D line's belt (`ProductionLine.advanceBelt`) moves products at a constant
speed. The simulation follows what the 3D line actually does: 3.7 m at 0.1 m/s is 37 s, not 37.3 s.

**Units packed together.** The line's document can say that a station packs N units into each one it
hands on (`packs` in `line-spec.json`: 4 cars into a carton, 16 cartons onto a pallet). Three keys
appear in params.json only for such a line: `packs`, `unitsEach` (the released units in one unit the
station hands on: 4, then 64) and `prepareSeconds` (what the station gets ready before it takes the
first one). Its intake phase is then the document's intake without the wait for the units, which the
simulation works out by itself. **Everything is counted in released units** (cars): output, scrap,
work in progress, targets and money.

**What-ifs.** A scenario is params.json with some values changed, named by JSON pointer:
`--set /belts/1/capacity=1`, `--set /stations/1/breakdowns/0/mtbf=60`. `Params.from_data(data,
overrides={...})` in Python and `applyOverrides(params, {...})` in `agent/sim/params.mjs` do the
same. A pointer must name something that exists.

---

## twinlog v1

```json
{
  "format": "twinlog", "formatVersion": 1,
  "line": "toy-car-line-sonnet", "name": "Wooden toy car line",
  "source": "simpy", "scenario": "base", "seed": 8,
  "options": { "variability": true, "breakdowns": true, "scrap": true },
  "paramsHash": "…", "modelHash": "…",
  "runSize": 20, "horizon": 6300,
  "stations": [{ "id": "toy-car-line-drill", "code": "ST1", "name": "Drill axle holes", "label": "ST1 Drill axle holes",
                 "stateToPhase": { "INFEED": "intake", "CLAMPING": "work", "DRILLING": "work", "OUTPUT": "output" } }],
  "belts": [{ "id": "belt-1", "from": "toy-car-line-drill", "to": "toy-car-line-axle", "capacity": 23 }],
  "events": [
    { "t": 0, "kind": "release", "station": "toy-car-line-drill", "unit": 1 },
    { "t": 0, "kind": "arrive", "station": "toy-car-line-drill", "unit": 1, "source": "source" },
    { "t": 0, "kind": "start", "station": "toy-car-line-drill", "unit": 1, "phase": "intake" },
    { "t": 3.6, "kind": "finish", "station": "toy-car-line-drill", "unit": 1, "phase": "intake" }
  ],
  "summary": { "finished": true, "makespan": 469.5116 }
}
```

### Header

| Field | Meaning |
|---|---|
| `source` | `simpy` (a model's run) or `twin` (recorded from the 3D line by `TwinRecorder`; its `modelHash` is null and it is written with `summary: null`, filled in by `python sim/summarize.py <log>`) |
| `scenario`, `seed`, `options` | what was run |
| `paramsHash` | SHA-256 of the params as run (keys sorted), so a log can be matched to its params |
| `modelHash` | SHA-256 of `model.py` |
| `shift` | only in shift mode: `start`, `end` (run seconds; a warm-up comes before `start`), `plannedSeconds`, `breaks[]` (`name`, `start`, `end`). The KPIs are measured over it (KPIS.md) |
| `stations`, `belts` | the line, in order. Each station also carries `label` (what the 3D line shows, `ST1 Drill axle holes`) and `stateToPhase` (from params), so the 3D player needs nothing but the log. A station that packs also has `packs` |

### Events

Every event has `t` (seconds since the run started, rounded to the microsecond) and `kind`. Units
are serials 1…runSize, in release order: the same numbers the 3D products carry.

| `kind` | Fields | When |
|---|---|---|
| `release` | `station`, `unit` | the unit enters the line at the first station |
| `wait` | `station`, `reason` | the station is free but has nothing to take (starved), until its next `arrive`. `reason` is the 3D text: `Waiting for ST1 Drill axle holes`, or `Run complete: every unit released` |
| `arrive` | `station`, `unit`, `source` | the station takes the unit; `source` is `source` (the supply) or the belt's id |
| `pack` | `station`, `unit`, `into` | the unit becomes part of `into` at this station (a car in a carton) and is not seen again; `into` goes on for both. The first unit a station takes for a pack stands for the pack |
| `start` / `finish` | `station`, `unit`, `phase` | a phase (`intake`, `work`, `output`) begins / ends |
| `block` | `station`, `unit`, `belt` | the unit is done but the belt has no room (blocked, HOLDING in 3D), until `leave` |
| `split` | `station`, `unit`, `source`, `copy` | (a station standing several times) the unit leaves the belt for the lane to copy 1, 2…; its `arrive` there has the `source` `lane` |
| `clear` | `station`, `unit`, `copy` | (the same) the copy has put the unit on its lane back and is free; its `leave` or `exit` comes when it is back on the line |
| `leave` | `station`, `unit`, `belt` | the unit goes onto the belt to the next station |
| `reject` | `station`, `unit`, `reason` | the unit leaves the line here (scrap, a reject bin) |
| `exit` | `station`, `unit` | the unit leaves the line finished, after the last station |
| `down` / `up` | `station`, `name`, `resource`, `machine` | a breakdown stops the station / is repaired; `machine` says which one, when only that machine stops |

`arrive` and `wait` also say the `machine` (1, 2…) at a station with several. `stations[].copies` in the header is how
often a station stands in the line; without it, once.

**In a `twin` log**, recorded from the 3D line:

- `wait` carries the station's own waiting text.
- A `reject` is written when the station's reject path ends. The 3D station removes the car partway
  through its output phase, but it stays busy until the phase ends, as in SimPy.
- There are no `down`/`up` events (a self-timed 3D line never breaks down).

A unit's path: `release` → (`arrive` → `start`/`finish` × phases → [`block`] → `leave`) per station
→ `exit`, or `reject` at some station. A station's time splits into busy (between `start` and
`finish`), starved (`wait` → `arrive`), blocked (`block` → `leave`) and down (`down` → `up`).

### summary

Worked out by `twinsim/summary.py` from the events alone, so a 3D-recorded log gets the same
summary and every number can be traced to events.

| Field | Meaning |
|---|---|
| `finished` | every unit left the line (exited or rejected) before the horizon. Units standing in a carton or on a pallet that the units left could not fill end the run too: they stay in `inProcess` |
| `makespan` | seconds until the last unit left (the last event, if not finished) |
| `released`, `exited`, `rejected`, `inProcess` | units; `released = exited + rejected + inProcess` |
| `throughputPerHour` | exited units per hour over the whole run (includes filling the empty line, so it is low for a short run) |
| `taktSeconds`, `steadyPerHour` | the mean time between exits, and 3600 / that: the rate once the line is full |
| `leadTime` | `mean`, `min`, `max` seconds from `release` to `exit` |
| `wip` | units in the line: time-weighted `mean`, and `max` |
| `belts.<id>` | `maxUnits` at once; `fullSeconds`: time it had no room |
| `stations.<id>` | `units` handed on or rejected; `busy`, `starved`, `blocked`, `down` seconds; `breakdowns` (count); `utilisation` = busy / makespan. **Starved counts only until the station's last unit**: after it, the run is over for that station, not waiting |
| `bottleneck`, `bottleneckKind` | what limits the line longest: a station's active time (busy + down) or a belt's full time; `bottleneckKind` is `station` or `belt` |

In a shift log the summary covers the whole run up to the shift's end (`finished` is true when
the shift ran to its end; `makespan` is the end). The shift's own KPIs come from `twinsim/kpis.py`
(KPIS.md).

---

## results.json (twinsim-results v1)

What `npm run sim -- <line> --runs 30 [--compare …] [--what-if …]` writes to
`sim/out/<line>/results.json` (`python sim/experiment.py`). Every number in it is computed by code
from the runs' events; the Analyst (batch 6) may only quote numbers found here (its number check,
`agent/sim/analyst.mjs`).

Scenarios come from `--compare <id>` (an investment), `--what-if 'name={…}'` and, since batch 6,
`--scenarios file.json`: a list of `{ "id", "name", "set": { "/pointer": value }, "kind", "price" }`
(`id` letters, digits, `-` and `_`, not `base` or `no-breakdowns`; `kind` defaults to `custom`; a
`price` above 0 gives the scenario a `payback`). The Analyst's plan and the Simulation step's
what-ifs reach the runner this way.

```json
{
  "format": "twinsim-results", "formatVersion": 1,
  "line": "toy-car-line-sonnet", "name": "Wooden toy car line",
  "modelHash": "…", "paramsHash": "…",
  "runs": 30, "seeds": [1, 2, "…", 30],
  "shift": { "start": 0, "end": 28800, "plannedSeconds": 27000, "breaks": ["…"], "lengthHours": 8, "startState": "empty" },
  "shiftsPerWeek": 10,
  "target": { "perShift": 1530, "assumed": true },
  "operationsAssumed": true,
  "economics": { "currency": "EUR", "marginPerUnit": 5, "scrapCostPerUnit": 2, "downtimeCostPerHour": 200, "assumed": true },
  "bottleneck": "toy-car-line-check",
  "week": { "output": { "mean": 16660, "low": 16580, "high": 16740, "…": "…" } },
  "breakdownCost": { "unitsPerShift": { "mean": 18.8, "low": 12.3, "high": 25.3 }, "moneyPerShift": 181, "moneyPerWeek": 1812, "…": "…" },
  "scenarios": [
    { "id": "base", "name": "Base case", "kind": "base",
      "kpis": { "output": { "n": 30, "mean": 1666, "sd": 21, "low": 1658, "high": 1674, "min": 1620, "max": 1702 }, "oee": { "…": "…" } },
      "stations": { "toy-car-line-axle": { "oee": { "…": "…" }, "observed": { "stops": 1104, "mtbf": 490, "mttr": 30 } } },
      "downtime": [{ "station": "toy-car-line-axle", "cause": "Jammed insertion", "minutes": { "…": "…" }, "stops": { "…": "…" } }],
      "perRun": [{ "seed": 1, "output": 1664, "oee": 0.92, "contribution": 8120, "leadTimeMean": 742, "profit": 8120, "energyPerUnit": null }] },
    { "id": "second-st3", "kind": "investment", "price": 20000, "set": { "/stations/2/resources/cell/capacity": 2 },
      "kpis": { "…": "…" }, "vsBase": { "output": { "mean": 427.6, "low": 419.5, "high": 435.8 }, "…": "…" },
      "payback": { "shifts": 9.5, "weeks": 1 } },
    { "id": "no-breakdowns", "kind": "reference", "options": { "breakdowns": false }, "…": "…" }
  ]
}
```

| Field | Meaning |
|---|---|
| `shift` | the shift's calendar as in a shift log (`start`, `end`, `plannedSeconds`, `breaks`), plus `lengthHours` and `startState` (`empty` or `running`) |
| a *range* | `{ n, mean, sd, low, high, min, max }`: `low`..`high` is the 95 % confidence interval of the mean (`twinsim/stats.py`) |
| `scenarios[].kind` | `base`; `investment` (from `economics.investments`, `--compare`, or a `--scenarios` entry with that kind); `custom` (`--what-if`, `--scenarios`); `reference` (without breakdowns, for `breakdownCost`) |
| `scenarios[].kpis` | a range for each line KPI: `output`, `scrap`, `attainment`, `hit` (its mean is the share of shifts that reached the target), `throughputPerHour`, `oee`, `availability`, `performance`, `quality`, `contribution`, `downtimeCost`, `runningCost`, `profit`, `energyKwh` and `energyPerUnit` (null until every station has a power), `downtimeMinutes`, `stops`, `wipMean`, `leadTimeMean`, `leadTimeP95`, and the losses `lossBreakdowns`, `lossStarved`, `lossBlocked`, `lossSpeed`, `lossAfterBottleneck` |
| `scenarios[].stations.<id>` | ranges of `units`, `oee`, `availability`, `utilisation`, `starvedShare`, `blockedShare`, `downMinutes`, `stops`, `bottleneckShare`; `observed`: stops, MTBF (working seconds per failure) and MTTR (seconds per repair), pooled over the runs |
| `scenarios[].balance` | whole units over all its runs: `before` (in the line when counting starts), `started`, `good`, `scrapped`, `inLine` (still there at the end). A run whose units don't add up is refused |
| `scenarios[].downtime` | per station and cause, minutes and stops per shift, longest first |
| `scenarios[].perRun` | seed, output, OEE, contribution, lead time, profit and electricity a good unit of each run (for a chart, to compare two scenarios run by run, or to play a run again: the seed and the params give the same log) |
| `scenarios[].vsBase` | paired differences to the base case, run by run on the same seeds: `output`, `oee`, `throughputPerHour`, `contribution`, `profit`, `downtimeMinutes`, `leadTimeMean` |
| `scenarios[].payback` | for an investment with a price: `shifts` and `weeks` until its gain in contribution pays the price (null: it gains nothing) |
| `breakdownCost` | against the reference without breakdowns: `unitsPerShift` and `unitsPerWeek` lost, `lostContributionPerShift`, `downtimeCostPerShift`, `moneyPerShift`, `moneyPerWeek` |
| `week` | the base case per week (`shiftsPerWeek` × per shift): `output`, `scrap`, `contribution`, `profit`, `downtimeMinutes` |

## Trials (twinsim-trial v1)

One experiment kept whole in `results/trials/<date>-<name>.json`, so a number in the report can be
traced to its run and run again (`agent/sim/trials.mjs`). Saved with "Keep the result as a file" on the
Compare page, or from the terminal; a file is never written over another.

```bash
npm run trial -- toy-car-line-sonnet --name "Toy car, as built" --compare all
npm run trial -- --check results/trials/2026-12-27-toy-car-as-built.json   # the same numbers again?
```

| Field | Meaning |
|---|---|
| `name`, `date`, `notes`, `outcome` | what it is, when, and what came out in one line |
| `git` | the commit it ran on, and whether the code had changes not committed (`changed`) |
| `line`, `source` | the line's id, name, version and document revision; `generated`, `hand-built`, `optimized` or `synthetic` (a line made to measure size) |
| `seeds`, `shift`, `settings` | how it was run, and what the user had set on the page |
| `hashes` | SHA-256 of the model, the params and the approved documents |
| `agent`, `runMs` | what the agents took to make the line, in dollars and minutes (0 on Mock, null when not known), and how long the experiment ran |
| `tried` | for one result of the Analyst tab, or the Optimizer's winner: who tried it (`you`, `analyst` or `optimizer`, which adds `search`: the goal, limits, cost, how much was tried and the verdict), the question, `why`, its `changes`, `upgrades` (with price and whether it is assumed) and label; null for a whole overview |
| `experiment`, `params`, `model` | all it takes to run it again: what was compared, `firstSeed` when it isn't 1, the params as run, and the model's text. They are kept whole because a build's folder is not in git |
| `results` | results.json, as above |

`--check` runs the model on this computer only when it is one of this repository's own models, by
its hash; any other runs in the no-network sandbox.

## Optimizer studies (twinsim-optimization v1)

What `sim/optimize.py` reads (written by `studyOf` in `agent/sim/optimizer.mjs`) and writes.

```json
{ "goal": "leadTime", "keepOutput": true, "within": 0.01, "spread": 500,
  "levers": [{ "id": "buffer:st1", "name": "Places on the belt", "options": [
    { "text": "Belt ST1 → ST2: 23 → 3 places", "set": { "/belts/0/capacity": 3 }, "cost": 100 },
    { "text": "as it is", "set": {}, "cost": 0, "current": true }] }] }
```

`goal`: `throughput`, `profit`, `leadTime` or `energy`. `within`: the share that counts as equal.
`spread`: the shifts a cost is spread over, for profit.

Optional: `secondGoal`, another goal or `cost` (none: one goal); `limit` (1000), the most different configurations the
search tries, each on 5 runs; `population` (40), `patience` (8: generations in a row without a gain before it stops) and
`seed` (1) of the genetic algorithm; `starts`, configurations for its first generation, each the position of one option
for every lever.

| Result | Meaning |
|---|---|
| `search` | `seeds` (401 to 405), `combinations` there are, `tried`, `every` (all of them), `withinLimits`, `today` and the `best` five (eight with two goals). `algorithm`: `every` or `nsga2`; `stopped`: `every`, `converged` or `limit`; `generations`: after each one `tried`, `best` and `withinLimits` so far, with two goals also `area`, the share of the box between the worst and the best of both that the curve covers; `points`: each configuration as [generation, goal, second goal or cost, 1 within the limits]; `curve`: the same for those on the trade-off curve. Results from before 31 December 2026 have none of these |
| `check` | on seeds 1–30: `today` and each candidate with its `changes`, `set`, `cost`, `kpis`, `vsToday` (paired), `short` (units short of the limits) and `why`: `winner`, `limits`, `dearer` (as good, costs or changes more) or `behind` |
| `winner` | its `changes`, `set` and `cost`; null when nothing holds the limits; no changes when the line is best as it is |
| `fresh` | the winner beside today on seeds 101–130, a results.json |
| `verdict` | `confirmed`, `limits` (better, but an unlucky shift may break them), `luck` (the gain may be none), `today` or `none`, with the paired `gain` |
| `secondGoal`, `front` | with two goals: the curve after the check, each point with its `changes`, `set`, `cost`, its `kpis`, `vsToday` and `verdict` on seeds 101–130, and `suggested` for the one that is `winner`. In the check `why` can also be `curve` |

While it runs it prints one JSON line a generation: `{ "stage": "search", "done": 320, "of": 1000, "generation": 7,
"best": 141.4, "points": […] }`, then lines with `stage` `check` and `confirm`.

`results/search-benchmark/*-search-trace.json` (`sim/trace_search.py`) is one study and result with `trace`: for each
generation the parents it kept and, for each child, its two tournaments, the genes after the crossover and the genes redrawn.

## timeline.json (twinsim-timeline v1, batch 8)

One shift minute by minute, for watching it in the digital twin's 3D view
(`python sim/run.py <model.py> <params.json> --shift --timeline timeline.json`,
`sim/twinsim/timeline.py`; the agent server's `GET /builds/:id/sim/shift` sends it with the shift's
log). It is worked out from the shift log's events with the definitions of `kpis.py` (sim/KPIS.md),
so **its last minute is the shift's KPIs exactly** (pytest `sim/tests/test_timeline.py`), and the
page reads every number in its overlay from here; it computes none.

```json
{
  "format": "twinsim-timeline", "formatVersion": 1,
  "line": "toy-car-line-sonnet", "scenario": "base", "seed": 7,
  "step": 60, "start": 0, "end": 28800,
  "bottleneck": "toy-car-line-check", "idealCycle": 15.0, "target": 1530, "currency": "EUR",
  "stations": [{ "id": "toy-car-line-drill", "code": "ST1", "name": "Drill axle holes" }, "…"],
  "series": {
    "t": [60, 120, "…", 28800], "planned": [60, 120, "…"], "good": [2, 6, "…"], "scrap": [0, 0, "…"],
    "oee": [0.25, 0.5, "…"], "availability": ["…"], "performance": ["…"], "quality": ["…"],
    "downMinutes": ["…"], "bottleneckDownMinutes": ["…"], "contribution": ["…"], "downtimeCost": ["…"],
    "targetPace": [3.4, 6.8, "…", 1530]
  },
  "stationSeries": { "toy-car-line-drill": { "units": [4, 8, "…"], "scrap": [0, 0, "…"], "oee": [0.8, 0.8, "…"], "utilisation": [1, 0.99, "…"], "downMinutes": [0, 0, "…"], "starvedShare": [0, 0, "…"], "blockedShare": [0, 0.01, "…"] } },
  "lanes": { "toy-car-line-drill": { "busy": [1, 0.98, "…"], "starved": ["…"], "blocked": ["…"], "down": ["…"], "break": ["…"] } },
  "events": [
    { "kind": "down", "station": "toy-car-line-axle", "name": "Jammed insertion", "start": 812.4, "end": 841.9 },
    { "kind": "break", "name": "Break", "start": 14400, "end": 16200 },
    { "kind": "scrap", "station": "toy-car-line-check", "t": 903.2, "unit": 61 },
    { "kind": "target", "t": 26619.5, "name": "Target of 1530 reached" }
  ],
  "final": { "…": "kpis(log, params): the shift's KPIs, as twinsim/kpis.py gives them" }
}
```

| Field | Meaning |
|---|---|
| `series` | at the end of each step (`t`: start + step, start + 2·step, …, end): the KPIs **so far**, over the planned time so far. `good` and `scrap` count the units out and scrapped in the shift; `oee`, `availability`, `performance`, `quality` as in kpis.py at the bottleneck (null before anything is planned or made); `downMinutes` every station's, `bottleneckDownMinutes` the bottleneck's; `contribution` and `downtimeCost` in the line's currency; `targetPace` where the output should be by then to reach the target (the target × planned time so far ÷ planned time) |
| `stationSeries.<station>` | (added 2026-12-17, D50, for the full-screen HUD) per step, the station's own KPIs **so far**, with kpis.py's per-station definitions: `units` handed on or scrapped by it, its `scrap`, `oee` (its good units × its ideal cycle ÷ planned time so far), `utilisation` (busy ÷ planned × machines), `downMinutes`, `starvedShare` and `blockedShare` (of the planned time so far); null before anything is planned. The last step equals `final.stations.<station>` |
| `lanes.<station>` | per step, the share of it the station was working (`busy`), `starved`, `blocked`, `down`, or in a `break`; inside the working windows, as kpis.py measures them, so a break is only a break. Rounded to 3 decimals |
| `events` | the breaks, every breakdown (station, cause, start, end), every scrapped unit, and the moment the target was reached; in time order |
| `final` | the whole shift's `kpis()`: the overlay's last minute equals it |
