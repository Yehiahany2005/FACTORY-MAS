"""The building blocks of a line, as SimPy processes and resources, behaving like the 3D line.

Each block mirrors what the kit does in the 3D scene (src/station/kit/Line.js, Ports.js), so the
same params give the same timing in SimPy and in 3D:

    Source(env, rec, params)                 the line's supply: hands out units 1..runSize to the
                                             first station (kit: the line's first input port); in
                                             shift mode a unit is always ready (unlimited supply)
    Belt(env, rec, belt)                     the belt between two stations: holds `capacity` units,
                                             each rides `travelSeconds`, one enters every
                                             `spacingSeconds` (kit: ProductionLine's belts)
    Sink(env, rec, station_id)               where finished units leave the line (last output port)
    Station(env, rec, params, station, inlet, outlet)
                                             one station: a SimPy Resource (its machine) that takes
                                             a unit from its inlet, runs its phases (intake, work,
                                             output), may break down, may scrap the unit, and puts
                                             it on its outlet, waiting while the outlet is full. With
                                             several machines side by side each stops on its own

An inlet has can_take(), take() and waiting; an outlet has can_put(unit) and put(station, unit).
A model may write its own blocks with the same methods (sim/README.md, "Writing your own block").

In shift mode (params.shift) a Station takes no new unit during a break (params.calendar): it
finishes the unit it is on, then waits for the break to end. A planned stop marked `inBreak`
(cleaning, a bit change) is done while it waits.
"""
from collections import deque

import simpy

from .params import PHASES
from .recorder import Unit

EPS = 1e-9


class _Signal:
    """Wakes every process waiting on a block when its state changes."""

    def __init__(self, env):
        self.env = env
        self.event = env.event()

    def notify(self):
        event, self.event = self.event, self.env.event()
        event.succeed()

    def wait(self, until=None):
        """An event: the next change, or the time `until` (absolute), whichever is first."""
        if until is None:
            return self.event
        return self.env.any_of([self.event, self.env.timeout(max(0.0, until - self.env.now))])


class Source:
    """Units 1..runSize, released one at a time to the first station; in shift mode as many as
    the first station takes (the supply never runs out during a shift)."""

    id = 'source'

    def __init__(self, env, rec, params, waiting='Run complete: every unit released'):
        self.env = env
        self.rec = rec
        self.run_size = None if params.shift else params.run_size
        self.released = 0
        self.waiting = waiting

    def can_take(self):
        return self.run_size is None or self.released < self.run_size

    def take(self, station_id, calendar=None):
        if not self.can_take():
            yield self.env.event()  # never triggers: the run is over for this station
        self.released += 1
        unit = Unit(self.released)
        self.rec.release(unit, station_id)
        return unit


class Belt:
    """A belt conveyor between two stations, first in first out (kit ProductionLine belts).

    A unit put on the belt reaches its end `travelSeconds` later, but never sooner than
    `spacingSeconds` after the unit in front was taken (it queues one pitch behind it). The belt
    takes a new unit while it holds fewer than `capacity` and the last one has moved a pitch on.
    """

    def __init__(self, env, rec, belt, waiting=None):
        self.env = env
        self.rec = rec
        self.id = belt['id']
        self.capacity = int(belt['capacity'])
        self.travel = float(belt['travelSeconds'])
        self.spacing = float(belt['spacingSeconds'])
        self.items = deque()  # (unit, time it went on)
        self.held = 0  # a unit at the end that a station will take when the break is over
        self.last_put = float('-inf')
        self.last_take = float('-inf')
        self.waiting = waiting or belt.get('waiting') or f"Waiting for {belt['from']}"
        self.signal = _Signal(env)

    # outlet side --------------------------------------------------------------------------------

    def room_at(self):
        """When the next unit may go on (None while the belt is full)."""
        if len(self.items) + self.held >= self.capacity:
            return None
        return max(self.env.now, self.last_put + self.spacing)

    def can_put(self, unit=None):
        at = self.room_at()
        return at is not None and at <= self.env.now + EPS

    def put(self, station_id, unit):
        while not self.can_put(unit):
            yield self.signal.wait(self.room_at())
        self.items.append((unit, self.env.now))
        self.last_put = self.env.now
        self.rec.leave(station_id, unit, self.id)
        self.signal.notify()

    # inlet side ---------------------------------------------------------------------------------

    def ready_at(self):
        """When the front unit is at the end of the belt (None while the belt is empty)."""
        if not self.items:
            return None
        _, put_at = self.items[0]
        return max(put_at + self.travel, self.last_take + self.spacing)

    def can_take(self):
        at = self.ready_at()
        return at is not None and at <= self.env.now + EPS

    def take(self, station_id, calendar=None):
        while not self.can_take():
            yield self.signal.wait(self.ready_at())
        unit, _ = self.items.popleft()
        self.last_take = self.env.now
        if calendar and calendar.break_at(self.env.now) is not None:
            # It came during a break: nobody takes it off, so it keeps its place until the break is over.
            self.held = 1
            yield from calendar.hold(self.env)
            self.held = 0
        self.signal.notify()
        return unit


