# Notes

## Built
A CarRim: `RimBody` (barrel lathe, hub ring, 5 spokes) and `BoltHoles` (5 dark cylinders with silver rims), three stages by finish and bolt-hole visibility. About 1,500 triangles, ~20 meshes.

## Gaps
- Frames disagree: st1 uses the rim middle as origin (RimBody at 0,0,0, BoltHoles at 0,0.02,0), st2 and the line spec use the underside (RimBody at 0,0.1,0). I used the underside frame (RimBody at y 0.1, BoltHoles at y 0.12 = same +0.02 offset). Stated in PRODUCT.md.
- st1: bolt holes 0.02 m across on circle 0.10; st2: 0.016 across on 0.114, centre hole 0.074 vs st1's 0.14 bore. I followed st1 (the station that makes them): bore 0.14 across, holes 0.02 on 0.10. The hub plate is a ring from bore 0.07 to 0.14 radius.
- st1 puts the BoltHoles origin 0.02 above the rim's middle but also the hub plate top at 0.06 above it; I put the plate at 0.02 to 0.06 above the middle and the holes through it.
- Colours: cast/machined from st1; painted black `#0a0a0c` chosen by me. Barrel profile, spoke size (0.04 square) and lip sizes chosen by me.
- No loose-part functions: neither part is picked from equipment.
- Added `setRimFinish` for st2's two-pass spray.

## Last check:product

`✓ product CarRim: every stage (cast → machined → painted) made, named and disposed; PRODUCT.md matches.` ESLint: no output.
