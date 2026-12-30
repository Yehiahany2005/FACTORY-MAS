# Documents and ReviewFixer Improvements

30 December 2026. A plan, nothing in it is built yet. It follows the analysis of why the Visual reviewer and Fixer
keep missing problems, reporting wrong ones and ending with alerts.

## The short version

1. **Step 1, the documents.** A document can no longer describe something impossible: things floating, passing
   through each other or moving by themselves. Code checks this before anything is built.
2. **Step 2, the reviewer and fixer.** Code measures what can be measured. The reviewer judges only what needs eyes.
   The fixer keeps a fix only when every check still passes.
3. **Time counts as much as accuracy.** A station without problems is through its review in about 4 minutes, never 10 (2.8).

All rules are about movement, support and evidence. None is written for one line or one product.
The agents and the build steps stay as they are; what changes is what each one is asked to do.

| Who | Job after this plan |
| --- | --- |
| **Document check** (code) | Can this process physically happen? |
| **Station check** (code) | Is it built as the document says: counts, sizes, positions, times, movements, contacts? |
| **Reviewer** (AI) | Does it look like what the document describes? |
| **Fixer** (AI) | Repair confirmed problems, one at a time |

## Why: what went wrong

| Flaw | Evidence | Solved in |
| --- | --- | --- |
| Nobody checks that the process is possible | Rims ST2: the belt carries the rim at 0.90 m through a hub spigot and jaws that stand up to 0.98 m. Brief, document and scene all agree, so everything "passed" | 1.1 to 1.4 |
| A step says only "carried 1.6 m": not from where, to where, or held by what | The same step, `rim-in` | 1.1 |
| Fast contacts are missed | The rim is in the hub for about 0.2 s; the check looks every 0.5 s, so it was "not confirmed" and dropped. Looking every 0.05 s confirms it | 2.1 |
| The document writer picks the picture moments, before the station exists | ST2 pictures at 3, 12, 15 s…; the fault is at about 4 s | 2.2 |
| "Is it true?" is asked, "is it wrong?" is not | Empty belts were reported as a fault. They are normal there, because ST1 is the slowest station | 2.4 |
| A fix is checked too narrowly | That false fix cut ST1's work from 74.5 s to 31.5 s and broke the simulation, and was still accepted | 2.6 |
| Problems without an owner become questions to the user | Fixer may not touch documents or pictures | 1.4, 2.5 |
| A station that fails its build check gets no repair | Rims ST1 | 2.6 |
| Most of the time goes into waiting, not into judging | Rims ST2: 16 min for one real fault. The first pictures took 5 min; the fix took 4 min, of which the AI worked 1 | 2.8 |

---

## Step 1: documents that can't describe something impossible

### 1.1 Every step says how the product moves

Each process step gets a short, fixed block next to its name and duration:

| Field | Meaning | Example |
| --- | --- | --- |
| `what` | The product or part | the rim |
| `from`, `to` | Exact start and end position | end of the belt, on the turntable |
| `movedBy` | What moves it | the robot |
| `heldBy` | What holds it at the start, on the way and at the end | belt, gripper, clamp jaws |
| `path` | The way it goes, when it isn't straight | up, across, down |

A step that doesn't move the product says what holds it meanwhile. Together the steps make a **timetable**: where the
product is, and what holds it, at every moment. Step 2 checks the finished station against it.

### 1.2 Machines give their solid pieces as measurements

Today jaws, posts and doors are described in words, which code can't check. Each piece the product or a robot can meet gets
a simple shape (box or cylinder), a position, and its positions when it moves (door open and closed, jaws open and closed).
Decoration stays in words.

### 1.3 Code checks the document before anything is built

