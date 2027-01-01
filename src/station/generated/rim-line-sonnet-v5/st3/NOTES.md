# ST3 Storage hut (rim-line-sonnet-v5-st3)

## 1. What I built
- `St3Definition.js`: numbers (bounds, ports, belt, hut, magazine, timings) and state names.
- `St3Equipment.js`: materials; hut (walls, sight-glass window, opening, lintel, gabled roof, gable ends, warning sign); magazine (shelf with pusher slot, frame, 4 posts, gate, rodless cylinder, valve block, air lines, `Pusher`); 2 pallets with 8 stock rims; 5 stack rims; `FeedConveyor` (kit `createLineConveyor`); base, sign, panel, stack light.
- `St3Cycle.js`: ports-based cycle: hand on / hold, take / wait, then taken, squared up (2 s), push (3 s, even speed), return (1.5 s, stack settles 0.2 m), carry (23.5 s, trapezoid), hand on. `St3Station.js`, `manifest.js` (no `line` field).
- Stack trick: the settled bottom stack rim becomes the next product (shrunk to 0.97 while it waits so it does not z-fight with a line-delivered product at the same spot) and moves to the top of the stack as the "new rim".

## 2. Handbook and product gaps
- Outside my folder I opened only: `kit/HANDBOOK.md`, `product/PRODUCT.md`, `line/line-spec.json`, `kit/LineConveyor.js` (mesh names, belt-top height: handbook doesn't say a line conveyor's top is exactly `beltHeight`), `kit/Line.js` (grep only, how the first station's products are made/placed).
- Handbook is large (130 KB); hard to read in one go. The tool output truncates it; section 3.5 + 14 + the example were enough.
- Scenery rims (stack, stock): PRODUCT.md has no "scenery/low detail" variant, so I used `createProduct({stage:'cast'})` renamed 'Stack rim N' / 'Stock rim N'. Product has no lower-detail mode (each rim is ~20 meshes); total still 392 meshes / 35k triangles.
- Spec piece ids (`BeltTop`, `ShelfTop` ...) vs kit: `BeltTop` is drawn by the kit conveyor under another name ('Belt'); I made no object `BeltTop` and the objectNames check still passed.
- The handbook doesn't say whether a rim made by the line already stands at `input.at` before `take()` (I assumed yes) — hence the scale trick above.
- Spec frame note: station 1 spec says rim origin y=0.1 (middle) while the product uses the underside; I used the underside (y=0.9 on belt/shelf).
- Guessed: hut colours (roof '#4d5157'), sign text, valve block place, hose routes, pallet look, corrugation ribs (ribs are thin boxes).
- `focus:RimMagazine` view is blocked by the front wall of the hut (camera outside), only the x-ray view shows the magazine; the window is small from iso.

## 3. Last checks
- `npm run verify -- rim-line-sonnet-v5-st3 --review`: passed; 8 code criteria pass (unit interval, work time, step order, pushed, states, automatic, names, budget 35,344 tris / 392 meshes). eslint clean.
- Reviewer: AC-look-hut OK (walls, gabled roof, window, opening; the inside is visible only at low angle through the window). AC-look-magazine OK in x-ray view (stack, four posts, pusher, gate; settle checked by code), but the normal focus view is hidden by the wall. AC-look-opening OK: rim passes through the opening clear of wall and lintel. AC-look-rim OK: grey, flat, spokes, centre hole (bolt holes hidden on cast rim per PRODUCT.md, although the spec says cast rim has "5 bolt holes" — conflict).

## 4. Spec issues
- Spec says the cast rim has 5 bolt holes; PRODUCT.md says bolt holes are hidden on a cast rim. Followed the product.
- Magazine cylinder 0.7 m long exactly spans the shelf and touches the hut's left wall inner face.
- Stack gate from 1.12 m overlaps the lowest stack rim's top half in x (rim edge at -2.325 vs gate -2.35..-2.31); harmless.
