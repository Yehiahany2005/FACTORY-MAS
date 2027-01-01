"""Rim machining and painting line: ST1 machines the cast rims, ST2 paints and camera-checks them
(bad ones go to the reject table). One belt joins them; a full belt holds ST1. Every number comes
from params.json."""
from twinsim import Belt, Sink, Source, Station


def build(env, params, rec):
    machining, painting = params.stations  # in line order: ST1, ST2

    supply = Source(env, rec, params)
    finished = Sink(env, rec)

    to_painting = Belt(env, rec, params.belt_between(machining['id'], painting['id']))

    Station(env, rec, params, machining, inlet=supply, outlet=to_painting)
    Station(env, rec, params, painting, inlet=to_painting, outlet=finished)
