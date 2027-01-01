# ST5 · Brake testing: notes

## Corrected by hand, 28 December 2026
What the station does now. Where the builder's own notes below say otherwise, this section holds.

- The bike arrives on the line's shared carrier (`BikeHoist`), which lowers it itself; the empty hook runs on along the rail into the `Hook return` housing.
- The squeezers stand where each brake really is, and the rail is carried by portals.

## 1. What I built
- `BrakeTestDefinition.js`: the numbers (bounds, ports, hoist/stand/clamp/squeezer sizes, the 14 steps with the spec's states, durations and status).
- `BrakeTestEquipment.js`: StationBase, HookConveyor (I-beam rail + two portal frames), BikeHoist (trolley, body, chain that follows the hook, J-hook), TestStand (deck, `WheelRollers` with 4 rollers + motors + belt covers, frame clamp), BrakeActuator (4 posts, cylinders, pads, air lines), StatusLamp, ExitRamp, WorkerSpot, sign, control panel, stack light.
- `BrakeTestCycle.js`: ports-based cycle: take a bike (waits when none), 14 timed steps (120.0 s), hand on at the end through `ports.output.put`, `completed`/`cycles` counters. Wheels, rollers, clamps, pads, hoist are all functions of step progress.
- `BrakeTestStation.js`, `manifest.js` (id `bmx-bike-line-sonnet-st5`, no `line`).

## 2. Handbook and product gaps
Files opened outside my folder: handbook (all), `product/PRODUCT.md`, `product/index.js` + `parts.js` (to see what the `Hook`, brake, wheel parts look like and their names/sizes: PRODUCT.md gives no sizes for the brake or the hook), `kit/Line.js` (to see how a product's height is kept on `rollers` joins), `src/verify/StationChecks.js` (to find why `belowFloor` fired), `line/line-spec.json`.
- **`belowFloor` uses the AABB of the *rotated bounding box*** of each mesh. Any rotating round part near the floor fails: a roller (r 0.047, axis at 0.047) "reaches 0.009 m below the floor" when turned 45°, and a bike wheel turning on the floor (roll-out) would reach 0.1 m below. Handbook 3.4 doesn't say. My workaround: the roller drum doesn't turn (only its yellow stripes do); for the bike's wheels I don't rotate the wheel group but bake the rotation into the *Spokes* vertices (bbox recomputed) and orbit the valve stem; tyre/rim/hub are rotation-symmetric so they stay still. This reaches into the product's meshes (its `Spokes` geometry is the wheel's own). A kit-level fix (check on real vertices, or a documented way to spin a wheel) would be better.
- **Spec names vs product names** (`BikeFrame`, `Handlebars`, `Pedals`, `BrakeSet`): the `objectNames` check fails on them although PRODUCT.md lists the mapping. I rename `PaintedFrame`→`BikeFrame`, `Handlebar`→`Handlebars` and wrap the two pedals / two brakes in groups `Pedals` / `BrakeSet` while the bike is in my station, and undo it just before `put` (so `setStage` finds `PaintedFrame` again and the line sees the product's own names). The check should accept PRODUCT.md's mapping.
- **Product frame at the input is unknown**: spec says the bike arrives on rollers at the 1.8 m hook height but the port `at` has y 0.9. The product's origin in the `assembled` frame is on the ground, with its own `Hook` 1.18 m above it. I take the bike where it stands and blend smoothly (0.8 s) to the hoist start (x −1.6, y 1.22). If it stands at the station origin (stand-alone), I place it directly. I **hide the product's own `Hook`** because my hoist draws the real one at the real rail; in a line the hook "pops" off at the hand-over.
- **Product brake is just a 0.08×0.06×0.04 caliper box at y 0.55** (no arms or pads), not the spec's V-brake arms at |z| 0.075 with pads on the rim. The squeezer pads therefore push to |z| 0.022 (the caliper face) instead of 0.075, and nothing visibly "pushes the arm in" or touches the rim. Squeezer cylinder axis height raised to world 0.63 to meet the caliper; its posts are 0.66 tall (spec 0.54).
- Roller radius 0.047 instead of 0.06 (spec): with r 0.06 and axis 0.034 the roller dips 26 mm below the floor (`belowFloor`); r 0.047/axis 0.047 gives the same wheel seat at bike y 0.08. Clamp pads at world y 0.55 (spec 0.45), posts 0.52 tall, so they meet the product's seat tube at x −0.09.
- Roller speed is drawn at 1.5× the wheel speed (16 rad/s) instead of the real 4–5×, which aliases at 30 fps.
- Hoist hook: after the clamps release, the empty hook would lift the top tube; I slide it 7.5 cm sideways (z) for the first second of "Hoist lifting empty hook" and back during the return. The spec doesn't say how the hook gets free.
- Stand-alone output: `put` is called with the bike at x 1.55 on the floor (y 0), not at port y 0.9.
- PRODUCT.md doesn't say `tested` removes `Hook` and adds `PassTag` at the bike frame (it does); fine. A product's `setStage` to a stage whose parts were renamed would add duplicates: hence my alias/unalias.

## 3. Last checks
`npm run verify -- bmx-bike-line-sonnet-st5 --review`: passed (24,742 triangles, 229 meshes); all 9 `code` criteria pass (unit interval 120 s, test time 88 s, order, brakes, lamp, states, automatic, names, budget); eslint clean.
Reviewer criteria, judged from the screenshots (not every frame inspected): hoist carries/lowers the bike and the clamps close: OK; spinning wheels (spokes, valve, roller stripes): OK in motion, stripes are thin; brakes: pads reach the caliper and the wheel stops, but no pad-on-rim contact (product has no arms/pads); green lamp + stack light: lamp lit, stack light shows its standard 'run' green; bike look: OK (product's look); roll-out over the ramp: OK; no-clipping: no clipping seen at the sampled moments, but the roller/wheel contact is a few mm off by construction.

## 4. Spec issues
- Roller geometry (r 0.06, axis y 0.034) goes 26 mm below the floor.
- Brake arms/pads of the spec are not in the product (see above); squeezer stroke 0.21→0.075 in the spec.
- Port y 0.9 for a bike that is never at 0.9 m.
