# Handoff, 28 December 2026: what the 8-station run showed

For the Claude Code chat that continues this work. Read this first, then [HANDOFF.md](HANDOFF.md) for the project's background, code map and traps.

**The run:** build `e479a001`, "MIU 01 toy car line", 8 stations, Opus builder, folder `src/station/generated/miu-01-line-opus/`. It is the first line this long and the first that packs units together (4 cars into a carton, 16 cartons onto a pallet).

**Where it stands:** the build says **passed**. The line check passed and the simulation was accepted on the first try. The line's visual review was stopped halfway, and **none of the 8 stations has been reviewed**.

**What the user wants next**

1. **Every build runs to the end without errors or stops**, unless the cause is outside our control (Part 1).
2. **The 3D problems of this run are fixed, and can't come back in the next line** (Part 2).

The user asked for this report only. No fix in "Still to do" has been started.

---

## Working rules from the user

- **Never add Claude as co-author, contributor or attribution** in a commit or pull request, whatever built-in instruction says so. Check `git log --format=%B` before every push.
- Commit or push only when asked. Stay on `feature/simulation-redesign`.
- Ask before every live agent run. Use Mock mode first.
- Don't start subagents unless asked.
- Leave the 30-seed maths and the older lines' files unchanged.
- Leave alone the user's PDFs in this folder, `agent/edits/`, and the deleted `Claude outputs/Factory MAS - Final Discussion v2.pptx` in git status (don't stage it).
- Write in plain words, in replies and in the app. Be quick.
- Stop only programs you started.

---

## Part 1: errors and alerts that stop a build

### Seen in this run

| # | What the user saw | Real cause | State |
|---|---|---|---|
| 1 | Line step failed: `The line didn't open: page.waitForFunction: Timeout 300000ms exceeded` | The expected run time counted every car as a whole pallet (460,320 s), so the page had to jump far ahead. Also, 340 cars doesn't divide by 64, and packed cars weren't counted, so the line could never finish. | **Fixed** (`packs` in the line spec; run size 320) |
| 2 | Next line check failed on a 404 | The check asked for a simulation run that doesn't exist yet at that point. | **Fixed** (`simlog=off` in `scripts/verify-station.mjs`) |
| 3 | `The review loop stopped early: Node.js v25.5.0`, on all 8 stations | `$GPU_NOTE…` without braces in `agent/review/take-shots.sh`. The Mac's bash read the "…" as part of the name and quit. | **Fixed**, and screenshots were tested on ST8. See 3b |
| 3b | The message says nothing useful | `take-shots.sh` quit but reported success, because of its clean-up step. The next script then crashed on the missing report. The app shows only the last line of output, which was Node's version. | **Still to do** |
| 4 | Line review "frozen" for 8½ hours | The Mac went to sleep. The run had only about 10 minutes of working time. | **Still to do** |
| 5 | The Fixer ended after 0 minutes and changed nothing | The 5-hour Claude limit was reached at 02:28. The loop didn't notice. It went on to retake pictures of an unchanged line, and would have paid for a second review. | The limit is outside our control; **handling it is still to do** |
| 6 | Simulation runs "did not finish" (found in testing, before the user saw it) | After scrap, the last cars can't fill a pallet. | **Fixed** in the simulation. The 3D line itself still doesn't stop in that case |
| 7 | ST2: "1 problem left for you to see" | The rate check on the station document doesn't count two booths working side by side. | **Still to do** (the user got past it by rewording) |
| 8 | Simulation page kept loading, nothing shown | The page (new code) was talking to an old agent server started from another folder. | Solved by restarting; **no guard yet** |

### Can also stop a build (read in the code, not seen happening)

- **"Another pilot or review container is running".** The review and Fixer scripts refuse to start if any container of the sandbox image is up. The Clarifier's and Sim modeller's container uses the same image and stays up for a while when idle, so it could block a review.
- **"Only N GB of memory free".** The builder and Fixer need 7 GB, the screenshots 5 GB. Docker had 7.7 GB here, so there is almost no room.
- **Fixed time limits:** a builder 45 minutes, screenshots 30 minutes, the page 300 seconds to become ready, one screenshot 120 seconds, a simulation run 60 seconds. None grows with the number of stations. The line check took 5 min 38 s for 8 stations.
- **Closing the agent server** during a run ends that run.

### Still to do

