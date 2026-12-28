# The simulation's KPIs: shifts, industrial KPIs, ranges and money

How the Factory MAS twin answers a production engineer's questions: how much one shift makes and how
sure we are, where the bottleneck is, what breakdowns cost, and whether an investment pays. Every
number is computed by code from SimPy's events: one shift by `twinsim/kpis.py`, many shifts by
`twinsim/experiment.py` with `twinsim/stats.py`. Nothing here is estimated by an agent.

```bash
npm run sim -- toy-car-line-sonnet --shift            # one shift and its KPIs
npm run sim -- toy-car-line-sonnet --mode deterministic --compare all   # one exact shift each
npm run sim -- toy-car-line-sonnet --runs 30          # 30 shifts: every KPI with its 95 % range
npm run sim -- toy-car-line-sonnet --runs 30 --compare all
npm run sim -- toy-car-line-sonnet --runs 30 --what-if 'faster-repairs={"/stations/1/breakdowns/0/mttr": 15}'
```

---

## Two ways to run

| | **Exact shift** (`deterministic`) | **30 random shifts** (`seeds`) |
|---|---|---|
| A phase's time | the mean of its distribution: triangular (min + typical + max) / 3, uniform (min + max) / 2 | drawn from its distribution |
| Breakdowns | every MTBF of working time, the first after half of it; each lasts exactly the MTTR | drawn, exponential |
| Scrap | a running total starts at 0.5 and grows by the scrap rate with each unit; when it reaches 1 that unit is scrapped and 1 is taken off | drawn for each unit |
| What is run | one shift, once: every seed gives the same events | 30 shifts, on seeds 1 to 30 |
| A result | one number, no range (`low`, `high` and `sd` are null) | a mean with its 95 % range |
| A change against the base case | plain subtraction: all of it is the change's | the paired difference, with its 95 % range |

- **The Simulation page** starts on the exact shift. The terminal commands and a params.json or a
  log that names no mode mean `seeds`, so older files and results keep their meaning.
- **The two are never compared.** Every result says its mode, the page keeps each mode's results
  apart, and a scenario that changes the mode is refused.
- **When to use which.** The exact shift answers "what does this change do" quickly and cleanly.
  The 30 shifts answer "how sure is it, and how bad is a bad shift". The exact shift is close to
  the 30-shift mean, not equal to it (toy car: 1 670 against 1 666): luck costs a real line output.

---

## 1. A shift

A run in **shift mode** (`--shift`, `options.shift`) lasts one shift, set by `operations` in
`params.json` (sim/FORMAT.md):

- **Length and breaks.** The default is 8 h with one 30-minute break after 4 h.
  - **Planned time** is the shift without its breaks: 7.5 h = 27 000 s.
  - At a break each station finishes the unit it is working on, then starts no new one until the
    break ends.
  - Belts keep moving the units already on them.
  - Breakdowns count working time only, so none starts in a break.
  - A **planned stop** (`planned`: cleaning, a bit change) is due after each MTBF of work like any
    other. With `inBreak` the crew does it in every break instead: a break brings it forward and
    never puts it off, so one that falls due before the break still happens then. Longer than the
    break, it holds the station until it is done.
- **Supply.** The first station always has a unit to take: the line runs flat out, as in
  production. The 20-unit `runSize` is kept only for the 3D demo and the comparison with the 3D
  line.
- **Start.** `empty` (default): the line starts empty, like a Monday morning, so filling it costs
  output. `running`: a warm-up of `warmupHours` runs first, and only the shift after it is
  measured, like a shift in the middle of a week.
- **Target.** Units a shift should make. The default is 85 % of what the bottleneck could make in
  the planned time (85 % is the usual "world-class OEE"), marked `assumed` until someone sets it.

The log of a shift run carries the shift in its header (`shift`: start, end, planned seconds,
breaks). Every KPI is measured over the shift's **working windows**: the shift without its
breaks, and without any warm-up.

## 2. The KPIs of one shift (`kpis.py`)

