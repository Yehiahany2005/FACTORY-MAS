# Product: Wooden dining table (`DiningTable`)

A 1.6 m x 0.75 m x 0.8 m oak dining table (top 0.04 m thick, one central wide-base leg 0.74 m long: a gnarled old-oak tree trunk about 0.07-0.09 m across with two knots, flaring like roots into a 0.4 m square base plate 0.03 m thick, with a 0.03 m dowel at the foot),
loose on the roller belt. Light oak (#c9a46a) until painted, dark walnut (#4b2e1a) after.
The scene object is named `DiningTable`. +X is the long side, flow direction; Z across.

**Two frames (the stations' specs ask for it).** The table is upside down until the flip.
- **Upside-down frame** (stages `bare-top`, `drilled`, `legged`): origin at the centre of the tabletop face resting on the rollers, +Y up (towards the face that gets the holes, y = 0.04). Parts: `Tabletop` (centre y 0.02), `Hole 1` (child of `Tabletop`), `Leg` (centre y 0.38, standing up from the face, dowel end at local -Y, base plate at local +Y).
- **Upright frame** (stages `upright`, `finished`): origin at the bottom centre, leg feet at y = 0. Parts: `TableTop` (centre y 0.73, top face at 0.75), `TableLeg` (centre y 0.355, base plate down on the belt).
Only one set is visible at a time. `Leg` and `TableLeg` are different objects; the station that flips (ST2) rotates `product.root` about X during the flip, then calls `setStage(product, 'upright')`, which shows the upright set and resets `root.rotation` to zero.

## Parts

- `Tabletop`: old weathered oak board 1.6 x 0.04 x 0.8, centre [0, 0.02, 0], worn rounded edges, with grain, knots, cracks and worn patches (the upright `TableTop` looks the same and takes the same oak/walnut tint).
- `Hole 1`: dark disc (0.03 across, 3 mm above the upper face) at (x,z) = (0,0), the middle; y = 0.04. Visible from `drilled` on. A drill station may toggle its `visible` itself.
- `Leg`: centre [0,0.38,0]; visible from `legged`. A group: shaft, base plate and a 0.03 m dowel at the foot (local -Y); the dowel stands 0.03 deep in the hole.
- `TableTop`, `TableLeg` [0,0.355,0] (shaft and base plate, no dowel): upright set; their colour (one shared material, `product.data.materials.finish`) is oak at `upright`, walnut at `finished`.

## Stages

- `bare-top`: upside-down bare oak tabletop, no holes, no legs.
- `drilled`: as above plus one dark hole in the middle of the upper face.
- `legged`: upside-down, the wide-base leg standing in the hole (`Leg`).
- `upright`: flipped upright, bare oak top and leg (upright set).
- `finished`: upright, dark walnut top and leg.

## Exports

- `createProduct({ stage, serial })`: a new table at `stage` (default `bare-top`), numbered `serial`, as a port product `{ root, serial, stage, data, dispose() }`.
- `setStage(product, stage)`: shows the parts for `stage`, sets `product.stage`. ST1 uses `drilled`, ST2 `legged` then `upright` (after its flip), ST3 `finished` (the walnut colour; to animate the spray, set `product.data.materials.finish.color` itself). Stage `upright`/`finished` reset `root.rotation`.
- `STAGES`: the stage names in order.
- `OAK`: oak colour as a hex number (0xc9a46a).
- `WALNUT`: walnut colour as a hex number (0x4b2e1a).
- `TABLE`: numbers: `size` [1.6,0.75,0.8], `top.size`, `leg.size`, `leg.shaft`, `leg.base.size` and `leg.dowel` (`radius`, `height`).
- `HOLE_POINT`: the hole centre [x,y,z] in the upside-down frame.
- `LEG_POINT`: the fitted leg centre [x,y,z], upside-down frame.
- `UPRIGHT_LEG_NAME`: name of the upright leg (`TableLeg`).
- `UPRIGHT_LEG_POINT`: its centre in the upright frame.
- `UPRIGHT_TOP_POINT`: `TableTop` centre [0,0.73,0] in the upright frame.
- `createLeg()`: one loose leg named `Leg`, a group centred on its origin, dowel end at local -Y, base plate at local +Y, with its own geometry and material (dispose it with the station's cleanup).
- `holePoint()`: `Vector3` of the hole centre, upside-down frame.
- `legPoint()`: `Vector3` of the fitted leg centre, upside-down frame.