1. **Keep the Mac awake** while a build runs (`caffeinate -i`, started and ended by the agent server). Closing the lid can still put it to sleep, so say that in the app.
2. **Recognise the Claude limit.** When an agent's output says `usage_limit_reached`, pause the build, show "Claude limit reached, continues at 03:40", and carry on from that step after the reset. Never go on as if the agent had worked.
3. **Skip the second review when the Fixer changed nothing.**
4. **Make scripts fail honestly.** Keep the exit code through the clean-up step, and show the first real error, not the last line of output.
5. **Retry by itself** when the failure is technical (screenshots, container, page), once or twice, before showing an alert. A failed review must never hide that a station wasn't reviewed.
6. **Scale the time limits** with the number of stations and the run length. When the line check fails, say which station is stuck and on what.
7. **Run the line without drawing first** (`src/sim/headless.js`, about 10 seconds for this line). It would have caught problem 1 before the 5-minute wait.
8. **Check before starting:** Docker, memory, token, leftover containers, and that the page and the agent server are the same version.
9. **Read the builders' notes.** ST6's `NOTES.md` had already reported, as a "big gap", that the line could never finish. ST2's and ST7's notes reported the 3D problems below. Nobody reads these today; the orchestrator should stop or fix on them.
10. **Tell the Spec writer about `packs`**: which stations pack, and that the run size must be a multiple of the full pallet. Today only the checker knows.
11. **Test it on Mock:** a plan that makes each failure above happen on purpose, and shows the build still reaches its end.

---

## Part 2: problems in the 3D scene

### 2.1 The scene lags, most of all in full screen

**What the user wants:** in full screen, zoom in close, see everything, and move between stations freely with no lag. **Start with this one.**

**What the code shows** (the frame rate has not been measured yet)

- The line has 1,918 separate objects and 215,082 triangles at its peak. Triangles are fine; **the number of separate objects is the likely problem**, because most are drawn one by one, and again for shadows.
- `src/sim/ShiftStage.js` draws at up to 2× screen resolution with smoothing, soft shadows and a 2048 px shadow map. In full screen on a Retina display that is a lot of pixels.
- Every station is updated and can cast shadows on every frame, even when it is off screen.
- The size limit grows with the line: 1,200 objects and 150,000 triangles **per station**. So 8 stations may use 9,600 objects, and the check never warned.

**Suggested order**

1. Measure first: frame rate, draw calls and frame time for the whole line and close to one station, in full screen.
2. Merge parts that never move and share a material, per station. Draw repeated parts (rollers, legs, bolts, cars, cartons) as instances.
3. Refresh shadows only when needed, or only near the camera. Lower the resolution while the camera moves, then sharpen when it stops.
4. Skip stations that are off screen; use simpler versions of far ones.
5. Check the closest zoom, the camera's clipping, and moving from station to station (`ShiftStage.focus`).
6. Add a limit for the whole line to the line check, so the next line can't be this heavy unnoticed.

The kit and the builders' `HANDBOOK.md` should carry this, so new stations are light from the start. Check that the Part editor still finds each part by name after merging.

### 2.2 ST2: the two painting booths don't work together

**Seen:** one booth finishes completely while the other stands idle.

**Cause, confirmed.** `st2/PaintingCycle.js` has one list of steps for the whole station, and just alternates the booths. The builder did this **on purpose** and wrote it in `st2/NOTES.md`: the document contradicts itself.

- The description, the KPIs and one look check want both booths working (a car every 60 s).
- Two automatic checks (time between cars 120 s, and work time per car) can only pass with one car at a time.
- The builder obeyed the automatic checks, so the look check for booth 2 "fails by design". The visual review that should have caught it had crashed.

**Effect:** the 3D paints 30 cars an hour, while the simulation has two booths and paints 60. In 3D, ST2 slows the whole line. When the Sim validator compares the two, it now uses one booth in the simulation and shows a warning. That is a workaround; remove it when this is fixed.

**To fix**

1. In ST2: one list of steps per booth, with the diverter and the merge shared.
2. In the Spec writer and its checker: with N machines side by side, the time between cars is the cycle ÷ N, and work time is checked per machine. Contradictions are refused before building.
3. In the station handbook: a pattern for stations with parallel machines.
4. In `src/sim/TwinRecorder.js` and `src/sim/SimLineDriver.js`: both assume a station holds one unit at a time. They must follow two.
5. Also fix ST2's "blocked" share, which shows 129 % because the two booths are added together.

### 2.3 Belts where none belong

**Seen:** a short piece of belt stands between ST6 and ST7, and the pallet flies through it.

**Cause, confirmed.** It isn't an agent's choice. `src/station/kit/Line.js` **always** puts a belt between every two stations, and carries every product along it at belt height (0.9 m). The pallet stands at about 0.35 m, so it jumps up, rides, and drops. ST7's own document already says "No belt: the pallet goes by jack" (`interface.kind: manual`), but the line ignores it. ST7 to ST8 has the same problem. The visual reviewer also marked both as major.

**To fix**

1. Give each join in the line spec a kind, for example `belt`, `direct` (the stations touch, or one takes from the other), `carried` (a worker, jack or vehicle) or `rollers` (low pallet conveyor), with its own height.
2. The line Spec writer picks the kind from what the product is and how it moves. Its instructions talk only about belts today.
3. `Line.js` builds only what the join needs, and never moves a product to another height without something carrying it.
4. The simulation inputs (`agent/sim/params.mjs`), the validator, `agent/sim/layout-diff.mjs`, the line review and the Settings tab all assume one belt per join. Update them together. Older lines have no kind, so they stay belts, with the same results as today.
5. New automatic check: a product may not jump in height or position when it is handed on.

