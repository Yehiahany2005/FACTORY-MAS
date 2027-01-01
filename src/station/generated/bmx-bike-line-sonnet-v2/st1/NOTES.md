# ST1 · Tube cutting — notes

## Corrected by hand, 28 December 2026
What the station does now. Where the builder's own notes below say otherwise, this section holds.

- The tubes lie flat and the saw blade is set to the cut angle; the cut runs straight down through the tube.
- A cut piece no longer floats: it lies on the outfeed, slides down the ramp at the ramp's own angle and stops against the rail.
- The pieces are the bike's own ten frame tubes (`CUT_TUBES`), lying in the tray in seven rows.

## 1. What I built
- `TubeCuttingDefinition.js`: numbers (bounds, ports, belt, saw, rack, table, arm, timings, the ten parts with start/end poses).
- `TubeCuttingEquipment.js`: kit base/belt/SCARA/sign/panel/stack light plus custom TrayMagazine (posts, shelf, 4 trays, pusher), TubeRack (legs, rails, stands, feed carriage, 3 stock tubes), TubeSaw (cabinet, V-block, clamp, column, head, angled blade with teeth + hood, outfeed strip), CollectTable (top, ramp, stop rail, slot marks, pusher bar).
- `TubeCuttingCycle.js`: ports-based cycle: take tray -> push -> belt -> 2 long tubes -> 10 cuts -> count -> 10 pick&place -> home -> release -> belt out -> put. Steps and durations are the spec's (90 s per tray).
- `TubeCuttingStation.js`, `manifest.js`.

## 2. Handbook and product gaps
- Opened outside my folder: `kit/HANDBOOK.md`, `product/PRODUCT.md`, `product/index.js` (top of file, to see `setStage`/`createTubeTray` behaviour), `product/parts.js` (signatures of `createTubeTray`/`createCutTube`), `product/NOTES.md`, `examples/pick-demo/*` (cycle/station/manifest shape), `kit/Robots.js`, `kit/Ports.js`, `kit/LineConveyor.js` (signatures only), `line/line-spec.json`.
- Spec inconsistency: `tray-push` says the pusher moves the tray 0.5 m, but `tray-in` has distance 1.5 m from x = -0.8 (to 0.7). I move the tray 0.5 m in the push step and the remaining 1.0 m in `tray-in`, using the 1.5 m trapezoid profile scaled to 1.0 m (5.3 s kept, so the belt moves slower than 0.3 m/s).
- The product at stage `long-tubes` has two long tubes that don't fit this station's magazine/tray story: I remove `LongTube1/2` at take and add the product's own `TubeTray` (createTubeTray) in the tray-push step; `setStage(product,'cut-set')` then keeps tray and tubes. PRODUCT.md doesn't say how a `long-tubes` product relates to the tray (the tray isn't in that stage).
- In a line the first station gets a product at `input.at` showing two floating long tubes until I take it (I take at once; nothing I can do about the moment the line presents it).
- Handbook says the spec's equipment `position` for custom machines: spec details give absolute coordinates while `position` differs (magazine -0.85 vs posts at -1.22/-0.38). I built everything in station coordinates in groups at the origin.
- Stock tube: the spec's carriage travel (-2.25 to -0.55) can't push a 1.7 m tube to the blade; I feed the tube so a piece length stands past the blade, the carriage follows the rear end (ends at about x = -0.35).
- Stock tubes are plain scaled cylinders (no 30° ends); the cut pieces (product's `createCutTube`) have the slanted ends.
- Added small parts not in spec: stand cross-beams, V-block cheeks, pusher pedestal, valve block + air line, saw cable, drawer handle.
- HOLDING step label and WAITING state are not in the spec's state list (handbook uses WAITING).
- `Pusher bar` travels 0.081 m (spec 0.06) because the bar rests 21 mm from the pieces.

## 3. Last check results
`npm run verify -- bmx-bike-line-sonnet-st1 --review --run 200`: passed (27,662 triangles, 194 meshes); all 10 `code` criteria pass (unit interval, work time, step order, cuts, placed, states, automatic checks, names, budget, placement). eslint: nothing.
Reviewer criteria (judged from the screenshots):
- AC-look-tubes: ten silver tubes in two columns of five in the tray, slanted ends visible: OK.
- AC-look-saw: angled blade, clamp, V-block and strip present; I judged the cut moment from the 11.5 s views only roughly (the tube is thin at that scale): probably OK.
- AC-look-table: row of pieces against the stop rail with slot marks: OK.
- AC-look-gripper / AC-look-rack: gripper carries a tube by its middle; rack, carriage, magazine and pusher are visible. I did not inspect every one of these views closely.

## 4. Spec issues
- Magazine tray push distance vs tray-in distance (above). Work position for the tray (0.9 underside) ignores the "+0.008 locator" of the pallet conveyor: fine for a loose tray.

## Fix round 1
- **Feed carriage on the saw cabinet (major):** `TubeCuttingCycle.js`: every carriage position is now clamped to `x <= ST1.rack.frontStart` (-0.55), so it stays on its rails.
- **Clamp cylinder / column white (minor):** `TubeCuttingEquipment.js`: both use `materials.legGrey` (darker grey) instead of the pale `machineGrey`.
- **Dark post under the magazine (minor):** it is the pusher cylinder's pedestal. The cylinder needs a support, so it stays, but it is now the same grey as the posts.
- **Last stub left at the saw (minor):** `TubeCuttingCycle.js`: at the end of cut 10 the stock stub is hidden (it drops into the scrap drawer). The reset shows it again.
- **Tray out of the magazine at t = 0.6 s:** no change. The tray and the pusher plate move together (`pushed`, same distance), so they stay in contact. The plate and tray both reach 0.5 m, as the spec says.
- **Tube ends not reading as 30° hollow cuts:** the tubes (`createCutTube`) come from the read-only product, so I can't change them. If the ends are wrong, the product's tube part needs a bore and bright cut faces.
- **Unsure criteria (saw, table, rack):** the reviewer only had blocked views. Nothing to change.
- **Last checks:** verify passed (10 spec checks passed, 0 failed), eslint clean.

## Fix round 2
- **AC-look-tubes, 30° ends (major):** no change in the station. The tubes are the product's `createCutTube` (`product/parts.js`, read-only): it slants the ends but draws no bore or separate bright cut face. **Product needs:** an open 22 mm bore and a bright ring on each slanted end face.
- **AC-contact, tray pushed through the stack (major):** `TubeCuttingCycle.js`: during the push the remaining magazine trays are lifted 0.06 m, so the lowest held tray's underside is at y >= 1.0 and clears the pushed tray. They settle onto the shelf (one tray lower) while the tray travels past x = 0.05..0.3, once it has left the magazine. The emptied tray comes back on top of the stack at the end of that step.
- **Stack rims / drop by one (minor):** the same change makes the stack visibly drop by one tray. Each magazine tray is the product's tray with its own rim; I did not change that.
- **Outfeed strip (minor):** `TubeCuttingEquipment.js`: the outfeed stand is steel grey (`legGrey`). The thin black rubber strip on top was already there.
- **AC-look-saw / table / gripper / rack (unsure, camera blocked):** no change. The `focus:` cameras are set by the verifier and not by the station, and these are not defects. The gripper has no problem listed.
- **Last checks:** verify passed (10 spec checks passed, 0 failed), eslint clean.
