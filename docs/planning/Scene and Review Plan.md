# Plan: a review that finishes the job, and a stop after every step to look and edit

28 December 2026, final version, agreed with the user. It keeps the architecture as it is: the same agents, the same build
steps, the same review → fix loop, the same Editor Agent. It repairs what is really wrong and shows
each step's result. Nothing under "To build" is started.

## The short version

1. **Repair the review loop**, mostly in the files that exist. Only real problems reach the fixer, all of them get
   fixed, and nothing is photographed or reviewed twice without a reason. Goal: 10 to 12 minutes for a
   station instead of about 20.
2. **Stop and look after every step.** The product first, then each station, live in 3D, with the Editor
   Agent beside it.
3. **A product page:** the finished product, a button that spreads it like a burger, and its parts below.
4. **A few rules for the builder**, so the BMX mistakes don't come back.

How they work together: code finds what can be measured, the reviewer finds what can be seen, and you
catch the rest while it is still one step, before the next ones build on it.

---

## Part 1: repair the review loop

### What the BMX records show

| | ST1 | ST2 |
| --- | --- | --- |
| Time | 22 min | 19 min |
| Reviews | 3 full ones, $2.41 | 3 full ones, $1.67 |
| Fixes | 2, about a minute each, $0.39 | 2, 1 to 4 minutes, $0.47 |
| Pictures | 14 each time, about 160 s | 14 each time, about 150 s |
| How it ended | 2 big problems left | 1 big problem left |

The fixing is quick and cheap. The time goes into photographing and reviewing everything three times.

### The nine real flaws

**It misses real problems**

| # | Flaw | Evidence | Repair |
| --- | --- | --- | --- |
| 1 | The AI must spot floating and passing through by eye, at a few moments | None of the 6 reviews mentioned the floating tube | Code measures it over the whole cycle (`check-contact.mjs`) |
| 2 | It only compares with the document, never asks if the scene makes sense | None of the 6 mentioned the tilted cut, the picking robot that also welds, or the tubes joined with nothing holding them | A short common-sense list in `REVIEWER.md` (below) |
| 3 | A blocked camera stays blocked | "Can't see the saw" in all three ST1 reviews | Code checks the view first and tries other sides (`verify-station.mjs`, `reviewShots`) |

**It raises false alarms**

| # | Flaw | Evidence | Repair |
| --- | --- | --- | --- |
| 4 | Nothing is double-checked before the fixer starts | "The camera is blocked" was reported four times as a fault of the station. One review said the four trays can't be told apart; the next said there are only two | Every finding is confirmed first (below) |

**It leaves problems behind**

| # | Flaw | Evidence | Repair |
| --- | --- | --- | --- |
| 5 | The loop ends on a review, so its last findings are never fixed | Both stations | It ends on a fix, with proof (`run-loop.sh`) |
| 6 | "Unsure" and small problems count as finished | The rule in `run-loop.sh` looks only at failed criteria and big problems | Finished means **no confirmed problem open**, big or small, and no question unanswered |
| 7 | The fixer doesn't have to prove a fix | "Slanted ends" failed again after two fixes | Each fix needs its measurement or picture (`FIXER.md`) |
| 8 | It can't change the product, only write a note | The note goes nowhere | You approve the product first; a later product problem gets its own fixer run on the product folder |

**It wastes time**

| # | Flaw | Evidence | Repair |
| --- | --- | --- | --- |
| 9 | Every round starts from nothing | 14 pictures and a full review, three times | One full review. After that only the open problems and what the fix touched |

### Proof that code sees what the reviews missed

The hand-made contact tool, run on the BMX line **as the agents built it** (more than 6 mm deep):

