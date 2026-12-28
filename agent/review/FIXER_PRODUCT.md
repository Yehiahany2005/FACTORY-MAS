
## This time: the product

These problems can only be mended in the line's **product**, `src/station/generated/{{LINE}}/product/`:
that is the folder you can write to now. Every station imports it, and the stations are read-only.

- Change only what the problems ask. Keep every name, export, stage and size the stations use:
  search the stations (`st1/`, `st2/`…) for each thing you touch before you change it.
- Check it with `npm run check:product -- src/station/generated/{{LINE}}`: it must pass. Then
  `prove.mjs` shows it in the station the problem was found in.
- If a size had to change, say in `did` which part and from what to what: every finished station is
  then checked again, and `PRODUCT.md` must say the new size.
