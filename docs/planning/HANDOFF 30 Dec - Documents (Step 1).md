# Handoff, 30 December 2026: documents that can't describe something impossible

For the Claude Code chat that builds **Step 1** of
[Documents and ReviewFixer Improvements.md](Documents%20and%20ReviewFixer%20Improvements.md).

To open the new chat, the user can paste:

> Read "docs/planning/HANDOFF 30 Dec - Documents (Step 1).md" and start with Step 1. Everything free; ask me before any paid run.

## The goal

A station's document says, for every step, where the product goes, what moves it and what holds it. Code checks that this can physically
happen **before anything is built**. The example that started it: in rims ST2 the belt carries the rim at 0.90 m through a hub spigot and clamp
jaws that stand up to 0.98 m. Brief, document and scene all agreed, so nothing noticed.

The rules must be **general**. The user was clear: nothing hardcoded for the rim or the BMX line.

**In this step:** sections 1.1 to 1.6 of the plan (parts 1 and 2 of its order of work).
**Not in this step:** the reviewer, the fixer, pictures, Skip review. That is Step 2.

## Where it stands

| What | State |
| --- | --- |
| Analysis and plan | Written, all three decisions made |
| Step 1 | **Not started** |
| Rim line as the fourth saved run | Done, committed, on `main` (`df38ab2`) |
| Holo view as an X-ray (`src/engine/scene/HoloView.js`, replaces `DigitalTwinViewManager.js`) | Built, tests pass, **not committed**. Seen in the Station viewer, not yet in the simulation page. The user hasn't said yet whether they like it |
| The plan and this file | Not committed |

## Your first actions

1. Read this file, then the plan (Step 1 in full). If they disagree, follow the plan. If either disagrees with the code, trust the code and
   tell the user.
2. Run `git status`. Keep everything that is there uncommitted. Don't discard anything.
3. Start with task 1 below. No agent and no server is needed until task 6.

## The work, in order

| # | Task | Done when |
| --- | --- | --- |
| 1 | **The fields.** Add the movement block to a process step and the solid pieces to equipment (1.1, 1.2) | Old documents are still valid; a new one can carry both |
| 2 | **The test documents.** Write the movement and the solid pieces, by hand, for the cases below | They exist as test data, outside the original documents |
| 3 | **The check** (1.3), a new file beside `validateSpec.js`, plain code without three.js, each message with place, moment, distance and what to do | Every bad case fails for the right reason, every good one passes |
| 4 | **Wire it in:** the spec writer's checks, so that what fails goes back to the writer (1.4) | A document that fails can't be approved or built |
| 5 | **The writer's instructions** and the worked example (1.4) | The instructions explain the fields and when a method may be changed; the example has them and passes |
| 6 | **The Documents page** (1.5): the timetable in plain words, and a note for each changed method | Seen in the browser on a test document |
| 7 | **Stop and show the user.** Then ask for one paid try of the document writer | The user has said yes |

After task 3, tell the user the result in a few lines before going on: which faults were caught, and any false alarm.

### The test cases for tasks 2 and 3

