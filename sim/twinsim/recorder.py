"""The event log: twinlog v1 (sim/FORMAT.md). The Recorder is the only way a model writes events.

Every method checks its fields, so a model can't write a log the 3D player, the validator or the
analyst can't read. Times are the SimPy clock (env.now), rounded to the microsecond.

    rec = Recorder(env, params, scenario='base', model_hash=...)
    rec.release(unit, station)            a unit enters the line at its first station
    rec.wait(station, reason)             the station has nothing to take (starved)
    rec.arrive(station, unit, source)     the station takes the unit (source: a belt id or 'source')
    rec.start(station, unit, phase)       a phase begins: intake, work or output
    rec.finish(station, unit, phase)      ...and ends
    rec.block(station, unit, belt)        done, but the next belt has no room (blocked)
    rec.leave(station, unit, belt)        the unit goes onto the belt to the next station
    rec.reject(station, unit, reason)     the unit leaves the line at this station (scrap)
    rec.pack(station, unit, into)         the unit becomes part of another one there (a car in a
                                          carton): `into` goes on for both, and counts for both
    rec.exit(station, unit)               the unit leaves the line finished, after the last station
    rec.down(station, name, resource)     a breakdown starts
    rec.up(station, name, resource)       ...and is repaired
    rec.done                              a SimPy event: every unit of the run has left the line, or
                                          only packs that can't be filled any more are left in it
                                          (never in shift mode: a shift ends by the clock)

In shift mode the log's header also carries `shift` (the measured shift and its breaks).
"""
import json

from .params import PHASES, canonical, sha256

FORMAT = 'twinlog'
FORMAT_VERSION = 1
KINDS = ('release', 'wait', 'arrive', 'start', 'finish', 'block', 'leave', 'pack', 'reject', 'exit', 'down', 'up', 'split', 'clear')


class Unit:
    """One product moving through the line: its serial (1, 2, 3... as in the 3D line) and what
    stations note about it (data['reject'] is decided when a station takes it). `size`: how many
    released units it stands for, more than 1 once others were packed into it."""

    __slots__ = ('serial', 'data', 'size')

    def __init__(self, serial):
        self.serial = int(serial)
        self.data = {}
        self.size = 1

    def __repr__(self):
        return f'Unit({self.serial})'


class RecorderError(ValueError):
    """A model tried to write an event that is not twinlog v1."""


