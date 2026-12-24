# Product: Wooden dining table (`DiningTable`)

A 1.6 m x 0.75 m x 0.8 m oak dining table (top 0.04 m thick, four square 0.07 m legs, 0.71 m long),
loose on the roller belt. Light oak (#c9a46a) until painted, dark walnut (#4b2e1a) after.
The scene object is named `DiningTable`. +X is the long side, flow direction; Z across.

**Two frames (the stations' specs ask for it).** The table is upside down until the flip.
- **Upside-down frame** (stages `bare-top`, `drilled`, `legged`): origin at the centre of the tabletop face resting on the rollers, +Y up (towards the face that gets the holes, y = 0.04). Parts: `Tabletop` (centre y 0.02), `Hole 1`..`Hole 4` (children of `Tabletop`), `Leg_1`..`Leg_4` (centres y 0.395, legs standing up from the face, foot/dowel end at local -Y).
- **Upright frame** (stages `upright`, `finished`): origin at the bottom centre, leg feet at y = 0. Parts: `TableTop` (centre y 0.73, top face at 0.75), `LegFL`, `LegFR`, `LegRL`, `LegRR` (centres y 0.355).
Only one set is visible at a time. Leg_n and LegXX are different objects; the station that flips (ST2) rotates `product.root` about X during the flip, then calls `setStage(product, 'upright')`, which shows the upright set and resets `root.rotation` to zero.

## Parts

- `Tabletop`: oak board 1.6 x 0.04 x 0.8, centre [0, 0.02, 0].
- `Hole 1`..`Hole 4`: dark discs (0.03 across, 3 mm above the upper face) at (x,z) = (-0.7,-0.3), (0.7,-0.3), (0.7,0.3), (-0.7,0.3); y = 0.04. Visible from `drilled` on. A drill station may toggle their `visible` itself.
- `Leg_1`..`Leg_4`: centres [0.6,0.395,-0.25], [-0.6,0.395,-0.25], [0.6,0.395,0.25], [-0.6,0.395,0.25]; visible from `legged`. Each is a group (body plus a 0.03 m dowel at the foot, local -Y).
- `TableTop`, `LegFL` [-0.74,0.355,0.34], `LegFR` [0.74,0.355,0.34], `LegRL` [-0.74,0.355,-0.34], `LegRR` [0.74,0.355,-0.34]: upright set; their colour (one shared material, `product.data.materials.finish`) is oak at `upright`, walnut at `finished`.

## Stages

- `bare-top`: upside-down bare oak tabletop, no holes, no legs.
- `drilled`: as above plus four dark holes in the upper face.
- `legged`: upside-down, four legs standing in the holes (`Leg_1`..`Leg_4`).
- `upright`: flipped upright, bare oak top and legs (upright set).
- `finished`: upright, dark walnut top and legs.

## Exports

- `createProduct({ stage, serial })`: a new table at `stage` (default `bare-top`), numbered `serial`, as a port product `{ root, serial, stage, data, dispose() }`.
- `setStage(product, stage)`: shows the parts for `stage`, sets `product.stage`. ST1 uses `drilled`, ST2 `legged` then `upright` (after its flip), ST3 `finished` (the walnut colour; to animate the spray, set `product.data.materials.finish.color` itself). Stage `upright`/`finished` reset `root.rotation`.
- `STAGES`: the stage names in order.
- `OAK`: oak colour as a hex number (0xc9a46a).
- `WALNUT`: walnut colour as a hex number (0x4b2e1a).
- `TABLE`: numbers: `size` [1.6,0.75,0.8], `top.size`, `leg.size` and `leg.dowel` (`radius`, `height`).
- `HOLE_POINTS`: four hole centres [x,y,z] in the upside-down frame.
- `LEG_POINTS`: four fitted leg centres [x,y,z], upside-down frame, in Leg_1..Leg_4 order.
- `UPRIGHT_NAMES`: names of the four upright legs (LegFL, LegFR, LegRL, LegRR).
- `UPRIGHT_LEG_POINTS`: their centres in the upright frame, same order.
- `UPRIGHT_TOP_POINT`: `TableTop` centre [0,0.73,0] in the upright frame.
- `createLeg(index)`: one loose leg (index 0..3 → `Leg_1`..`Leg_4`), a group centred on its origin, foot/dowel end at local -Y, with its own geometry and material (dispose it with the station's cleanup).
- `holePoint(index)`: `Vector3` of a hole centre, upside-down frame.
- `legPoint(index)`: `Vector3` of a fitted leg centre, upside-down frame.
