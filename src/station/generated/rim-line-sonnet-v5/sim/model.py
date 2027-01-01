"""A line of any number of stations in a row: the model the program gives a line whose stations
were added or taken out (agent/line-builder/version-files.mjs). Written by the team, not by an
agent. Every number comes from params.json; the belts join the stations in line order and a full
belt holds the station before it."""
from twinsim import Belt, Sink, Source, Station


def build(env, params, rec):
    supply = Source(env, rec, params)
    finished = Sink(env, rec)
    stations = params.stations  # in line order

    belts = [
        Belt(env, rec, params.belt_between(before['id'], after['id']))
        for before, after in zip(stations, stations[1:])
    ]
    for station, inlet, outlet in zip(stations, [supply, *belts], [*belts, finished]):
        Station(env, rec, params, station, inlet=inlet, outlet=outlet)
