# NOTES: ST4 · Boxing (miu-01-line-opus-st4)

## 1. What I built

- `BoxingDefinition.js`: every number from the spec (footprint, ports, belt, robot, the three
  parts' start/end/grasp/gripWidth/travelHeight, magazines, timings) and the states and colours.
- `BoxingEquipment.js`: materials; `createMagazine` (foot plate with anchor bolts, grey column,
  blue lift drive with an air line down to the foot, brushed platform, 4 yellow corner posts, a
  stack group of named copies `Magazine base 1…6` / `Magazine cover 1…5` made with the product's
  `createBlackBase` / `createClearCover`; the base magazine also has a lift rod and lift plate);
  `BoxCheckCamera` (post at the belt's front edge, camera head aimed at the box, light ring that
  glows during the check, cable down to a junction box); `RobotController` cabinet at the rear
  right with a floor cable to the robot; `buildBoxing()` with StationBase, BoxingBelt
  (`createLineConveyor`, 0.22 m, top 0.9 m, -2.35…2.35), BoxingRobot (SCARA, links 0.65/0.6,
  gripper renamed `BoxGripper`), StationSign, ControlPanel, StackLight.
- `BoxingCycle.js`: ports-based cycle. Per car: in at input.at → ride 1.1 m (5.8 s) → stop
  0.5 s → base feed 2 s → pick/place base 3.2 s → pick/place car 3.2 s → cover feed 2 s →
  pick/place cover with insert 3.7 s → snap 2.3 s (close, press 3 mm, hold, up, open; then
  `setStage(product,'boxed')`) → box check 3 s → home 1.2 s (rise 0.6 + across 0.6) → release
  0.3 s → ride 1.7 m (8.8 s) → hand on. 36.0 s per car, 20.6 s BOXING+CLOSING.
  The arriving product is boxed in place: at the start of the work its `CarBody` is attached to
  the station root (stays on the belt at x -0.6), the product root (`MiuCar`) moves to the work
  position (0, 0.9, 0), and base, car and cover are `attach`ed to it when released.
  `status.rejects` exists and stays 0 (no rejects at this station).
- `BoxingStation.js`, `manifest.js` (id `miu-01-line-opus-st4`, no `line` field).

## 2. Handbook and product gaps

- Files opened outside my folder: `kit/PickPlace.js` (to learn whether `insert` is added to or
  subtracted from the place point: it's `entry = to + insert`, so the spec's `[0, 0.012, 0]`
  means "lowered to 12 mm above the seat, then slid down"; the handbook says only "slides in along
  this vector"); `product/index.js` (the `setStage` / `shapeBoxed` code and `createBlackBase` /
  `createClearCover` signatures, to make sure `setStage('boxed')` keeps the parts I attached and
  that an `assembled` root holds only `CarBody`); `kit/Robots.js`, `kit/LineConveyor.js`,
  `kit/Equipment.js`, `kit/Geometry.js` export lines (signature check only);
  `product/NOTES.md`; `line/line-spec.json` (context).
- `PRODUCT.md` offers two ways to box (in place vs `createEmptyUnit` + spend the arriving
  product). It doesn't say how the line counts a spent product: if I made a new unit and disposed
  the arriving one, would the line see the released unit as "put"? I chose boxing in place so the
  same port product goes out and nothing needs counting.
- The handbook doesn't say whether `queuePickPlace`'s `onPick` is the right place to create a
  part picked from equipment (section 3.5 says "in `onStart` of the step that picks it", but the
  recipe exposes no `onStart` for its first step). I create it in `onPick` (gripper starts
  closing), swapping it for the magazine's top copy at exactly the same place.
- Guessed: the gripper's rail along the finger axis is `maxGap + 50 mm` = 0.31 m long (z ±0.155
  around the tool), used to keep the check camera (z 0.34) clear.
- Material choice for the magazine's cover copies: the product's clear cover is nearly invisible
  in a stack. I put my own material on my copies rather than changing the product. The handbook
  says nothing about restyling product-made copies.
- `--cam focus:<name>` fails the whole run (console error) when the object is hidden at that
  moment (`Magazine cover 5` while carried). The handbook doesn't say this.
- Guessed colours: magazine column grey, foot dark, lift drive blue, cabinet light grey.

## 3. Last check results

`npm run verify -- miu-01-line-opus-st4`: passed, 24,798 triangles, 177 meshes, no problems.
Spec code criteria 9/9 pass: unit interval 36.00 s, work time 20.60 s, build order, parts 3,
states, automatic checks, names, budget, placement (0.0 mm). `npx eslint` clean.
`--review` run: same result (passed). Final plain run after the last change: passed, 9/9 code
criteria.

Reviewer verdicts (judged from the review screenshots plus my close views of `BoxGripper` at
13.3 s / 18.2 s and `Magazine cover 3` at 3 s):
- **AC-look-car: pass.** Glossy red car, two white stripes, white MIU 01 on the roof, dark
  windows, black tyres on silver rims, white headlights, black spoiler (all from the product).
- **AC-look-box: pass.** On a thin black base under a clear cover, with the whole car and its
  roof writing visible from the side and from above (24 s, 30 s).
- **AC-look-magazines: pass, with one weak spot.** Black bases stacked at the left on a lift
  plate, clear covers at the right, each with 4 yellow posts. Fully clear covers barely showed in
  the stack, so the stacked copies (the station's, not the product's) now use a light frost
  (`coverStack` material, opacity 0.45). The cover the robot carries uses the product's own
  clear material. From the far iso view the cover stack is still faint.
- **AC-snap: pass.** The cover comes down over the car onto the base with no gap (19, 21, 23 s).
  The press is only 3 mm with the gripper and is hard to see.
- **AC-no-clipping: pass, as far as the views show.** The fingers grip the car across its width
  above the belt and the base above the stack below it. Over the cover, the open fingers stay
  outside its walls.

## 4. Spec issues

- Base magazine: "6 bases, the lowest on the platform at 0.68, the top one's surface at 0.91"
  can't both hold (6 × 1 cm = 6 cm, not 23 cm). I kept the pick height (top at 0.91) and put the
  stack on a lift plate (top at 0.85) on a chrome lift rod from the platform.
- Magazine lift "by one pitch after each pick" with "stacks always full": shown as the stack
  rising one pitch during the feed step (the empty top slot fills), then every copy is shown in
  its slot again (the bottom slot refills, unmodelled). On the first car the top is already full,
  so the feed step just waits.
- Snap: the spec's insert already slides the cover the 12 mm onto its seat; the separate 2.3 s
  "pressed shut" step then re-grips the cover and presses 3 mm with the gripper (the cover itself
  doesn't move, so it ends exactly at its seat).
- The `snap` status is 'SNAPPED' from the hold part of that step on (not its first 0.9 s).
