# ST3 · Painting — notes

## Corrected by hand, 28 December 2026
What the station does now. Where the builder's own notes below say otherwise, this section holds.

- The station's rail and carrier are the line's shared ones (`kit/Overhead.js`), at the same height as the neighbours' and the joins'.
- The frame turns back by 180° while it dries. Before, it snapped round at the hand-over.

## What I built
- `PaintingDefinition.js`: numbers (bounds, rail, booth, head rows, timings, state colours).
- `PaintingEquipment.js`: kit materials + `HookConveyor` (I-beam rail, columns, per-unit `HookUnit`: Trolley, swivel, rod, ring), `SprayBooth` (frame, glass front, `SprayHead › NozzleBlock › SprayNozzle`, red `Spray cone`, energy chain, lamp), `PaintTank` (tank, level strip, pressure gauge, hose to the booth post), kit base/sign/panel/stack light.
- `PaintingCycle.js`: ports-based cycle; `plan()` hands on a finished frame (HOLDING if the output isn't ready) or takes the next (WAITING if none). Steps follow the spec (180 s per unit). Paint is `setPaint` of the product, 0→50→100.
- `PaintingStation.js`, `manifest.js` (id `bmx-bike-line-sonnet-st3`, no `line`).

## Handbook and product gaps
- Files outside my folder opened: `kit/Line.js` (to see how a hook-height hand-over works: ports are at y = 0.9 but the product's origin is the hook point, and the line joins are rollers at 1.8 m; the product keeps its y), `kit/Ports.js`, `kit/Materials.js`/`Equipment.js` (export names), `line/line-spec.json`, `line/stations/st2.json`, `st4.json` (neighbour ports), `product/NOTES.md`, `product/index.js` (to see `setPaint`/`setStage` behaviour).
- Handbook 14.1 says set `product.root.position` to the input point. Here `input.at` has y = 0.9 (belt height) but the frame must hang at 1.8 m. I follow "take it where it stands": in a line I keep the position the line gave (assumed x = -1.6, y = 1.8) and only set it myself when stand-alone (parent is null) to `(-1.6, 1.8, 0)`. The handbook doesn't say what happens when a spec's port `at` and the product frame disagree.
- `setStage(product, 'painted')` deletes every child not in the stage's list, so the trolley/ring cannot be children of the product before it. I attach them at the release step, after `setStage`. The next station's `setStage` will drop them (the spec says they leave with the product, but ST4 can't keep them).
- Guessed: parked head position (x = 0.55, y = 1.9), the 1 s blend between rows, the gauge on the tank (to show "paint pressure up", the spec gives nothing visible for the PREPARING step), no visible extraction fan (the duct is closed by a flange plate).
- Spec says cone 0.25 m long from the nozzle tip; the frame surface is only 0.19–0.2 m away, so I made it 0.2 m so it ends at the frame instead of passing through it.
- The paint-hose "down the mast" is a thin cylinder scaled each frame (carriage to nozzle block); the energy chain is a fixed box.

## Last checks (`npm run verify`, `--review`)
- Automatic checks pass; 10 `code` criteria pass (17,100 triangles, 104 meshes). eslint clean.
- Reviewer criteria (judged from the --review pictures): AC-red ok (glossy red, hanging by a black ring under a trolley); AC-colour-change ok (silver → about half → red); AC-booth ok (glass front, open ends, head rail at the back, tank with hose to the right rear post); AC-hook ok (frame hangs from ring, trolley and rod under the rail, leaves on the hook); AC-nozzle ok (nozzle about 0.2 m from the frame, translucent red cone while spraying, clears the frame while it turns: gap ≥ 0.1 m at x = -0.5). Not verified: a full-line run (only stand-alone).

## Spec remarks
- The input/output `at` heights (0.9) don't match the frame's hook height (1.8); the line's rollers at 1.8 resolve it.
- Chain length 1.0 m centred at x = 0 doesn't reach the right rear post (x = 1.05) as the text says "from the right rear post to the carriage"; I added a short hose from its end to the post.
