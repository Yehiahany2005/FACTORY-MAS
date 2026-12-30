# Handoff, 29 December 2026: one Editor Agent, and saved runs with live agents

For the Claude Code chat that builds step 5 of [Scene and Review Plan.md](Scene%20and%20Review%20Plan.md).

To open the new chat, the user can paste:

> Read "docs/planning/HANDOFF 29 Dec - Editor Agent and saved runs.md", then go on with the live tries of part 5c. Ask me before each one.

## Where it stands

| Step | What | State |
| --- | --- | --- |
| 1 to 4 | Contact check, repaired review loop, product page, look and edit after each station | **Done**, committed, merged into `main` (`e095afe`) |
| **5a** | New second part of the Crew step, live agents on saved runs, "Your changes" with history, title Visual Edits | **Done** 29 Dec, not committed |
| 5b | Line Edits in the simulation | **Done** 29 Dec on saved answers, not committed. Look at it with the user before 5c |
| 5c | Full changes: blue booth, spoiler, table legs | **Built and tested for free** 29 Dec, not committed. **No live try yet: paid, ask before each** |
| 5d | Adding parts, robot movement, new stations | **Built and tested for free** 29 Dec, not committed. Live tries by the user |
| 6 | The document rules (Part 4), as general questions, not BMX rules | Later, free |

5a, 5b and the code of 5c and 5d are built and not committed. **Next: the user tests the app live and reports what is wrong; repair
that.** Don't start a live run yourself without asking.

**5b in short.** Server: `agent/editor/line-plan.mjs` (sorts a request, finds the parts, writes the plan) and
`agent/server/line-edits.mjs` (the conversation; nothing is made before the yes). Page: `src/station-builder/steps/line-edits/`,
on the simulation's Line Edits tab; the full-screen 3D view's Editor Agent button opens the same one. The number form, the versions
and the matching are folded below it. A change to the product or to what stations do is a full change: 5c.

**5c in short.** `agent/server/full-change.mjs` runs it on a version's draft (`draft.full`): the Spec writer changes every document
the plan names and the user approves or corrects them; the Editor Agent changes the product and the stations on the plan, on a
bench (`agent/editor/line-bench.mjs`, instructions in `line-prompt.mjs`) where all else is read-only; `agent/editor/check-line.mjs` is
the check; then the Visual reviewer looks, and what must be repaired goes back once. If the version's own test still fails, the
agent gets one more go. Every call gets only what is left of the limit. After a stop, "Try again" goes on from the work so far.
The check finds the real fault of the table's legs (162 to 171 mm off as the table leaves ST2). The free proof is
`agent/server/full-change.test.mjs` and `agent/editor/check-line.test.mjs`. 

**5d in short.** Same way as 5c. *A part that comes:* the plan names it (`added`); a document without it is sent back once; the check
wants it on the product and on it to stay (`addedProblems` in `check-line.mjs`). *Another movement:* a plan with no documents
(`onlyCode`) goes straight to the Editor Agent after the yes. *New stations* (`stations`, at most 2): the Spec writer writes them and
the rest on a scratch copy, as one proposal (`fullDocuments`, `scratch()`); then the Editor Agent changes the product alone, the
Builder builds the station for it (`freshBuilder` in `versions.mjs`), and the Editor Agent does the rest. The Builder gets what is left
of the limit too (`PILOT_BUDGET`). The team's camera station is used only when the product stays as it is. *For all:*
`agent/editor/accidents.mjs` refuses a changed station in which something newly passes through something, hangs in the air or appears
from nowhere; an old touch that gets a little deeper is only told to the agent.

**Left open:** neither the live planner (`planner()`) nor the agents of 5c have been called with a real model, so their real cost
and quality are unknown; a call that is stopped by hand doesn't report its cost; `versions.test.mjs` takes 3 minutes, so run it in
parts (`-t`); a look on MIU 01 takes about 20 seconds or more, because all 8 stations are checked;
phone sizes come later. One live edit was started by mistake on 29 Dec ("Make the car blue" on MIU 01, stopped, $0.23 or a bit
more): choosing a saved run puts the Editor Agent and the Analyst back on live, so set every role to `mock` after that in a test.

## Your first actions

1. Read this file, then Part 5 of the plan. If they disagree, follow the plan. If either disagrees with the code, trust
   the code and tell the user.
2. Run `git status`. All of 5a, 5b and 5c is there uncommitted, with the changed planning files, the user's PDFs and the deleted
   `Claude outputs/…v2.pptx`. Leave the PDFs and the deleted file. Don't discard anything.
3. Check that `npm run agent` (port 5175) and `npm run dev` (port 5173) run; start them if they are off.
4. Ask the user for the first live try of 5c, with its limit.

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
- Keep `agent/review/runs/bmx-hand-fix-20261228/line-before/`: it is the test case for the plan.
- Plain words, in replies and in the app. Be quick: the user has complained about slow work several times. Keep checks
  short and run them side by side.
- Stop only programs you started.

## What the user decided for step 5

**The Editor Agent**

1. No second agent. The Editor Agent they have does both visual edits and full changes, and decides itself which it is.
2. It must handle all kinds of changes: animation, 3D scene, documents, stations in and out, product parts.
3. A full change shows its plan and rough cost and waits for a yes. It goes through the regular steps, but only for what
   changes: documents (seen and approved), build, review, simulation. It ends as a new version compared with the current one.
4. It finishes the whole change or changes nothing. It never leaves something for the user to correct by hand.

**Two titles**

5. During the build it makes **visual edits only**, and the interface says so with a cool-looking title: **Visual Edits**.
6. The whole Edit line tab in the simulation gets an interface like the build step's editor, with a catchy title that
   shows it can do much more: **Line Edits** (working title).
