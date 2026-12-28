# MIU 01 toy car line: the SimPy model's notes

Written by the simulation crew (docs/architecture/STATION_BUILDER_AGENT.md section 27). model.py is the
model the Sim validator saw last; validation.json is what it found.

## Round 0: the Sim modeller (accepted)

- The line is a plain flow line, so I used only the twinsim blocks wired in line order from `params.stations` and `params.belt_between`.
- The last station (storage) has no outlet belt in params, so it feeds the Sink directly.
- The 4-into-1 and 16-into-1 packing at ST5 and ST6 is left to the Station block through `packs` in params, so I wrote nothing for it.
- Pallet transport (ST7) is a manual jack and has no belt in the spec. params still defines belt-7 between ST7 and ST8, so I used it as the buffer.
