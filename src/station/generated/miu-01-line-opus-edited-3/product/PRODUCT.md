# Product: MiuCar (MIU 01 toy sports car)

A low, wide two-door toy coupe, 12 × 3.5 × 5 cm (length X × height Y × width Z). It starts as a heap
of gray plastic granulate. It is molded gray, painted red with two white stripes and a white
`MIU 01` on the roof, and gets wheels, windows, lights and a spoiler. Then it goes into a clear box
on a black base, 4 boxes go into a brown carton, and 16 cartons go onto a wrapped wooden pallet. It
rides loose on the belt (no carrier). The scene object of every unit, at every stage, is a group
named **`MiuCar`** (the product's root). All poses below are unturned (yaw 0) unless stated.

## Frames

The frame changes with the stage, as each station spec gives it. +X is always the flow direction
(the car's nose), +Y up, +Z the operator side (the car's left).

- **Car stages** (`raw`, `body`, `painted`, `assembled`): origin at the middle of the car's
  underside, on the belt.
- **`boxed`**: origin at the middle of the box's underside (the black base's bottom), on the belt.
- **`cartoned`**: origin at the middle of the carton's underside, on the belt.
- **`palletized`**: origin at the middle of the pallet's **top deck** (ST6's frame): the pallet
  hangs 0.144 m below the origin.
- **`moved`, `stored`**: origin at the middle of the pallet's **underside** (ST7, ST8).
  `setStage(product, 'moved')` on a palletized product moves its root down 0.144 m along its own Y
  and its contents up, so the load stays where it is in the world. A station that wants the
  underside frame as soon as it takes a palletized pallet calls `setStage(product, 'moved')` then,
  or places the root `PALLET.deckTop` (0.144 m) higher than the pallet's underside.

## Parts, by stage (positions are of each part's origin, in that stage's frame)

**Car** (`raw` has only `Granulate`, a gray cone of pellets, 8 cm across, 2.2 cm high).

