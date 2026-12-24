# Notes
## Built
A DiningTable group with two part sets (upside-down: Tabletop, Hole 1-4, Leg_1-4; upright: TableTop, LegFL/FR/RL/RR), toggled by `setStage`. Own materials per product.
## Gaps
- ST1/ST2 use `Tabletop`, ST3 uses `TableTop`; ST2 names legs Leg_1-4, ST3 LegFL...: both sets exist, one visible at a time.
- Frames differ (ST1/2 upside-down, origin on the belt face; ST3 upright, origin at leg feet): the flip is modelled as a set swap plus root rotation reset in setStage.
- Holes: ST1 puts them at (±0.7, ±0.3) 0.01 across; ST2 says (±0.6, ±0.25) 0.03 across and legs there. Holes drawn per ST1 (0.03 discs); legs per ST2, so legs do not cover holes.
- Leg positions upright (±0.74, ±0.34) differ from fitted (±0.6, ±0.25); each station's own value is used.
- Leg colour/shape (dowel 0.015 r) decided by me.

## Last check
`check:product`: ✓ product DiningTable: every stage made, named and disposed; PRODUCT.md matches. eslint: clean.