**Ideal cycle** of a station: its typical intake + work + output, ÷ the capacity of its machine
(and ÷ `unitsEach` where units are packed together: a pallet's cycle is shared by its 64 cars).
The line's **bottleneck** is the station with the longest ideal cycle; in the toy-car line that
is ST3 Check wheels, at 15 s a car.

| KPI | Definition |
|---|---|
| **Output** | good units that leave the line inside the shift; `scrap` units rejected inside it |
| **Attainment**, hit | output ÷ target; whether the target was reached |
| **Throughput** | output ÷ planned hours |
| **OEE** (the line) | output × the bottleneck's ideal cycle ÷ planned time. It splits into **availability** = (planned − the bottleneck's downtime) ÷ planned, **quality** = good ÷ (good + scrap), and **performance** = OEE ÷ (availability × quality): how close the bottleneck's working time came to its ideal pace |
| **OEE** (a station) | the same at that station: availability = (planned − its downtime) ÷ planned; performance = units it handed on × its ideal cycle ÷ its available time; quality = its good units ÷ its units. A station that is not the bottleneck has a low OEE by design: it waits for the bottleneck, which is normal |
| **Losses** | what the bottleneck could have made (**capacity** = planned ÷ ideal cycle), minus, in units: **breakdowns** (its downtime), **starved** (it had nothing to take: the line filling up, or a station before it stopped), **blocked** (the belt after it was full), **speed** (slower cycles than ideal, and a unit unfinished at the end), **after the bottleneck** (units it finished that did not come out good: scrap at or after it, or units still on their way out). They add up exactly to the good output |
| **Downtime** | minutes and stops per station and cause, inside the working windows |
| **Bottleneck share** | the share of working time each station was the bottleneck, by the *active-period method*: at every moment, the station whose current active period (working or broken down, without a pause) is the longest; a station with several machines counts as working here only while all of them are, since with one free it holds nobody up. It shows a bottleneck that moves, for example to ST1 while ST1 is broken down |
| **Utilisation**, starved %, blocked % | per station: working time ÷ (planned time × its machines); time with nothing to take, and with a full belt after it, ÷ the same. With two machines side by side, one of them waiting for a minute is half a minute |
| **WIP** | units in the line, time-weighted mean and max over the shift |
| **Lead time** | release to exit of the units that came out in the shift: mean, 95th percentile, max |
| **First-pass yield** | good ÷ (good + scrap) |
| **Money** | **contribution** = output × margin per unit − scrap × scrap cost per unit; **downtime cost** = every station's downtime hours × downtime cost per hour; **running cost** = planned hours × running cost per hour, whether the line works or stands; **profit** = contribution − running cost − downtime cost. An hour down is already in the running cost, so the downtime cost per hour is only what a stop costs *on top* (a repair crew, say): that way it is never counted twice. The rates are `economics` in params.json, marked `assumed` until someone sets them or a document says them |
| **Energy** | each station's `powerKw` × its working hours, added up: kWh a shift and per good unit. Only once every station has a power; it has no price of its own, since the running cost includes it |

**The units add up.** For every run, in both modes: units in the line at the start + started = good +
scrapped + still in the line at the end. What is still there is counted from the places (stations and
belts), not worked out from the others, so the sum is a real check; `experiment.py` stops when it
fails, and so does the Sim validator (check 12).

### Worked example: the toy-car line, nominal

This is the shift without variability, breakdowns or scrap, checked in `tests/test_shift.py`.

- **Planned time and capacity:** 27 000 s; ST3 could make 27 000 / 15 = **1 800** cars.
- **Before the break:** the first car reaches ST3 at 12 + 37 + 10 + 35.5 = **94.5 s**, so 94.5 / 15 = **6.3** cars are lost to the line filling up (*starved*). ST3 then starts a car every 15 s. The car it started at 14 389.5 s finishes during the break: car **954**.
- **After the break:** ST3 starts again at 16 200 s with a full belt. 12 600 / 15 = 840 cars later the shift ends, with the last one just finishing at 28 800 s but not yet out.
- **Output:** 954 + 839 = **1 793**. The remaining 0.7 is *speed* (the unfinished car).
- **OEE:** 1 793 × 15 / 27 000 = **99.6 %**.

With randomness (seed 7):

- ST2's jams (MTBF 500 s of work, MTTR 30 s) stop it 30 times a shift. The belt after ST1 absorbs most of that, so ST3 rarely starves.
- ST3's 5 % scrap is the biggest loss: about 88 cars after the bottleneck.

