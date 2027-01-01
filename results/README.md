# Results

Every number in the report and slides should come from here. [RESULTS.md](RESULTS.md) is the one table (and `results.csv` the same for a spreadsheet); its last column names the file behind each row.

| Folder | What | Made by |
|---|---|---|
| `baseline/` | the three generated lines on 30 seeds, before the simulation work started | kept by hand at commit `6f2e335` |
| `trials/` | whole experiments that run again: params, model, seeds, results | `npm run trial`, `npm run improve`, `npm run scalability`, "Save as trial" on the page |
| `scalability/` | lines of 3, 6, 12 and 24 stations: run times, wrong links, misplaced stations | `npm run scalability` |
| `search-benchmark/` | the Optimization Search's genetic algorithm beside the search before it, random search and TPE; and single searches with every parent and child written down (`*-search-trace.json`), and the test of the algorithm's own numbers (`*-parameters.json`) | `npm run benchmark-search`, `sim/trace_search.py`, `sim/benchmark_parameters.py` |
| `robustness/` | a fixed set of wrong and right inputs through the checks | `npm run robustness` |
| `trace/` | one change to a line followed through documents, params, model, validator, 3D and 30 shifts; the `.md` beside each file is the page to read | `npm run trace` |
| `earlier/` | what the agents scored before this folder existed, failures too | copied by hand from the design notes |
| `reference/`, `accuracy/` | a published line, and how close a generated one comes to it | `npm run accuracy` (not run yet) |

```bash
npm run improve -- toy-car-line-sonnet --goal leadTime     # as it is, tuned, one more machine, both; twice
npm run trace -- toy-car-line-sonnet --change belt:ST1:capacity=1
npm run compare-trials -- results/baseline/toy-car-line-sonnet.json results/trials/<file>.json
npm run trial -- --check results/trials/<file>.json         # the same numbers again?
npm run results-table                                       # after any of them
```

No file is ever written over: a second one of a day gets "-2".

## How to read them

- **Improvement.** The Optimizer searches first and then chooses on seeds 1–30. (In the results kept from before
  31 December 2026 the search ran each configuration once on average times; it now runs each 5 times, and
  above 1,000 combinations it is a genetic algorithm, NSGA-II.) Then one more machine is put at the
  slowest station (or the equipment named with `--upgrade`). What is reported ran on seeds 101–130, and again on 201–230, which nothing was chosen on.
  A gain is the difference on the same seeds, with its 95 % range. "Money after the equipment" takes the
  price off, spread over 500 shifts. **No price has a source yet**: they are round assumptions, so each row
  also says what is left if the equipment costs half as much or half as much again. "On top of the
  tuning" is what the machine adds to the tuned line, so it and the "Tuned" row add up to the whole gain.
  The trials of 27 December took the upgrade that paid back soonest instead, never an extra machine; for the speaker
  line that was a quicker repair, which the Optimizer tunes too, so there the two gains overlap. For tuning
  against an extra machine, use the trials of 31 December.
- **Stations with several machines.** In every result kept before 1 January 2027 a stop halted all machines of a station, and the way
  to a second machine took no time. Now each machine stops on its own, and a second one has belts of its own. So old numbers of an
  extra machine, and of the BMX and MIU lines, can't be put beside new ones: run them again. Stations with one machine give the same numbers as before.
- **Scalability.** The toy car line with the team's camera stations added at its end, by the code that adds a
  station on the page. The added stations are quick, so the slowest station stays the same: this
  measures the program, not a better factory. A wrong link and a misplaced station are planted at each
  size to show the report would see one.
  A line document takes at most 12 stations (`src/spec/line-spec.schema.json`), so the 24-station line runs
  and matches in 3D but could not be ordered from the page: that limit is there because each station is
  built by an agent.
- **Robustness.** Set 1 found three gaps on its first run (`2026-12-27.json`), which were then closed, so its later
  results only show they stay closed. Set 2 was written afterwards and run unseen: **2 of 18 wrong inputs
  were accepted** (`2026-12-27-2.json`). That is the fair figure. Both were closed after it. One case of set 1
  was written wrongly (it left a guess pointing at a breakdown it had removed) and was corrected
  before the first kept run. The repairs a document needed come from three saved live runs, chosen because they
  ended well, so they are not a success rate.
  Set 3 was added last, for hidden orders to approve and counts that don't add up. Its first run accepted 1 of 5:
  a car that vanished in a run that said it had finished (`2026-12-27-4.json`). That was closed too.
- **Changes to a line.** Each trace plants a wrong link first and shows it refused, then the change itself. A
  "mismatch" is a station, link, belt size, time or count that differs between the documents, the params, the
  SimPy run and the 3D line. Without its last station the toy car line gives more cars, but nobody checks
  them any more: the 5 % that used to be scrapped now leave as good. That is not a better line.
- **Textbook laws.** Little's law is taken over the whole shift, breaks too. It isn't met exactly because a shift
  starts with an empty line and ends with a full one.
- **Against the earlier results.** The production numbers are the same as on the baseline. The speaker line's money is not:
  its rates are now read from its own documents instead of the defaults (margin 5 → 12, scrap 2 → 9, running cost
  150 an hour), so only its units and times are compared.
- **Accuracy.** Waits for the reference line. Every row of it will say published, hand-built or generated.
