"""MIU 01 toy car line: eight stations in a row (molding, painting, assembly, boxing, carton packing,
palletizing, pallet transport, storage), joined by belts. A full belt holds the station before it.
Carton packing and palletizing take 4 and 16 units per unit handed on (the `packs` in params), which
the Station block does by itself. Every number comes from params.json."""
from twinsim import Belt, Sink, Source, Station


def build(env, params, rec):
    stations = params.stations

    supply = Source(env, rec, params)
    finished = Sink(env, rec)

    # One belt between each pair of neighbouring stations, in line order.
    belts = []
    for i in range(len(stations) - 1):
        belts.append(Belt(env, rec, params.belt_between(stations[i]['id'], stations[i + 1]['id'])))

    for i, st in enumerate(stations):
        inlet = supply if i == 0 else belts[i - 1]
        outlet = finished if i == len(stations) - 1 else belts[i]
        Station(env, rec, params, st, inlet=inlet, outlet=outlet)