| Check | It fails when |
| --- | --- |
| **Clear path** | The product, a robot's tool or a moving piece goes through something solid on its way |
| **Support** | Nothing is under or around the product at some moment, or a gap in its way is too wide to cross |
| **No jumps** | A step starts somewhere else than the last one ended, or the product changes holder without both touching it |
| **A real mover** | The product moves and nothing named can move it that way (a belt can't lift) |
| **Held for work** | It is cut, drilled, welded, screwed or painted while nothing holds it |
| **Order** | A door is closed, or jaws are shut, when the product comes through |
| **Reach** | The robot, with its gripper around the part, can't get there |
| **One job per robot** | A robot picks and also welds, without a tool change in the steps |
| **Parts come from somewhere** | A part doesn't start at a rack, tray, feeder or the station before |
| **Same measuring point** | The product's and the station's documents measure the product from different points (this failed rims ST1) |

Intended fits are named in the document (an axle in its fork, a rim on its spigot when lowered from above), so they are no fault.

*Honest limit:* simple shapes can't show every detail. What they miss is measured on the finished station (2.1).

### 1.4 The document writer repairs what fails

1. The check says what is wrong, where, when and by how much: "the rim meets the hub spigot at 3.9 s, 80 mm too low".
2. The writer corrects the document and it is checked again. This uses the repair rounds the writer already has.
3. **The Builder never starts on a document that fails.**

**When the brief itself asks for something impossible**, the writer may change only the *method*, for example a robot
places the rim instead of the belt. Product, stations, cycle time and result stay as asked. If the new method can't fit them, the
user is asked before anything changes.

### 1.5 What the user sees

On the Documents page, each station gets its timetable in plain words, and a clear note for every changed method: what was
asked, why it can't work, what is used instead. The user approves it with the document, as today.

### 1.6 Older documents and saved runs

The new fields are required for new documents only. The four saved runs keep playing as they are.

### Step 1 is done when

- The rims ST2 document, with its movement written down as it was built, **fails** the check, and a version where the robot places the rim **passes**.
- The old BMX ST2 document fails, because one robot picks and also welds. Small test documents with one fault each (work on
  something loose, a product left in the air, a jump) fail for that fault.
- Documents of stations that work well pass, with no false alarm.
- All of this is free: code only, no agent. One paid try with the document writer comes last, after the user says yes.

---

## Step 2: a reviewer and fixer that can be trusted

### 2.1 Code measures the finished station

- **Looks more often while things move**, so that nothing passes through unseen. While nothing moves, it looks rarely, so it stays quick.
- **Follows the timetable:** at the start and end of every step, is the product where the document says, and held by what it says?
  The station's own step start is used, not a fixed second. Being late is reported apart, as a timing problem.
- **Counts, sizes, positions and colours** are read from the scene, not judged from a picture.
- **Intended contacts come from the document**, not from guessing by an object's name.
- **Nothing measured is dropped silently.** What isn't certain is measured again more finely until it is settled.

### 2.2 Pictures at the right moments

Still taken in the hidden browser. The document says **what** must be seen; code picks **when**:

| Picture | When |
| --- | --- |
| **Movement strip**, 3 small pictures in order | Before, during and after each hand-over |
| **Step picture** | The end of each timetable step |
| **Look picture**, full size | One good moment for each component and each look the document asks for |
| **Suspicion picture** | Where a measurement was close to a fault |

Pictures that show the same thing are taken once, to keep time and cost down.

**When something blocks the view:** try another side, then add an **X-ray picture**, where only the blocking wall or door is faint
and everything else keeps its colours. It is always shown with the normal picture and says what was faded, so the
reviewer doesn't report a missing wall. The Holo view already works this way for people, and its way of choosing what to
fade can be reused. Contacts are never judged from an X-ray picture.

### 2.3 The reviewer checks only what a still picture can show

| The reviewer judges | The reviewer no longer judges |
| --- | --- |
| Is every component there and recognisable? | Collisions and floating |
| Shape, material and finish | Exact counts, sizes and positions |
| Does each tool point the right way? | Speed, timing, the way between two pictures |
| Does each timetable picture match its step? | Whether the process is possible |
| Labels, signs, screens | |

It gets a few related pictures at a time, with only the part of the document they belong to. If it notices anything else
that is strange, it writes a **hint**. Code or the second look checks it; a hint never goes straight to the fixer.

### 2.4 No finding without evidence

A finding counts only with **all three**:

1. the line of the document it breaks,
2. a picture or a measurement that shows it,
3. a second look that tried to **disprove** it, knowing the whole line (which station is slowest, what is waiting for what).

The second look answers two questions: **is it true**, and **is it wrong here?** "Not sure" leads to a better picture or a
measurement. It is never turned into an accusation.

### 2.5 Every problem goes to whoever can solve it

| The fault is in | Solved by |
| --- | --- |
| The station's code | Fixer |
| The product's code | Fixer, on the product; every station is measured again |
| The document | Document writer (as in 1.4), then the station is built to match |
| The picture | New picture, no fix |
| The rule itself, when it doesn't fit this line | Closed, with the reason |

### 2.6 A fix stays only if everything still passes

1. **One problem at a time**, the worst first.
2. After each fix **all checks by code run again**: build check, measurements, timetable and times. New pictures are taken only of
   what the fix touched. A line's joined run and simulation run once, after its last fix; if they fail, the fixes are taken back one by one.
3. Better and nothing worse: it stays. Otherwise it is undone, so a station can never end worse than it was.
4. **A failed fix isn't repeated.** The next try is different: the stronger model with what was already tried, then building
   only that component again.
5. **A station that fails its build check goes through the same repair**, instead of stopping there.

### 2.7 How it ends

The loop goes on while problems get fewer, not for a fixed number of rounds, and always within the time limits of 2.8.

- **Clean:** every check passes. This should be the normal end.
- **Best version:** something is really left. The best proven version is kept, and the user reads one plain sentence about what remains, with
  a box for their words. The build and the simulation go on when the station works.

**Skipping a review.** The review starts by itself after each station. Meanwhile the user can open the station in 3D and press **Skip
review**. The review stops, a fix that isn't proven yet is taken back, and the station says "Accepted by you, not reviewed". The checks by code
always run and can't be skipped.

There is no "not accepted" alert, and no question about something the program can settle itself.

*What can't be promised:* that no fault ever slips through or stays. What the plan does guarantee: a fix never makes a
station worse in anything that is checked, and what is left is never hidden.

### 2.8 Time: nothing is spent without a reason

**Where it went on 30 December**

| | Rims ST2, 16 min | Rims line, 22 min |
| --- | --- | --- |
| First pictures and measuring | 5 min | 4 to 5 min |
| Review and second looks, with their pictures | 6 to 7 min | 9 to 10 min |
| Fix | 4 min (AI: 1 min) | 4 to 5 min (AI: 1 min) |
| Recheck | under 1 min | 3 min |

**Goals and limits**

| Case | Goal | Stops at |
| --- | --- | --- |
| **Nothing is wrong** | 4 min | 6 min |
| One or two problems | 8 min | 12 min |
| Many problems | 12 min | 15 min |

The goals are targets, not measurements: part 4 and part 5 measure them for free, and they are corrected here if they prove wrong.

**How the time is saved**

1. **Measure first, without the browser.** The contact measurement takes seconds that way (about 13 s for rims ST2). Looking more often makes it slower, so it does so only while things move.
2. **Nothing found means finished.** One set of pictures, one review, no second look, no fixer, no recheck.
3. **The browser opens once** and stays open for all pictures of a review, instead of starting again for every second look.
4. **Fewer pictures:** each moment and view once, small ones for movements, and none of what code already settled.
5. **Side by side:** groups of pictures are judged at the same time, and all second looks go in one go, not in rounds.
6. **Nothing is done twice.** What didn't change since it passed isn't photographed, measured or reviewed again.
7. **No progress, no more rounds.** When a different approach also fails, the best version is kept at once.

At a limit the step stops, the best proven version stays, and the build goes on. The page shows what is happening and for how long.
**When speed and accuracy pull against each other,** checks by code are never skipped; AI looks and pictures are what gets cut.

### 2.9 A score, before any paid run

`agent/review` has a small test today: planted faults on hand-written stations, for the reviewer only. It grows into a test of the whole loop:

| Set | Contents |
| --- | --- |
| **Known faults** | The BMX line as it was first built, rims ST2, rims ST1 before its repair |
| **Known false alarms** | Empty belts behind the slowest station, a saw inside the tube it cuts, a blocked camera |
| **Good stations** | Stations the user is happy with: they must raise nothing |

First the measurements are scored, for free. Some finished stations have contact findings today that nobody has
looked at (rims ST1: the rim goes 21 mm through the machine's front wall). Each is looked at once and marked as a fault or as right.

### Step 2 is done when

- Every known fault that can be measured is found.
- No known false alarm and no good station raises a finding.
- A harmful fix, like the one that shortened ST1's work, is undone by the program itself.
- A station without problems is through in 4 minutes, and none takes longer than its limit.
- Then, after the user says yes, one paid run on a real station.

---

## Order of work

| # | Part | Paid? |
| --- | --- | --- |
| 1 | The new document fields (1.1, 1.2) and the check (1.3), tested on old faults and good stations | Free |
| 2 | The document writer's instructions and repair (1.4), the Documents page (1.5) | Free to build |
| | **Stop: the user looks. Then one try with the document writer** | Paid, asked first |
| 3 | The score's test sets (2.9), with the time each check takes | Free |
| 4 | Measuring (2.1) | Free |
| 5 | Pictures and X-ray (2.2), one browser for all (2.8) | Free |
| 6 | The reviewer's narrower job, evidence and the second look (2.3, 2.4) | Free to build |
| 7 | Who solves what, the fixer, Skip review and the end of the loop (2.5 to 2.8) | Free to build |
| | **Stop: the user sees the score. Then one real station** | Paid, asked first |

The test sets come before the changes of Step 2, so each change is measured against the way it works today.

## Main files

| Part | Files |
| --- | --- |
| Documents | `src/spec/station-spec.schema.json`, `src/spec/validateSpec.js`, a new movement check beside it, `agent/spec-writer/SPEC_WRITER.md`, `LINE_SPEC_WRITER.md`, `checks.mjs` |
| Measuring | `agent/review/check-contact.mjs`, `scripts/verify-station.mjs`, `src/verify/SpecChecks.js` |
| Pictures | `scripts/verify-station.mjs`, `src/verify/ClearView.js`, `agent/review/make-packet.mjs` |
| Reviewer and second look | `agent/review/REVIEWER.md`, `LOOKER.md`, `review.schema.json`, `look.schema.json`, `problems.mjs` |
| Fixer and loop | `agent/review/FIXER*.md`, `run-loop.sh`, `run-fix.sh`, `prove.mjs`, `agent/server/line-build.mjs` |
| Score | `agent/review/defects/`, `benchmark.sh`, `score.mjs` |

## Decisions

1. **Decided, 30 December:** the document writer may change an impossible method (1.4). It shows the change when the documents are approved.
2. **Decided, 30 December:** time is a main goal (2.8). No long loop when nothing is wrong.
3. **Decided, 30 December:** the review starts by itself, and the user can skip it (2.7).
