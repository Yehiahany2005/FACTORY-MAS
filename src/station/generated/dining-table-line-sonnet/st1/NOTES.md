# ST1 · Tabletop preparation: notes

## 1. What I built
- `St1Definition.js`: numbers (ports, conveyor, stop, clamps, gantry, drill phases, timings) and state names.
- `St1Equipment.js`: floor, 44-roller conveyor (side frames, legs, gear motor, spin marks), stop pin, two side clamps, kit gantry (`DrillGantry`, gripper removed) with a `DrillHead` (motor, chuck, spinning bit, clear hood, dust hose), dust extractor with hose to the gantry's right rear post, sign, panel, stack light.
- `St1Cycle.js`: ports-based cycle: stop raise, table in, locate, 4 holes (each one step, 5 phases from the spec), home, release, table out; hand-on next `plan()`. Stand-alone ports use `createProduct({stage:'bare-top'})`; the product leaves at `drilled` (`setStage`). `status.rejects` = 0 (never rejects).
- `St1Station.js`, `manifest.js` (no `line` field).

## 2. Handbook and product gaps
- Opened outside my folder: `kit/Robots.js` (gantry: how the tool/gripper is built and where the tool point is, to replace the gripper by a drill head), `kit/Motion.js` (trapezoidDuration = d/v + ramp, to confirm 6.4 s), `kit/Ports.js`, `product/index.js` (only to see the root name `DiningTable` and that hole objects exist; PRODUCT.md didn't say if holes are hidden at `bare-top`; I toggle `visible` myself and call `setStage(product,'drilled')` at the end).
- Handbook has no recipe for a custom tool in place of the gripper. I used `fingerLength: 0.3` so the ram's bottom (tool point + 0.04 + fingerLength + 0.05) sits above the 0.32 m drill motor, `extras` to add the head, and `disposeTree(gantry.gripper.root)` to drop the gripper. Not documented.
- Handbook doesn't say where the gantry posts' +X face is (post 0.12 wide at x = x1 + 0.3, z = ±(0.4+0.32)): derived from code/text.
- Handbook 14.1 says attach the product in the first step; in a line the product is put at the input point by the line: I assume that and set the position anyway.
- Hole size: the product draws holes 0.03 across (r 0.015) and no pale ring; the spec says 0.01 + 14 mm ring. Product wins; not changed.
- Spec's dust hose "ends on the ram collar 0.35 m above the tip": I made my own small fitting on the wrist motor (kit has no collar).
- Rollers are rotation-symmetric, so turning is invisible without marks: I added small dark marks.

## 3. Last checks
`npm run verify` passes (60 s sim, 30,262 triangles, 275 meshes); 9 code criteria pass, 0 fail; eslint clean.
Reviewer criteria (judged from screenshots): AC-look-holes OK (four small dark dots at the corners, 0.1 m in); AC-drill-stops OK (head over each hole, bit down); AC-table-still OK (clamps closed, table stationary); AC-look-drill OK (motor, chuck, bit, hood, hose to extractor; the 10 mm bit is small in the views); AC-look-conveyor OK.

## 4. Spec remarks
- Hole spec (0.01 m with ring) conflicts with the product (0.03 m discs).
- Spec post-fitting position x = 1.14 is inside the post (face at 1.16); I put it at 1.16–1.20.
