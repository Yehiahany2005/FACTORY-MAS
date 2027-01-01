"""A shift minute by minute, for watching it in the 3D line (docs/planning/SimPlan.md batch 8): the KPIs so far,
each station's state, and the moments worth jumping to. Worked out from the shift log's events by
the same definitions as kpis.py (sim/KPIS.md), so the last minute is the shift's KPIs exactly.

    shift_timeline(log, params, step=60) -> dict    (twinsim-timeline v1, sim/FORMAT.md)

- series   at the end of each step (t = start + step, start + 2·step, …, end): cumulative planned
           seconds, good and scrapped units, minutes down at the bottleneck and in all, and the
           KPIs so far over the planned time so far: OEE, availability, performance, quality,
           contribution and downtime cost. The browser only reads them.
- stationSeries  for each station, at the end of each step, its KPIs so far as kpis.py gives them
           for a station: units handed on or scrapped, scrap, OEE (its good units × its ideal
           cycle ÷ planned time so far), utilisation, minutes down, starved and blocked shares.
- lanes    for each station and step, the share of the step it was working, down, starved,
           blocked, or in a break (shares of the step's length, inside the working windows as in
           kpis.py; a breakdown in a phase counts as both, as there).
- events   the breaks, every breakdown (station, cause, start, end), every scrapped unit, and the
           moment the target was reached.
- final    kpis(log, params): the whole shift.
"""
import math

from .kpis import EPS, _gone, ideal_cycle, kpis
from .recorder import Packs, close_down, close_wait, copies_of, down_share, machine_waits, machines_of

FORMAT = 'twinsim-timeline'
VERSION = 1


def _r(value, digits=4):
    return None if value is None else round(value, digits)


def _clip(intervals, windows):
    """The parts of the intervals inside the working windows."""
    out = []
    for a, b in intervals:
        for lo, hi in windows:
            x, y = max(a, lo), min(b, hi)
            if y > x:
                out.append((x, y))
    return out