class Sink:
    """The end of the line: a finished unit leaves (exit)."""

    id = 'sink'

    def __init__(self, env, rec, station_id=None):
        self.env = env
        self.rec = rec

    def can_put(self, unit=None):
        return True

    def put(self, station_id, unit):
        self.rec.exit(station_id, unit)
        return
        yield  # a generator, like Belt.put


class _Lane(Belt):
    """The way to one copy of a station, or from it back to the line (`lanes` in params): a belt inside the
    station. Nothing of it is a belt of the line, so what goes onto it is written as the station's own."""

    def __init__(self, env, lane, waiting=None):
        super().__init__(env, None, {'id': 'lane', 'from': '', 'capacity': lane['places'], **lane}, waiting=waiting or 'Waiting')

    def add(self, unit):
        self.items.append((unit, self.env.now))
        self.last_put = self.env.now
        self.signal.notify()

    def room(self):
        while not self.can_put():
            yield self.signal.wait(self.room_at())


class _Merge:
    """Where the lanes of a station's copies come together again, up to the line. Units move on at one speed and
    keep a pitch apart, so one may drive in once it will be at the end a pitch after the unit before it. They go
    in the order they came: the copy with the longer way in would else always be first, and the other never."""

    def __init__(self, env, spacing):
        self.env = env
        self.spacing = float(spacing)
        self.items = deque()  # (unit, when it is at the end)
        self.waiting = deque()  # the units at the end of their lanes, first come first
        self.last_out = float('-inf')
        self.signal = _Signal(env)

    def ready_at(self):
        """When the front unit is at the end (None while there is none)."""
        return max(self.items[0][1], self.last_out + self.spacing) if self.items else None

    def last_at(self):
        """When the unit in last is at the end, if the front one could leave now."""
        at = self.last_out
        for n, (_, ready) in enumerate(self.items):
            at = max(ready, at + self.spacing, self.env.now if n == 0 else 0.0)
        return at

    def enter(self, unit, seconds):
        self.waiting.append(unit)
        while True:
            if self.waiting[0] is not unit:
                yield self.signal.wait(None)
                continue
            wait = self.last_at() + self.spacing - seconds - self.env.now
            if wait <= EPS:
                break
            yield self.signal.wait(self.env.now + max(wait, 0.01))
        self.waiting.popleft()
        self.items.append((unit, self.env.now + seconds))
        self.signal.notify()


class _Breakdown:
    def __init__(self, entry, params, rng):
        self.name = entry['name']
        self.resource = entry['resource']
        self.mtbf = float(entry['mtbf'])
        self.mttr = float(entry['mttr'])
        self.in_break = bool(entry.get('planned') and entry.get('inBreak'))
        self.params = params
        self.rng = rng
        self.busy = 0.0
        self.next = params.expovariate(self.mtbf, rng)


