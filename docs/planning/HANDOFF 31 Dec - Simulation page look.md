# Handoff, 31 December 2026: a simulation page that catches the eye

For the Claude Code chat that redesigns how the **Line** and **Improve** tabs of the simulation page look.

To open the new chat, the user can paste:

> Read "docs/planning/HANDOFF 31 Dec - Simulation page look.md" and start with the Line tab. Everything free; ask me before any paid run.

## The goal

The page works, but it feels crowded and the user feels lost in it. They want it **catchy, with great-looking design elements, "not just simple
things"**, and less crowded. At first glance it must be clear where to click and what can be changed.

**This is about looks and layout.** What the page computes, the server, the agents and the simulation stay as they are, and every action that
exists today stays reachable. The user wants these visual changes first because they help them understand the page; bigger changes come later.

**Order:** first the split between tuning and an extra machine (below), then the Line tab, then Improve. Improve is the user's most important tab, and "Change it myself" is the part that needs the most work.

## Where it stands

| What | State |
| --- | --- |
| Page redesign of 31 December (four places, line map, "My configurations", new 3D room) | Built, **not committed** |
| Exact shift ("deterministic") and its switch | Removed everywhere. Every result is now one shift run 30 times, seeds 1 to 30. Tests pass, **not committed** |
| The visual changes in this file (L1 to L3, I1 to I3) | Built on 31 December, **not committed**. Waiting for the user's opinion |
| Branch | `feature/documents-and-review-fixes`, last commit `c3c17dd`, over 120 changed or new files on top of it |

## Your first actions

1. Read this file, then look at the page as it is now (see "How to look at it") and take "before" pictures of all the parts below.
2. Run `git status`. Keep everything that is there uncommitted. Don't discard anything.
3. If this file disagrees with the code, trust the code and tell the user.
4. Use the `impeccable` skill for the design work. It is a redesign inside the app's own look.
5. The user said what they want but not exactly how it should look. Show them the direction for the Line tab before building all of it.

## What the user asked for

Everything is in `src/station-builder/steps/simulation/` unless a path is given. Styles are in `workspace.css`; the Optimizer's older ones
(`.ag-opt-*`) are also in `src/station-builder/station-builder.css`.

### Line tab

| # | The user's request | Where | Good to know |
| --- | --- | --- | --- |
| L1 | **Title of the production line.** Remove the details under it, keep only the name. Resize it, give it a unique style, and put it in a better, more centred place | `topLine()` in `sim-view.js`, `.sw-top` and `.sw-title` | This header is shared by every tab except the 3D room. The round Factory MAS emblem hangs in the middle at the top and the tabs sit right under it, so centring needs a new arrangement of all three. Names can be long. |
| L2 | **KPI cards under the stations.** Make them look better and more attractive | `figures()` in `line-home.js`, `.lh-figures` | Four: good units, OEE, contribution, lost to breakdowns. Each is a button that opens the matching "why" chart; keep that. |
| L3 | **"Why the line does as it does".** Improve the overall look, **especially the section's title**, and the **Money** tab. The other tabs already look good: leave their charts alone | `why()` in `line-home.js`; `moneyChart()` in `why-charts.js`; `.lh-because`, `.wc-money` | Money shows contribution, a week's contribution, a week's loss to breakdowns and, only once they are known, running cost, what is left and electricity. It must look right with and without those. |

The lines removed in L1 say three things. Two are still on the page: the average is in the KPI cards, and the slowest station is marked on the map.
The third is a state: "It didn't run" or "Running its first shift". `notices()` and `firstRun()` already show those; check that they still do.

### Improve tab

