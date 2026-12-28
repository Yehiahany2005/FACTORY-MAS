# NOTES: MiuCar product (MIU 01 line)

## What I built

`index.js` builds the MIU 01 toy coupe through all 9 stages. The car goes granulate → gray body →
red painted → assembled → boxed → carton of 4 → wrapped pallet of 16 cartons (moved, stored). The
root is always `MiuCar`. `setStage` shapes the product for each stage: it keeps the parts a station
attached (found by name), makes the parts still missing and frees the parts the stage doesn't have.
Each part a station fits has a loose-copy maker: `createCarBody`, `createCarPart(id)`,
`createBlackBase`, `createClearCover`, `createCarton`, `createTape`, `createBoxedCar`,
`createPalletCarton`, `createPallet`, `createWrappedPallet`. For the steps that merge units there
are `toBoxedCar` and `toPalletCarton`, which turn an incoming product into a part, and
`createEmptyUnit`, which starts a new unit. `setCartonFlaps` and `setFilm` show the work partway
done. Budget at `stored`: 55 meshes, about 650 triangles. All materials are shared; each product
has its own geometry.

## Gaps and disagreements (decided here)

- **Body name:** ST1, ST3 and ST4 call the body `CarBody`; ST2 calls it `Body`. Both exist: the
  `CarBody` group holds the `Body` mesh at the same place (`[0, 0.0175, 0]`). All car parts are
  children of `CarBody`, so ST4 can move the whole car as `CarBody`, as its spec says.
- **Frames differ by stage:** car, box and carton stages have their origin at the underside, as
  the specs say. ST6 puts the origin at the pallet's **top deck** (pallet at y −0.072). ST7 and ST8
  put it at the pallet's **underside**. I kept ST6's frame for `palletized` and the underside for
  `moved` and `stored`. `setStage(...,'moved')` changes frame while keeping the world position.
- **Pallet size:** ST6 and ST8 use a 1.2 × 0.144 × 0.8 euro pallet. ST7 uses 0.72 × 0.1 × 0.68 with
  a 0.74 × 0.27 × 0.7 wrapped load. I used the euro pallet, so ST7's numbers (fork heights,
  bounding box) don't match: ST7's builder must use `PALLET`.
- **Pallet carton slots and size:** ST6 uses x ±0.09/±0.27, z ±0.095/±0.285, with cartons
  0.18 (x) × 0.17 (z). ST7 uses z ±0.085/±0.255 and 0.176 × 0.166. ST8 uses 0.17 (x) × 0.18 (z),
  a layer of 0.68 × 0.72. I used ST6's layout (ST6 places them). Film is ST6's 0.78 × 0.18 × 0.8.
- **Carton orientation:** at `cartoned` (ST5) the carton is 0.17 along X. On the pallet (ST6) it is
  0.18 along X. `toPalletCarton` turns the carton 90° inside the `CartonNN` part. ST6's belt start
  pose has yaw 0, so the carton turns somewhere between ST5 and ST6, and neither spec says where.
- **Pallet part names:** ST6 uses `Pallet`, `Carton01`…`Carton16`, `StretchFilm`. ST7 uses a
  single `WrappedPallet`. ST8 uses `WoodPallet`, `CartonLayer`, `Carton 1`…`Carton 16`,
  `StretchFilm`. All of them exist, nested: `WrappedPallet` > `Pallet` > `WoodPallet`;
  `CartonLayer` > `Carton n` > `CartonNN`; and `StretchFilm`.
- **Stripes:** the spec gives a bounding box only 6 mm high (y 0.0305–0.0365) but also says they
  "follow the curve of the body" from the hood (y 0.022) over the roof (0.035). I made them follow
  the curve. Their origin is at the spec's point; their geometry reaches lower than the bounding box.
- **Cabin 0.03 wide vs stripes at z ±0.017 (0.013–0.021):** the stripes partly overhang the cabin
  edge by up to 2 mm before the windows are fitted. Left as the spec says.
- **Wheel arches:** cut through the full side profile, with an `Underbody` 0.034 wide filling the
  middle, which gives the 8 mm deep arches. The arch top (0.02) is 2 mm under the wheel top (0.022).
- **Boxed car in the carton:** box 0.15 long along Z, 0.08 wide along X, on a black base (ST5 says
  a 4 mm base; ST4 says 1 cm: I used ST4's 1 cm). Once the carton is sealed (`cartoned`), each
  `BoxedCar_n` is drawn as one plain box: the cars can't be seen, and this keeps the 32-carton
  buffer light.
- **Line spec carton "17×18×16 cm"** vs ST5's 0.17 × 0.16 (high) × 0.18: I used ST5's.
- **`raw`:** the specs say only "granulate". I drew a gray cone of pellets, `Granulate`,
  8 cm across and 2.2 cm high.
- **`moved` / `stored` look the same as `palletized` in the specs.** To tell the stages apart I
  added a white `ShippingLabel` on the film's front at `moved`, and a green `StoredTag`
  ("STORED") on top at `stored`. Neither part is in any station spec.
- **Colours I chose:** red #d0101c, white #f5f5f5, glass #16202c, tyres #141414, rims silver,
  cardboard #a87a4a, tape #d9b98a, wood #d8b98a, film clear blue-white at 22 % opacity. Gray
  #8a8d90 comes from ST1.
- **Textures** (MIU on the cartons, MIU 01 on the roof, the label, the tag) are drawn on a canvas,
  so they exist only in a browser. In Node those parts fall back to plain colours.
- Rims are plain silver discs (5 segments) rather than true five-spoke rims, to stay light.

## Last check

`npm run check:product -- src/station/generated/miu-01-line-opus`:
`✓ product MiuCar: every stage (raw → body → painted → assembled → boxed → cartoned → palletized → moved → stored) made, named and disposed; PRODUCT.md matches.`
`npx eslint src/station/generated/miu-01-line-opus/product`: no output (clean).
