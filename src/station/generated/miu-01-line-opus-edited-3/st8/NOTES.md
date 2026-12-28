# ST8 · Storage area — build notes

## 1. What I built

- `StorageDefinition.js`: numbers only: footprint, ports, the 8 places (centres, outline, strips,
  plates), the jack (park place, fork sizes, lift), step timings (12 / 6 / 12 s), monitor and sign
  placement, states and their colours, `placeCenter(n)`.
- `StorageEquipment.js`: materials (kit + fork steel, jack blue, 8 number-plate textures);
  `StoragePlaces` (8 groups `Place n`, 4 yellow 0.05 × 0.004 strips each, a black 0.15 m plate with a
  white number at the front-left corner inside the outline); `PalletJack` (two rounded forks, load
  wheels under the tips, blue chassis, handle rod with grip bar, steering wheels; the forks, chassis
  and handle sit in `Jack lift`, which rises 0.115 m to carry); kit `StationBase`, `StationSign`,
  `StatusMonitor` (draws the spec's panel rows and bar; it is passed as the controller's
  `controlPanel`, since the spec has no HMI).
- `StorageCycle.js`: `plan()` → FULL hold (8 taken) / WAITING (no pallet) / take a `moved` product
  and queue `Pallet jack bringing pallet` (INFEED, 12 s: aisle along z = 1.54, then forward, one
  smoothed path so each trip takes 12 s whatever the place), `Setting pallet down in free place`
  (STORING, 6 s, forks and pallet lower 0.1 m; `setStage(product, 'stored')` at the end),
  `Pallet jack leaving` (OUTPUT, 12 s, the same path back; `completed`, `free`, `cars` count up at
  the end). Places fill 1…8 (back row first). `rejects` exists and stays 0.
- `StorageStation.js`, `manifest.js` (id `miu-01-line-opus-st8`, no `line` field).

## 2. Handbook and product gaps

- **A terminal station that keeps its products has no kit support.** Rule: every product must be
  put out or counted as a reject for the line to finish; but ST8's pallets must stay on the floor
  until the end of the shift, and the last station's `output.put` disposes what it gets (I opened
  `kit/Line.js` `connectPorts()` and `kit/Ports.js` to see what `put` does for the last station).
  My workaround: the stored pallet stays (owned by the station, disposed in `reset()`), and the
  station puts a *receipt* through `ports.output.put`: `productHandle` of an empty group
  `Stored receipt <serial>` with the pallet's serial, stage and data. The line counts it as completed
  and disposes the empty group. A kit notion such as `output.keep(product)` or a "sink" flag would
  be cleaner.
- **More than 8 pallets in a line** would hold ST7 for ever (FULL, nothing taken). With runSize 340
  cars → at most 5 pallets, so it does not happen in this line; the spec says FULL, so I kept it.
- **`StationController` needs `controlPanel`**, but the spec has no control panel. I passed the
  status monitor (it has `update(status)`). The handbook could say that any `{ update(status) }`
  will do.
- **Number plates "inside the outline" are under the pallet.** The outline's inside is 1.2 × 0.8,
  exactly the pallet, so the plate (and the strips' inner edges) are covered by a stored pallet.
  I kept the spec's place and stand the pallet on the 4 mm markings: set-down pallets have their
  root at y = 0.005 (not 0) so nothing clips. Part placement is measured in the product frame, so
  this is unaffected.
- **Fork geometry vs. the product's pallet:** the product's pallet has three bottom boards along X
  (y 0–0.022) at z = −0.35, 0, 0.35; forks entering along Z (as the spec says, from the long side)
  pass through them while lowered (hidden under the deck). The forks rise 0.115 m (fork top meets the
  stringer bottom when the pallet is 0.1 m up); the spec gives only the pallet's 0.1 m lift.
- **PRODUCT.md vs. this spec, sizes:** PRODUCT.md gives the film as 0.78 × 0.18 × 0.8 and the cartons
  0.18 along X × 0.17 along Z (layer 0.72 × 0.68); the spec says film 0.7 × 0.18 × 0.74 and layer
  0.68 × 0.72. I use the product as it is (it is the line's) and only its positions, which agree.
- PRODUCT.md was enough to use the product: `createProduct({ stage: 'moved' })` and
  `setStage(product, 'stored')` gave the right parts and the StoredTag. I grepped
  `product/index.js` only for the pallet's board layout (fork clearance), not for its API.
- The jack drives sideways along the aisle (no turning), as the spec's path implies; a real jack
  would turn. Not modelled: steering.
- verify prints "WoodPallet / CartonLayer / StretchFilm is not handled here" warnings for
  AC-placement (the parts are `handledHere: false`); the criterion still passes.

- **Thin floor markings vanish at a distance.** The kit slab's `floor` material has a polygon
  offset (−1/−1), which beat my 4 mm strips in the far iso view (outlines invisible). My marking
  and plate materials get a stronger offset (−3/−3). The handbook (section 11) mentions the slab's
  offset but not that a station's own floor markings need one too.
- Colours I chose (spec names none): forks steel grey, chassis blue (spec says blue), outlines a
  yellow of my own (`placeLine`, close to `safetyYellow`), plates black with white numbers.

## 3. Last check results (last run: `npm run verify -- miu-01-line-opus-st8`, plus one `--review`)

- Automatic checks: pass (18,740 triangles / 258 meshes at the busiest moment of 60 s; 8 pallets
  would add about 5 × 220 triangles). `npx eslint` on the folder: clean.
- Code criteria, all pass: AC-unit-interval (30.00 s), AC-store-time (6.00 s), AC-order,
  AC-set-down, AC-states, AC-automatic, AC-names, AC-budget, AC-placement (0.0 mm). Verify warns
  "… is not handled here" for the three AC-placement parts (they are `handledHere: false`).
- Reviewer criteria, my verdicts:
  - AC-look-places: **pass** (after the polygon-offset fix): two neat rows of four outlines with
    numbers 1–8; stored pallets stand squarely inside places 1 and 2.
  - AC-look-pallet: **pass**: light wood pallet, 4×4 brown cartons with black MIU, clear film with
    the letters visible through it, shipping label, green STORED tag once stored.
  - AC-look-jack: **pass**: pallet carried on the raised forks 0.1 m up, handle upright, lowered
    squarely into place 1; back row fills first so no pallet is passed through. (Forks run through
    the pallet's hidden bottom boards while lowered: see section 2.)
  - AC-look-monitor: **pass**: shows Unit, Jack, Pallets stored n / 8, Cars stored, and a bar;
    counts up at the end of each jack-out (0 at t = 20, 1 / 8 and 64 at t = 50).

## 4. Spec issues

- The outline's inside (1.3 − 2 × 0.05 = 1.2 × 0.8) equals the pallet, so "0.05 m to spare on each
  side" holds only to the outline's outer edge, and the number plate "inside the outline" ends up
  under a stored pallet (hidden once the place is taken).
- Forks entering from the long side cross the euro pallet's bottom boards (the product's pallet
  has them along X); a real jack would enter from the short side or the pallet would be turned.
- Film and carton-layer sizes differ from PRODUCT.md (section 2).
- "Nothing leaves" conflicts with the line's rule that every unit be put out or rejected; resolved
  with the receipt (section 2). Port heights 0.9 m are notional (no belt), as the spec says.
- The jack drives sideways along the aisle without turning (the spec's path implies it).