def _spread(intervals, start, step, count):
    """Seconds of the intervals in each step [start + k·step, start + (k+1)·step)."""
    bins = [0.0] * count
    for a, b in intervals:
        a, b = max(a, start), min(b, start + step * count)
        if b <= a:
            continue
        k = int((a - start) // step)
        while a < b - EPS and k < count:
            edge = start + (k + 1) * step
            part = min(b, edge) - a
            if part > 0:
                bins[k] += part
            a = edge
            k += 1
    return bins


def _cumulative(values, total=0.0):
    out = []
    for value in values:
        total += value
        out.append(total)
    return out


def shift_timeline(log, params, step=60):
    shift = log.get('shift')
    if not shift:
        raise ValueError('shift_timeline() needs a shift log (run with --shift / options.shift)')
    start, end = float(shift['start']), float(shift['end'])
    count = max(1, math.ceil((end - start) / step - EPS))
    windows = params.calendar.windows()
    ids = [station['id'] for station in params.stations]
    ideal = {station['id']: ideal_cycle(station) for station in params.stations}
    bottleneck = max(ids, key=lambda s: ideal[s])
    cycle = ideal[bottleneck]

    # The same intervals as kpis.py.
    phases = {s: [] for s in ids}
    downs = {s: [] for s in ids}
    waits = {s: [] for s in ids}
    blocks = {s: [] for s in ids}
    held = {s: {} for s in ids}
    open_phase, exits, rejects = {}, [], []
    handed = {s: [] for s in ids}         # when each station handed a unit on (or scrapped it), in the shift
    packs = Packs()
    for event in log['events']:
        size = packs.feed(event)
        kind, t, s = event['kind'], event['t'], event.get('station')
        if kind == 'start':
            open_phase[(s, event['unit'], event['phase'])] = t
        elif kind == 'finish':
            begun = open_phase.pop((s, event['unit'], event['phase']), None)
            if begun is not None:
                phases[s].append((begun, t))
        elif kind == 'down':
            downs[s].append([t, None, event['name'], event.get('machine')])
        elif kind == 'up':
            close_down(downs[s], event)
        elif kind == 'wait':
            waits[s].append([t, None, event.get('machine')])
        elif kind == 'arrive':
            close_wait(waits[s], event)
            held[s][event['unit']] = [t, None, event.get('machine')]
        elif kind == 'block':
            blocks[s].append([t, None, event['unit']])
        if kind in ('pack', 'clear', 'leave', 'exit', 'reject') and s in held:
            _gone(held[s], blocks[s], event)
        if kind in ('exit', 'reject') and start - EPS <= t <= end + EPS:
            (exits if kind == 'exit' else rejects).extend([(t, s, event['unit'])] * size)
        if kind in ('leave', 'exit', 'reject') and start - EPS <= t <= end + EPS and s in handed:
            handed[s] += [t] * size
    for (s, _, _), begun in open_phase.items():
        phases[s].append((begun, end))
    for table in (downs, waits, blocks, {s: held[s].values() for s in ids}):
        for spans in table.values():
            for span in spans:
                if span[1] is None:
                    span[1] = end
    # By the machine, as kpis.py counts them: shares are of the time of all a station's machines.
    machine_count = {s: machines_of(params.station(s)) for s in ids}
    waits = {s: machine_waits(waits[s], list(held[s].values()), machine_count[s], copies_of(params.station(s))) for s in ids}
    blocks = {s: [(a, b) for a, b, _ in blocks[s]] for s in ids}

    def counts(times):
        bins = [0] * count
        for t in times:
            bins[min(count - 1, max(0, int((t - start) // step)))] += 1
        return _cumulative(bins, 0)

    def stopped(s):
        """The station's stopped seconds in each step; a stop of one of its machines counts for its share."""
        shares = {}
        for a, b, _, machine in downs[s]:
            shares.setdefault(down_share(machine, machine_count[s]), []).append((a, b))
        rows = [[value * share for value in _spread(_clip(spans, windows), start, step, count)] for share, spans in shares.items()]
        return [sum(values) for values in zip(*rows)] if rows else [0.0] * count

    planned = _cumulative(_spread(windows, start, step, count))
    good = counts([t for t, _, _ in exits])
    scrap = counts([t for t, _, _ in rejects])
    down_b = _cumulative(stopped(bottleneck))
    down_all = _cumulative([sum(values) for values in zip(*[stopped(s) for s in ids])])

    economics = params.economics
    series = {key: [] for key in ('t', 'planned', 'good', 'scrap', 'oee', 'availability', 'performance', 'quality', 'downMinutes', 'bottleneckDownMinutes', 'contribution', 'downtimeCost', 'targetPace')}
    target = params.operations['target'].get('perShift')
    total_planned = planned[-1] if planned else 0.0
    for k in range(count):
        p, g, x = planned[k], good[k], scrap[k]
        oee = g * cycle / p if p > EPS else None
        availability = (p - down_b[k]) / p if p > EPS else None
        quality = g / (g + x) if g + x > 0 else None
        performance = oee / (availability * quality) if oee is not None and availability and quality else None
        series['t'].append(_r(min(end, start + (k + 1) * step), 3))
        series['planned'].append(_r(p, 3))
        series['good'].append(g)
        series['scrap'].append(x)
        series['oee'].append(_r(oee))
        series['availability'].append(_r(availability))
        series['performance'].append(_r(performance))
        series['quality'].append(_r(quality))
        series['downMinutes'].append(_r(down_all[k] / 60, 3))
        series['bottleneckDownMinutes'].append(_r(down_b[k] / 60, 3))
        series['contribution'].append(_r(g * economics['marginPerUnit'] - x * economics['scrapCostPerUnit'], 2))
        series['downtimeCost'].append(_r(down_all[k] / 3600 * economics['downtimeCostPerHour'], 2))
        # Where the output should be by now to reach the target: the target × the planned time so far.
        series['targetPace'].append(_r(target * p / total_planned, 2) if target and total_planned > 0 else None)

    # Each station's KPIs so far, with kpis.py's per-station definitions.
    station_series = {}
    for s in ids:
        units = counts(handed[s])
        scraps = counts([t for t, who, _ in rejects if who == s])
        busy = _cumulative(_spread(_clip(phases[s], windows), start, step, count))
        down = _cumulative(stopped(s))
        starved = _cumulative(_spread(_clip(waits[s], windows), start, step, count))
        blocked = _cumulative(_spread(_clip(blocks[s], windows), start, step, count))
        machines = machine_count[s]
        share = lambda x, p: _r(x / p) if p > EPS else None
        station_series[s] = {
            'units': units,
            'scrap': scraps,
            'oee': [share((u - x) * ideal[s], p) for u, x, p in zip(units, scraps, planned)],
            'utilisation': [share(b, p * machines) for b, p in zip(busy, planned)],
            'downMinutes': [_r(d / 60, 3) for d in down],
            'starvedShare': [share(w, p * machines) for w, p in zip(starved, planned)],
            'blockedShare': [share(b, p * machines) for b, p in zip(blocked, planned)],
        }

    sizes = [min(step, end - (start + k * step)) for k in range(count)]
    breaks = _spread([(b['start'], b['end']) for b in shift.get('breaks', [])], start, step, count)
    lanes = {}
    for s in ids:
        # Inside the working windows only, as kpis.py measures them: a break is a break, whatever
        # a station holds through it, so a minute's shares never add up to more than the minute.
        lane = {
            'busy': _spread(_clip(phases[s], windows), start, step, count),
            'down': stopped(s),
            'starved': _spread(_clip(waits[s], windows), start, step, count),
            'blocked': _spread(_clip(blocks[s], windows), start, step, count),
            'break': breaks,
        }
        shared = {'busy', 'starved', 'blocked'} if machine_count[s] > 1 else set()
        lanes[s] = {state: [_r(min(1.0, value / size / (machine_count[s] if state in shared else 1)), 3) if size > 0 else 0 for value, size in zip(values, sizes)] for state, values in lane.items()}

    events = [{'kind': 'break', 'name': b.get('name', 'Break'), 'start': b['start'], 'end': b['end']} for b in shift.get('breaks', [])]
    for s in ids:
        events += [{'kind': 'down', 'station': s, 'name': name, 'start': _r(a, 3), 'end': _r(b, 3), **({} if machine is None else {'machine': machine})} for a, b, name, machine in downs[s] if b > start and a < end]
    events += [{'kind': 'scrap', 'station': s, 't': _r(t, 3), 'unit': unit} for t, s, unit in dict.fromkeys(rejects)]
    if target:
        reached = next((t for i, (t, _, _) in enumerate(sorted(exits)) if i + 1 >= target), None)
        if reached is not None:
            events.append({'kind': 'target', 't': _r(reached, 3), 'name': f'Target of {target} reached'})
    events.sort(key=lambda e: e.get('start', e.get('t', 0)))

    return {
        'format': FORMAT,
        'formatVersion': VERSION,
        'line': log.get('line'),
        'scenario': log.get('scenario'),
        'seed': log.get('seed'),
        'step': step,
        'start': start,
        'end': end,
        'bottleneck': bottleneck,
        'idealCycle': _r(cycle),
        'target': target,
        'currency': economics['currency'],
        'stations': [{'id': s, 'code': params.station(s).get('code'), 'name': params.station(s).get('name'),
                      **({'machines': machine_count[s]} if machine_count[s] > 1 else {}), **({'copies': copies_of(params.station(s))} if copies_of(params.station(s)) > 1 else {})} for s in ids],
        'series': series,
        'stationSeries': station_series,
        'lanes': lanes,
        'events': events,
        'final': kpis(log, params),
    }