| # | The user's request | Where | Good to know |
| --- | --- | --- | --- |
| I1 | **Change it myself: the biggest change.** Very crowded, too many options. Make it easy to navigate and catchy, show each option in a better way, and improve every element. At first glance the user must know **where to click and what they can change by going where** | `changeView()`, `fieldsOf()`, `cartOf()`, `upgradesOf()`, `upgradeRow()`, `upgradeForm()` in `lab.js`; `.im-*` | Today it shows at once: the line map, belts and the shift as small buttons, every value of the chosen station, its upgrades with prices, and "This configuration" at the right. On BMX that is almost two screens, 53 buttons and 17 fields. |
| I2 | **Ask the Analyst.** Less complicated than I1. Show that it **is an agent**, for example with the app's bot. It is a **wow feature**: a specialist you consult about your line and your configurations. Add catchy elements | `analystView()`, `askPanel()`, `planCard()`, `reportCard()` in `analyst-view.js`; `.an*` | The bot is `botMark(size)` in `editor-hud.js`. Until now it stands for the Editor Agent, so give the Analyst its own colour or detail. Before the first question the right half is nearly empty. |
| I3 | **Find the best settings.** The four goals must be **the centre of attention**, so the user knows to choose one. Make the tab easier to navigate: what to change and where to go | `form()`, `leverGroup()`, `sentence()`, `outcome()`, `winnerCard()`, `runners()`, `fourSection()` in `optimizer.js`; `.ag-opt-*` | Goals: highest throughput, highest profit, shortest lead time, lowest electricity per good unit. Electricity is **off** until every station has its power; show it as off and say why. "Goal, what may change, what must hold, search" is a natural path. |

The three options themselves are the big buttons in `improveView()` in `improve-view.js`. They also carry states such as "Plan waits for your yes",
"Searching" and "Result ready"; keep those.

**States to design, not only the empty page:**

- **Change it myself:** nothing changed, several changes, a wrong value, running, a result, saved changes, an upgrade's form open, an upgrade that is refused.
- **Analyst:** before a question, thinking, a plan waiting for a yes, a plan with a problem, running, a report, failed.
- **Best settings:** no search yet, searching (three stages), a winner, no better setting found, stopped, failed, settings changed since, and the
  comparison "Tuning or an extra machine?".

## Decided on 31 December: tuning, better equipment, extra machine

For the criterion "Separate optimization gains from the effect of extra machines". It comes **before** the visual changes. The user agreed to all of it.

- **The three options of Improve stay as they are**: Change it myself, Ask the Analyst, Find the best settings.
- **Three groups of improvements** (`src/sim/improvement-groups.js`, the one place that says which is which):

  | Group | What is in it (`kind`) |
  | --- | --- |
  | Tuning | belt places, repair times, planned stops in the break (`buffer`, `repair`) |
  | Better equipment | faster robot or camera, more reliable parts, better tooling (`robot`, `camera`, `reliable`, `tooling`) |
  | Extra machine | one more of the same machine (`machine`) |

- **Find the best settings** does the split, under a search's result ("Tuning or an extra machine?"). It starts on an extra machine at the slowest
  station; another machine or better equipment can be picked. A quicker repair or a bigger belt can't: the search tunes those already, so they would count twice.
- **How the gain is split**, on the same 30 fresh runs (seeds 101 to 130), each part with its paired 95 % range and its own cost:
  tuning = tuned − current; extra machine = both − tuned. The two add up to the whole gain. The machine without tuning is shown too, so any overlap can be seen.
- **Change it myself** only sorts its upgrades into the three groups. Its new look (I1) keeps them.
- **Ask the Analyst** doesn't change.
- **`npm run improve`** tests the extra machine at the slowest station by default and keeps the split in its trials and in `results/RESULTS.md`.
- **Limit to say openly:** an extra machine is simulation only; the 3D line has no place for it.

| Step | State |
| --- | --- |
| 1. The split, worked out on the server | Done, not committed |
| 2. The section in Find the best settings | Done, not committed |
| 3. The three groups in Change it myself | Done, not committed |
| 4. The script, new trials and the results table | Done, not committed: six trials of 31 December on three lines |
| 5. The new look of Line and Improve (L1 to L3, I1 to I3) | Done, not committed |

## Talked about, not decided

The user discussed these and **didn't say yes**. Don't build them on your own; leave room for them and ask when you get there.

- **Clearer names** for the three options: "I have an idea", "I have a question", "I have a goal". The options themselves stay three (decided).
- **A handover from the Analyst to the search** when a question needs one. The Analyst tries at most 6 configurations, the search up to 400.
- **The search's winner in "My configurations"**, and later versions of the line too.
- **A line in Improve that leads to the Editor Agent** for bigger changes, such as a new station.
- **Folding the details of the Line tab** behind a click. The new request keeps the KPI cards and the "why" section and makes them better, so follow that.

Compare, 3D view, Versions and Settings were only looked at. They are not part of this work.

## What the numbers mean, so the words stay right