7. In Line Edits the user can choose **several parts together**, or **no part**, and just write to the agent.

**The start, and saved runs**

8. The Crew step goes from three parts to four. The new one comes **second, after Welcome**, with two tabs: **Saved run**
   and **New line**. It must look astonishing, very well designed and very cool.
9. A saved run still shows the **full pipeline**. Never open the simulation directly.
10. On a saved run the agents replay for free and then work live for changes, with no Crew setting to change.

**Your changes**

11. The **last saved version always loads**, also after Start over and after work on other lines.
12. Every save is kept as a version, with a history to go back in. Going back removes nothing.

**Not decided:** the most one full change may cost. The field starts at $3 until the live tries show the real cost.

## Where things are in the code

Written before 5a and 5b: where this table says "today", those two parts may have changed it. For 5b, see "5b in short" above.

| For | Where | Good to know |
| --- | --- | --- |
| The Crew step's parts | `src/station-builder/steps/crew/crew-view.js` (`VIEWS`, `views`, `go`, `flights`, the footer's pips), `hero.js`, `crew.css`, `hero.css` | The parts are known by **number**: `state.at !== 1`, `openCrew` → `go(1)`, `onCrew`, the footer's buttons, and the flights `0>1`, `1>2` and back. Go through all of them when one is put in between; better, use the ids |
| Choosing a saved run | `common/model.js`: `mockScenarios`, `mockAllCrew`, `mockMode`; in `crew-view.js` `useMock` and `choosePreset` | "Saved Runs" is a preset tile today, with a list that opens. The Part editor and the Analyst already stay live |
| The saved runs | `agent/mock/manifest.json`: `miu-01-line`, `dining-table-line`, `bmx-bike-line` | Made by `make-mock-set.mjs` |
| What was saved on a saved run | `agent/server/saved-edits.mjs`, `agent/mock/edits.json`; in `pipeline.mjs` `startEdits`, `saveLook`, `rememberEdits`, `keepUnfinished`, `useEdits` | One entry for each saved run, and **the last save counts**. History needs more than that |
| Saving looks | `saveEdited()` in `agent/server/build-look.mjs` | **Overwrites:** a second save on an edited line replaces its folder. This is what 5a must change |
| Line versions | `agent/server/versions.mjs`, `agent/sim/changes.mjs` | Already has numbers, a list, a history, compare, default. Build "Your changes" on this, not on a second system |
| Build's 3D view with the editor | `steps/look/look-room.js` (`openEditor`), `run-view.js`, `product-view.js` | The interface to copy for Line Edits |
| The Editor Agent's panel | `steps/simulation/editor-hud.js`, `src/part-editor/PartEditor.js` | The HUD is shared by build and simulation: title, greeting and waiting text must depend on where it is open |
| Choosing parts | `PartEditor.js` (`toggleSimilar`, `setItems`), `similar.js`; server: `readTargets` in `agent/editor/context.mjs` | Only similar parts today, at most 40; the server refuses product and machine parts together, and a request with no part |
| Edit line today | `steps/simulation/edit-line.js`, `versions-model.js`, `sim-theatre.js` (`toggleEditor`) | The page of forms that Line Edits replaces as the way in |

**Limits on saved runs before 5a:** in `versions.mjs`, on Saved Runs the document writer and the Builder can only
add the camera inspection station, and tell the user to change the crew settings. A change to the product is refused as "another
product".

**Built in this chat, after steps 3 and 4:** changes saved on a saved run load at each replay, also after Start over, with a
button "Play the original next time". The editor's error "Cannot read properties of null (reading 'children')" is
corrected.

## The three examples, and why they failed

Details in Part 5 of the plan. In short:

- **Blue booth (MIU 01):** the check refused the change to the car, so only the tank and hoses turned blue. The product
  knows one paint colour (`shapeCar`).
- **Spoiler (MIU 01):** it is a part of the product, a tray and two steps of ST3. The agent may not change those.
- **Table legs:** their positions are written in three places. The agent changed one (`LEG_POINTS`), was refused on the
  document, and no check saw the difference. The user was told **not to keep that edit**.

## Things to know

- MIU 01 now plays with the user's own new sports car, `src/station/generated/miu-01-line-opus-edited-3/`. Don't remove it or
  write over it. Starting from it was checked; the full run with it was not played.
- Advice given to the user: play the MIU 01 saved run once in full before the discussion, on the computer they present from.
- Test with your own records, never the user's: `TWINGEN_BUILDS_DIR`, `TWINGEN_EDITS_DIR`, `TWINGEN_CREW_FILE`,
  `TWINGEN_SAVED_EDITS` (`agent/server/README.md`).
- The earlier chat's browser test scripts are gone with its temporary folder. Write new ones when needed (Playwright, channel
  `chrome`).
- Run vitest with `--exclude '**/runs/**'`. An optimizer test in `versions.test.mjs` takes about 117 s and can hit its limit
  when the computer is busy; run it alone before believing a failure.
- The free (Saved Runs) editor can't recolour a station that was already recoloured.
- The whole-line preview late in a run takes a minute or more: it replays to the same moment.
- Last checks before `e095afe`: tests passed, ESLint clean, the app builds.
- Step 7, the live proof, was taken out by the user on 29 December. Still open on the BMX line, only if the user asks: ST2 elbows up to 71 mm and ST4 up to 100 mm through the fence, ST5's right pedal
  10 mm into the clamp, and the bike hovers about 34 mm for 4.4 s. Then renew its recording, validate and write the key
  (commands in the [28 December handoff](HANDOFF%2028%20Dec%20-%20Review%20and%20step-by-step%20build.md)), and take
  `bmx-bike-line-sonnet` out of `agent/review/runs/reviews-off.txt`.