class _Machine:
    """One of the machines side by side in a station: it stops, and is repaired, on its own."""

    def __init__(self, env, number, breakdowns):
        self.number = number       # 1, 2, ...; None when the station has only this one
        self.breakdowns = breakdowns
        self.repaired = None       # an event while it is down
        self.taken = False         # it has a unit, or waits for one
        self.working = False       # a unit is in its phases
        self.idle = _Signal(env)


class _Copy:
    """What takes units in one place of the station: all of it, or one of the copies its lanes lead to."""

    def __init__(self, env, number, machines, inlet, outlet):
        self.number = number       # 1, 2, ...; None without lanes
        self.machines = machines
        self.inlet = inlet
        self.outlet = outlet
        self.resource = simpy.Resource(env, capacity=len(machines))

    def next_machine(self):
        """The first free machine, one that is not stopped when there is a choice."""
        free = [machine for machine in self.machines if not machine.taken]
        return next((machine for machine in free if machine.repaired is None), free[0])

    def load(self, packs):
        """(stopped, work in hand and on its way for each machine, place): the lowest gets the next unit."""
        stopped = all(machine.repaired is not None for machine in self.machines)
        waiting = len(self.inlet.items) / packs + sum(1 for machine in self.machines if machine.working)
        return (stopped, waiting / len(self.machines), self.number)


