# NOTES · ST3 Assembly (miu-01-line-opus-st3)

## 1. What I built
- `AssemblyDefinition.js`: all the numbers: footprint, ports, belt, fixture, table, trays, the 10 parts in build order (tray, start pose, grip width, press step and its direction), the SCARA, the timings, and the states and their colours.
- `AssemblyEquipment.js`: the materials and these parts:
  - `CarFixture`: a stop pin with its air cylinder and air line under the belt, a yellow base plate, and two chrome guide bars on brackets from the side rails.
  - Five trays. Each has labelled slot pads and a waiting copy of each part, made with the product's `createCarPart` and renamed `Tray <part name>`.
  - A `VisionCamera` (post, arm, camera, ring lamp and cable) over the fixture.
  - `buildAssembly()`: `StationBase`, `MainBelt` (`createLineConveyor` from edge to edge, 0.22 wide, top at 0.9), `AssemblyRobot` (kit SCARA at (0, 0, −0.4), its gripper renamed `AssemblyGripper`), `WorkTable`, `StationSign`, `ControlPanel` (at the front left, turned 0.3 rad) and `StackLight`.
- `AssemblyCycle.js`: the cycle, built on the ports. Each car gets the spec's steps with the spec's durations:
  - Stop pin raised 0.3 s; car travels 1.2 m in 6.3 s; locate 0.3 s; vision check 4 s.
  - 10 parts, each: a 0 s `Install <part>` marker that creates the part at its tray pose, then `queuePickPlace` (3.2 s) setting it down 3 mm short of its seat, then a press step (2 or 3 s). In the press step the gripper re-closes, pushes the part home along its press direction, opens and rises straight up to `clearY` = 0.98.
  - Robot home 1.5 s; final check 3 s (calls `setStage(product, 'assembled')` and tops up the trays); pin lowered 0.3 s; car travels out in 6.3 s.
  - The car is handed on at the next `plan()`. That makes exactly 80 s per car, 66.5 s of it in ASSEMBLING, PRESSING and CHECKING.
  - Rejects: when `product.data.reject === true` the car does the same work, but at the output it is counted in `status.rejects` and disposed, never `put`. Alone, the station has no reject rule of its own: `rejects` stays 0.
- `AssemblyStation.js` (`export class AssemblyStation extends StationController`), `manifest.js` (no `line` field).

## 2. Handbook and product gaps
- **Files opened outside my folder:** `kit/HANDBOOK.md`, `product/PRODUCT.md`, `line/line-spec.json`, and these:
  - `product/index.js`: to see what `createCarPart` returns (a mesh or a group, and the mesh names inside it, so my tray copies don't carry a part id) and how `setStage` handles attached parts. `PRODUCT.md` says `setStage` "keeps every part you attached" but not that it needs them as descendants of the root. It doesn't say either that any other object with that name in the product would be taken.
  - `product/NOTES.md`.
  - `kit/LineConveyor.js` (the `createLineConveyor` signature, the side-rail and belt heights), `kit/Robots.js` (the SCARA link heights, to keep the vision camera clear of the arm) and `kit/ControlPanel.js` / `kit/Equipment.js` (the default root names of the panel, stack light and sign).
- **No ready example of a press or "adjust" step.** The spec's `action: "adjust"` (press home) has no kit recipe. I wrote it by hand: re-grip, push 3 mm, open, rise. The handbook only says to rise after `queuePickPlace`. It doesn't say that a later step may do that rise, which is what I did: the press step ends at `clearY`.
- **The step to create a picked part in:** the handbook says to create the part "in `onStart` of the step that picks it". But `queuePickPlace` has no `onStart`. I added a 0 s marker step before it, labelled with the spec step's name (`Install window insert`, …).
- **Tray refill:** only the wheel tray is "always full" in the spec. The other trays hold exactly one car's parts. I hid each copy when it is picked and showed all of them again at the end of the final check (the trays are refilled between cars). I guessed this.
- **Reject path:** the spec says "every car takes the same path; 1% scrapped only in the counters". I count and dispose a rejected car when it reaches the output point. Alone, the station has no reject rule: the spec gives a rate, not a rule. I guessed this.
- **Stop-pin base plate "under the stop pin" on a belt the car rides over:** I let it into the belt with its top 1 mm proud, so the leaving car passes over it.
- **Waiting copies' inner mesh names:** a tray copy of a wheel still holds meshes named `WheelFrontNear tyre` / `… rim` (the product names them). Only the copy's root is renamed. The `objectNames` and `partPlacement` checks pass, but a name search for `WheelFrontNear tyre` finds two.
- `textLabel` on a `box` puts the texture on all six faces. To get a label on one face, pass an array of six materials. The handbook doesn't say this; I found it in a screenshot.

## 3. Last check results (`npm run verify -- miu-01-line-opus-st3 --run 170`, then `--review`)
- Automatic checks: all pass (unnamed, budget, invalid, belowFloor, outside, unreachable, noProgress, console). The busiest moment is 22,362 triangles and 193 meshes. `npx eslint` reports nothing.
- `code` criteria, 11 out of 11 pass:
  - unit interval 80.00 s; work time 66.50 s;
  - build order; placed 10, wheels 4, lights 4;
  - states seen; automatic checks; object names;
  - budget (spec limit 60k / 600);
  - placement: 0.0 mm worst over 3 units.
- Reviewer criteria, my verdicts:
  - **AC-look-final: pass.** The finished car is glossy red with two white stripes and white MIU 01 on the roof. It has a dark window ring, black tyres with silver rims, white headlights and a black spoiler. The taillights face away from the focus view and are too small in the top and iso views to see, so I did not see their red; they are the product's own `createCarPart` lenses, placed 0.0 mm off. The rims are 5-sided discs, not five-spoke: that is the product's drawing.
  - **AC-look-parts: pass.** The wheels sit in their arches and the lights in the nose and tail. The window ring sits around the cabin and the spoiler stands on the rear deck.
  - **AC-look-fixture: pass.** At t = 9 and 30 the car stands against the pin between the two guide bars.
  - **AC-look-trays: pass.** Five labelled trays stand on the table behind the robot, each holding its parts in a row.

## 4. Spec issues
- **The gripper's fingers pass through the car at the wheels and the lights.** The spec grips every part across Z with yaw 0 (12 mm fingers, 40 mm wide along X).
  - At a wheel (gap 0.01) the inner finger reaches z 0.005–0.017, inside the body above the arch (the body is ±0.025 wide above y 0.02).
  - At a headlight, the 40 mm wide fingers (x 0.038–0.078) reach into the nose.
  - I kept the spec's grasp and grip widths. No code check sees this, but a close view during a place would show it.
- The step `adjust` (press) has no robot named in the spec. I pressed with the SCARA's gripper, as "pressing each home" in the summary suggests.
- The line spec gives the car size as [0.12, 0.05, 0.035]. The station spec gives [0.12, 0.035, 0.05], noted as assumption A-size. I followed the station spec and the product.
- The spec gives the robot `status` values HOME … RELEASE, with no value for the press or the rise. During the press I show `PLACE`, then `CLEAR` as the robot rises.
