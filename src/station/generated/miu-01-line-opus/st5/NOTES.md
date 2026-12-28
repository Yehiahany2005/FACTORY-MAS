# NOTES: ST5 · Carton packing (miu-01-line-opus-st5)

## 1. What I built

- `CartonPackingDefinition.js`: every number (bounds, ports, belt stops, gantry, folder, sealer,
  timings that add up to the spec's 180 s), the states and their colours.
- `CartonPackingEquipment.js`: materials; the custom machines `CartonErector` (cabinet, magazine of
  flat blanks, pick arm with vacuum cups, forming frame, pusher with a telescopic rod, control box
  with lamp), `CartonTransfer`, `FlapFolder` (end paddles that slide in, side arms that pivot in),
  `CartonSealer` (housings with pressing rollers, top beam, `Tape head` with tape roll, applicator
  roller and cutter); the kit belts `InfeedBelt` (with stop bar) and `CartonBelt` (rear rail cut
  between x ±0.15), the `PackGantry`, base, sign, panel, stack light. `buildCartonPacking()`.
- `CartonPackingCycle.js`: the process around the ports (see below).
- `CartonPackingStation.js`, `manifest.js`.

Process per carton: erect (20 s, 6 sub-steps: blank picked by the arm, carried, opened into the
carton in the forming frame, bottom locked, pushed onto the belt, pusher back) → gather 4 boxed
cars (WAITING_BOXES; each one taken from the input port rides in from the input edge to its
gathering place 0.55 m upstream of its pick place) → index (4.3 s) → hold (2 s) → 4 × pick & place
(3.2 s each) → rise + home (1.5 s) → to folder (5.3) → fold (6) → to sealer (3.3) → tape (9) →
release to x = 2.0 (2.3) → hand on (or HOLDING).

## 2. Handbook and product gaps

- **Merging 4 products into 1 is not covered by the kit or handbook.** The line counts a run
  finished when `completed + rejected ≥ runSize`, counting released *cars*. ST5 takes 4 products and
  puts out 1, so I add 3 to `status.rejects` for every carton handed on (the line reads only
  `rejects`). They are not real rejects; the kit should have a `merged` counter. ST6 (16 → 1) has
  the same problem. Also a run of 340 cars gives 85 cartons, 5.3 pallets: ST6 would wait for ever
  for the 6th pallet's cartons — the line's run can't finish as specified.
- Files opened outside my folder: `kit/Ports.js` (standAlonePorts' code), `kit/Line.js` (how it
  counts finished runs / rejects, how it replaces ports), `kit/LineConveyor.js` (rail names and
  sizes, to cut the rear rail), `kit/Robots.js` (gantry reach check), `product/index.js`
  (`setCartonFlaps`, `createCarton`, `toBoxedCar`, `shapeCartoned`: what setStage does to my parts),
  `product/NOTES.md`.
- `PRODUCT.md` doesn't say that `toBoxedCar` must be called while the product root is in the
  scene (it uses `root.parent.attach`); I call it at the pick, when it is.
- The input port's `at` (−1.05) is where the *first* box stops, but 4 boxes per carton queue
  behind it. I attach each taken product at the input edge (x −2.28, its rear end on the edge) and
  ride it to its gathering place.
- Stand-alone vs line: I detect stand-alone by `this.ports === this.ownPorts` (the line replaces
  `cycle.ports`). Alone, the station paces the 4 arrivals over the spec's 113.5 s; in a line the wait
  is the real one. The handbook doesn't say how a station should time a "wait" step alone.
- `product.data.reject` is ignored: the spec has no reject path (scrapRate 0).
- The flap names inside `Carton` are not in PRODUCT.md, so I fold all four with
  `setCartonFlaps(t)` while the paddles and then the arms move (0→1 over 4.5 s).

## 3. Spec issues

- **Index distance:** the spec indexes 0.8 m, but boxes 0.8 m upstream of x −1.65 would stand at
  −2.45, outside the footprint. I gather them 0.55 m upstream and index 0.55 m in the spec's 4.3 s
  (belt at 0.1375 m/s).
- **openGap 0.16** gives 0.184 m across the fingers, more than the carton's 0.176 m inside (spec
  A-grip-fit). I open to 0.152 (0.176 m) so the fingers don't cut the carton walls.
- The pusher: no drive is specified; I used a telescopic rod straight behind the plate (anything
  beside it would cross the forming frame).

## 4. Last check results

`npm run verify -- miu-01-line-opus-st5 --review --run 185` (and `--run 400`): **passed**, all
automatic checks clean, 32,942 triangles / 314 meshes at peak. All 10 `code` criteria pass:
unit interval 180.0 s, work time 37.9 s, step order, boxes 4, sealed 1, all 7 states, automatic
checks, object names, budget, placement (0.0 mm). `npx eslint` reports nothing.

Reviewer criteria (my verdict from the screenshots):
- AC-look-erector: **pass** — stack of blanks between guide plates, forming frame, pusher; the
  open brown carton with splayed flaps sits in the frame (t 8) and is pushed onto the belt (t 18).
  The pick arm is simple (swings on its pivot, carries the blank).
- AC-look-grid: **pass** — 2 × 2 clear boxes on black bases with red cars visible inside the open
  carton (t 153.5). After sealing the product draws them as plain boxes (not visible anyway).
- AC-look-gripper: **pass** — fingers close across the box's 0.15 m length (yaw 90° on the belt,
  0° in the carton), carry at 1.18 m above the splayed flaps; opened to 0.152 the fingers fit the
  carton's inside (see section 3).
- AC-look-sealed: **pass** — closed carton, light-brown tape along the top seam, black MIU readable
  on the sides (t 179.5).
- AC-look-sealer: **pass** — tape head with roll and applicator roller over the carton between the
  blue housings, tape growing behind the applicator (t 173.5–175.5).

Not tested: the station inside the real line (only stand-alone verify was run).
