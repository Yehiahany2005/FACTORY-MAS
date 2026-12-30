# Product: BMX bike

A small, low BMX bike with 20-inch wheels, 1.5 m long, 0.95 m high, 0.72 m wide (`SIZE`). It is built up in six stages from raw tubes to a tested bike. The unit's scene object is named `BmxBike`; every part is a **direct child** of it, named by its id. `createProduct` and `setStage` give each stage exactly the parts listed below. Colours: frame and fork glossy red `#d4141c` (bare steel silver `#b8bcc2`), tyres/rims/pedals/seat/bars black, grips red, chain silver, test light green.

**Product frame, per stage** (the stations' frames disagree, so the frame follows the stage; +X is the front of the bike and the flow, +Y up, Z across):

- `long-tubes`, `cut-set`: the **tray frame**: origin at the middle of the tray's underside, on the belt.
- `welded`, `painted`: the **hook frame**: origin at the hook point, the middle of the top tube. The frame hangs below it.
- `assembled`, `tested`: the **bike frame**: origin on the ground under the bottom bracket, at the height where the wheels touch the ground (bottom bracket at y = 0.27, wheel centres at x = ±0.5, y = 0.254).

A station moves `product.root` itself (position / yaw) to put the frame where it wants; the parts' positions below are in the root's frame.

## Parts by stage

- `long-tubes`: `LongTube1` (1.45 m) and `LongTube2` (1.5 m), two long silver tubes lying along X on the belt, at z = -0.1 and +0.1, y = 0.014.
- `cut-set`: `TubeTray` (grey open tray 0.8 × 0.1 × 0.4, origin its underside middle) and ten silver tubes with 30° cut ends lying flat in it, at y = 0.026: `TopTube`, `DownTube`, `SeatTube`, `HeadTube`, `ChainStayL`, `ChainStayR`, `SeatStayL`, `SeatStayR`, `ForkLegL`, `ForkLegR`. Their poses are the `end.at` of the cutting station (also `CUT_TUBES[i].at`, with `length`).
- `welded`, `painted`: one part `FrameFork`, the whole welded frame and fork. Its origin is at `HOOK_FRAME.at` = [0, -0.13, 0]; top tube at root y = 0 (the hook point). Silver when welded, glossy red when painted. Its material is the unit's own: `setPaint` changes it.
- `assembled`: `PaintedFrame` (red frame and fork, origin the bottom bracket, at [0, 0.27, 0]), `RearWheel` [-0.5, 0.254, 0], `FrontWheel` [0.5, 0.254, 0] (origin the hub; they turn about Z; black tyre and rim, silver spokes), `LeftPedal` [0, 0.17, 0.17], `RightPedal` [0, 0.37, -0.17] (with crank arms), `Chain` [-0.25, 0.27, -0.05], `RearBrake` [-0.5, 0.55, 0], `FrontBrake` [0.5, 0.55, 0], `Seat` [-0.2, 0.57, 0] (origin the post's bottom), `Handlebar` [0.38, 0.69, 0] yaw 90 (origin the stem's bottom; levers and grips on it), and `Hook` (overhead J-hook and a bit of rail above the top tube, at x = -0.15). All poses are in `BIKE.parts`.
- `tested`: the same parts as `assembled` without `Hook`, plus `PassTag`, a glowing green tag hanging at [0.1, 0.5, 0.032]. The bike stands on its wheels.

**Spec names that differ between stations.** The test station's names map onto the assembled bike's: its `BikeFrame` is `PaintedFrame`; `Handlebars` is `Handlebar` (levers, grips included); `Pedals and cranks` are `LeftPedal` + `RightPedal`; `Brakes` are `RearBrake` + `FrontBrake`. `FrontWheel`, `RearWheel`, `Seat` and `Chain` are the same. The welding station's tubes `SeatTube`, `DownTube`, `TopTube`, `HeadTube` have the same ids as the cutting station's but other sizes: they are different parts (`createWeldTube` vs `createCutTube`).

## How a station works with it

- Cutting: `createProduct({ stage: 'long-tubes', serial })`. For each tube it cuts, `createCutTube(id)` makes a loose tube; attach it at its pose. When done: `setStage(product, 'cut-set')` (parts already there stay, so tubes it attached are kept; missing ones and the tray are added; long tubes go).
- Welding: takes `cut-set`. Its tray tubes have the cutting station's names; before attaching its own tubes of the same names, call `removePart(product, id)` for the ten `CUT_TUBES` ids (or build the loose tubes with `createWeldTube(id)` and attach them elsewhere). `WELD_TUBES` holds the six tubes' length and end pose (jig frame, bottom bracket at [0, 0.2, 0], swing in degrees). Finish with `setStage(product, 'welded')`: all tubes, tray and loose bits are removed and `FrameFork` appears. `createTubeFoam()` is a loose copy of the tray's foam insert.
- Painting: `setPaint(product, t)` with t from 0 to 1 blends `FrameFork` from silver to red (and glossy); `setStage(product, 'painted')` sets it fully red.
- Assembly: takes `painted`. It brings `createPaintedFrame()`, `createWheel('RearWheel' | 'FrontWheel')`, `createPedal('LeftPedal' | 'RightPedal')`, `createChain()`, `createBrake('RearBrake' | 'FrontBrake')`, `createSeat()` and `createHandlebar()`, loose and named by id, each at its own origin; the station attaches them at the `BIKE.parts` poses (after `removePart(product, 'FrameFork')`, and attaching its own `PaintedFrame`), then `setStage(product, 'assembled')` (it keeps what is there and adds the `Hook`).
- Testing: `setStage(product, 'tested')` when the bike has passed.

## Stages

- `long-tubes`: two long silver steel tubes lying on the belt.
- `cut-set`: ten short silver tubes with angled ends lying flat in a grey tray.
- `welded`: one bare silver welded frame and fork, hanging at the hook point.
- `painted`: the same frame and fork, glossy bright red.
- `assembled`: the complete bike (wheels, handlebar, seat, pedals, chain, brakes) with its overhead hook.
- `tested`: the same bike on its wheels, no hook, with a glowing green pass tag.

## Exports

- `PRODUCT_ID`: `'BmxBike'`, the root group's name.
- `STAGES`: the stage names in order.
- `SIZE`: the bike's size [1.5, 0.95, 0.72].
- `BIKE`: the assembled bike's numbers: `bottomBracket`, `wheelY`, `wheelX` and `parts[name] = { at, yaw }` for each part of `assembled` / `tested`.
- `HOOK_FRAME`: `{ at, inner }`, where `FrameFork` sits in the hook frame.
- `TRAY`: `{ size }` of the tube tray.
- `CUT_TUBES`: the ten cut tubes `{ id, length, at }` (at in the tray frame).
- `WELD_TUBES`: the six welded-frame tubes `{ id, length, at, swing }` (jig frame, swing in degrees).
- `createProduct({ stage, serial })`: a new bike at `stage`, numbered `serial`, as a port product `{ root, serial, stage, data, dispose() }`.
- `setStage(product, stage)`: shows the parts of `stage` (keeps those already there, adds the missing, frees the others) and sets `product.stage`.
- `setPaint(product, amount)`: paint of `FrameFork`, 0 silver to 1 red.
- `removePart(product, name)`: removes the child named `name` and frees it.
- `createCutTube(id)`: a loose cut tube (one of `CUT_TUBES`), named by id, at its own origin, lying along X.
- `createWeldTube(id)`: a loose welded-frame tube (one of `WELD_TUBES`).
- `createTubeFoam()`: a loose foam insert `TubeFoam`, 0.76 × 0.02 × 0.36.
- `createTubeTray(name)`: a loose tube tray.
- `createPaintedFrame()`: a loose `PaintedFrame` (red, origin the bottom bracket).
- `createWheel(id)`: a loose wheel (`RearWheel` or `FrontWheel`), origin the hub.
- `createPedal(id)`: a loose `LeftPedal` or `RightPedal`.
- `createChain()`: a loose `Chain`.
- `createBrake(id)`: a loose `RearBrake` or `FrontBrake`.
- `createSeat()`: a loose `Seat`.
- `createHandlebar()`: a loose `Handlebar`.
