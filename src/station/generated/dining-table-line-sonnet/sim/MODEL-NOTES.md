# Wooden dining table line: the SimPy model's notes

Written by the simulation crew (docs/STATION_BUILDER_AGENT.md section 27). model.py is the
model the Sim validator saw last; validation.json is what it found.

## Round 0: the Sim modeller (accepted)

- The specs describe three stations one after another joined by two belts, so I used the plain flow line built from the twinsim blocks.
- ST3's tunnel (five cycles of drying) is not modelled separately, since its phase times in params already cover one table per cycle and the 3D line has no other block for it.
- The reject lane is handled by the `Station` block through ST3's `scrapRate` (0.03), so I added no extra reject process.
