# ST6 · Palletizing — build notes

## 1. What I built

- `PalletizingDefinition.js`: every number (footprint, ports, belt, queue, pallet heights,
  magazine, rollers, arm, grip, clearY, wrapper, out-stand, timings) and the state names/colours.
- `PalletizingEquipment.js`: materials; `CartonBelt` (kit line conveyor −1.9 → −0.75, 0.22 wide,
  0.9 m) with a yellow `End stop`; `PalletMagazine` (4 yellow posts, roller bed, pusher plate with
  a telescopic ram and its cylinder/air line, `Spare pallet 1–4` from the product's
  `createPallet()`, renamed); `PalletConveyor` (14 rollers that turn, rails, legs, feet, drive);
  `PalletArm` (kit six-axis arm, gripper renamed `CartonGripper`); `StretchWrapper` (pedestal,
  turning `Turntable` with chain strips, mast + plate + cap + guide rail + label, control box with
  a green lamp and cable, `Film carriage` with motor, `Film roll` and pre-stretch roller);
  `OutStand` (2 rails, 25 rollers, legs, yellow outline + number per place, `WORKER` marking);
  sign, HMI, stack light.
- `PalletizingCycle.js`: ports-based process (see below). `PalletizingStation.js`, `manifest.js`.

Process: `plan()` hands on a finished pallet first (HOLDING if `output.ready()` is false), then
takes cartons one at a time until 16 are queued (each take = one INFEED step of 670.2/16 s,
labelled `Waiting for 16 cartons (n/16 in)`; WAITING 0.5 s when `take()` is null). Each carton is
turned into `Carton<NN>` with `toPalletCarton` at once and the spent cartoned product disposed.
5 cartons queue visibly on the belt (x = −0.85 … −1.65); the rest are kept hidden (they stand for
cartons on ST5's accumulating belt upstream) and appear at the tail as the queue moves up. Then:
pallet in (12 s: pusher 65 %, return + stack drop 35 %) → 16 × `queuePickPlace` (3.2 s each; the
queue moves up one place during each `Transferring` step) → arm rise 0.6 s + home 1.0 s (both
labelled `Arm returning home`) → rollers to the wrapper (trapezoid 1.5 m, 11 s) → wrap in three
WRAPPING steps (30 + 80 + 30 s, labels start with `Stretch wrapping the load`; 12 turns, film 0→1
via `setFilm`, carriage low → spiral up → high; `setStage(unit,'palletized')` at the end) → turn
90° and release (4 s) → to the out-stand (1.35 m, 10 s) → counted as handed on.

Alone, I replaced the stand-alone `output` (after `standAlonePorts`) with one that keeps the
pallet on the out-stand: at the next turn-release the pallet on place 1 slides to place 2 and the
one on place 2 (the oldest, when a third comes) is disposed — as `connections.standAlone` says.
In a line the line replaces this port. `status.rejects` is always 0 (the spec has no rejects).

## 2. Handbook and product gaps

- Files opened outside my folder: `kit/Line.js` (how a line counts finished/rejected units, and
  what the ports do), `kit/Ports.js`, `kit/LineConveyor.js` (signature), `kit/Motion.js`
  (queueToolMove), `product/index.js` (`toPalletCarton`, `createPallet`, `setFilm`, `setStage`
  to see what they do with frames/rotation), `src/verify/SpecChecks.js` (does `stepOrder` match
  substrings? yes, `includes`), `line/line-spec.json` (run size, buffers).
- **Merging units vs. the line's finish rule (big gap):** `Line.js` finishes when
  `completed + rejected >= runSize` with `runSize` counted in *released bodies* (340). ST5 makes
  1 carton from 4 boxed cars and ST6 1 pallet from 16 cartons, so the line can never reach 340
  (≈5 pallets come out). Neither the handbook nor PRODUCT.md says how a merging station counts
  the products it consumes ("count it as you see fit"). I did **not** count consumed cartons as
  rejects (they are not rejects). Also 340 bodies = 85 cartons = 5 pallets + 5 cartons, so the
  last 5 cartons wait at ST6 for ever. The line needs a notion of "consumed" units.
- The handbook has no way for a station to ask "are 16 products available?" (the spec's
  handshake). I take cartons as they come and count them; physically they then sit in my queue.
- In a line, a carton taken at the input point (−0.85) is re-placed at the belt entry (−1.8) and
  rides to its queue place — a visible jump back; and toPalletCarton turns it so its 0.18 side is
  along X (the spec's pose), a 90° snap from how ST5 sends it.
- The hand-on of a pallet whose output port is at belt height 0.9 m while the pallet stands on a
  0.35 m out-stand: the handbook only covers products on the belt. I keep the pallet at its real
  height (deck top 0.494); what the line does with it then is the line's business.
- Handbook gives no way to animate other objects during a recipe step; I wrap `cycle.queue` to add
  an extra onUpdate to the `Transferring <name>` step (queue advance during the transfer).
- Guessed: colours of the wrapper label/film roll; wrap split 30/80/30 s; 12 turntable turns.

## 3. Last check results

`npm run verify -- miu-01-line-opus-st6 --run 1850 --review`: **passed**, 32,426 triangles,
401 meshes. Code criteria 9/9 pass (unit interval, work time, build order, cartons, states,
automatic, names, budget, placement). Warnings: `stalled` for the 80 s wrap step (by design, the
spec's 140 s step).

Reviewer verdicts (from the `--review` screenshots and an extra `top` at 1000 s):

- AC-layer: **pass** — neat 4×4 grid, same way round, flat on the pallet (t 735.5 focus).
- AC-film: **pass, weakly** — the black MIU letters read clearly, but the product's film material
  (opacity 0.22, product file) is very faint; the wrap is hard to see at all. A product matter.
- AC-wrapper: **pass** — turntable with chain strips, blue mast, carriage with roll and pre-stretch
  roller, film grows while the table turns. No film web from roll to load is drawn (not built).
- AC-no-clipping: **pass, as far as the views show** — fingers open at 0.182 straddle the 0.17
  carton across Z, finger bottoms stay above the rails (0.94) and the end stop; the views are
  too far to judge for certain. Clearance to neighbours in the layer is only 2 mm (spec pitch).
- AC-pallet-feed: **pass** — stack in the magazine, pusher drives the lowest pallet onto the rollers.
- AC-outstand: **pass** — top view at 1000 s: pallet turned 90° inside marked place 1; place 2
  marked and numbered.

## 4. Spec issues (smallest changes made)

- `travelHeight` 0.506 → clearY 1.0 m: the carton hanging 0.08 m below the tool would sweep
  through the end stop (top 0.96) and the belt rails (0.94). I use clearY = 1.08 m.
- Magazine posts at x = ±0.57 stand inside the 1.2 m pallet (x ±0.6): moved to x = ±0.63 so the
  lowest pallet slides out between them.
- Pusher plate at z = 1.55 overlaps the pallet (edge at 1.6): placed at z = 1.63; pushed 1.2 m it
  ends just behind the pallet's edge. Its drive (not in the spec) is a telescopic ram from a
  cylinder behind the magazine, at the plate's height, under the stack.
- Out-stand floor marking "0.5 m beyond the stand edge on the operator side" was unclear: drawn as
  an outline round each place plus place numbers, and `WORKER` at z = 1.95.
- The pallet's out-stand height (0.35) and the output port's (0.9) differ (spec says so; noted).

## Fix round 1 (line review)

No code changed. Every problem in the review lies in the line spec or in line-level geometry, which is read-only here.

- **Belt 6→7 (major).** Every belt is generated from the line spec's single `belt` entry (0.22 m wide, 0.9 m high, `line/line-spec.json`, decision `beltSize`). A 1.2 m wrapped pallet standing at 0.35 m cannot ride that belt. The line needs a separate pallet-conveyor size for Belt 6→7: about 1.3 m wide, at ST6's roller-conveyor height of 0.35 m, running from the end of ST6's roller conveyor to the start of ST7's input. I can't fix this inside ST6 without moving the port, and the port has to stay at 0.9 m as the spec says.
- **Belt 7→8 (major).** ST7 and ST8 move pallets on the floor by pallet jack, and both ports are only notional points at 0.9 m (st7/st8 spec `layout.ports`). The line should hand over at floor level, either as a marked lane or as a pallet conveyor. This needs a line-spec change, not a station change.
- **ST3/ST4 HMI hiding Belt 2→3 and 3→4 (minor).** Not changed. It comes from the focus camera position and the HMI placement given by those stations' specs. It doesn't show a defect in the stations.
- **ST5–ST6 gap of about 5 m (minor).** Not changed. The gap comes from the line layout and from Belt 5→6, which is sized to hold 32 cartons (6.4 m, decision `bufferBelts`). So it is a buffer belt by spec.
- **Unsure verdicts** (flow, belts 1–5, contact). No problem was named, so nothing was changed.

Check results: no files were changed, so the last passing run (`/review/checks.json`, passed: true, no problems or console errors) still stands.
