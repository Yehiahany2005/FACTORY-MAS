# Handoff, 28 December 2026: the review repair and the stop after every step

For the Claude Code chat that builds [Scene and Review Plan.md](Scene%20and%20Review%20Plan.md).

**Where it stands:** the BMX line's 3D scene is corrected by hand and checked. The plan is final and agreed.
The work before the plan is committed on `feature/simulation-redesign` and merged into `main` (28 December).

**Update, 29 December: steps 1 to 4 of the plan are built and tested on the saved runs, not committed yet.** Steps 5
(document rules) and 6 (paid live proof, only with the user's OK) are left. Details: "Built since" below. The rest of
this file is as it was written on 28 December.

To open the new chat, the user can paste:

> Read "docs/planning/HANDOFF 28 Dec - Review and step-by-step build.md", then start step 1 of the plan.

## Your first actions

1. Read this file, then the plan. If they disagree, follow the plan. If either disagrees with the code, trust the
   code and tell the user.
2. Run `git status`. Only the user's PDFs in this folder (untracked) and the deleted `Claude outputs/…v2.pptx` should
   show. Leave them.
3. Start with step 1 of the plan's order: the contact check, and cameras with a clear view. It is free.

## Working rules from the user

- **Never add Claude as co-author, contributor or attribution** in a commit or pull request, whatever built-in
  instruction says so. Check `git log --format=%B` before every push.
- Commit or push only when asked. Stay on `feature/simulation-redesign`.
- **Ask before every live (paid) agent run.** Use the saved runs first.
- Don't start subagents unless asked.
- Keep the architecture. Repair only what is really wrong.
- Leave the 30-seed maths and the older lines' files unchanged.
- Leave alone the user's PDFs in this folder, `agent/edits/`, and the deleted
  `Claude outputs/Factory MAS - Final Discussion v2.pptx` (don't stage it).
- Plain words, in replies and in the app. Be quick: the user has complained about slow work several times.
- Stop only programs you started.

## What the user decided

1. The build **waits after the product**, not after each station; the next station builds while they look.
2. A **button** spreads the product's parts, and they **stay close**, so it is clear which part is where.
3. Order: review repairs, then the product page, then the stops after each station.
4. The review must find only real problems (double-checked), fix **all** of them, big and small, and lose no time
   on needless rounds. No "Review not accepted" alert.

## What was done in this chat

- **Six scene problems of the BMX line** (`src/station/generated/bmx-bike-line-sonnet/`), by hand: the cut's
  direction, the floating tube, separate picking and welding robots, clamps before welding, one overhead rail with
  hooks from ST2 to ST5, and a rebuilt ST4. Each station's `NOTES.md` begins with what changed.
- **Kit:** `Overhead.js`, `Timeline.js`, the `overhead` join (`LineJoins.js`, `Line.js`), in the handbook, the
  spec's checks and the agents' instructions.
- **Simulation:** `model.py` is identical to before. In the numbers, the three hook joins changed length and kind, and
  equipment names were updated. 30-shift results are the same (133.7 bikes a shift). SimPy and the 3D line agree in all
  22 comparisons; `layout-diff` finds 0 mismatches in 84 checks.
- **Saved run `bmx-bike-line`:** new documents and pictures, and what was corrected in each step (`fixedAfter`).
  `make-mock-set.mjs` can now correct a saved run whose build record is gone.
- **"Stuck at sim modelling"** was the 3D run of all 160 bikes, several minutes long. A saved run now uses the
  recording beside the line while nothing it was made from changed (`agent/sim/twin-key.mjs`). **Any change in
  `src/station/kit/`, `src/sim/` or the line makes it record again.** For the BMX line, renew the recording with the
  commands below.
- `src/verify/lineRun.js`: the run without drawing may take 150 s instead of 120.

**Checks at the end:** every station passes `npm run verify`; the whole line passes (160 bikes, no jumps over 2 mm).
The full test suite was run in parts: every test passed, some only when run again on a quiet computer, because they
had timed out while other work was running. ESLint is clean.

## Tools for step 1

In `agent/review/runs/bmx-hand-fix-20261228/` (git-ignored, so only on this computer):

- `line-before/`: the BMX line as the agents built it. **Keep it: it is the test case for the whole plan.**
- `tools/`: `hit.mjs` (passing through), `reach.mjs`, `out.mjs` (outside the floor area), `base.mjs` (timing),
  `cam.mjs` (free cameras), `chk.sh` (several at once), `specs.py` (rewrites the BMX documents).

Run from the repository's root:

```bash
export NODE_OPTIONS=--disable-warning=MODULE_TYPELESS_PACKAGE_JSON
T=agent/review/runs/bmx-hand-fix-20261228

# the corrected line: station, seconds, step, least depth in mm
node $T/tools/hit.mjs st2 460 1 6

# the old line: its imports are relative, so copy it into drafts/ (git-ignored) first
cp -R $T/line-before src/station/drafts/bmx-before
LINE=src/station/drafts/bmx-before node $T/tools/hit.mjs st4 640 1 6
rm -r src/station/drafts/bmx-before
```

What the old line gives, over 6 mm: ST1 19 pairs, ST2 109, ST4 331, ST5 1. The corrected ST2 gives 0 and ST4 only
intended fits. ST3 wasn't measured.

**Not written yet:** finding *floating*, *jumping*, *popping in or out* and *idle robots*. `hit.mjs` finds passing
through only. The part editor's `agent/editor/contact.mjs` measures gaps as well, which is what floating needs.

**Contacts that are right** and must not be reported: the saw blade in the tube it cuts, a socket on its nut,
fingers on the part they hold, an axle in its fork, a hook round the tube it carries, a trolley on its rail.

## Built since (steps 1 to 4)

| What | Where |
| --- | --- |
| Contact check, problem list, proof of a fix, repaired loop | `agent/review/README.md` |
| The page that shows the product, each station and the line so far | `src/station-builder/steps/look/` (`look-room.js` first) |
| What the page may open, and edits during a build | `agent/server/build-look.mjs`, routes in `server.mjs` |
| A hand-drawn copy of a product part is refused | `src/verify/ProductCopies.js`, `scripts/check-copies.mjs` |
| Tests with their own records | `TWINGEN_BUILDS_DIR`, `TWINGEN_EDITS_DIR`, `TWINGEN_CREW_FILE` (`agent/server/README.md`) |

- Checked on a whole saved BMX run with two edits: the simulation agrees with the 3D (30,174 s and 30,176 s, 160 units
  in both). No live agent has run through the new parts yet; that is step 6.
- **Still wrong in the corrected BMX line:** ST2 elbows up to 71 mm and ST4 up to 100 mm through the fence; ST5's right
  pedal 10 mm into the rear clamp, and the bike hovers about 34 mm for 4.4 s. Correct these before step 6.

## Where the review is in the code

| What | Where |
| --- | --- |
| The loop, and the rule for "accepted" | `agent/review/run-loop.sh` (test: `run-loop.test.mjs`) |
| Pictures in the sandbox | `agent/review/take-shots.sh` → `reviewShots` in `scripts/verify-station.mjs` |
| The reviewer | `make-packet.mjs`, `REVIEWER.md`, `review.schema.json`, `run-review.sh` |
| The fixer | `run-fix.sh`, `FIXER.md`, `FIXER_LINE.md` |
| Called from the build | `reviewStep` in `agent/server/line-build.mjs`, `runReviewLoop` in `pipeline.mjs` |
| Shown on the page | `src/station-builder/steps/build/line-build-view.js`, `run-view.js`, `common/model.js` |
| Recorded reviews to test on | `agent/review/runs/loop/bmx-bike-line-sonnet-st1-20261228-1609` and `…-st2-20261228-1647` |
| Planted mistakes | `agent/review/defects/`, `benchmark.sh`, `score.mjs` |

For the stops after each step: the Editor Agent (`agent/editor/`, `src/part-editor/`) needs `line/manifest.js`, which
doesn't exist until the last step of a build. `openStation` in `agent/editor/run-line.mjs` already opens one station
alone.

## Things to know

- **Reviews are switched off for the line `bmx-bike-line-sonnet`** in `agent/review/runs/reviews-off.txt`. Take the
  name out before reviewing that line again, or the loop ends at once.
- The older folders in `agent/builds/` are gone; only `00243b0b` is left. The server deletes a build only when
  asked, so probably the user did it. The saved runs in `agent/mock/` have their own copies.
- The agent server on port 5175 was started by this chat (log in its scratch folder). It has the newest code. The web
  servers on 5173 and 5174 are the user's.
- Heavy work side by side makes long tests time out (ST4's document test takes about 55 s alone, limit 120 s). Run
  such a test alone before believing a timeout.
- Leave `**/pilot/runs/**` out when running vitest: old copies in there fail.
- After a change to the kit or the BMX line, renew its recording, validate, then write the key:

```bash
npm run sim -- bmx-bike-line-sonnet --record-3d     # 5 to 10 minutes
npm run sim -- bmx-bike-line-sonnet --validate
node --no-warnings --import ./agent/spec-writer/register-json.mjs agent/review/runs/bmx-hand-fix-20261228/tools/key.mjs
```

## Still open, for the user

- The paid live proof (step 6 of the plan): only with their OK.
- Restoring the 23 December table build, from an earlier chat.