| Station | Old line | Corrected line |
| --- | --- | --- |
| ST2 | 109 pairs of objects pass through each other, up to 50 mm | 0 |
| ST4 | 331 pairs, up to 81 mm (the bike goes through the robot's arm) | only intended fits, such as an axle in its fork |

It takes about a minute and costs nothing. It also shows why the double check is needed: a saw blade inside the
tube it is cutting is reported too, and that one is right.

### The repaired loop

```
1  FIND       pictures with a clear view   +   contact check by code      side by side
              one full review: the document's criteria + the common-sense list
                        ↓ findings
2  CONFIRM    measured by code where possible, else two new pictures
              real → the list      not real → closed, with the proof      can't tell → new angle
                        ↓ only real problems, big and small
3  FIX        one fixer run, problem by problem, worst first, each proved before the next
                        ↓
4  RECHECK    contact check + 2 to 5 pictures, only of what was open or touched
                        ↓ still open?
5  FIX AGAIN  only those, by the stronger model, told what was already tried; then recheck
                        ↓ still open?
6  LAST TRY   one more, after the last station is built and before the line is joined
                        ↓ still open?
              marked in 3D on the station's page, with your words as the next try
```

**No problem found in step 1: the station is finished after one review.** That is the quickest case.

### Step 1: find

- **Contact check, by code.** Plays the whole cycle and reports the object, the time and the millimetres:
  passing through, floating, jumping, popping in or out, below the floor, out of reach, robots idling.
- **Pictures.** For each moment, code asks "how much of this object can the camera see?". Under about 60 %
  it tries the other sides, higher and closer, and keeps the best. If nothing works, whatever stands in front is
  hidden for that one picture, and the picture says so.
- **The common-sense list**, for the reviewer, on top of the document:
  - Does every tool point the way it should for its job?
  - Does each robot do one job, with the right tool for it?
  - Is every part held by something before it is joined?
  - Does each part come from somewhere: a rack, a tray, a feeder?
  - Does the way the product travels match the user's description?
  - Would a factory engineer find something here impossible or strange?
- **One review, all findings.** The reviewer is told that there is no second full review, so it must
  list everything now, small things too.

### Step 2: confirm, so there are no false alarms

| Kind of finding | How it is double-checked |
| --- | --- |
| Found by code (contact, floating, jump) | Measured again in finer steps, over several frames. More than 4 mm counts. Fits named in the document (an axle in its fork, fingers on a part) don't count |
| The reviewer says something is missing, miscounted, misplaced or the wrong colour | Code looks it up in the scene: is it there, how many, where, what colour. No AI |
| Something only an eye can judge | Two new close-ups from other angles, and one short question per finding: *real*, *not real* or *can't see*. All in one call, by a reviewer that doesn't know the first one's answer |
| "The camera is blocked" or "can't see" | Never a problem of the station: it asks for a new picture |
| The document and the scene disagree, and the document is wrong | A question for you, not a fix |

Findings closed as *not real* stay readable on the station's page with their proof, so a wrong closing can be
reopened with one click.

### Steps 3 to 6: fix everything

- **One list per station**, `problems.json`, from the first finding to the last fix. The program writes it, not an
  agent, so nothing can drop off:

```
{ id, source: contact | reviewer | you, where, what, time, size: big | small,
  proofBefore, state: found | real | notReal | fixed | open, tries: [{ by, did, proofAfter }] }
```

- **Big and small problems are both fixed.** Size only decides the order.
- **The fixer proves each fix** with the same measurement or the same picture angle that showed the problem.
  The program measures it again itself; the fixer's word isn't enough.
- **A fix that breaks something** is undone, and that problem goes back to *open*.
- **A station with an open problem is never called finished.** It says "7 found, 6 fixed, 1 open". The next
  stations still build, but the whole line waits for the last try, then for you.

*An honest limit:* no AI can promise that every fix succeeds. What this does promise: no confirmed problem is
skipped or forgotten, or called finished. The only problems that can remain are the ones that beat three tries,
and those are in front of you with a box for your words.

### Time

| Step | Goal | Stops at |
| --- | --- | --- |
| Find: pictures and contact check, side by side | 3 min | 5 min |
| Find: the review | 3 to 4 min | 6 min |
| Confirm | 1 min | 2 min |
| Fix | 2 to 3 min | 8 min |
| Recheck | 1 min | 2 min |
| Fix again and recheck, only if needed | 2 to 3 min | 6 min |
| **A station** | **10 to 12 min** | |

- Goals come from the recorded times; the live run in step 6 of the order confirms them.
- At its limit a step stops, and its open problems go on to the next try. They are never dropped.
- Nothing is done twice for the same reason: no second full review, no pictures of what didn't change, no
  fixer run when nothing is confirmed.
- The page says what is happening, with a running clock: "Fixing 3 of 7: the tube floats above the ramp".
  "Review not accepted after 2 fix rounds" is gone.

### Files

| File | Change |
| --- | --- |
| `agent/review/check-contact.mjs` | New. From the Editor Agent's `contact.mjs` and `run-line.mjs`, and the tools used by hand |
| `agent/review/problems.mjs` | New. The list and its states, and the confirming by code |
| `scripts/verify-station.mjs` | `reviewShots`: a clear view; pictures of named problems only |
| `agent/review/run-loop.sh` | The new order; finished = nothing open |
| `agent/review/make-packet.mjs`, `REVIEWER.md`, `review.schema.json` | The list, the short second look |
| `agent/review/run-fix.sh`, `FIXER.md`, `FIXER_LINE.md` | Works from the list; proof for each |
| `agent/server/line-build.mjs`, `pipeline.mjs` | The last try before the line; the product's fixer |
| `src/station-builder/steps/build/` | "7 found, 6 fixed, 1 open" |

---

## Part 2: stop and look after every step

Today the build runs from the product to the whole line, and you see only small pictures until the end.

**New:** when a step is done (built, checked, reviewed), its row opens a live 3D view:

```
┌───────────────────────────────────────────────┬──────────────────────────┐
│                                               │  Editor Agent            │
│   ST2 working, live 3D: turn, zoom,           │  You chose: WeldArmA     │
│   play, pause, speed, step by step            │  "make it orange"        │
│                                               │  Keep · Undo             │
│   ⚠ 1 marked problem                          │  1 problem left for you  │
├───────────────────────────────────────────────┴──────────────────────────┤
│  This station  |  Line so far        [ Rebuild ]   [ Looks good, go on ] │
└──────────────────────────────────────────────────────────────────────────┘
```

- **This station:** the full cycle, with the product coming in, being worked on and going out.
- **Line so far:** the stations finished up to now, joined, so you see the product travel from one to the
  next. A wrong join, like the BMX roller belts, shows after the second station, not at the very end.
- **Click any part and say what to change.** The same Editor Agent as on the simulation page, with the same
  checks, Keep and Undo. Recorded edits took 4 to 96 seconds and cost $0.01 to $0.19.
- **Changes of motion or timing** ("the arm should wait less"): the Editor Agent refuses these today. Here it
  passes your words to the fixer, as one more problem on the same list. The simulation is made after the
  stations, so it always uses the final timing.

### Does the build wait for you?

- **After the product: yes.** Every station builds on it, so a mistake here costs the most.
- **After a station: no.** The next one builds while you look, so your time costs nothing. You can still open
  and edit any finished station.
- **Before the whole line and the simulation: yes**, if a station still has an open problem after its last try.
- *Run without stopping* skips all the waits, for a demo or a night run.

### What has to change in the code

- `line-build.mjs`: a step gets one more state, *ready to look at*. The order of steps stays.
- The Editor Agent's check runs the **whole line** today, which doesn't exist yet during a build. It gets
  two smaller checks: one station alone (`openStation` already does this) and the product alone.
- During a build a kept edit goes into the line being built, with Undo. For a finished line nothing
  changes: edits still become a new version and the original stays untouched.
- The 3D view, the part picker and the edit panel are reused (`src/part-editor/`, the station viewer).

---

## Part 3: the product page

**1. The assembled product**, large, turning slowly. Drag to turn it.

**2. The burger button: "Spread the parts".** The parts move apart along the way they are put together, but
**stay close**, so you always see what is where:

- each part moves only until it is clear of its neighbour, plus a small gap (about a tenth of the product's
  size). The whole spread product stays within about one and a half times its normal size;
- no part changes places with another: what was above stays above, what was left stays left;
- parts that belong together (a wheel with its axle, a brake with its pads) move as one;
- a see-through ghost of the finished product stays in place, and a thin line joins each part to its seat;
- pressing again closes it, and it can be stopped halfway with a slider.

Hovering a part, open or closed, lights it up and shows its name and size. Nothing moves on hover.

**3. The parts underneath**, one card each: a small 3D picture, name, how many, size, colour, and **which
station adds it**. Clicking a card chooses the part above.

**4. The stages:** raw, welded, painted, assembled… as a row of steps. Pressing play shows the product being
made, before any station exists. This is where "the ten cut tubes are not the ones being welded" shows.

**5. The Editor Agent beside it.** Choose **one part**, **several**, or **the whole product**: "matte black
frame", "thicker tyres", "gold chain".

The spread needs no work from the builder: the page works the directions out from where the parts sit. It
will be tried on the BMX, the sports car and the table.

### A change of the product reaches every station

There is one product folder and every station draws the product from it, so a change shows everywhere at
once. Three things make that certain:

- **Before the stations are built** you can change anything. The product's description is updated too, so
  the builders of the next stations read the new look.
- **After stations are built**, looks (colour, finish) stay free. A change of size could make a gripper miss,
  so every finished station is checked again, and you are told if one no longer fits.
- **A new check:** a station may not draw its own copy of a product part or write the product's colour in its
  own code. If ST3 sprays "red" and you make the bike blue, the spray and its panel turn blue too.

---

## Part 4: a few rules so the BMX mistakes don't come back

Short additions to the instructions and checks that exist. No new agent.

| BMX mistake | Rule | Checked by |
| --- | --- | --- |
| A picking robot that also welds | One robot, one job, one tool | Document check |
| Tubes held together before welding | Every weld, glue or tighten step says what holds the part | Document check |
| A raised roller belt for hanging bikes | A hanging product gets the overhead rail (the rail is **done**) | Document check |
| Floating tube, floating hook | Nothing floats, passes through or pops in | Contact check (flaw 1) |
| Parts appear on the bike | A part always comes from a rack, a tray or the station before | Contact check |
| Robots waiting very long | No robot idles more than 15 s while there is work for it (`Timeline`, for work side by side, is **done**) | Contact check |
| Tilted cut | A cut, weld or spray step states the tool's direction | The common-sense list, and you |

The corrected BMX ST2 and ST4 go into the handbook as worked examples.

---

## Order

| Step | What | Cost | Done when |
| --- | --- | --- | --- |
| 1 | Contact check, and cameras that can see | free | On the **old** BMX line it finds the floating tube, the hook and the parts that pop in. On the corrected line it finds nothing. The sports car and the table give no false alarm |
| 2 | The repaired loop and its messages | free | With a stand-in for the AI: a fix that works, one that fails, one that breaks something, a false alarm, a blocked camera, a small problem, a product problem, a stop halfway, the Claude limit. No confirmed problem is ever lost or called finished. The findings of the 6 recorded BMX reviews, sorted by hand into real and not real, come out the same where code can judge them |
| 3 | The product page | free | The three saved products spread and close well, and an edit shows in every station |
| 4 | Look and edit after each station, and the line so far | free | A whole saved run, stopping, editing and going on, and the simulation still agrees with the 3D |
| 5 | The rules of Part 4 | free | The old BMX documents are refused, the corrected ones pass. The older lines get at most a warning |
| 6 | Live proof: review the old BMX ST1 again | **paid, only with your OK** | At most 12 minutes; the tilted cut and the floating tube are found; no false alarm reaches the fixer; nothing is left open without being shown. Before: 22 minutes and 2 problems left |

Each step works without the next. Steps 3 and 4 can be tried on the saved runs, for free.

## What stays as it is

The agents and their roles, the build's order, the two fix rounds inside a station's review, the sandbox, the Editor Agent's checks, the
30-shift simulation maths, the older lines' files, and your OK before every paid run.

## Risks

- **False alarms** from the contact check could hold up a good station. That is why it is tried on all three
  saved lines first, and only confirmed findings go to the fixer.
- **The double check could close a real problem.** Closed findings stay readable and can be reopened, and step 2
  of the order measures how often this happens on the recorded reviews.
- **Welded or moulded products** have few separate parts to spread. The page then spreads the stage before
  it, such as the ten tubes of the BMX frame.
- **Editing ST1 while ST3 builds** uses the computer for both, so the build can slow down for a moment.

## Decided (28 December)

1. **The build waits for you after the product, but not after each station.** The next station builds while you
   look.
2. **A button spreads the product's parts, and they stay close**, so it is clear what is where.
3. **The order above:** the review repairs first, then the product page, then the stops after each station.
4. The review must find only real problems (double-checked), fix all of them, and lose no time on needless
   rounds.
