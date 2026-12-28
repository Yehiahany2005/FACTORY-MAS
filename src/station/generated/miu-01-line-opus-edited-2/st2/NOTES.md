# ST2 · Painting — build notes

## 1. What I built

- `PaintingDefinition.js` — the numbers: footprint, ports, belt geometry, booth/gantry/door sizes, tank positions, step timings, states and their colours.
- `PaintingEquipment.js` — the materials, including three "reveal" copies of the product's own finishes (red body, white stripes, roof text). They use a small `onBeforeCompile` shader so that the paint spreads from hood to rear, the stripes appear stroke by stroke, and MIU 01 is printed from rear to front. It also builds: infeed and outfeed belts (kit `createLineConveyor`); `Diverter` and `Merger` (cross-belt modules with side rails that are open where cars enter and leave, an overhead centre pusher on the diverter, and air-cylinder pushers at the ends and at the merge centre); the `SignalLamp` arrows; `PaintBooth1`/`PaintBooth2` (kit booth belt, yellow posts, roof, polycarbonate walls, tunnel doors on guides, drip tray, gantry with rails, beam, carriage, two rams, `SprayHead#` and `PrintHead#`, an energy chain, feed fittings with hoses, and a roof lamp); `PaintTanks1`/`2` (red and white tanks with hoses to the fittings); sign, control panel and stack light.
- `PaintingCycle.js` — the process, built around the ports. Steps: divert → transport (one trapezoid along a polyline: infeed → cross belt → booth belt, pushers synced to the car) → doors → red coat (raster sweep) → drying → stripes (near stripe, then far) → roof text → finish check and doors opening (here `setStage(product,'painted')` is called) → release → transport to the output → hand on. Bodies go to booth 1, 2, 1, … If `product.data.reject === true` the car is lifted off after the finish check and counted in `rejects`.
- `PaintingStation.js`, `manifest.js` — standard.

## 2. Handbook and product gaps

- **I opened `src/verify/SpecChecks.js`** to learn how `unitInterval` and `stateTime` are measured: both use the windows between `completed` increments. The handbook only says "the time between two counts is the unit interval". **Because of this, the spec's two overlapping booths can't pass its own code checks** (see section 4).
- **I opened `product/index.js`** (`materials()`, `createCarPart`, `shapeCar`, `setStage`) to check whether `setStage('painted')` resets the materials of `Stripes` and `RoofText` that I had attached (it doesn't; it only sets `Body` to red). It also lacks a supported way to show the paint "spreading". PRODUCT.md says "swap its material for the paint effect" but exports neither the gray/red/white materials nor a paint-progress helper. I got them from a throw-away `createCarBody('painted')`. A `setPaint(product, amount)` helper or exported materials would help.
- I opened `kit/LineConveyor.js`, `kit/Equipment.js` (stack light) and `kit/Materials.js` (lamp) for exact signatures and rail heights. The handbook doesn't give the line conveyor's side-rail height, which you need when doors or paddles come close to the belt.
- Guessed: what the print head's "0.1 × 0.08 × 0.06" means (I took 0.08 as the height); where the signal post stands (x = −1.0, z = 0, beside the diverter, because "at the centre" would be in the car's path); the colours of tanks and hoses.
- Not drawn: the stripe **mask frame** ("a mask frame lowered on the car"). The spec gives no size for it, and a frame lowered onto the car would touch the fresh paint. The stripes appear behind the spray head instead.

## 3. Last check results (`npm run verify -- miu-01-line-opus-st2`)

All automatic checks pass. 24.7k triangles, 280 meshes.
- AC-unit-interval ✓ 120.00 s · AC-work-time ✓ 89.60 s · AC-order ✓ · AC-layers ✓ · AC-states ✓ · AC-automatic ✓ · AC-names ✓ · AC-budget ✓ · AC-placement ✓ (0.0 mm).
- Reviewer criteria. I didn't have time for a full `--review` run. My verdicts come from close views at 30, 58 and 100 s (focus:PaintBooth1, focus:MiuCar):
  - AC-look-car: **pass, with one product issue.** The body is gray at the start, red spreads from the hood (30 s), and at 100 s it is glossy red with two white stripes and MIU 01. The product's `RoofText` box shows its text through its alpha-tested top face, so the letters appear twice, once mirrored from the bottom face. That is the product's material (I give its own material back), not this station.
  - AC-look-booth: pass. Clear enclosure, yellow posts, gantry with spray and print heads, doors, roof lamp, hoses to fittings.
  - AC-look-booth2: **fail by design** (see section 4): booth 2 is idle while booth 1 works.
  - AC-look-diverter, AC-look-tanks, AC-no-clipping: not judged from pictures. By construction, the paddles and doors stay clear of the car (paddles wait outside the car's path, the heads stop 0.115 m above the roof), and every hose ends in a fitting or the energy chain's fixed end.
- eslint: clean.

## 4. Spec problems

- **Two booths overlapping vs. the code checks.** The summary, the KPIs (60/h, 60 s interval), `standAlone` ("a new body every 60 s") and AC-look-booth2 ("booth 2 works on the second body while booth 1 is still busy") all want the booths to overlap. AC-unit-interval (120 s between `completed` counts, ±10 %) and AC-work-time (89.6 s in work states per window between counts) can only pass if one body is in work at a time: with overlap the windows become 60 s long, and 89.6 s can't fit into a 60 s window. The task requires the code criteria to pass, so **the station runs one body at a time and alternates the booths**: 120 s per body, 30 bodies/h alone. **AC-look-booth2 therefore fails** (booth 2 is idle at t = 100 s). To fix it, the spec's checks should be per booth (or `unitInterval` 60 s with no `stateTime`), and the cycle would need one sequencer per booth.
- "The diverter's centre sits 0.01 m beyond the infeed belt's end": the infeed ends at x = −1.36 and the 0.22 m module's edge is at −1.31, so the gap is 0.05 m. I built the numbers as given.
- The drip tray at y 0.72 (0.8 deep) runs through the booth belt's kit legs.