class Recorder:
    def __init__(self, env, params, scenario='base', model_hash=None, source='simpy'):
        self.env = env
        self.params = params
        self.scenario = scenario
        self.model_hash = model_hash
        self.source = source
        self.events = []
        self.station_ids = {station['id'] for station in params.stations}
        self.belt_ids = {belt['id'] for belt in params.belts}
        self.released = 0
        self.exited = 0
        self.rejected = 0
        self.done = env.event()
        self.open_packs = OpenPacks(params.stations)

    # ---- checks --------------------------------------------------------------------------------

    def _station(self, station):
        if station not in self.station_ids:
            raise RecorderError(f"unknown station '{station}'")
        return station

    def _unit(self, unit):
        serial = unit.serial if isinstance(unit, Unit) else unit
        if not isinstance(serial, int) or serial < 1:
            raise RecorderError(f'a unit is a serial number from 1, not {unit!r}')
        return serial

    def _belt(self, belt):
        if belt not in self.belt_ids:
            raise RecorderError(f"unknown belt '{belt}'")
        return belt

    def _add(self, kind, **fields):
        self.events.append({'t': round(self.env.now, 6), 'kind': kind, **fields})

    def _left(self):
        if self.params.shift:
            return
        if self.exited + self.rejected + self.open_packs.units >= self.params.run_size and not self.done.triggered:
            self.done.succeed()

    # ---- events --------------------------------------------------------------------------------

    def release(self, unit, station):
        self.released += 1
        self._add('release', station=self._station(station), unit=self._unit(unit))

    def wait(self, station, reason, machine=None):
        self._add('wait', station=self._station(station), reason=str(reason), **_machine(machine))

    def arrive(self, station, unit, source, machine=None):
        """A machine takes a unit. `machine`: which one, at a station with several side by side."""
        if source not in ('source', 'lane'):
            self._belt(source)
        self._add('arrive', station=self._station(station), unit=self._unit(unit), source=source, **_machine(machine))
        if self.open_packs.take(station, getattr(unit, 'size', 1)):
            self._left()

    def split(self, station, unit, source, copy):
        """A unit leaves the line for one copy of a station that stands there several times."""
        if source != 'source':
            self._belt(source)
        self._add('split', station=self._station(station), unit=self._unit(unit), source=source, copy=copy)

    def clear(self, station, unit, copy):
        """That copy has handed the unit on; it is on its way back to the line."""
        self._add('clear', station=self._station(station), unit=self._unit(unit), copy=copy)

    def start(self, station, unit, phase):
        if phase not in PHASES:
            raise RecorderError(f"unknown phase '{phase}'")
        self._add('start', station=self._station(station), unit=self._unit(unit), phase=phase)

    def finish(self, station, unit, phase):
        if phase not in PHASES:
            raise RecorderError(f"unknown phase '{phase}'")
        self._add('finish', station=self._station(station), unit=self._unit(unit), phase=phase)

    def block(self, station, unit, belt):
        self._add('block', station=self._station(station), unit=self._unit(unit), belt=self._belt(belt))

    def leave(self, station, unit, belt):
        self._add('leave', station=self._station(station), unit=self._unit(unit), belt=self._belt(belt))

    def pack(self, station, unit, into):
        self._add('pack', station=self._station(station), unit=self._unit(unit), into=self._unit(into))
        into.size += unit.size

    def reject(self, station, unit, reason='scrap'):
        self.rejected += getattr(unit, 'size', 1)
        self._add('reject', station=self._station(station), unit=self._unit(unit), reason=str(reason))
        self._left()

    def exit(self, station, unit):
        self.exited += getattr(unit, 'size', 1)
        self._add('exit', station=self._station(station), unit=self._unit(unit))
        self._left()

    def down(self, station, name, resource, machine=None):
        """A stop begins: of one machine, or of the whole station when `machine` is left out."""
        self._add('down', station=self._station(station), name=str(name), resource=str(resource), **_machine(machine))

    def up(self, station, name, resource, machine=None):
        self._add('up', station=self._station(station), name=str(name), resource=str(resource), **_machine(machine))

    # ---- the log -------------------------------------------------------------------------------

    def log(self, summary=None):
        """The whole twinlog v1 document."""
        params = self.params
        log = {
            'format': FORMAT,
            'formatVersion': FORMAT_VERSION,
            'line': params.line,
            'name': params.name,
            'source': self.source,
            'scenario': self.scenario,
            'seed': params.seed,
            'options': dict(params.options),
            'paramsHash': params.hash,
            'modelHash': self.model_hash,
            'runSize': params.run_size,
            'horizon': params.horizon,
            'stations': [_station_entry(s) for s in params.stations],
            'belts': [{'id': b['id'], 'from': b['from'], 'to': b['to'], 'capacity': b['capacity']} for b in params.belts],
            'events': self.events,
            'summary': summary,
        }
        if params.shift:
            log['shift'] = params.calendar.header()
        return log

    def events_hash(self):
        """A hash of the events alone: the same seed must give the same hash (validator)."""
        return sha256(canonical(self.events))


def machines_of(station):
    """The machines a station has side by side: the capacity of the resource its first phase holds."""
    phases = [station['phases'][name] for name in PHASES if name in station.get('phases', {})]
    return max(1, int(station['resources'][phases[0]['resource']]['capacity'])) if phases else 1


def _machine(number):
    return {} if number is None else {'machine': int(number)}


