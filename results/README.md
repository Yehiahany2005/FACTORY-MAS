# Results

Every number in the report and slides should come from here. [RESULTS.md](RESULTS.md) is the one table (and `results.csv` the same for a spreadsheet); its last column names the file behind each row.

| Folder | What | Made by |
|---|---|---|
| `baseline/` | the three generated lines on 30 seeds, before the simulation work started | kept by hand at commit `6f2e335` |
| `trials/` | whole experiments that run again: params, model, seeds, results | `npm run trial`, `npm run improve`, `npm run scalability`, "Save as trial" on the page |
| `scalability/` | lines of 3, 6, 12 and 24 stations: run times, wrong links, misplaced stations | `npm run scalability` |
| `robustness/` | a fixed set of wrong and right inputs through the checks | `npm run robustness` |
| `reference/`, `accuracy/` | a published line, and how close a generated one comes to it | `npm run accuracy` (not run yet) |

```bash
npm run improve -- toy-car-line-sonnet --goal leadTime     # as it is, tuned, upgraded, both; twice
npm run compare-trials -- results/baseline/toy-car-line-sonnet.json results/trials/<file>.json
npm run trial -- --check results/trials/<file>.json         # the same numbers again?
npm run results-table                                       # after any of them
```

No file is ever written over: a second one of a day gets "-2".

## How to read them

- **Improvement.** The Optimizer searches on exact shifts and chooses on seeds 1–30; the upgrade is chosen on
  seeds 1–30 too. What is reported ran on seeds 101–130, and again on 201–230, which nothing was chosen on.
  A gain is the difference on the same seeds, with its 95 % range. "Money after the equipment" takes the
  price off, spread over 500 shifts. **No price has a source yet**: they are round assumptions.
- **Scalability.** The toy car line with the team's camera stations added at its end, by the code that adds a
  station on the page. The added stations are quick, so the slowest station stays the same: this
  measures the program, not a better factory. A wrong link and a misplaced station are planted at each
  size to show the report would see one.
- **Robustness.** Set 1 found three gaps on its first run (`2026-12-27.json`), which were then closed, so its later
  results only show they stay closed. Set 2 was written afterwards and run unseen: **2 of 18 wrong inputs
  were accepted** (`2026-12-27-2.json`). That is the fair figure. Both were closed after it. One case of set 1
  was written wrongly (it left a guess pointing at a breakdown it had removed) and was corrected
  before the first kept run. The repairs a document needed come from three saved live runs, chosen because they
  ended well, so they are not a success rate.
- **Accuracy.** Waits for the reference line. Every row of it will say published, hand-built or generated.