- Every KPI is the **average of 30 runs of the same shift**. No single run made 133.7 units.
- The **95 % range** says where the real average very likely is. It does **not** say how much single shifts differ. The user asked about this, so
  the page doesn't explain it well: write it in plain words.
- "25 of 30 runs reach the target" is a plain count. Say "runs", not "shifts".
- Only the 3D plays a single run: typical, worst or best.
- Prices marked "assumed" are guesses and must keep saying so.

## How the page is built

- Plain JavaScript modules, no framework. `h()` builds elements and `icon()` makes Lucide icons (`src/station-builder/common/dom.js`). **An icon that
  isn't in the list there silently becomes an "i"**: add it to both the import and `ICONS`.
- `actions.repaint()` draws the whole page again. An entrance animation would play at every click unless you prevent it; `config-shelf.js` shows how,
  with the ids it already knows. Fields being typed in must not lose their place.
- Colours, corners and shadows are variables at the top of `station-builder.css`: dark theme, teal `--accent`, Geist and Geist Mono. Use them.
- GSAP and three.js are installed. Pictures of the stations come from `line-map.js`.
- `prefers-reduced-motion` is respected at the end of `workspace.css`; anything new that moves must follow it. Everything must work with the
  keyboard, and on narrow windows (breakpoints at 1320, 1240, 1000 and 760 px).
- Other places jump to these ids and states: `im-upgrades`, `im-fields`, `lh-why`, `state.simWay`, `state.simStation`, `state.simWhy`. Keep them working.

## How to look at it

- **The user's own servers are 5173 (page) and 5175 (agents). Don't stop them, and don't post to their builds.** The agent server on 5175 was
  restarted on 31 December with the user's yes and may still be running from the old chat. The page server shows your edits by itself.
- For anything that runs or changes something, use a **copy** of the project outside it, with your own ports. Copy the code, link `node_modules` and
  `sim/.venv`, copy one build folder from `agent/builds/` (BMX is `36c27bfe`), then from the copy:

```bash
TWINGEN_AGENT_PORT=5299 npm run agent
TWINGEN_AGENT_URL=http://127.0.0.1:5299 npx vite --port 5199 --strictPort
```

- **The Analyst is set to a live model (Sonnet, on the user's subscription)** in `agent/config/crew.json`, which counts as a paid run, and one click on a suggested question already sends it. In the copy, set the
  Analyst to `mock` before you click anything there. "Read it" in the search form can use a paid model too. The search itself and
  "Change it myself" are free.
- Playwright is installed, for pictures. Look at 1440×900, 1280×720 and a phone width. Stop your own servers afterwards.

## Checks before you say it is done

1. Every action that was there is still there: compare with your "before" pictures.
2. All the states listed above, a long line name, and all four saved lines: `miu-01-line`, `dining-table-line`, `bmx-bike-line`, `rim-line`.
3. Page tests, about 45 seconds. The last run was 174 of 174 for both folders:
   `npx vitest run src/station-builder src/sim --exclude '**/agent/**' --exclude '**/node_modules/**'`
4. `npx eslint src/station-builder src/sim` and a build into a folder outside the project: `npx vite build --outDir <folder>`.
5. The server and Python tests are slow, and this work shouldn't touch what they test. Run them only if you changed `agent/` or `sim/`, and not several
   at once: the last time that made them run out of time.

## The user's rules

- **Ask before every paid run.** No subagents unless they ask.
- **Commit or push only when asked.** Never name Claude or Anthropic in a commit or pull request, not as co-author either.
- **Plain, short words**, in replies and in the app. No "checked by code" wording for users.
- Keep the architecture. Repair only what is really wrong.
- Work in progress that is the user's own, not to be touched or committed without asking: the Holo view (`src/engine/scene/HoloView.js` and its test, the
  deleted `DigitalTwinViewManager.js`, `EnvironmentManager.js`, parts of `src/sim/ShiftStage.js`), the PDFs in this folder, and the deleted
  `Claude outputs/Factory MAS - Final Discussion v2.pptx`.
- Leave alone: `agent/edits/`, `src/station/generated/miu-01-line-opus-edited-3/` and `agent/review/runs/bmx-hand-fix-20261228/line-before/`
  (the only copy of the BMX line as first built).
- They want to be kept informed and don't like long waits. Show one part, then go on to the next.