def machine_waits(waits, held, machines, copies=1):
    """When the machines of a station had nothing to take, one interval for each idle machine: `waits` are
    the station's [start, stop, machine] waits, `held` [taken, gone, machine] of the units on its machines.
    With one machine, or one in each copy, the waits themselves. A station built in several copies waits copy by copy."""
    if machines <= 1:
        return [(a, b) for a, b, *_ in waits]
    each = machines // copies
    if each == 1:
        return [[a, b] for a, b, *_ in waits]  # every machine says itself when it waits
    copy_of = lambda span: 0 if copies <= 1 or span[2] is None else (span[2] - 1) // each
    idle = []
    for copy in range(copies):
        mine = [span for span in held if copy_of(span) == copy]
        for span in waits:
            if copy_of(span) != copy:
                continue
            start, stop = span[0], span[1]
            points = sorted({start, stop} | {t for one in mine for t in one[:2] if start < t < stop})
            for a, b in zip(points, points[1:]):
                taken = sum(1 for begin, end, *_ in mine if begin <= a and end >= b)
                idle += [[a, b]] * max(0, each - taken)
    return idle


def close_wait(waits, event):
    """Ends the wait that an `arrive` event ends, among a station's [start, stop, machine]."""
    for span in reversed(waits[-64:]):
        if span[1] is None and span[2] == event.get('machine'):
            span[1] = event['t']
            return


def copies_of(station):
    """How many copies of itself a station stands in (params.json), each at the end of a lane."""
    return max(1, len(station.get('lanes') or []))


def down_share(machine, machines):
    """The part of a station that a stop halts: one of its machines, or (no machine named) all of it."""
    return 1 if machine is None or machines <= 1 else 1 / machines


def close_down(downs, event):
    """Ends the stop that an `up` event ends, among a station's [start, stop, name, machine]."""
    for span in reversed(downs):
        if span[1] is None and span[3] == event.get('machine'):
            span[1] = event['t']
            return


def _station_entry(station):
    """A station in the log's header: what the 3D player needs to find it and read its steps."""
    entry = {'id': station['id'], 'code': station.get('code'), 'name': station.get('name')}
    if station.get('label'):
        entry['label'] = station['label']
    if station.get('packs', 1) > 1:
        entry['packs'] = int(station['packs'])
    if machines_of(station) > 1:
        entry['machines'] = machines_of(station)
    if copies_of(station) > 1:
        entry['copies'] = copies_of(station)
    if station.get('stateToPhase'):
        entry['stateToPhase'] = dict(station['stateToPhase'])
    return entry


class Packs:
    """How many released units each unit in a log stands for, followed event by event."""

    def __init__(self):
        self.of = {}

    def feed(self, event):
        """Reads one event; gives the number of released units its unit stands for."""
        unit = event.get('unit')
        if event['kind'] == 'pack':
            self.of[event['into']] = self.members(event['into']) + self.of.pop(unit, [unit])
        return len(self.of.get(unit, (unit,)))

    def members(self, unit):
        return self.of.get(unit, [unit])


class OpenPacks:
    """The released units standing in packs that are not full yet. After scrap the last units of a run
    may be too few to fill a carton or a pallet: once these are all that is left in the line, nothing
    more can happen, and the run is over."""

    def __init__(self, stations):
        self.packs = {station['id']: station.get('packs', 1) for station in stations if station.get('packs', 1) > 1}
        self.taken = {station: [0, 0] for station in self.packs}  # units taken, released units in them

    def take(self, station, size):
        """A station takes a unit; True when that station packs."""
        if station not in self.packs:
            return False
        count, units = self.taken[station]
        self.taken[station] = [0, 0] if count + 1 == self.packs[station] else [count + 1, units + size]
        return True

    @property
    def units(self):
        return sum(units for _, units in self.taken.values())


def write_log(log, path):
    with open(path, 'w', encoding='utf-8') as handle:
        json.dump(log, handle, indent=1, ensure_ascii=False)
        handle.write('\n')
