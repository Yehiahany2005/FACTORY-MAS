# BMX bike production line: the SimPy model's notes

Written by the simulation crew (docs/architecture/STATION_BUILDER_AGENT.md section 27). model.py is the
model the Sim validator saw last; validation.json is what it found.

## Round 0: the Sim modeller (accepted)

- The specs describe five stations in a straight line joined by belts/hook conveyors, so I used the plain flow-line wiring from the reference model.
- ST2 and ST4 have multi-capacity resources (3 arms, 4 benches); I assumed `Station` handles this capacity from `params` by itself, so nothing extra is written.
- The hook conveyors (belts 2–4) are modelled with the same `Belt` block, using their capacity, travel and spacing from params.

## Corrected by hand, 28 December 2026

- The four hook joins are now overhead rails (kind `overhead`), with their own lengths and travel times in params.json. model.py is unchanged.
