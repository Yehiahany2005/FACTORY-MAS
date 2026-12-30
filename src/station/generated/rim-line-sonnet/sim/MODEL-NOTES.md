# Rim machining and painting line: the SimPy model's notes

Written by the simulation crew (docs/architecture/STATION_BUILDER_AGENT.md section 27). model.py is the
model the Sim validator saw last; validation.json is what it found.

## Round 0: the Sim modeller (accepted)

- The specs describe two stations in a row joined by one belt, so I used the plain flow line from the reference model.
- Painting's 2 % scrap and the reject table are handled by `Station` through `scrapRate`, so I added no rework or reject code.