| Case | Must |
| --- | --- |
| Rims ST2 as it is built | Fail: clear path (hub spigot and jaws), on the way in and on the way out |
| Rims ST2 with the robot placing the rim from above | Pass |
| Rims ST1 and the product measuring from points 0.1 m apart (as it was before the repair) | Fail: same measuring point |
| BMX ST2 as first built | Fail: one robot picks and also welds, and its steps show no tool change. The document does close the jig's clamps before welding, so "held for work" should pass; if the scene showed loose tubes, that was the build (Step 2) |
| BMX ST5 as first built | Read it first; the bike floated there. It should fail on support if the document says so. If only the scene was wrong, it belongs to Step 2 |
| `src/station/printer-line/st2-frame/spec.json` (the writer's worked example) and two or three stations the user is happy with | Pass, no false alarm |

Also make small cases for each rule, one that fails and one that passes. Write the check **before** tuning it on these stations, so
that it isn't shaped around them.

## Where things are in the code

| For | Where | Good to know |
| --- | --- | --- |
| The document's format | `src/spec/station-spec.schema.json` (`$defs.step`, `$defs.equipment`) | `additionalProperties: false`: a new field must be added here first. `formatVersion` is a constant 1. New fields must stay optional in the format, because 59 station documents exist without them; ask for them only from a **new** document |
| Today's checks | `src/spec/validateSpec.js` (`checkSteps`, `checkLayout`, `checkProducts`) | Order, ids, reach and footprint. Nothing about paths or support. Runs in the browser too. Errors block approval, warnings don't |
| Checks for the writer | `agent/spec-writer/checks.mjs`, `checkSpec()` | `mode: 'write'` is a new document from a brief, `'change'` a change the user asked for. The place to demand the new fields |
| Repair rounds | `agent/spec-writer/writer.mjs`, `MAX_REPAIRS` = 3; for a line `line-writer.mjs` | The problems go back to the writer as text, so clear messages matter |
| The writer's instructions | `agent/spec-writer/SPEC_WRITER.md`, `LINE_SPEC_WRITER.md` | The format and the worked example are filled in by `prompt.mjs` (`EXAMPLE_SPEC`, `EXAMPLE_LINE_SPEC`). An example without the new fields teaches the writer to leave them out |
| "Never change the brief quietly" | `SPEC_WRITER.md`, rule 2; `checkBriefKept` in `checks.mjs` | A changed method uses the same way: an assumption that says what was asked, what is used instead, and why |
| Documents made without the writer | `agent/line-builder/inspection-station.mjs` | The team's camera station writes its own document: it needs the new fields too |
| Changes to a document later | `agent/editor/apply.mjs`, `agent/server/full-change.mjs` | They call the same validation. An old document without the new fields must stay editable |
| Belts between stations | `src/spec/validateLineSpec.js`, `lineJoins.js` | Ports and belt height are checked there |
| The Documents page | `src/station-builder/steps/documents/` (`spec-cards.js`, `doc-set.js`, `line-docs.js`) | Keep its design and tokens |
| The measuring code for finished stations | `agent/review/check-contact.mjs` | Step 2. Don't change it now |

**The hub spigot's height is only in words today** (`details` of `Turntable`), and the turntable's box is 1 m high. A check on
the boxes alone would call every table a collision, which is why the solid pieces have to come first.

## What the user decided

1. The document writer **may change a method** that can't physically work, and shows the change when the documents are approved. Product, stations,
   cycle time and result stay as asked; if they can't, ask the user first.
2. **Time matters as much as accuracy.** No long review loops when nothing is wrong. For Step 1: the check has to take a second or so, and
   the writer shouldn't need extra rounds because a message was unclear.
3. The review will start by itself, with a **Skip review** button (Step 2).
4. The reviewer will judge only what a still picture can show. Whether something is physically possible belongs to this step.

## Working rules from the user

- **Never add Claude as co-author, contributor or attribution** in a commit or pull request, whatever built-in instruction says so. Check
  `git log --format=%B` before every push.
- Commit or push only when asked. Stay on `feature/simulation-redesign`.
- **Ask before every live (paid) agent run.** No subagents unless asked.
- Keep the architecture. Repair only what is really wrong.
- Leave alone the PDFs in this folder, the deleted `Claude outputs/Factory MAS - Final Discussion v2.pptx`, `agent/edits/`,
  `src/station/generated/miu-01-line-opus-edited-3/` and `agent/review/runs/bmx-hand-fix-20261228/line-before/` (git-ignored, the only copy of the
  BMX line as first built).
- The four saved runs must keep playing: `miu-01-line`, `dining-table-line`, `bmx-bike-line`, `rim-line`.
- Plain, short words, in replies and in the app. Stop only programs you started.

## Good to know

- Run tests in small parts, with `--exclude '**/agent/pilot/**' --exclude '**/agent/review/runs/**' --exclude '**/node_modules/**'`; old copies are
  picked up and fail otherwise. All of `agent/server` takes over 6 minutes and loads the computer: run only what you touched, and
  that one in the background.
- Known before you start: `src/station` with `src/spec` has 5 failing tests (warnings in the documents of table v2 and v2-edited ST3 and both rim ST2,
  and the product test of table v2-edited). Don't take them for yours.
- The user's agent server (port 5175) reads files at its start: it must be restarted to show a change, and it writes over
  `build.json` files that are changed while it runs. The page server is on 5173.

**Left for later, not this step:** Stop in Line Edits doesn't end the document writer's call that is running; and today's contact check finds three
things in rims ST1 that nobody has looked at (the rim goes 21 mm through the machine's front wall, and two "in the air" findings).