## 3. Many shifts, with ranges (`experiment.py`, `stats.py`)

This is the `seeds` mode; an exact shift gives the same answers without the ranges.

One shift is one draw of random times, breakdowns and scrap. So every answer comes from **30
shifts** (`--runs`) on seeds 1–30:

- **Each KPI** is given as its mean and its **95 % confidence interval**, the range the long-run
  average lies in with 95 % confidence (Student t: mean ± t × sd / √n).
- **Hit rate:** the share of shifts that reached the target.
- **Per week:** per shift × `shiftsPerWeek` (10 by default).
- **Observed MTBF and MTTR:** pooled over the runs, as working seconds between failures and
  seconds per repair. They can be compared with the spec's values.

**Scenarios.** A scenario is params.json with some values changed (JSON pointers, as `--set`):

- **Investments.** `economics.investments` lists them with a price. `--compare <id>` (or `all`)
  runs one. params.mjs adds one by default: a second machine at the bottleneck.
  On the page every upgrade of the catalogue can be tried the same way (README.md, "Upgrades").
- **Your own.** `--what-if 'name={"/pointer": value}'`.
- **The reference.** A run without breakdowns is always added (`--no-reference` skips it).

**Common random numbers.** Every scenario runs on the same seeds, and every block draws from its
own named stream (`params.rng(name)`). So ST2's jam times are the same in the base case and in
"second ST3". The difference between two scenarios is then the change, not the luck of the draw,
and it is computed **run by run** (a paired difference) with its own 95 % range. A scenario that
changes nothing differs by exactly 0 (tested).

**What the comparisons give:**

| Answer | How |
|---|---|
| A scenario against the base case | the paired difference of output, OEE, throughput, contribution, downtime minutes and lead time |
| **Payback** of an investment | price ÷ its mean gain in contribution per shift, in shifts and in weeks; "never" if it gains nothing. The page calls it worth it within 500 shifts, a limit you can change |
| **What breakdowns cost** | the paired difference to the reference run without breakdowns: units lost per shift and per week; money = those units × margin + the base case's downtime cost |

**The Optimizer** uses both ways to run, one for each stage, and never compares them: exact shifts to
search, seeds 1–30 to choose, seeds 101–130 to confirm (README.md, "The Optimizer"). CO₂ is the
electricity × a factor you can set (0.4 kg a kWh, assumed), shown only when every power is known.

### The toy-car line, 30 shifts (rates assumed)

| | |
|---|---|
| Output | **1 666 (1 658 – 1 674)** cars/shift; target 1 530 reached in every shift |
| OEE | **92.6 %** = availability 98.9 % × performance 98.5 % × quality 95.0 % |
| Losses (cars/shift) | breakdowns 19.3 · starved 6.9 · speed 19.6 (ST3's work averages 5.17 s instead of 5 s) · after the bottleneck 88 (scrap) |
| Downtime | 26 min/shift; ST2's jams 18.4 min of it, but ST2 is not the bottleneck, so the belt after ST1 hides most of it |
| Breakdowns cost | **18.8 (12.3 – 25.3)** cars/shift ≈ €181/shift ≈ €1 812/week |
| Second ST3 machine | **+428 (+420 – +436)** cars/shift (ST1 at 12 s becomes the limit); +€2 095/shift; pays back €20 000 in about **9.5 shifts** |
| ST2 repairs twice as fast | +0.3 (0.0 – 0.6) cars/shift: not worth anything, since ST2 is not the bottleneck |

## 4. results.json (`twinsim-results` v1)

`--runs` writes it to `sim/out/<line>/results.json`. The fields are in sim/FORMAT.md. In short:

- **Header:** the line, the model's and params' hashes, the number of runs and the seeds, the
  shift, the target, and the money rates, each flagged when it is still an assumption.
- **Per scenario:** every KPI with its range (`kpis`); per station the same plus the observed
  MTBF and MTTR (`stations`); the downtime causes; one row per run (`perRun`); the difference to
  the base case (`vsBase`); and for an investment its `payback`.
- **`breakdownCost`**, and `week` (the base case per week).

No log is kept for the 30 runs, since a seed and the params make the same log again. The
Analyst (batch 6) reads results.json, and every number it writes must appear in it.
