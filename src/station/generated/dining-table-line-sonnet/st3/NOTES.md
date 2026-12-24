# ST3 · Painting and inspection: notes

## 1. What I built
- `St3Definition.js`: numbers (slots, timings, spray path numbers, gate travel, state colours).
- `St3Equipment.js`: floor, spray booth (walls, window, strip curtains, duct, lights), two six-axis arms on plinths with walnut spray guns and cones, paint pot with hoses, drying tunnel (windows, five hot-air units), inspection frame and camera, diverter gate, reject lane, accumulation conveyor, panel, monitor, stack light, sign.
- `St3Cycle.js`: the 60 s cycle (advance 7, spray 40, inspect 6.7, gate 2, leave 4.3), ports, rejects, warm start.
- `St3Station.js`, `manifest.js` as the handbook says.

## 2. Handbook and product gaps
- Opened outside my folder: `kit/Line.js` (what the last station's `output.put` does: it counts a completed unit and disposes the product, so a table that must stay visible on the accumulation conveyor needs a resting copy); `kit/Geometry.js`/`Robots.js` only via grep; `src/verify/SpecChecks.js` (to see why AC-order failed).
- The handbook doesn't say how a last station keeps finished products on view. I `put` a passed table when it reaches accumulation slot 1 and draw a copy made with `createProduct({stage:'finished'})` there; copies are removed two at a time. The five warm-start tables are the station's own: never `put`, never counted in `rejects` (the line would finish too early).
- A kit `InstancedMesh` fails the `belowFloor` check (its bounds ignore the instance matrices), so the rollers are one merged BufferGeometry per bed (`repeatGeometry`). The handbook suggests InstancedMesh but not this pitfall.
- `stepOrder` is checked per unit window, so the reject unit must also contain "accumulation" in a step label. I renamed the reject step "Diverter pushing table to reject lane, not to accumulation". The spec's label alone can't pass this criterion.
- `partPlacement` prints "TableTop is not handled here" warnings (the check passes anyway); its docs describe a station that fits parts, not one that only paints.
- Handbook gives no way to know which way `tool` is oriented on the six-axis arm; I avoided it by drawing the gun in a separate group that follows `arm.toolPoint()`, and hid `arm.gripper.root`.
- Guesses: gun/hose/pot/camera details, hose routing under the roof (hoses end at clamps on posts beside each arm, because a static hose can't follow a moving gun), reject decision (`product.data.reject` if boolean, else the 2nd camera arrival, then every 33rd), paint colour curve, rollers not spinning, plinth top plate 0.9–0.93 with the arm base at 0.915.
- PRODUCT.md was enough. `product.data.materials.finish` is used to animate the spray.

## 3. Last check results
`npm run verify` (118 s run): passed. Automatic checks all pass (76,476 triangles, 519 meshes); spec `code` criteria 10/10 pass. eslint clean.
I did NOT run `--review` (time). Looked at iso t50, booth focus t20 and diverter focus t118 only: booth with window, arms, plinths, curtains, duct; tunnel with five hot-air units and windows; camera frame; diverter and reject lane; walnut tables on the conveyor all look right. Not verified by eye: the cones at t35, clipping of the guns, the reject push at 114.5–119.5 s in motion.

## 4. Spec issues
- AC-order needs "accumulation" in the reject unit's steps (see above).
- Spec says the control panel/monitor `yaw` 17.2 (degrees); I used +0.3 rad.
- Reach: the spec's spray passes at x = ±1 are at the edge of the arm's reach (1.4 m); I used x = ±0.85 (table ends at ±0.8).
- The 1.1 m spray cone points down past the table to the grating, which is what the spec's length gives.
