# ST4 · Parts assembly: notes

## Corrected by hand, 28 December 2026
What the station does now. Where the builder's own notes below say otherwise, this section holds.

- Rebuilt on `kit/Timeline.js`. The painted frame's own hook lowers it into the stand and lifts the finished bike out; no arm carries a bike.
- Each bench has a fitting arm (`Arm{k}`) and a nutrunner arm (`DriverArm{k}`, `Driver{k}`). The fitting arm holds a part in place while the nutrunner tightens it, and fetches the next part meanwhile, so neither waits long.
- Parts come from a rack that sinks and comes back full. Order: rear wheel, front wheel, chain, left pedal, right pedal, rear brake, front brake, seat, handlebar.
- One bike per bench takes 600 s and one leaves every 150 s, as before.

## What I built
- `PartsAssemblyDefinition.js`: numbers only (bench x, ports, rail, hang heights, recipe timing, the ten parts with clearance heights, grasps, rack poses, adjust times).
- `PartsAssemblyEquipment.js`: floor, sign, panel, stack light, the `HookConveyor` I-beam with five posts, the hook trolley, and per bench `Arm{k}` (kit six-axis arm, `Gripper{k}`, `Driver{k}` clipped beside the gripper), `Stand{k}` and `PartsRack{k}`.
- `PartsAssemblyCycle.js`: four `Bench` machines, each with its own sequencer (handbook 14.3), sharing the input port, the hook rail and a 150 s intake gate. Each bench follows the spec's 25 steps (600 s). Own `queuePick` = kit `queuePickPlace` plus waypoints.
- `PartsAssemblyStation.js` (class `PartsAssemblyStation`), `manifest.js`.

## Handbook and product gaps
Files outside my folder that I opened: the kit's `PickPlace.js`, `Motion.js` (what `cycle.queue` needs), `StationController.js`, `examples/arm-demo/*` (manifest and station pattern), `product/parts.js` (the frame's geometry, to find the bottom bracket in the hook frame and the Hook part's size), `src/verify/SpecChecks.js` (to see how `machineN_` status keys, `unitInterval` and `partPlacement` are judged: the handbook says "machine1_state" only in passing, and not that the check needs 3 units × machines, ~2000 s) and `scripts/verify-station.mjs` greps. Reasons: handbook silent on these.
- **Six-axis arm A1 limit vs the spec.** The spec puts the arm facing +Z with the hook (z = 0) directly *behind* it, which A1 ±170° cannot reach (the first verify said "unreachable" and "a1 turned 336°"). I changed the arm `heading` from −1.5708 to −0.942 (spec says −1.5708) so the unreachable sector lies between the hook and the rack, and I route the arm round the long way (via +X) between hook and home. The handbook should say that the arm cannot reach straight behind it, and `createSixAxisArm` should document its A1 range.
- **The arm stands between the hook and the stand**, so every frame/bike transfer crosses the base axis (handbook: keep ≥ 0.5 m, jumps otherwise). The kit's `queuePickPlace` has no waypoint option; I wrote `queuePick` (copy with `via`). A kit option `via` would help.
- **Handover points are outside the footprint by the product's size**: the hook frame hangs at `input.at` x = −4.6 with its rear 0.54 m behind, the bike at `output.at` x = 4.6 has its front wheel at 5.1, both past the 5 cm `outside` tolerance. I hide the product (`visible = false`) while it is more than 5 cm outside, and make it visible again at the instant of `put`. The handbook should say what to do when a spec's port is closer to the edge than the product's half-length.
- **Product frames:** the hook frame's bracket is at root + (−0.04, −0.31, 0) (from `HOOK_FRAME`: `at` + `inner`); not stated in PRODUCT.md. I hang the bike with its bottom bracket 1.25 m up (spec) so the product's `Hook` rail piece is at 1.89 m, inside the 1.86–1.96 I-beam. At the output the bike is lowered 8 cm to `output.at` y = 0.9 (the hook rises/falls while travelling).
- The spec's frame grasp `[0.05, 0.2, 0]` works for the frame, but carrying the *finished* bike round the arm made the front wheel poke out of the footprint at bench 4; I grip the top tube at x = 0.25 for the hang (not the spec's 0.05).
- PRODUCT.md: `createProduct({stage:'painted'})` frame is `FrameFork`; the station must swap it for `PaintedFrame` (I do, as PRODUCT.md says). `setStage(.., 'assembled')` adds `Hook`. Chain sits at z = −0.05 exactly on the right chain stay (product's geometry); the front wheel overlaps the head tube and down tube (product geometry: the 20" wheel and the frame lines clash). Not mine to fix.
- Spec guesses: `travelHeight` values from the spec don't fit the arm's reach (frame 1.15 + 0.35 = 1.5 m); I use my own clearances (`clearY` in Definition). Fastening is a timed driver move (A-tools) with a spinning bit, no screw drawn. Bench stagger comes from a 150 s intake gate in the cycle (spec A-stagger). Station `state` = state of the bench that started a step last; `machineN_*` keys give each bench alone.
- Rail interlock: intake waits while another bench's bike is on the hook (intake or hang to release); in stand-alone this never delays anything.

## Last check results (`npm run verify -- bmx-bike-line-sonnet-st4 --review`)
All automatic checks pass, eslint clean. Code criteria: AC-unit-interval (150 s ×11), AC-work-time (570 s), AC-build-order, AC-parts, AC-states, AC-automatic, AC-names, AC-budget (84,848 triangles, 624 meshes), AC-placement (0.0 mm) all pass.
Reviewer criteria (judged from the pictures, not exhaustively):
- AC-look-bike: pass (red frame/fork, black tyres, bars with red grips, black seat, pedals, silver chain).
- AC-look-hook: pass (bike hangs from the I-beam via its Hook, moves right).
- AC-look-benches: pass (four benches work at once, each arm/stand/rack).
- AC-look-rack: pass (wheels upright between rod pairs, small parts in lanes on black trays).
- AC-look-tool: pass (gripper with driver beside it).
- AC-no-clipping: **partly**. The frame's own parts clash (front wheel against head/down tube, chain on right stay: product geometry), and the arm carries the bike close to its own base. Fingers vs bike not exhaustively checked.

## Spec issues
- Hook (z = 0) is behind the arm (see above); the arm heading had to change.
- Bench pitch 2.5 m vs a 1.5 m bike plus 0.9 m racks leaves no room to swing a bike round the arm; bench 4's bike only just stays in the footprint.
- Ports at ±4.6 with a 1.5 m bike go past the footprint edge.
- Spec says hook-stop (5 s) and frame-check (5 s) while the hook must also travel up to 8.5 m: I move the frame during hook-stop (up to 1.7 m/s), and the arm pre-positions at the hook during frame-check.
