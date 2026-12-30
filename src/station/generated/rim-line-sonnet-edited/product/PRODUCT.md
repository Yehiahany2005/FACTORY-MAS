# Product: CarRim

A five-spoke aluminium car rim, 0.45 m across and 0.20 m wide, lying flat on the belt, face up,
riding loose (no carrier). The unit's scene object is a group named `CarRim`.

**Product frame:** the origin is the middle of the rim's underside, on the belt; +X is the flow
direction; +Y up; the rim's axis is vertical. Bounding box x, z in [-0.225, 0.225], y in [0, 0.2].
**Note:** station 1's spec puts its frame origin at the rim's middle (y = 0.1) and station 2's at the
underside. This product always uses the underside frame: add 0.1 to y when converting from the
rim-middle frame (e.g. gripper tool point at the rim's middle = `(0, 0.1, 0)` here). `CarRim`'s
own position is whatever the line gives it; the parts below sit inside it.

## Parts (children of `CarRim`, find them by name)

- `RimBody`: group at `(0, 0.1, 0)` (the rim's middle). Children: `Rim barrel` (outer ring, 0.45 across, lips top and bottom), `Hub plate` (ring, bore radius 0.07 so a 0.14 m centre hole, outer radius 0.14, spans y 0.12 to 0.16 in the product frame, 0.04 below the rim's top) and `Spoke 1` to `Spoke 5`.
- `BoltHoles`: group at `(0, 0.12, 0)`, holding `Bolt hole 1` to `Bolt hole 5` (dark cylinders, radius 0.01, each with a bright silver `Bolt hole N rim` child) on a circle of radius 0.10, at angles 90°, 162°, 234°, 306°, 18° (x = r cos a, z = -r sin a). All five are hidden (`visible = false`) on a cast rim and visible from `machined` on; a station that drills them one by one sets each `visible` itself.

Finish: `cast` is dull grey `#7b7e82` rough; `machined` is shiny silver `#dfe3e8`; `painted` is glossy black `#0a0a0c`. Hub plate and spokes share one material, the barrel another, so the two can be painted separately.

## Stages

- `cast`: rough dull grey rim, centre hole, no bolt holes.
- `machined`: shiny silver rim with the 5 bolt holes.
- `painted`: glossy black rim with the 5 bolt holes.

## Exports

- `createProduct({ stage, serial })`: a new rim at `stage` (default `cast`), numbered `serial`, as a port product `{ root, serial, stage, data, dispose() }`. The line makes the stage a station takes with it.
- `STAGES`: the stage names in order: `cast`, `machined`, `painted`.
- `setStage(product, stage)`: sets the whole rim to how it looks at `stage` (finish of all, bolt holes shown or hidden) and sets `product.stage`. Station 1 calls it with `machined` at the end of cutting; station 2 with `painted` when spraying ends.
- `setRimFinish(product, finish, region)`: sets only the colour: `finish` is `cast`, `machined` or `painted`; `region` is `all` (default), `hub` (hub plate and spokes) or `barrel` (outer ring). For a two-pass spray: `setRimFinish(p, 'painted', 'hub')` after pass 1, `'barrel'` after pass 2. It does not change `product.stage`.
- `RIM`: numbers: `size` [0.45, 0.2, 0.45], `radius`, `width`, `centre` [0, 0.1, 0], `boreRadius` 0.07, `hubRadius` 0.14, `hubBottom` 0.12, `hubTop` 0.16 (y, product frame), `boltCircleRadius` 0.1, `boltHoleRadius` 0.01, `boltAnglesDeg`.
- `FINISHES`: `{ cast, machined, painted }`, each `{ color, metalness, roughness }`.
- `holePoint(index)`: a `THREE.Vector3` in the product frame at the top of bolt hole `index` (0 to 4), on the hub plate's top face, where a drill goes in.

No loose-part functions: both parts are made at the product's first stage and never carried separately.
