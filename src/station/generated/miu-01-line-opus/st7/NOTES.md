# ST7 · Pallet transport: build notes

## 1. What I built

- `PalletTransportDefinition.js`: all numbers (bounds, ports, out-stand, drop place, aisle, jack,
  pallet heights, timings) and the state names/colours.
- `PalletTransportEquipment.js`: station materials; floor markings (two yellow aisle lines, three
  white +X arrows on z = 0, three −X arrows on the return lane); `OutStand` (two roller lanes with
  instanced rollers, side plates, stop pins, 'ST6 OUT' plate); `DropZone` (grey textured fill with
  'ST8 DROP', yellow border); `PalletJack` (`JackForks` group that rises, blue body, pump, wheels,
  `Drawbar` with cross handle and grips, `OperatorPad` with 'OPERATOR' and stripes); sign;
  `StatusMonitor`. `buildPalletTransport()` returns the parts.
- `PalletTransportCycle.js`: ports-driven cycle. Pickup batch (to pallet 14 s, raise 6 s) then
  delivery batch (drive 150 s, lower 6 s, back out 4 s, walk back 120 s), then hand-on at the
  output port (counts `completed`). The out-stand holds up to 2 pallets taken from the input;
  waiting pallets roll forward behind the leaving one, a new one joins when its place is free.
- `PalletTransportStation.js`, `manifest.js`: standard.

## 2. Handbook and product gaps

- **Pallet size clash (biggest one).** The spec's pallet is 0.72 × 0.1 × 0.68 (runners, forks
  rise 0.115 m, two places 0.8 m apart on a 1.7 m out-stand, a 1.0 × 1.0 drop place). The line's
  product (PRODUCT.md / product NOTES.md) is a 1.2 × 0.144 × 0.8 euro pallet (bottom boards,
  blocks 0.022–0.1, stringer boards from 0.1). Product NOTES.md says "ST7's builder must use
  PALLET". Changes I made (smallest that work):
  - Out-stand lanes run x −7.98 … −5.56 (2.42 m, 24 rollers each) instead of −7.5 … −5.8; the
    places are x −6.2 (front, = port) and −7.39 (rear); the stop pins at x −5.58.
  - Forks rise 0.145 m (not 0.115): the forks touch the stringers (pallet underside + 0.1) and must
    lift the underside from 0.06 to 0.10 to clear the 0.09 m pin tops. The pallet only starts to
    move once the forks reach it (and on lowering it touches down before the forks are fully down).
  - Pallet origin = jack origin − 0.725 m along X (not −0.425), so the 1.2 m pallet ends 2.5 cm
    before the jack body. The forks keep the spec's 0.65 m length; they reach 2.5 cm past the
    pallet's centre. Longer forks would push the backed-out jack outside the footprint.
  - Jack at pickup x = −5.475, at the drop x = 6.225 (still an 11.7 m drive), backs out to
    x = 6.9 (not 6.64) so the fork tips clear the pallet end at 6.1.
  - Drop place 1.4 × 1.0 m (not 1.0 × 1.0) so the 1.2 m pallet stands inside it.
  - Return lane at z = 0.70 (not 0.66): the euro pallet is 0.8 wide (edge z 0.40) and the jack's
    wheels reach 0.27 from its centre line, so at 0.66 they would brush the set-down pallet.
- **Frames:** the product's `palletized` frame is on the deck top (0.144 above the underside);
  I place the root `deckTop` higher while palletized and call `setStage(product, 'moved')` when
  the pallet is set down (it moves the root down, keeping the world position).
- **No control panel** at this station (spec A-controls), but `StationController` needs
  `parts.controlPanel` with `update(status)`: I pass an adapter whose root is the monitor's.
  The handbook doesn't say what a station without a control panel should do.
- **Stack light:** the spec says "not used", so the station has none. The sim driver calls
  `parts.stackLight?.set('alarm')` (optional chaining, so this is safe).
- **New pallet arriving during the drive** (standalone): the handbook says take only in `plan()`.
  I split the trip into two batches (pickup, then delivery) so that `plan()` takes the new pallet
  before the drive; it is attached during the drive once its place is free. The handbook says
  "queue the steps of a product's work together" — the trip is in two batches, which I think is
  fine for the sim (each step keeps its spec state).
- Hand-on: the pallet is put to the output after the walk back (where the spec counts the unit),
  so in a line ST8 only gets the pallet 120 s after it was set down. The spec's handshake
  ("sets it down only when ST8 takes it") doesn't fit a port that is put once; HOLDING is shown
  before the put when `output.ready()` is false.
- Files opened outside my folder: `product/index.js` (PALLET numbers and pallet board layout,
  which PRODUCT.md leaves out: block/stringer heights are needed for the fork lift),
  `product/NOTES.md`, `kit/StationController.js` (what `controlPanel` must be),
  `kit/Motion.js` (trapezoid formula), `kit/Ports.js`, `scripts/verify-station.mjs` and
  `src/verify/SpecChecks.js` (how long the acceptance run is, for a 300 s trip).

## 3. Last check results

`npm run verify -- miu-01-line-opus-st7 --review` (software renderer): **passed**, all
automatic checks; 33,596 triangles, 272 meshes. `npx eslint` on the folder: clean.

Code criteria: 9 passed, 0 failed (AC-unit-interval, AC-drive-time, AC-order, AC-delivered,
AC-loaded, AC-states, AC-automatic, AC-names, AC-budget). Warning only: `stalled` for the
150 s "Driving pallet to storage" step. The spec wants that duration.

My verdicts on the reviewer criteria, from the review screenshots:
- AC-look-pallet: **pass**. 16 brown cartons with black MIU letters and light tape in a 4×4 layer,
  clear film, light-wood pallet. The pallet is the product's 1.2 m euro pallet, so the load
  covers only its middle.
- AC-carried: **pass**. The pallet is lifted clear (underside 0.10) on the forks, and the
  OPERATOR pad trails behind the handle.
- AC-set-down: **pass**. The pallet stands centred in the yellow-bordered drop place, and at
  185 s the forks have backed out. The 'ST8 DROP' corner text is mostly hidden under the pallet.
- AC-return-empty: **pass**. At 220 s and 270 s the empty jack runs in the z = 0.70 side lane, past
  the set-down pallet.
- AC-out-stand: **pass**. Two pallets on the roller lanes, with yellow stop pins at the front end
  and the 'ST6 OUT' plate.
- AC-markings: **pass**. The aisle edge lines, 3 + 3 arrows and the drop place are marked.

## 4. Spec issues

- The pallet sizes (see 2) don't match the line's product.
- Status monitor text looks fine but small at the default views (canvas-drawn).
- The spec's `stalled` warning can't be avoided: a 150 s step is what it asks for.
- Spec gives `waiting` values per step; I compute them from the real out-stand (same values
  alone).