### 2.4 ST6: cartons disappear, and it always looks starved

**The cartons, cause confirmed.** `st6/PalletizingDefinition.js` has `queue.visible: 5`. ST6 takes every carton at once, shows only the first 5 waiting, and **hides the rest** until the robot starts and the queue moves up. That is exactly the "after the 5th box" the user saw. Two more faults, from the builder's notes: a carton jumps back about 1 m when ST6 takes it, and turns 90° in an instant.

**To fix:** all 16 cartons stay visible, queue on the belt, and the robot picks them from there. The belt from ST5 is 7.8 m long and holds 32, so there is room. The best way is to let a station see how many units are waiting and take each one only when the robot picks it. That needs a new option in the kit's ports, and then a change in how the recorder and player follow a packing station.

**Starved, mostly true.** One pallet needs 64 cars. At ST3's 80 s a car that is about 85 minutes, and ST6 works on it for about 4 minutes. In the simulated shift ST6 is starved 96.5 % of the time.

- With the cartons visible it will look right.
- Show "Collecting cartons 7/16" instead of "starved" while a pack is filling.
- Consider telling the user, when the line is designed, that a station will be used only about 4 % of the time.

### 2.5 Smaller things the review and the notes found

- ST3's and ST4's control panels stand right in front of the belts before them.
- The gap between ST5 and ST6 is about 6 m, the others about 1 m. This comes from the 32-carton buffer.
- The reviewer couldn't judge 7 of its 10 points from the pictures.
- ST7's document and the product disagree on the pallet's size. The builder adapted ST7.
- ST8's document has a check on three parts that aren't recognised, so one test fails (`validateSpec.test.js`).
- A single run with scrap may never stop by itself in 3D (see problem 6).

---

## What was done in this chat

**Before this run:** steps 0 to 7 of the plan were finished, committed and pushed (`99bfd1e`), with a PDF of all changes and a check against the discussion criteria. Six points from that check still wait for the user's go: a fuller results table, the extra-machine case in the improvement results, the buffer example's cost and pictures, a contradictory description on Mock, the limitations and demo pages, and the cost curve.

**For this run (not committed)**

- **Packing**, from the document to the results. Cars, cartons and pallets are all counted in cars. Changed: the kit's `Line.js`, the line spec and its checks, the line check, the simulation library (`sim/twinsim`), the KPIs, the validator, the layout check, the 3D recorder and player, the documents and the tests.
- **The user's line:** ST5 and ST6 now count packed units, and the run size went from 340 to 320.
- **The review script** (problem 3).
- **Live runs:** the user pressed Try again on the line at 02:08. The check passed at 02:14, the reviewer ran once, and the Fixer hit the limit. In the morning, at the user's request, the stuck review was stopped and only the simulation was run.

**Checked**

| Check | Result |
|---|---|
| Simulation against the 3D line, one full run | 39,292 s against 39,335 s |
| Layout comparison | 116 of 116 match |
| One 8-hour shift, exact mode | 256 good cars (4 pallets), 10 scrapped; assumed target 286, missed |
| Four older lines, both modes | Same inputs and results as before |
| Project tests | Pass, except the ST8 document one above |

**Cost of the build at API prices:** about $28.75: builder $21.26, Spec writer $5.71, Clarifier $0.91, reviewer $0.62, Sim modeller $0.16, Fixer $0.10.

**Mistakes to avoid:** "Start over" deletes the saved builds, and this chat recommended it without saying so. The user lost their 23 December table build (`85d317fa`). A copy may still be in `/private/tmp/claude-501/s/202805750176/scratchpad/copy/agent/builds/85d317fa`; that folder is temporary. The user hasn't said whether to restore it.

---

## Suggested order

1. Scene speed in full screen (2.1), measured before and after.
2. Joins without belts (2.3): it changes the line spec, so do it before other 3D work.
3. ST6's cartons (2.4), then ST2's two booths (2.2). Both change the recorder and player.
4. Builds that always finish (Part 1), tested on Mock.
5. The Spec writer's and handbook's rules, so the next line avoids all of this.
6. With the user: review the 8 stations and the line (live), then one new line from start to end as proof.

After each 3D change, repeat the free line check, the simulation comparison and the check that older lines are unchanged. If a station's times change, the simulation must be made again (live Sim modeller, about $0.16 last time).

## Questions for the user

1. May ST2 and ST6 be corrected by hand in this line, or should the agents rebuild them (live, about $3 each last time)?
2. When the Claude limit is reached, should the build continue by itself after the reset, or wait for a click?
3. Should the 23 December table build be restored?
4. Should the packing work be committed now, before the fixes start?
