"""BMX bike line: ST1 cuts tubes, ST2 welds frames (three arms), ST3 paints, ST4 assembles
(four benches), ST5 brake-tests. Belts and hook conveyors join them in line order; a full
belt holds the station before it. Every number comes from params.json."""
from twinsim import Belt, Sink, Source, Station


def build(env, params, rec):
    cutting, welding, painting, assembly, testing = params.stations

    supply = Source(env, rec, params)
    finished = Sink(env, rec)

    b1 = Belt(env, rec, params.belt_between(cutting['id'], welding['id']))
    b2 = Belt(env, rec, params.belt_between(welding['id'], painting['id']))
    b3 = Belt(env, rec, params.belt_between(painting['id'], assembly['id']))
    b4 = Belt(env, rec, params.belt_between(assembly['id'], testing['id']))

    Station(env, rec, params, cutting, inlet=supply, outlet=b1)
    Station(env, rec, params, welding, inlet=b1, outlet=b2)
    Station(env, rec, params, painting, inlet=b2, outlet=b3)
    Station(env, rec, params, assembly, inlet=b3, outlet=b4)
    Station(env, rec, params, testing, inlet=b4, outlet=finished)