class Station:
    """One station of the line.

    Its machine is a SimPy Resource with the capacity of the resource its intake phase uses: the
    station takes a unit only when a place on the machine is free, and keeps it until the unit is
    on the outlet (a finished unit that can't leave blocks the station, as in 3D).

    Before each phase a machine checks its breakdowns: each counts the seconds its resource has
    worked there, and fails once that passes an exponential draw with mean `mtbf`; the repair takes an
    exponential draw with mean `mttr`. With several machines side by side each one has clocks and
    repairs of its own, and the others work on; only a breakdown marked `wholeStation` (something they
    share, like the power) counts the work of all of them and stops them all.

    When the station takes a unit it decides, with chance `scrapRate`, that the unit is scrap: it
    still runs every phase (the output phase is the reject path) and then leaves the line.

    A station that packs (`packs` N in params) takes N units for each one it hands on. It first gets
    its carton or pallet ready (`prepareSeconds`), then takes units as they come; the phases start
    once all N are there. The first unit stands for the whole pack from then on.

    A station built several times side by side (the line's `machines`) has `lanes`, one entry for each
    copy: { in, out }. `in` { travelSeconds, spacingSeconds, places } is the way from the line to the copy,
    left out at a line's first station, where each copy has a supply of its own. `out` is the way back, with
    `mergeSeconds` for its last part, which the copies share; left out at the last station. A unit goes to
    the copy with the least work in hand and on its way, and stays with it.
    """

    def __init__(self, env, rec, params, station, inlet, outlet):
        self.env = env
        self.rec = rec
        self.params = params
        self.spec = station
        self.id = station['id']
        self.inlet = inlet
        self.outlet = outlet
        self.phases = [(name, station['phases'][name]) for name in PHASES if name in station.get('phases', {})]
        if not self.phases:
            raise ValueError(f'{self.id}: a station needs at least one phase')
        capacity = int(station['resources'][self.phases[0][1]['resource']]['capacity'])
        self.packs = int(station.get('packs', 1))
        self.prepare = float(station.get('prepareSeconds', 0) or 0)
        self.times = params.rng(f'{self.id}/times')
        self.scrap_rate = float(station.get('scrapRate', 0) or 0)
        self.scrap = params.rng(f'{self.id}/scrap')
        self.repaired = None  # an event while the whole station is down
        self.calendar = params.calendar if params.shift else None

        # The first machine's stops come when they always did; each other one has its own luck.
        entries = station.get('breakdowns', [])
        shared = [entry for entry in entries if capacity > 1 and entry.get('wholeStation')]
        breakdown = lambda entry, n: _Breakdown(entry, params, params.rng(f"{self.id}/breakdown/{entry['name']}" + (f'/{n}' if n > 1 else '')))
        self.shared = [breakdown(entry, 1) for entry in shared]
        self.machines = [_Machine(env, n if capacity > 1 else None, [breakdown(entry, n) for entry in entries if entry not in shared])
                         for n in range(1, capacity + 1)]

        lanes = station.get('lanes') or []
        if lanes:
            if capacity % len(lanes):
                raise ValueError(f'{self.id}: {capacity} machines can not stand on {len(lanes)} lanes')
            each = capacity // len(lanes)
            self.copies = [_Copy(env, n + 1, self.machines[n * each:(n + 1) * each],
                                 _Lane(env, lane['in'], inlet.waiting) if lane.get('in') else inlet,
                                 _Lane(env, lane['out']) if lane.get('out') else outlet)
                           for n, lane in enumerate(lanes)]
            if lanes[0].get('in'):
                env.process(self.split())
            if lanes[0].get('out'):
                self.merging = _Merge(env, lanes[0]['out']['spacingSeconds'])
                env.process(self.merged())
                for copy, lane in zip(self.copies, lanes):
                    env.process(self.merge(copy.outlet, float(lane['out']['mergeSeconds'])))
        else:
            self.copies = [_Copy(env, None, self.machines, inlet, outlet)]
        self.process = [env.process(self.run(copy)) for copy in self.copies][0]
        if self.calendar and params.options['breakdowns']:
            for machine in self.machines:
                if any(breakdown.in_break for breakdown in machine.breakdowns):
                    env.process(self.stop_in_breaks(machine.breakdowns, [machine], machine))
            if any(breakdown.in_break for breakdown in self.shared):
                env.process(self.stop_in_breaks(self.shared, self.machines))

    def run(self, copy):
        """Takes the next unit whenever a machine is free (and, in a shift, no break is on),
        and works on it."""
        while True:
            request = copy.resource.request()
            yield request
            if self.calendar:
                yield from self.calendar.hold(self.env)
            machine = copy.next_machine()
            machine.taken = True
            if self.prepare:
                yield self.env.timeout(self.prepare)
            unit = yield from self.take(copy, machine)
            for _ in range(self.packs - 1):
                self.rec.pack(self.id, (yield from self.take(copy, machine)), unit)
            self.env.process(self.serve(unit, request, copy, machine))

    def take(self, copy, machine):
        if not copy.inlet.can_take():
            self.rec.wait(self.id, copy.inlet.waiting, machine=machine.number)
        unit = yield from copy.inlet.take(self.id, self.calendar)
        self.rec.arrive(self.id, unit, copy.inlet.id, machine=machine.number)
        return unit

    def serve(self, unit, request, copy, machine):
        rec, env = self.rec, self.env
        if self.params.options['scrap'] and self.scrap_rate > 0:
            unit.data['reject'] = self.scrap.random() < self.scrap_rate
        machine.working = True
        for name, phase in self.phases:
            yield from self.check_breakdowns(phase['resource'], machine)
            rec.start(self.id, unit, name)
            seconds = self.params.sample(phase, self.times)
            yield env.timeout(seconds)
            for breakdown in machine.breakdowns + self.shared:
                if breakdown.resource == phase['resource']:
                    breakdown.busy += seconds
            rec.finish(self.id, unit, name)
        machine.working = False
        machine.idle.notify()
        if unit.data.get('reject'):
            rec.reject(self.id, unit, 'scrap')
        elif copy.outlet is not self.outlet:
            if not copy.outlet.can_put(unit):
                rec.block(self.id, unit, self.outlet.id)
            yield from copy.outlet.room()
            copy.outlet.add(unit)
            rec.clear(self.id, unit, copy.number)
        else:
            if not self.outlet.can_put(unit):
                rec.block(self.id, unit, self.outlet.id)
            yield from self.outlet.put(self.id, unit)
        machine.taken = False
        copy.resource.release(request)

    # ---- the lanes of a station built several times --------------------------------------------

    def split(self):
        """Sends each unit that comes down one of the lanes, a whole pack to the same copy."""
        while True:
            yield from self.ready()
            while True:
                room = [copy for copy in self.copies if copy.inlet.can_put()]
                if room:
                    break
                times = [at for at in (copy.inlet.room_at() for copy in self.copies) if at is not None]
                waits = [copy.inlet.signal.wait(None) for copy in self.copies]
                if times:
                    waits.append(self.env.timeout(max(0.0, min(times) - self.env.now)))
                yield self.env.any_of(waits)
            copy = min(room, key=lambda copy: copy.load(self.packs))
            for n in range(self.packs):
                if n:
                    yield from self.ready()
                    yield from copy.inlet.room()
                unit = yield from self.inlet.take(self.id)
                self.rec.split(self.id, unit, self.inlet.id, copy.number)
                copy.inlet.add(unit)

    def ready(self):
        """Until the line has a unit for the station (for ever once the supply has run out)."""
        while not self.inlet.can_take():
            signal = getattr(self.inlet, 'signal', None)
            yield signal.wait(self.inlet.ready_at()) if signal else self.env.event()

    def merge(self, lane, seconds):
        """Brings what a copy has finished, once it is at the end of its lane, in among the others."""
        while True:
            while not lane.can_take():
                yield lane.signal.wait(lane.ready_at())
            unit = lane.items[0][0]
            yield from self.merging.enter(unit, seconds)
            lane.items.popleft()
            lane.last_take = self.env.now
            lane.signal.notify()

    def merged(self):
        """Puts the units that came together back on the line."""
        zone = self.merging
        while True:
            at = zone.ready_at()
            if at is None or at > self.env.now + EPS:
                yield zone.signal.wait(at)
                continue
            yield from self.outlet.put(self.id, zone.items[0][0])
            zone.items.popleft()
            zone.last_out = self.env.now
            zone.signal.notify()

    # ---- stops ---------------------------------------------------------------------------------

    def check_breakdowns(self, resource, machine):
        """Waits out a stop in progress, or starts one that is due."""
        for stopped in (machine, self):
            if stopped.repaired is not None:
                yield stopped.repaired
                return
        if not self.params.options['breakdowns']:
            return
        for breakdown in machine.breakdowns:
            if breakdown.resource == resource and breakdown.busy >= breakdown.next:
                yield from self.stop(breakdown, machine)
        for breakdown in self.shared:
            if self.repaired is not None:
                yield self.repaired
            if breakdown.resource == resource and breakdown.busy >= breakdown.next:
                yield from self.stop(breakdown)

    def stop(self, breakdown, machine=None):
        """One stop, of a machine or of the whole station, from down to up; its working time counts
        from zero again after it."""
        stopped, number = machine or self, machine.number if machine else None
        stopped.repaired = self.env.event()
        self.rec.down(self.id, breakdown.name, breakdown.resource, machine=number)
        yield self.env.timeout(self.params.expovariate(breakdown.mttr, breakdown.rng))
        self.rec.up(self.id, breakdown.name, breakdown.resource, machine=number)
        breakdown.busy = 0.0
        breakdown.next = self.params.expovariate(breakdown.mtbf, breakdown.rng)
        repaired, stopped.repaired = stopped.repaired, None
        repaired.succeed()

    def stop_in_breaks(self, breakdowns, machines, machine=None):
        """Does the planned stops marked `inBreak` in every break, once the unit in hand is finished,
        whether or not they are due: that is the point of planning them. A break brings a stop
        forward, it never puts one off: one that comes due between breaks still stops the line then.
        One that lasts longer than the break holds the machine up after it."""
        stopped = machine or self
        for begin, end, _ in self.calendar.breaks:
            yield self.env.timeout(max(0.0, begin - self.env.now))
            for breakdown in breakdowns:
                if not breakdown.in_break:
                    continue
                while stopped.repaired is not None or any(one.working for one in machines):
                    if stopped.repaired is not None:
                        yield stopped.repaired
                    else:
                        yield next(one for one in machines if one.working).idle.wait()
                if self.env.now < end and breakdown.busy > 0:
                    yield from self.stop(breakdown, machine)
