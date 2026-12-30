# ST1 · Machining (rim-line-sonnet-st1): notes

## 1. What I built
- `MachiningDefinition.js`: all numbers (belt, ports, waypoints, CNC geometry, step timings) and the state names.
- `MachiningEquipment.js`: base, sign, panel, stack light; infeed/outfeed `createLineConveyor` belts (+ `Stop pin` and air cylinder); `LoaderArm` (kit six-axis arm, its finger gripper removed and replaced by the custom `RimGripper`: round body, three bore fingers, grip LED); `CncMachine` (cabinet on feet, `Rotary table` with 3 jaws, enclosure, two sliding door leaves, door lamp, rail, `Spindle head` with `FaceCutter` and `BoltDrill`, chips).
- `MachiningCycle.js`: ports (`standAlonePorts`, `createProduct({stage:'cast'})`), `plan()` queues one rim's whole path (spec steps and timings: 8.2 + 74.5 + 7.3 s). Hand-over and `completed` follow handbook 14.1 (`HOLDING`/`WAITING` supported). Cutting ends with `setRimFinish(.., 'machined')`, drilling shows each `Bolt hole N`, then `setStage(.., 'machined')`. `status.rejects` exists (always 0).
- `MachiningStation.js`, `manifest.js` as the handbook says.

## 2. Handbook and product gaps
Files outside my folder I opened: `kit/HANDBOOK.md` (all), `product/PRODUCT.md`, `product/NOTES.md` and `product/index.js` lines 50-120 (to see how `setStage`/holes work: PRODUCT.md didn't say `setStage` makes *all* bolt holes visible, so I use `setRimFinish` for the cut and show holes one by one myself), `line/line-spec.json`, `kit/Ports.js`, `kit/Robots.js` (to find how the six-axis arm builds its gripper/tool group and its A1 range), `kit/LineConveyor.js`, `kit/StepSequencer.js`, `examples/arm-demo/*` (listing and equipment file).
- **Frame conflict (AC-placement fails, not fixable by me).** The spec puts the product frame at the rim middle (`RimBody` end `[0,0,0]`, `BoltHoles` `[0,0.02,0]`); the product puts `CarRim`'s origin on the belt (`RimBody` at y 0.1, `BoltHoles` at 0.12). The check measures exactly 100.0 mm for both parts. Fixing it means changing the spec or the product (I may not), or moving the parts inside the product, which would break ST2. PRODUCT.md itself says the frames differ, but the acceptance check does not convert.
- **Six-axis arm A1 limit vs the spec's waypoints.** The spec has the arm at heading +90° with a left and a right waypoint and home at z = 0, directly behind the arm. The tool path then circles the base (home → pick → left → chuck → right → place → home), 360° of A1 in one cycle, and home itself is at 180° from the heading; A1 is limited to ±170°. The handbook mentions "behind the base it is stopped by A1's ±170°" but doesn't say that a path *around* the base is impossible. I changed: heading −155° and **no right waypoint**: the arm goes in and out by the left waypoint and the door waypoint `[0.2, 1.2, -1.3]` (0.55 m from the axis), and carries to the outfeed via `[-0.6, 1.2, 0]` along z = 0. All of it stays in the half-plane in front of the arm. It stays behind/at the belt line z ≤ 0.
- The spec's straight path from the left waypoint (-0.6, -0.85) to the table would pass the door at x = -0.27, where the 0.45 m rim would hit the wall (opening x ≥ -0.4); hence my added door waypoint.
- Handbook 3.5/14 don't say how a custom tool replaces the kit's gripper: I `removeFromParent()` `arm.gripper.root` and add `RimGripper` to `arm.tool` (+Y up from the tool point). Worked, nothing complained.
- The handbook doesn't say whether step *labels* of a spec criterion like `Arm picking rim` must be exact; I start each sub-step label with the spec's name. The `stepOrder` check passed.
- Guesses: hole drilling order 5,4,3,2,1 (so every index is exactly 72° from the 18° hole), the rim ends rotated 342° (5-fold symmetric, not visible); colours of the CNC (blue cabinet #2c6fa8, grey panels), cutter inserts brass, chips silver; the lamp sits on the lintel (the spec says "front wall", the leaves cover it elsewhere). Cabinet is 0.83 high on 0.03 feet so its top stays at 0.86.
- `createStationSign` has a fixed height 3.1 (spec 3.33): not an issue. The sign's "ST1" is slightly clipped by its own panel at the left (kit).

## 3. Last checks
`npm run verify -- rim-line-sonnet-st1 --review`: 27,508 triangles, 178 meshes; automatic checks pass (no unnamed, budget, reach, jump, noProgress, console). Spec: 9 of 10 `code` criteria pass (unit interval 90 s, work time 74.5 s, order, holes, surface, states, automatic, names, budget); **AC-placement fails** (frame conflict above). ESLint clean.
Reviewer criteria (judged from the pictures):
- AC-door: pass (open while loading/unloading, closed with the lamp green while cutting/drilling; lamp is small).
- AC-rim-look: pass (grey cast rim before the cut, silver after; holes appear one by one; the close view at t=56 shows the cutter/drill over the hub, the holes themselves are hard to see under the spindle).
- AC-arm-side: pass (arm and gripper stay at z ≤ 0 over the belt line, fingers in the bore).

## 4. The spec
- The frame conflict above, and the waypoint/heading problem (arm must not circle its base).
- The spec's step "Stop pin raised" is 0.4 s *before* the rim travels but the rim is already on the belt at input.at: fine, just the order.

## Corrected by hand, 30 December 2026

The frame conflict in sections 2 to 4 is solved: the spec now measures the rim from its underside, and `AC-placement` passes.
