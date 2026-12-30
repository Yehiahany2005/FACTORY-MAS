# The visual reviewer (step 10)

The reviewer judges a built station from screenshots and its spec, in its own context, apart
from the builder (D32 in `docs/architecture/STATION_BUILDER_AGENT.md`, section 22). What it and the
contact check find goes on one list, `problems.json`, and is confirmed before a fixer works on it
(repaired 28 December 2026, `docs/planning/Scene and Review Plan.md`; made faster and stricter
31 December 2026, `docs/planning/Documents and ReviewFixer Improvements.md`, step 2).

```
1 find       measured first (contacts, times against the document), then pictures at the right
             moments, with an X-ray copy where something is in the way; one review, in parts side by side
2 confirm    by code where the scene can answer, else new close-ups and one short question each
3 fix        one fixer run, worst first, each problem proved over the whole cycle
4 recheck    only what was open; a fix that makes anything worse is undone by the program
5 fix again  only what is still open, never the same way: the stronger model, then that component anew
```

It is accepted only when nothing confirmed is open and no question waits for the user. Whatever is
still open is handed over with its list; the best proven version stays and the line goes on with it.
No agent writes that list, so nothing can drop off it.

**Who decides what.** Code measures passing through, floating, jumping, the times and the automatic
checks, and closes what the reviewer says against a measurement. The reviewer judges only what an eye
must judge, names the rule that is broken and the picture that shows it. What no picture shows clearly
is `notShown`: listed, but no problem. When the document itself is wrong, the document writer changes
it (`mendDocument` in `agent/server/line-build.mjs`), never the product, another station or the time per unit.

**Time.** One browser stays open for the whole loop. It stops at 6 minutes with nothing to mend, 12
with one or two problems, 15 with more (`LOOP_CLEAN`, `LOOP_FEW`, `LOOP_MANY`), or earlier when
problems stop getting fewer. "Skip review" on the page ends it at once: an unproven fix is taken back.

**The score** of the measurements, free, about a minute: `npm run score:checks`. It runs them on the
stations in `cases/` (as they were before their repair) and the saved lines, against `cases/labels.json`:
every known fault must be found, and nothing right may be reported. Run it after any change to
`agent/editor/contact.mjs`, `check-contact.mjs` or `timetable-watch.mjs`.

| File | What it does |
|---|---|
| `take-shots.sh <id> <out> [defect.json]` | `npm run verify -- <id> --review` on a snapshot of the repo, in the pilot image with **no network**, 4 cores, 4 GB. The station's code runs only there. With a defect file, plants that defect in the snapshot (never in the repo). `ONLY_SHOTS` takes close-ups of named problems only; `SHOTS_CONTACT`, `CHECK_COPIES` and `CHECK_PRODUCT` measure again after a fix. `KEEP_OPEN=1` leaves the browser open, `FROM_OPEN=<folder>` asks it for more, `--close <folder>` ends it. |
| `check-contact.mjs <folder>` | `npm run check:contact`: plays the whole cycle and measures passing through, floating, jumping, popping in, below the floor, idle robots, and (`timetable-watch.mjs`) the times and ways of the document's timetable. No browser, no AI. |
| `problems.mjs` | The list and its states, the confirming by code, and what the user says on the page. |
| `prove.mjs` | The fixer's own proof of one fix, in its sandbox: every check by code, over the whole cycle. Good: a copy is kept in `steps/<n>/`. Anything worse: the station is put back to the last good copy. |
| `make-packet.mjs <verify folder> <spec> <packet>` | The packet, all the reviewer sees: `REVIEW.md` (criteria, screenshots, the panel read-out at each moment, what was measured), `spec.json`, `shots/`. No code, no builder notes. Over 10 pictures: split into up to 3 parts, judged side by side and put together by `join-parts.mjs`. |
| `run-review.sh <packet> sonnet\|opus` | The reviewer: Claude Code with only **Read and Glob**, the packet mounted read-only, the network limited to `api.anthropic.com`, $3 and 20 min caps. Its answer is held to `review.schema.json`. Prompt: `REVIEWER.md`; for the short second look `LOOKER.md` and `look.schema.json`. Output: `<packet>/reviews/<model>/review.json`. |
| `run-fix.sh <slug> <fix folder> sonnet\|opus <n> [report.json]` | The fixer: a fresh Claude Code run in the pilot's sandbox (D28) with its problems, their pictures and what was tried before. Prompt: `FIXER.md`, with `FIXER_LINE.md` in a line and `FIXER_PRODUCT.md` for a problem only the product's files can mend (`FIX_PART=product`). `FIX_WAY=component` adds `FIXER_AGAIN.md`: that component is written again. |
| `run-loop.sh <slug> [builder] [reviewer]` | The whole loop. Record in `runs/loop/`. `REVIEW_CONTINUE=<record>` goes on with the open problems of an earlier one, without a new review. |
| `benchmark.sh [variant…]` | The reviewer's test: each file in `defects/` (planted faults with an answer key, plus the untouched original), reviewed by Sonnet and Opus. |
| `score.mjs` | Scores the benchmark: defects caught or missed, false alarms. |

Sign-in, caps and the one-at-a-time rule are the pilot's (`agent/pilot/README.md`). Measuring
and taking the first pictures of a station takes under a minute. Run records are in `runs/`
(git-ignored).

## A line (step 1.6 of the line builder)

The same loop reviews a line built station by station (`agent/server/line-build.mjs`): each
station right after it is built (also when its build check fails: the same loop repairs it), then the whole line after its check. Nothing above changes;
the loop is only pointed elsewhere, through the environment of `run-loop.sh`:

| Variable | What it does |
|---|---|
| `REVIEW_SPEC` | The spec to judge against. By default `generated/<slug>/spec.json`, else the `spec.json` whose `meta.id` is the slug (`find-spec.mjs`: a station in a line). For the whole line, its review document `generated/<line>/line/review/line.json`. |
| `REVIEW_VERIFY_ARGS` | More arguments for verify (`take-shots.sh`): `--review-criteria <file>` (more reviewer criteria, or a whole line's only ones), `--review-views 2` (at most 2 views a moment, close-ups first; a moment and view two criteria ask for is shot once), `--run <s>` for the whole line. Paths relative to the repo, without spaces. |
| `MAX_FIX_ROUNDS` | 6 by default (the time limits end it earlier); 1 for what the user added before the line is joined. |
| `FIND_MINUTES`, `REVIEW_MINUTES`, `LOOK_SHOTS_MINUTES`, `LOOK_MINUTES`, `FIX_MINUTES`, `FIX_AGAIN_MINUTES` | Where each step stops: 4, 4, 3, 2, 8, 6, or earlier when the loop's own time is over; longer for the whole line. |
| `FIX_FOLDER`, `FIX_LINE` | Where the fixer works (`run-fix.sh`): `<line>/<code>` for a station, `<line>` for the whole line. The line's `product/` and `line/` are mounted read-only, and `FIXER_LINE.md` is added to `FIXER.md`. |

`agent/line-builder/line-review.mjs` writes what the reviewer judges into `line/review/`: a
station's contact criterion (nothing passes through anything, nothing floats; only when its spec
has no such criterion, 2 moments, its product close-up) and the whole line's review document (the
line spec with criteria the program writes: layout, flow, every belt hand-over in close-up,
contact, rejects; about 9 screenshots, times worked out from `line.json`). `REVIEWER.md` step 5
makes the contact check explicit for every review.
