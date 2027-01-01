# Product: BMX bike

A small, low BMX bike with 20-inch wheels, 1.5 m long, 0.95 m high, 0.72 m wide (`SIZE`). It is built up in six stages from raw tubes to a tested bike. The unit's scene object is named `BmxBike`; every part is a **direct child** of it, named by its id. `createProduct` and `setStage` give each stage exactly the parts listed below. Colours: frame and fork glossy red `#d4141c` or glossy blue `#1f4fd1` (`product.data.colour`, `'red'` or `'blue'`; bare steel silver `#b8bcc2`), tyres/rims/pedals/seat/bars black, grips red, chain silver, test light green.

**Product frame, per stage** (the stations' frames disagree, so the frame follows the stage; +X is the front of the bike and the flow, +Y up, Z across):

- `long-tubes`, `cut-set`: the **tray frame**: origin at the middle of the tray's underside, on the belt.
- `welded`, `painted`: the **hook frame**: origin at the hook point, the middle of the top tube. The frame hangs below it.
- `assembled`, `tested`: the **bike frame**: origin on the ground under the bottom bracket, at the height where the wheels touch the ground (bottom bracket at y = 0.27, wheel centres at x = ±0.5, y = 0.254).

A station moves `product.root` itself (position / yaw) to put the frame where it wants; the parts' positions below are in the root's frame.

**Where the hook holds it.** `product.data.hook` is the point of the root's frame that hangs in the hook at the present stage (`HOOK_POINT`: the origin when welded or painted, [0.04, 0.58, 0] when assembled or tested). The line's overhead rail and the stations' hooks (`kit/Overhead.js`) use it, at 1.8 m above the floor.

## Parts by stage

- `long-tubes`: `LongTube1` (1.45 m) and `LongTube2` (1.5 m), two long silver tubes lying along X on the belt, at z = -0.1 and +0.1, y = 0.014.
- `cut-set`: `TubeTray` (grey open tray 0.8 × 0.1 × 0.4, origin its underside middle) and the bike's own ten silver frame tubes, 32 mm across, with 30° cut ends, lying flat in it in seven rows: `TopTube`, `DownTube`, `SeatTube`, `HeadTube`, `ChainStayL`, `ChainStayR`, `SeatStayL`, `SeatStayR`, `ForkLegL`, `ForkLegR`. `CUT_TUBES[i]` gives each tube's `length`, its place in the tray (`at`) and its place in the frame (`inFrame: { at, angle }`): the tubes that are cut are the tubes that are welded.
- `welded`, `painted`: one part `FrameFork`, the whole welded frame and fork. Its origin is at `HOOK_FRAME.at` = [0, -0.13, 0]; top tube at root y = 0 (the hook point). Silver when welded, glossy blue or red (`data.colour`) when painted. Its material is the unit's own: `setPaint` changes it.
- `assembled`: `PaintedFrame` (blue or red frame and fork as `data.colour`, origin the bottom bracket, at [0, 0.27, 0]), `RearWheel` [-0.5, 0.254, 0], `FrontWheel` [0.5, 0.254, 0] (origin the hub; they turn about Z; black tyre and rim, silver spokes, axle and nuts), `LeftPedal` [0.1, 0.27, 0.175], `RightPedal` [-0.1, 0.27, -0.175] (with crank arms, level), `Chain` [-0.25, 0.27, -0.08], `RearBrake` [-0.317, 0.497, 0] on the seat stays' bridge, `FrontBrake` [0.46, 0.545, 0] on the fork crown, `Seat` [-0.2, 0.57, 0] (origin the post's bottom) and `Handlebar` [0.405, 0.675, 0] yaw 90 (origin the stem's bottom; levers and grips on it). All poses are in `BIKE.parts`. The hook is not part of the bike: it belongs to the line and the stations.
- `tested`: the same parts as `assembled`, plus `PassTag`, a glowing green tag hanging at [0.1, 0.5, 0.032]. The bike stands on its wheels.

**Spec names that differ between stations.** The test station's names map onto the assembled bike's: its `BikeFrame` is `PaintedFrame`; `Handlebars` is `Handlebar` (levers, grips included); `Pedals and cranks` are `LeftPedal` + `RightPedal`; `Brakes` are `RearBrake` + `FrontBrake`. `FrontWheel`, `RearWheel`, `Seat` and `Chain` are the same. The welding station uses the very tubes of the cutting station, and two small turned parts (`SMALL_PARTS`: `BracketShell`, `ForkCrown`).

## How a station works with it

- Cutting: `createProduct({ stage: 'long-tubes', serial })`. For each tube it cuts, `createCutTube(id)` makes a loose tube; attach it at its pose. When done: `setStage(product, 'cut-set')` (parts already there stay, so tubes it attached are kept; missing ones and the tray are added; long tubes go).
- Welding: takes `cut-set`. It takes the ten tubes themselves out of the tray, and makes the two small parts with `createSmallPart(id)`; each goes to its `inFrame` pose. `JOINTS` lists the six joints with the points a bead goes on (`createBead`). Finish with `setStage(product, 'welded')`: all tubes, tray and loose bits are removed and `FrameFork` appears in the same place.
- Painting: the booth sets the unit's colour with `setColour(product, 'blue' | 'red')` (booth A blue, booth B red); `setPaint(product, t)` with t from 0 to 1 blends `FrameFork` from silver to that colour (and glossy); `setStage(product, 'painted')` sets it fully coloured. The colour stays in `product.data.colour` at every later stage.
- Assembly: takes `painted`. It brings `createPaintedFrame(product.data.colour)`, `createWheel('RearWheel' | 'FrontWheel')`, `createPedal('LeftPedal' | 'RightPedal')`, `createChain()`, `createBrake('RearBrake' | 'FrontBrake')`, `createSeat()` and `createHandlebar()`, loose and named by id, each at its own origin; the station attaches them at the `BIKE.parts` poses (after `removePart(product, 'FrameFork')`, and attaching its own `PaintedFrame`), then `setStage(product, 'assembled')` (it keeps what is there).
- Testing: `setStage(product, 'tested')` when the bike has passed.

## Stages

- `long-tubes`: two long silver steel tubes lying on the belt.
- `cut-set`: ten short silver tubes with angled ends lying flat in a grey tray.
- `welded`: one bare silver welded frame and fork, hanging at the hook point.
- `painted`: the same frame and fork, glossy bright blue (booth A) or red (booth B).
- `assembled`: the complete bike (wheels, handlebar, seat, pedals, chain, brakes).
- `tested`: the same bike on its wheels, with a glowing green pass tag.

## Exports

- `PRODUCT_ID`: `'BmxBike'`, the root group's name.
- `STAGES`: the stage names in order.
- `SIZE`: the bike's size [1.5, 0.95, 0.72].
- `PAINT_COLORS`: `{ blue, red }`, the hex colours of the two paints.
- `BIKE`: the assembled bike's numbers: `bottomBracket`, `wheelY`, `wheelX` and `parts[name] = { at, yaw }` for each part of `assembled` / `tested`.
- `HOOK_FRAME`: `{ at, inner }`, where `FrameFork` sits in the hook frame.
- `TRAY`: `{ size }` of the tube tray.
- `CUT_TUBES`: the ten frame tubes `{ id, length, at, inFrame }` (`at` in the tray frame, `inFrame` in the frame's, from the bottom bracket).
- `TUBE_RADIUS`: their radius, 0.016.
- `SMALL_PARTS`: the bottom bracket shell and the fork crown `{ id, radius, length, at }`.
- `JOINTS`: the six welded joints `{ name, at: [[x, y, z], …] }`, the beads' places from the bottom bracket.
- `HOOK_POINT`: by stage, the point the hook holds.
- `productMaterials()`: the product's own materials (a bead a station lays is the same steel).
- `createProduct({ stage, serial, colour })`: a new bike (colour `'red'` by default) at `stage`, numbered `serial`, as a port product `{ root, serial, stage, data, dispose() }`.
- `setStage(product, stage)`: shows the parts of `stage` (keeps those already there, adds the missing, frees the others) and sets `product.stage`.
- `setColour(product, colour)`: sets `product.data.colour` (`'blue'` or `'red'`).
- `setPaint(product, amount)`: paint of `FrameFork`, 0 silver to 1 in the unit's colour.
- `removePart(product, name)`: removes the child named `name` and frees it.
- `createCutTube(id)`: a loose cut tube (one of `CUT_TUBES`), named by id, at its own origin, lying along X.
- `createSmallPart(id)`: a loose small part.
- `createBead(material, at, name)`: one weld bead.
- `createTubeTray(name)`: a loose tube tray.
- `createPaintedFrame(colour)`: a loose `PaintedFrame` (`'red'` or `'blue'`, origin the bottom bracket).
- `createWheel(id)`: a loose wheel (`RearWheel` or `FrontWheel`), origin the hub.
- `createPedal(id)`: a loose `LeftPedal` or `RightPedal`.
- `createChain()`: a loose `Chain`.
- `createBrake(id)`: a loose `RearBrake` or `FrontBrake`.
- `createSeat()`: a loose `Seat`.
- `createHandlebar()`: a loose `Handlebar`.
