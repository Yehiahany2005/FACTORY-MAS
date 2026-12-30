"""Wooden dining table line: ST1 drills the tabletop, ST2 fits legs and flips the table, ST3 sprays,
dries and checks it, sending defects to the reject lane. Belts join the stations; a full belt holds
the station before it. Every number comes from params.json."""
from twinsim import Belt, Sink, Source, Station


def build(env, params, rec):
    prep, legs, paint = params.stations  # in line order: ST1, ST2, ST3

    supply = Source(env, rec, params)
    finished = Sink(env, rec)

    to_legs = Belt(env, rec, params.belt_between(prep['id'], legs['id']))
    to_paint = Belt(env, rec, params.belt_between(legs['id'], paint['id']))

    Station(env, rec, params, prep, inlet=supply, outlet=to_legs)
    Station(env, rec, params, legs, inlet=to_legs, outlet=to_paint)
    Station(env, rec, params, paint, inlet=to_paint, outlet=finished)