- `CarBody` (group, origin at the car's bounding-box centre, `[0, 0.0175, 0]`; at `boxed`
  `[0, 0.0275, 0]`). It holds every other car part, so moving `CarBody` moves the whole car.
  - `Body` (one single mesh, at `CarBody`'s origin, so also `[0, 0.0175, 0]`): shell and underbody in
    one smooth curved piece with rounded edges and no separate cabin. Matte gray at `body`, glossy
    red from `painted` on. The nose is at y 0.022, the hood rises in a curve to a flat roof at 0.035
    (x −0.03 to 0.012), then falls in a fastback tail; the upper body narrows slightly towards the
    roof. Close-fitting wheel arches (0.025 long, 0.0225 high) are cut at x ±0.034.
  - From `painted`: `Stripes` `[0, 0.0335, 0]` (a group of 2 white strips at z ±0.017 that follow
    the body's top from hood over the roof to the rear), `RoofText` `[-0.01, 0.0365, 0]` (a flat sheet of letters on the roof top only, flush like an engraving).
  - From `assembled`: `WindowInsert` `[-0.005, 0.028, 0]`, `WheelFrontNear` `[0.034, 0.011, 0.022]`,
    `WheelFrontFar` `[0.034, 0.011, -0.022]`, `WheelRearNear` `[-0.034, 0.011, 0.022]`,
    `WheelRearFar` `[-0.034, 0.011, -0.022]` (axles along Z), `HeadlightNear` `[0.058, 0.014, 0.016]`,
    `HeadlightFar` `[0.058, 0.014, -0.016]`, `TaillightNear` `[-0.058, 0.014, 0.016]`,
    `TaillightFar` `[-0.058, 0.014, -0.016]`, `Spoiler` `[-0.05, 0.029, 0]`.
  - `CAR_PARTS[id].at` gives each of these in the car frame; `CAR_PARTS[id].size` its size.

**`boxed`:** `BlackBase` `[0, 0.005, 0]` (0.15 × 0.01 × 0.08), `CarBody` `[0, 0.0275, 0]` (the whole
assembled car), `ClearCover` `[0, 0.04, 0]` (0.15 × 0.06 × 0.08, open at the bottom, transparent).

**`cartoned`:** `Carton` `[0, 0.08, 0]` (0.17 × 0.16 × 0.18, brown, black MIU on the sides, four top
flaps, closed), `BoxedCar_1` `[-0.042, 0.038, 0]`, `BoxedCar_2` `[0.042, 0.038, 0]`, `BoxedCar_3`
`[-0.042, 0.108, 0]`, `BoxedCar_4` `[0.042, 0.108, 0]` (each a group with its origin at the box's
centre and the box's 0.15 m long side along its local Z; inside a sealed carton each is drawn as one
plain box), `Tape` `[0, 0.1615, 0]` (0.17 × 0.003 × 0.048 along X).

**`palletized`** (deck-top frame): `WrappedPallet` `[0, -0.144, 0]` (group, origin at the pallet's
underside) holds:
- `Pallet` `[0, -0.072, 0]` (euro pallet 1.2 × 0.144 × 0.8, light wood), holding `WoodPallet`
  (same place).
- `CartonLayer` `[0, 0.08, 0]`, holding `Carton 1` … `Carton 16` (groups at the slots), each
  holding `Carton01` … `Carton16` at the same place: closed taped cartons, 0.18 along X,
  0.16 high, 0.17 along Z. Slot of carton n: `cartonSlot(n)`: x = −0.27, −0.09, 0.09, 0.27
  (n = 1…4 left to right), z = −0.285 (cartons 1–4), −0.095 (5–8), 0.095 (9–12), 0.285 (13–16),
  y = 0.08.
- `StretchFilm` `[0, 0.09, 0]` (clear shell 0.78 × 0.18 × 0.8 from the deck up, no shadow).

**`moved`** (underside frame, same load): `WrappedPallet` `[0, 0, 0]`, `Pallet`/`WoodPallet`
`[0, 0.072, 0]`, `CartonLayer` `[0, 0.224, 0]`, `StretchFilm` `[0, 0.234, 0]`, plus a white
`ShippingLabel` (0.21 × 0.15, "MIU 01 · 64 PCS") on the film's +Z face. **`stored`:** the same plus
a green `StoredTag` ("STORED", 0.3 × 0.16) on top of the film, `[0, 0.327, 0]`.

## How a station uses it

- **Every station:** make stand-alone products with `createProduct({ stage: <the stage it takes>,
  serial })`, and call `setStage(product, <the stage it gives>)` when its work is done.
  `setStage` keeps every part you attached (found by name anywhere under the root) and snaps it to
  its place for the stage, makes the parts still missing, and removes (frees) parts the stage
  doesn't have. Call it once the parts are in place: it may move them by the last millimetre.
- **ST1 (raw → body):** the product arrives as `Granulate`. Make the body with `createCarBody()`
  at the mould, carry it, `product.root.attach(body)` at `[0, 0.0175, 0]`, then
  `setStage(product, 'body')` (removes the granulate).
- **ST2 (body → painted):** `Body` is a mesh: swap its (and its children's) material for the paint
  effect if you like; `setStage(product, 'painted')` gives the red finish and adds `Stripes` and
  `RoofText` (or make them yourself with `createCarPart('Stripes')` / `createCarPart('RoofText')`
  to show them appearing, e.g. by scaling, and attach them).
- **ST3 (painted → assembled):** `createCarPart(id)` for each part (`WindowInsert`, the 4 wheels,
  4 lights, `Spoiler`), carry it, attach it to the product at `CAR_PARTS[id].at`, then
  `setStage(product, 'assembled')` (moves the attached parts into `CarBody`).
- **ST4 (assembled → boxed):** either box the arriving product in place (attach `createBlackBase()`
  and `createClearCover()`, lift `CarBody` onto the base, `setStage(product, 'boxed')`), or build
  a new unit: `createEmptyUnit({ serial, stage: 'assembled' })`, attach a base at `[0, 0.005, 0]`,
  attach the arriving car's `product.root.getObjectByName('CarBody')` at `[0, 0.0275, 0]`, the cover
  at `[0, 0.04, 0]`, `setStage(unit, 'boxed')`; the emptied arriving product is spent (dispose it).
- **ST5 (boxed → cartoned):** `unit = createEmptyUnit({ serial, stage: 'boxed' })`; attach
  `createCarton()` (flaps open) at `CARTON.at`. For each of the 4 boxed products taken:
  `part = toBoxedCar(product, i)` (it takes the product's place in the world, already turned so
  the box looks unchanged; its yaw is then +90° relative to the product), carry it, attach it at
  `CARTON.slots[i - 1]` with rotation (0, 0, 0). `setCartonFlaps(carton, t)` folds the flaps;
  attach `createTape()` at `CARTON.tape.at`; then `setStage(unit, 'cartoned')`.
- **ST6 (cartoned → palletized):** `unit = createEmptyUnit({ serial, stage: 'cartoned' })`; attach
  `createPallet()` at `PALLET.at` (`[0, -0.072, 0]`). For each carton taken:
  `part = toPalletCarton(product, n)` (named `Carton01`…, takes the product's place, turned so it
  looks unchanged), carry it, attach it to the unit at `cartonSlot(n)` with rotation (0, 0, 0).
  `setFilm(unit, t)` grows the film (0…1); then `setStage(unit, 'palletized')`.
- **ST7 (palletized → moved):** carry the product's root (or its `WrappedPallet`); see the frame
  note above. `setStage(product, 'moved')` adds the shipping label. `createWrappedPallet()` makes a
  loose copy (rename it, e.g. `'Waiting pallet 2'`).
- **ST8 (moved → stored):** `setStage(product, 'stored')` when the pallet is set down in its place.

A spent product (its root emptied by `toBoxedCar` or `toPalletCarton`) is never put on: count it
as you see fit and call its `dispose()`.

## Stages

- `raw`: a small gray cone of plastic granulate (`Granulate`).
- `body`: plain matte gray car body (`CarBody` > `Body`), no wheels, windows or writing.
- `painted`: glossy red body with two white `Stripes` and white `RoofText` "MIU 01".
- `assembled`: the finished car: plus black wheels on silver rims, dark windows, white headlights, red taillights, black spoiler.
- `boxed`: the car on a black base under a clear cover (15 × 7 × 8 cm); origin at the box's underside.
- `cartoned`: a sealed brown carton (17 × 16 × 18 cm, black MIU, light-brown tape) holding 4 boxed cars, 2 wide by 2 high.
- `palletized`: a euro pallet with 16 cartons in one 4 × 4 layer in clear stretch film; origin on the pallet's top deck.
- `moved`: the same wrapped pallet with a white shipping label on its front; origin at the pallet's underside.
- `stored`: the same, plus a green STORED tag on top.

## Exports

- `STAGES`: the stage names in order.
- `CAR`: the car's numbers: `size` [0.12, 0.035, 0.05], `bodyAt` (CarBody's place), `shoulder`, `roof`, `cabin`, `wheel` (`radius`, `width`), `colors`.
- `CAR_PARTS`: for each car part id (`Stripes`, `RoofText`, `WindowInsert`, the 4 wheels, 4 lights, `Spoiler`): `{ size, at }`, `at` in the car frame.
- `BOX`: the box's numbers: `size`, `base` and `cover` (`size`, `at`), `carAt` (CarBody's place in the box frame).
- `CARTON`: the carton's numbers: `size`, `at`, `tape` (`size`, `at`), `boxedCar.size`, `slots` (the 4 boxed cars' places).
- `PALLET`: the pallet's numbers: `size`, `deckTop` (0.144), `at` (Pallet's place in the deck frame), `carton.size`, `slotX`, `slotZ`, `cartonY`, `film` (`size`, `at`), `layerAtUnderside`.
- `createCarPart(id)`: one loose car part named `id` (a key of `CAR_PARTS`), at the origin; returns the Object3D.
- `createCarBody(stage)`: one loose `CarBody` group as the car is at `stage` (`'body'` by default; `'painted'`, `'assembled'`); returns the group.
- `createBlackBase()`: one loose `BlackBase` group (origin at its centre).
- `createClearCover()`: one loose `ClearCover` mesh (origin at its centre, open side down).
- `setCartonFlaps(carton, closed)`: folds a `Carton`'s 4 top flaps: 0 splayed open, 1 shut.
- `createCarton()`: one loose `Carton` group (origin at its centre), flaps open.
- `createTape()`: one loose `Tape` mesh (origin at its centre, along X).
- `toBoxedCar(product, index)`: turns a boxed product into the loose part `BoxedCar_<index>` in its place; returns the part; the product is spent.
- `createBoxedCar(index)`: one fresh loose `BoxedCar_<index>` (a whole boxed car, origin at the box's centre, long side along Z).
- `createPallet()`: one loose `Pallet` group (origin at its centre, holds `WoodPallet`).
- `toPalletCarton(product, index)`: turns a cartoned product into the loose part `Carton<NN>` (e.g. `Carton01`) in its place; returns the part; the product is spent.
- `createPalletCarton(index)`: one fresh loose closed `Carton<NN>` (origin at its centre, 0.18 along X).
- `cartonSlot(index)`: carton `index`'s (1…16) centre in the palletized (deck-top) frame, a `THREE.Vector3`.
- `setFilm(product, amount)`: grows the pallet's `StretchFilm` from the bottom, 0…1; makes it if missing.
- `setStage(product, stage)`: makes the product look as it does at `stage` (see above) and sets `product.stage`.
- `partPoint(product, id)`: where part `id`'s origin is now in the product frame (`THREE.Vector3`), or null.
- `createEmptyUnit({ serial, stage })`: a port product with an empty `MiuCar` root, at `stage`, for building a new unit (box, carton, pallet).
- `createWrappedPallet()`: one loose, fully loaded `WrappedPallet` group (origin at the pallet's underside).
- `createProduct({ stage, serial })`: a new product at `stage`, numbered `serial`, as a port product `{ root, serial, stage, data, dispose() }`.
