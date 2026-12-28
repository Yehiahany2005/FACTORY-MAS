# NOTES: ST1 · Molding (miu-01-line-opus-st1)

## 1. What I built

- `MoldingDefinition.js`: all numbers from the spec (machine pieces, SCARA, belt, poses, timings, states, colours).
- `MoldingEquipment.js`: materials, the custom `MoldingMachine` (bed, injection unit with barrel, 3 heater bands, glowing nozzle, hopper with granulate; clamp unit with fixed platen/half, 4 chrome tie bars, `MouldMovingUnit` = moving platen + half + clamp cylinder + rod; ejector chute and tray), `TakeOutRobot` (kit SCARA, gripper renamed `BodyGripper`), `OutfeedBelt` (kit `createLineConveyor` from x 0.2 to 2.35), sign, panel, stack light, and `buildMolding()`.
- `MoldingCycle.js`: ports-based cycle. Takes a `raw` product (granulate) and parks it in the hopper; close 3 s, inject 4 s, cool 16.7 s, open 3 s (body appears on the tray at the end); `queuePickPlace` 3.2 s; SCARA home 0.35 + 0.65 s; release 0.3 s; ride 8.8 s. On place the body (`createCarBody()`) is attached to the product at `[0, 0.0175, 0]` and `setStage(product, 'body')` removes the granulate.
- `MoldingStation.js`, `manifest.js`.

## 2. Handbook and product gaps

- **Files opened outside my folder:** `kit/Ports.js` (to confirm `standAlonePorts`' `waiting` option and that `take()` never returns null alone); `kit/Line.js` (`connectPorts`, to see how the first station's input works in a line: it returns `null` once the run is released, so `plan()` must handle null even at ST1, which has no upstream); `kit/LineConveyor.js` (end-roller overhang at x = 2.35 vs. the 5 cm `outside` margin: 3 cm, fine); `kit/ControlPanel.js` and `kit/Equipment.js` (root names of the panel, stack light and sign, to rename them to spec ids; the handbook gives the default names of only some kit roots); `kit/Materials.js` (`createLampMaterial`/`setLamp` signatures); `product/index.js` (only to check the body's colour, see below); `product/NOTES.md`.
- **The first station's raw product:** handbook 14 doesn't say what a station whose input "is not used" does with its input port. I take a `raw` product per cycle (as the line expects: it releases products into ST1's input) and park its `Granulate` cone in the hopper, on the granulate heap, at the start of `Mould closing`. On place, the product root is moved to the belt, `CarBody` attached at `[0, 0.0175, 0]`, and `setStage(product, 'body')` removes the granulate, all in one callback, so the granulate never shows on the belt.
- **When `completed` counts:** the handbook (14.1) counts at the hand-on step; the spec says the body counts when the ride step ends. I followed the spec (count at the end of `Body riding to output end`); the hand-on is the next `plan()` (HOLDING while the line's belt is full). In a line a held body is therefore already counted.
- **Body made outside the product root:** `createCarBody()` makes the loose `CarBody` at the mould (child of the station root, in `this.loose`) until it is attached; reset disposes it with `disposeTree`. Product materials are shared, so nothing listed.
- **Body colour:** the product's gray (#8a8d90, roughness 0.92) renders quite pale, nearly off-white, under the studio environment in close-ups. It is the product's material, not mine; it still reads as plain matte gray in the iso views.
- **Guesses:** `rejects` is always 0 (scrap rate 0) but is in the status so the line reads it. The hopper granulate heap is 0.205 m in radius, not the spec's 0.23: at y 1.72 the funnel's inner wall is at ~0.21 m, so 0.23 would poke through the wall. The clamp "chrome rod between platen and cylinder end" is drawn as a short rod sticking out of the cylinder's far end (the spec puts the cylinder flush against the platen, so there is no space between them). Heater cables, a screw-drive motor, barrel supports, platen slide pads, tie-bar nuts, a name plate and a belt drive motor with cable are my additions. Nozzle glow pulses during `Injecting plastic` (it is mostly hidden by the fixed platen it touches, as the spec places it).

## 3. Last check results

`npm run verify -- miu-01-line-opus-st1 --review --run 90`: **passed**. All automatic checks pass (23,702 triangles, 133 meshes, 16 steps). Code criteria 9/9: AC-unit-interval, AC-work-time, AC-order, AC-body-on-belt, AC-states, AC-automatic, AC-names, AC-budget, AC-placement. `npx eslint` on the folder: clean.

Reviewer criteria (my verdicts from the screenshots):
- **AC-look-body: pass** (with a remark): at 28/31/36 s the body rides the belt, a low wide coupe shell with a cabin bump and wheel-arch cut-outs, no wheels, windows or writing; plain matte, but pale gray in close-up (product material, see above).
- **AC-look-machine: pass**: hopper with gray granulate on top, barrel with three orange heater bands, two-part mould on four chrome tie bars, blue clamp cylinder, ejector chute and tray on its post.
- **AC-look-mould: pass**: closed at 5 s (closing done at 3 s) and 15 s; at 28 s open with the 0.3 m gap between the halves, the SCARA taking the body from the tray.

## 4. Spec remarks

- The granulate disc (radius 0.23 at y 1.72) is wider than the funnel at that height (see above).
- The clamp cylinder is "fixed to the back of the moving platen" and moves with it, which is unusual for a real machine (the cylinder would sit on a fixed rear platen), and the rod "between platen and cylinder end" has no room. Kept as written.
- `meta.units.angle` is `deg`, and `ControlPanel.yaw` 17.2° = 0.3 rad, as used.
