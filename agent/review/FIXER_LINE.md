
## In a production line

This station is part of the line `src/station/generated/{{LINE}}/` (added by `run-fix.sh` when
`FIX_LINE` is set; step 1.6 of the line builder).

- **Read-only:** the line's product, `{{LINE}}/product/` (every station imports it, from
  `../product/index.js`), and `{{LINE}}/line/` (the line spec, the station specs, and the line's
  `manifest.js` and `line.json`, which the program writes). You can't change them. If a problem
  can only be fixed in the product (a hole or seat it never draws, a part the wrong size), don't
  work around it in a station: answer it with `"needs": "product"` and say which product part needs
  what, in metres. The product then gets a fixer of its own.
- **Station imports:** `../../../kit/*.js`, the station's own folder, `three`, and the line's
  product `../product/index.js`. Keep the station's ports where its spec puts them: the line
  joins the stations there, with a belt or with what the line spec's `joins` says (rollers, an
  overhead rail with hooks, a shuttle, or nothing).
- **When the review is of the whole line** (the folder you can write to is the line's), its problems name a station (`ST1`, `ST2`…) or a belt (`Belt 1→2` runs from ST1
  to ST2). Fix each in the station it names, in its folder (`st1/`, `st2/`…). A problem on a belt
  is in one of the two stations it joins: a port at the wrong place or height, a product handed
  on at the wrong pose, or one the next station sets somewhere else than where it stood (the check
  names these jumps in metres). `Rollers 1→2`, `Overhead 1→2` and `Shuttle 1→2` are such joins too. `npm run verify -- {{SLUG}}` runs the whole line (its run to the end);
  `npm run verify -- {{SLUG}}-st2` runs one station on its own, and both must pass.
- **Parts passing through each other** are the problems that matter most here: an axle or pin
  entering a solid body where the product has no hole, fingers inside a part, a product sunk into
  a belt or a fixture, or one floating above it. Fix the pose or the timing that causes it.
