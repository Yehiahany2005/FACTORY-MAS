# ST2 · Painting (rim-line-sonnet-st2) — notes

## 1. What was built
- `RimPaintingDefinition.js`: numbers (ports, timings, booth, robot, pusher, reject-table) and state names.
- `RimPaintingEquipment.js`: materials, booth (walls, glass front, jambs, sliding doors, roof/duct), turntable with clamp jaws,
  six-axis `PaintRobot` with `SprayGun` (replaces the gripper; spray cone), paint supply + hose, camera + post, pusher + stand,
  reject table, belts (kit `createLineConveyor`; the outfeed has a guide-free stretch x 1.8–2.2 built from a plain belt top), panel, stack light, sign.
- `RimPaintingCycle.js`: ports-based cycle (take → 17 spec steps → hand on / reject), `status` per spec.
- `RimPaintingStation.js`, `manifest.js` (no `line` field).

## 2. Handbook and product gaps
- Files outside my folder opened: `src/station/kit/LineConveyor.js` (side-rail height 0.07 → top 0.912 m; needed to
  decide how to leave the pusher stretch guide-free), `kit/Robots.js` (where the six-axis flange sits relative to the tool point:
  fingerLength+0.05 above it, so the gun is built 0.17 m tall), `kit/Materials.js` (lamp helpers),
  `src/verify/SpecChecks.js` + `scripts/verify-station.mjs` (to see how `unitInterval` counts and whether verify can force a reject).
- Handbook doesn't say how to replace a kit robot's gripper with another tool: I hid `robot.gripper.root` and added my own `SprayGun` group to `robot.tool`.
- Handbook gives no way to make a ring light change colour: `createLampMaterial` fixes the colour; I edit `userData.baseColor` myself.
- `createLineConveyor` has no option for a guide-free stretch (spec asks for one): built from two kit conveyors plus a plain belt piece.
- Guessed: grey of the booth, jaw size/height (jaws sit at y 0.98–1.08 so they reach the hub's bore), where the paint hose meets the robot base
  (a fitting plate at x −0.275), how the 3 reject rims are shown (a stack: each new reject is pushed in at belt height, older ones are lifted 0.2 m onto it), camera ring struts.
- `PRODUCT.md`: bore radius 0.07 (0.14 m hole) vs the spec's 0.074 m hole — I followed the product. Product frames of ST1/ST2 differ (noted there already).
- The product's paint colour is also what the booth's paint drum and the spray cone use (taken from `FINISHES.painted`).
- Camera post plate: the spec's 0.3 m plate centred on the post would reach x = 2.80, exactly 5 cm outside the footprint; I centred it at x = 2.62.
- Verify's default run (60 s) cannot judge `AC-unit-interval` (needs two completions); I ran `--run 190`.

## 3. Last check results
See the bottom section "Results" (updated at the end of the run).

## 4. Spec problems
- **Conflict:** `AC-look-reject` wants the *second* rim to fail (reviewer, t = 117–119 s), but `AC-unit-interval` (code) measures gaps between
  `completed` increments: a rejected second rim makes the gap 120 s, so the code criterion fails. The station rejects by `product.data.reject`
  when set (a line sim sets it) and otherwise every 50th rim (2 %). The reject path was checked visually with the second rim temporarily forced to fail.
- Spec says the pusher plate face ends at z = 0.385 with the rim centre at 0.6: the rim radius 0.225 gives 0.61; I clamp the rim at 0.6.
- Booth interior has no floor-level feature the camera can see, but the booth walls are solid grey outside the windows; the arm is only visible through the 2 front windows.

## Results (final)
- `npx eslint` clean. `npm run verify -- rim-line-sonnet-st2 --run 190`: passed; 9 of 9 `code` criteria pass (incl. unit interval 60 s,
  work time 43.8 s, order, passes, states, automatic checks, names, budget 32.5k tris / 225 meshes, placement).
  Warning only: "RimBody is not handled here" (partPlacement ignores a part the station doesn't handle).
- `--review` was NOT run (time). I judged the reviewer criteria from close views at t = 12, 20, 30, 57, 118–121 s:
  - AC-look-booth: doors shut while spraying, front windows show turntable/rim; arm mostly hidden by the window frames — partly.
  - AC-look-paint: rim silver on arrival, hub turns black mid pass 1 (colour switch, not a gradual wipe), whole rim black after pass 2 — ok.
  - AC-look-robot: gun points down, cone shown while spraying, no clipping seen; the roof hides everything in the `top` view (spec's closed booth).
  - AC-look-camera: ring light on (green) over the stopped rim at t = 57 — ok.
  - AC-look-reject: pusher slides the rim onto the table (seen with the second rim forced to fail); in the delivered station the second rim
    is good (see section 4), so at t = 117–119 the reviewer sees a good rim instead — fails as written.

## Fix round 1
- P1 (A3 motor through back wall): RimPaintingDefinition.js robot.position z -0.95 -> -0.35, home z -0.55 -> -0.25; RimPaintingEquipment.js hose end points and inlet fitting moved to the new base z. Proved gone by prove.mjs.
