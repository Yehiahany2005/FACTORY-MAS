"""The run's KPIs, worked out from a twinlog's events alone (sim/FORMAT.md, "summary").

The same function serves the run command, the validator and the analyst, so every number they
show comes from one piece of code and can be traced back to the events. A 3D-recorded log
(source 'twin') gets the same summary as a SimPy one, which is what makes them comparable.

    summarize(log) -> dict

A shift log (header `shift`) is summarised over the whole run up to the shift's end; its
industrial KPIs over the shift itself come from twinsim/kpis.py.
"""

from .recorder import OpenPacks, Packs, close_down, close_wait, down_share, machine_waits


def _r(value, digits=4):
    return None if value is None else round(value, digits)


def _closed(intervals, end):
    """Sum of [start, stop) intervals cut at `end`; one still open counts until `end`."""
    return sum(max(0.0, min(stop if stop is not None else end, end) - start) for start, stop, *_ in intervals)


def summarize(log):
    events = log['events']
    station_ids = [station['id'] for station in log['stations']]
    machines = {station['id']: station.get('machines', 1) for station in log['stations']}  # side by side in a station
    copies = {station['id']: station.get('copies', 1) for station in log['stations']}
    run_size = int(log['runSize'])

    released = {}
    exits = []        # (t, unit)
    rejects = []      # (t, unit, station)
    busy = {s: 0.0 for s in station_ids}
    starts = {}       # (station, unit, phase) -> t
    waits = {s: [] for s in station_ids}
    blocks = {s: [] for s in station_ids}
    held = {s: {} for s in station_ids}  # unit -> [taken, gone]
    downs = {s: [] for s in station_ids}
    units_done = {s: 0 for s in station_ids}
    last_size = 1  # released units in the last unit that left
    last_done = {s: 0.0 for s in station_ids}  # when the station last handed a unit on
    belt_now = {b['id']: 0 for b in log['belts']}
    belt_max = {b['id']: 0 for b in log['belts']}
    belt_capacity = {b['id']: int(b['capacity']) for b in log['belts']}
    belt_full = {b['id']: [] for b in log['belts']}  # intervals the belt had no room
    wip_changes = []  # (t, +1 / -1)

    open_packs = OpenPacks(log['stations'])
    packs = Packs()  # everything is counted in released units: a carton of 4 cars is 4
    for event in events:
        kind, t = event['kind'], event['t']
        size = packs.feed(event)
        station = event.get('station')
        if kind in ('pack', 'clear', 'leave', 'exit', 'reject') and held.get(station, {}).get(event['unit'], [0, 0])[1] is None:
            held[station][event['unit']][1] = t
        if kind == 'release':
            released[event['unit']] = t
            wip_changes.append((t, 1))
        elif kind == 'wait':
            waits[station].append([t, None, event.get('machine')])
        elif kind == 'arrive':
            open_packs.take(station, size)
            held[station][event['unit']] = [t, None, event.get('machine')]
            close_wait(waits[station], event)
        if kind in ('arrive', 'split'):  # off its belt: at the machine, or down the lane to it
            belt = event['source']
            if belt in belt_now:
                if belt_now[belt] == belt_capacity[belt] and belt_full[belt]:
                    belt_full[belt][-1][1] = t
                belt_now[belt] -= 1
        elif kind == 'start':
            starts[(station, event['unit'], event['phase'])] = t
        elif kind == 'finish':
            begun = starts.pop((station, event['unit'], event['phase']), None)
            if begun is not None:
                busy[station] += t - begun
        elif kind == 'block':
            blocks[station].append([t, None, event['unit']])
        if kind in ('leave', 'clear'):
            for span in blocks[station][-64:]:  # a station with two machines can have two units blocked
                if span[1] is None and span[2] == event['unit']:
                    span[1] = t
        if kind == 'leave':
            belt = event['belt']
            belt_now[belt] += 1
            belt_max[belt] = max(belt_max[belt], belt_now[belt])
            if belt_now[belt] == belt_capacity[belt]:
                belt_full[belt].append([t, None])
            units_done[station] += size
            last_done[station] = t
        elif kind == 'reject':
            rejects += [(t, unit, station) for unit in packs.members(event['unit'])]
            units_done[station] += size
            last_done[station] = t
            wip_changes.append((t, -size))
        elif kind == 'exit':
            exits += [(t, unit) for unit in packs.members(event['unit'])]
            last_size = size
            units_done[station] += size
            last_done[station] = t
            wip_changes.append((t, -size))
        elif kind == 'down':
            downs[station].append([t, None, None, event.get('machine')])
        elif kind == 'up':
            close_down(downs[station], event)

    leaving = [t for t, _ in exits] + [t for t, _, _ in rejects]
    last_event = events[-1]['t'] if events else 0.0
    if log.get('shift'):
        # A shift ends by the clock: it ran to its end, with units still in the line.
        finished = True
        makespan = float(log['shift']['end'])
    else:
        # Units in a pack that can't be filled any more end the run too (they stay in `inProcess`).
        finished = len(exits) + len(rejects) + open_packs.units >= run_size
        makespan = max(leaving) if finished and leaving else last_event

    # Throughput: good units over the whole run, and once the line is full (takt between exits).
    # A pack that leaves is many units at once: the time since the pack before it is shared by them.
    exit_times = sorted(t for t, _ in exits)
    later = [t for t in exit_times if t > exit_times[0]] if last_size > 1 else exit_times[1:]
    takt = (exit_times[-1] - exit_times[0]) / len(later) if later else None

    # WIP: units in the line, time-weighted over the run.
    wip, area, peak, previous = 0, 0.0, 0, 0.0
    for t, change in sorted(wip_changes):
        t = min(t, makespan)
        area += wip * (t - previous)
        previous = t
        wip += change
        peak = max(peak, wip)
    area += wip * max(0.0, makespan - previous)

    lead = [t - released[unit] for t, unit in exits if unit in released]

    # Two machines working for a minute are one minute of the station's work.
    busy = {s: busy[s] / machines[s] for s in station_ids}
    stopped = lambda s: sum(_closed([span], makespan) * down_share(span[3], machines[s]) for span in downs[s])
    stations = {}
    for s in station_ids:
        # Starved: waiting for work before the station's last unit; after it the run is over for it.
        until = last_done[s] or makespan
        ends = lambda spans: [(a, until if b is None else b, machine) for a, b, machine in spans]
        starved = _closed(machine_waits(ends(waits[s]), ends(held[s].values()), machines[s], copies[s]), until) / machines[s]
        blocked = _closed(blocks[s], makespan) / machines[s]
        down = stopped(s)
        stations[s] = {
            'units': units_done[s],
            'busy': _r(busy[s]),
            'starved': _r(starved),
            'blocked': _r(blocked),
            'down': _r(down),
            'breakdowns': len(downs[s]),
            'utilisation': _r(busy[s] / makespan if makespan > 0 else 0.0),
        }
    # The bottleneck: what limits the line for the longest time. A station limits while it works
    # or is broken down (its active time); a belt limits while it is full, because then the
    # station before it can't hand on. The longest of these is named.
    limits = {('station', s): busy[s] + stopped(s) for s in station_ids}
    limits.update({('belt', b): _closed(belt_full[b], makespan) for b in belt_full})
    bottleneck_kind, bottleneck = max(limits, key=limits.get) if limits else (None, None)

    return {
        'finished': finished,
        'makespan': _r(makespan),
        'released': len(released),
        'exited': len(exits),
        'rejected': len(rejects),
        'inProcess': len(released) - len(exits) - len(rejects),
        'throughputPerHour': _r(len(exits) / makespan * 3600 if makespan > 0 else 0.0),
        'taktSeconds': _r(takt),
        'steadyPerHour': _r(3600 / takt if takt else None),
        'leadTime': {
            'mean': _r(sum(lead) / len(lead) if lead else None),
            'min': _r(min(lead) if lead else None),
            'max': _r(max(lead) if lead else None),
        },
        'wip': {'mean': _r(area / makespan if makespan > 0 else 0.0), 'max': peak},
        'belts': {belt: {'maxUnits': belt_max[belt], 'fullSeconds': _r(_closed(belt_full[belt], makespan))} for belt in belt_max},
        'stations': stations,
        'bottleneck': bottleneck,
        'bottleneckKind': bottleneck_kind,
    }
