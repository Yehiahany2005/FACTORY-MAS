# Notes: BMX bike product

## What I built
`index.js` (product, stages, `setStage`, `setPaint`, `removePart`, pose tables) and `parts.js` (shapes of every part, with loose `create…` functions). `PRODUCT.md` is the station builders' guide. Six stages look different: long tubes on the belt; ten angled tubes in a grey tray; silver frame; red frame; full bike with overhead hook; bike on its wheels with a green pass tag.

## Gaps
- **Frames disagree** between stations (tray frame, weld-jig frame, hook point, assembly frame at ground level, test frame with BB at y 0.29). I made the frame depend on the stage (tray / hook / bike frame); the weld jig's tubes are in `WELD_TUBES` in the jig frame (bottom bracket at [0, 0.2, 0]). Stations move `root` themselves.
- **Part names collide**: cutting and welding both have `SeatTube`, `DownTube`, `TopTube`, `HeadTube`, with other sizes (and 10 vs 6 tubes). Separate `createCutTube` / `createWeldTube`; welding must `removePart` the cut tubes first.
- Test station names (`BikeFrame`, `Handlebars`, `Pedals`, `BrakeSet`) differ from assembly's (`PaintedFrame`, `Handlebar`, `LeftPedal`/`RightPedal`, `RearBrake`/`FrontBrake`); the assembled product uses assembly's names and PRODUCT.md gives the mapping. Brake levers are on `Handlebar`; no cables.
- Tube lengths for long tube 2 sum to 1.6 m, more than the bike's 1.5 m; long tubes are drawn 1.45 and 1.5 m.
- Welded-frame and painted-frame geometry are my own centre-line model (st5's), not the exact st3 bbox (about 1.04 m wide; spec 1.05). The `assembled` frame uses st5 centre lines with BB at y 0.27 (st4) rather than 0.29. Chain is 0.62 long (st5), not 0.5 (st4), and on z = -0.05 (st4) although st5 says drive side +z.
- The `Hook`, `PassTag`, `TubeTray`, long tubes are not parts in any spec; I added them so stages differ. Cut-tube bores are not drawn (bright cut faces only). Tray foam is not in the cut-set product (`createTubeFoam` exists). Seat post black (st4), not silver (st5).
- Tyre section 0.05 thick, hub 0.1: between st4 (0.055) and st5 (0.13).

## Last check:product
✓ product BmxBike: every stage made, named and disposed; PRODUCT.md matches. eslint: nothing.
