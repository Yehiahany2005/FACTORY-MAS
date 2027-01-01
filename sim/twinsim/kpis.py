"""The industrial KPIs of one shift, worked out from a shift log's events (sim/KPIS.md).

    kpis(log, params) -> dict       params: the twinsim.Params the shift ran on
    kpi_table(log, k) -> str        the KPIs as a table for the terminal

Everything is measured over the shift's working windows (the shift without its breaks; a warm-up
before the shift is not counted). The definitions, with a worked example, are in sim/KPIS.md;
in short:

- planned time      the working windows' total (shift − breaks)
- ideal cycle       a station's typical intake + work + output, ÷ its capacity; the line's
                    bottleneck is the station with the longest ideal cycle
- OEE               good units × the bottleneck's ideal cycle ÷ planned time
                    = availability × performance × quality, where availability is the
                    bottleneck's (planned − down) ÷ planned and quality good ÷ (good + scrap)
- two machines      a station with several machines side by side waits and is blocked by the machine:
                    one of two booths waiting for a minute is half a minute of the station
- packed units      everything is counted in released units: a carton of 4 cars is 4 units, and
                    the cycle of the station that packs it is shared by the 4
- losses            the bottleneck's planned time in units, split into breakdowns, starved,
                    blocked, speed (slower cycles, a unit unfinished at the end), and after the
                    bottleneck (scrap, units still on their way out); they add up exactly to the
                    good output
- bottleneck share  the share of working time each station was the bottleneck: at every moment
                    the station whose current active period (working or broken down, without a
                    pause) is the longest (the active-period method); a station with several machines
                    is working, for this, while all of them are
- money             contribution = good × margin − scrap × scrap cost; downtime cost = every
                    station's downtime hours × the cost per hour (the units breakdowns cost come
                    from comparing with a run without breakdowns: twinsim/experiment.py);
                    running cost = planned hours × the running cost per hour, stopped or not;
                    profit = contribution − running cost − downtime cost, each counted once
- unit balance      in the line at the start + started = good + scrapped + still in the line at
                    the end. What is still in the line is counted by following each unit from place
                    to place, not by subtracting, so a unit a model loses or makes twice shows
- energy            each station's power while it works × its working hours, when every station's
                    power is known (powerKw); else none, never a guess
"""
from .params import PHASES
from .recorder import Packs, close_down, close_wait, copies_of, down_share, machine_waits, machines_of

EPS = 1e-9


def _r(value, digits=4):
    return None if value is None else round(value, digits)


def _ratio(a, b):
    return a / b if b > EPS else None


def _overlap(intervals, windows):
    """Total length of the intervals inside the windows (both lists of (start, stop))."""
    total = 0.0
    for start, stop in intervals:
        for begin, end in windows:
            low, high = max(start, begin), min(stop, end)
            if high > low:
                total += high - low
    return total


def _inside(t, windows):
    return any(begin - EPS <= t <= end + EPS for begin, end in windows)


def _gone(held, blocks, event):
    """A unit leaves a station's machine: it is no longer held there, or blocked. (On the way from a copy back to
    the line it is neither: its `clear` came before its `leave`.)"""
    span = held.get(event['unit'])
    if span and span[1] is None:
        span[1] = event['t']
    if event['kind'] in ('leave', 'clear'):
        for span in blocks[-64:]:
            if span[1] is None and span[2] == event['unit']:
                span[1] = event['t']


def _merge(intervals, gap=1e-6):
    merged = []
    for start, stop in sorted(intervals):
        if merged and start <= merged[-1][1] + gap:
            merged[-1][1] = max(merged[-1][1], stop)
        else:
            merged.append([start, stop])
    return merged


def all_busy(spans, machines):
    """When every machine of a station was working: with a booth free, the station limits nothing. With one
    machine, the spans themselves."""
    if machines <= 1:
        return list(spans)
    points = sorted([(a, 1) for a, _ in spans] + [(b, -1) for _, b in spans])
    found, working, since = [], 0, None
    for t, change in points:
        working += change
        if working >= machines and since is None:
            since = t
        elif working < machines and since is not None:
            if t > since:
                found.append((since, t))
            since = None
    return found


def ideal_cycle(station):
    """A station's ideal seconds per released unit: its typical phases ÷ the capacity of its machine,
    ÷ the units in one it hands on when units are packed together (`unitsEach`)."""
    phases = [station['phases'][name] for name in PHASES if name in station.get('phases', {})]
    if not phases:
        return 0.0
    capacity = int(station['resources'][phases[0]['resource']]['capacity'])
    seconds = sum(float(phase['typical']) for phase in phases) + float(station.get('prepareSeconds', 0) or 0)
    return round(seconds / max(capacity, 1) / station.get('unitsEach', 1), 6)


def _bottleneck_share(active, windows, end):
    """For each station, the share of working time it was the bottleneck (active-period method)."""
    stations = list(active)
    points = sorted({t for spans in active.values() for span in spans for t in span} | {t for w in windows for t in w})
    share = {s: 0.0 for s in stations}
    cursor = {s: 0 for s in stations}
    for a, b in zip(points, points[1:]):
        if b - a <= EPS or not _inside((a + b) / 2, windows):
            continue
        middle, best, longest = (a + b) / 2, None, 0.0
        for s in stations:
            spans = active[s]
            while cursor[s] < len(spans) and spans[cursor[s]][1] <= middle:
                cursor[s] += 1
            if cursor[s] < len(spans) and spans[cursor[s]][0] <= middle:
                length = spans[cursor[s]][1] - spans[cursor[s]][0]
                if length > longest:
                    best, longest = s, length
        if best is not None:
            share[best] += b - a
    total = sum(end - begin for begin, end in windows)
    return {s: _r(share[s] / total if total > 0 else 0.0) for s in stations}


def unit_balance(log, start=None, end=None):
    """Every unit accounted for between two moments (the whole run without them):
    {'before', 'started', 'good', 'scrapped', 'inLine', 'ok'}."""
    place = {}  # unit -> the station, belt or supply it is at; a unit that left the line has none
    count = {'before': 0, 'started': 0, 'good': 0, 'scrapped': 0}
    counting = start is None
    packs = Packs()
    in_line = lambda: sum(len(packs.members(unit)) for unit in place)
    ends = {'release': 'started', 'exit': 'good', 'reject': 'scrapped'}
    for event in log['events']:
        kind, t, unit = event['kind'], event['t'], event.get('unit')
        if not counting and t >= start - EPS:
            counting, count['before'] = True, in_line()
        if end is not None and t > end + EPS:
            break
        size = packs.feed(event)
        if counting and kind in ends:
            count[ends[kind]] += size
        if kind in ('release', 'arrive', 'leave'):
            place[unit] = event.get('belt') or event['station']
        elif kind in ('exit', 'reject', 'pack'):
            place.pop(unit, None)
    if not counting:
        count['before'] = in_line()
    count['inLine'] = in_line()
    count['ok'] = count['before'] + count['started'] == count['good'] + count['scrapped'] + count['inLine']
    return count


def balance_text(b):
    before = f"{b['before']} in the line at the start + " if b['before'] else ''
    return f"{before}{b['started']} started {'=' if b['ok'] else 'is not'} {b['good']} good + {b['scrapped']} scrapped + {b['inLine']} still in the line"


def kpis(log, params):
    shift = log.get('shift')
    if not shift:
        raise ValueError('kpis() needs a shift log (run with --shift / options.shift)')
    start, end = float(shift['start']), float(shift['end'])
    windows = params.calendar.windows()
    planned = sum(b - a for a, b in windows)
    stations = params.stations
    ids = [station['id'] for station in stations]
    ideal = {station['id']: ideal_cycle(station) for station in stations}
    bottleneck = max(ids, key=lambda s: ideal[s])

    phases = {s: [] for s in ids}
    downs = {s: [] for s in ids}          # [start, stop, name, machine]
    waits = {s: [] for s in ids}
    blocks = {s: [] for s in ids}
    held = {s: {} for s in ids}           # unit -> [taken, gone]
    handed = {s: 0 for s in ids}          # units handed on or rejected inside the shift
    scrapped = {s: 0 for s in ids}
    open_phase, released, exits, wip_changes = {}, {}, [], []
    packs = Packs()

    for event in log['events']:
        kind, t, s = event['kind'], event['t'], event.get('station')
        in_shift = start - EPS <= t <= end + EPS
        size = packs.feed(event)
        if kind == 'release':
            released[event['unit']] = t
            wip_changes.append((t, 1))
        elif kind == 'start':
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
        elif kind in ('clear', 'pack'):
            _gone(held[s], blocks[s], event)
        elif kind in ('leave', 'exit', 'reject'):
            _gone(held[s], blocks[s], event)
            if in_shift:
                handed[s] += size
                if kind == 'reject':
                    scrapped[s] += size
            if kind == 'exit':
                exits += [(t, unit) for unit in packs.members(event['unit'])]
            if kind != 'leave':
                wip_changes.append((t, -size))
    # Whatever is still open at the shift's end ends there.
    for (s, _, _), begun in open_phase.items():
        phases[s].append((begun, end))
    for table in (downs, waits, blocks, {s: held[s].values() for s in ids}):
        for spans in table.values():
            for span in spans:
                if span[1] is None:
                    span[1] = end

    good = sum(1 for t, _ in exits if start - EPS <= t <= end + EPS)
    scrap = sum(scrapped.values())
    target = params.operations['target'].get('perShift')

    per_station, raw = {}, {}
    for s in ids:
        busy = _overlap(phases[s], windows)
        machines = machines_of(params.station(s))
        # One of two machines stopped for ten minutes is five minutes of the station's time.
        down = sum((_overlap([(a, b)], windows) * down_share(machine, machines) for a, b, _, machine in downs[s]), 0.0)
        starved = _overlap(machine_waits(waits[s], list(held[s].values()), machines, copies_of(params.station(s))), windows) / machines
        blocked = _overlap([(a, b) for a, b, _ in blocks[s]], windows) / machines
        units, good_here = handed[s], handed[s] - scrapped[s]
        causes = {}
        for a, b, name, machine in downs[s]:
            seconds = _overlap([(a, b)], windows) * down_share(machine, machines)
            entry = causes.setdefault(name, {'seconds': 0.0, 'stops': 0})
            entry['seconds'] += seconds
            if start - EPS <= a <= end + EPS:
                entry['stops'] += 1
        raw[s] = {'down': down, 'starved': starved, 'blocked': blocked, 'units': units}
        available = planned - down
        availability = _ratio(available, planned)
        performance = _ratio(units * ideal[s], available)
        quality = _ratio(good_here, units)
        per_station[s] = {
            'idealCycle': _r(ideal[s]),
            'units': units,
            'scrap': scrapped[s],
            'busy': _r(busy),
            'down': _r(down),
            'starved': _r(starved),
            'blocked': _r(blocked),
            'utilisation': _r(_ratio(busy, planned * machines)),
            'stops': sum(entry['stops'] for entry in causes.values()),
            'downtime': {name: {'seconds': _r(entry['seconds']), 'stops': entry['stops']} for name, entry in causes.items()},
            'availability': _r(availability),
            'performance': _r(performance),
            'quality': _r(quality),
            'oee': _r(_ratio(good_here * ideal[s], planned)),
            # How long the repairs themselves took, where `down` counts only the share of the station they stopped.
            **({'repairSeconds': _r(_overlap([(a, b) for a, b, *_ in downs[s]], windows))} if machines > 1 else {}),
        }

    # The line, measured at its bottleneck.
    b = raw[bottleneck]
    cycle = ideal[bottleneck]
    oee = _ratio(good * cycle, planned)
    availability = _ratio(planned - b['down'], planned)
    quality = _ratio(good, good + scrap)
    performance = oee / (availability * quality) if oee is not None and availability and quality else None

    capacity_units = planned / cycle if cycle > 0 else 0.0
    losses = {
        'capacity': capacity_units,
        'breakdowns': b['down'] / cycle if cycle > 0 else 0.0,
        'starved': b['starved'] / cycle if cycle > 0 else 0.0,
        'blocked': b['blocked'] / cycle if cycle > 0 else 0.0,
    }
    losses['speed'] = capacity_units - losses['breakdowns'] - losses['starved'] - losses['blocked'] - b['units']
    losses['afterBottleneck'] = b['units'] - good
    losses['good'] = good

    # WIP over the shift and lead times of the units that came out in it.
    wip, area, peak, previous = 0, 0.0, 0, start
    for t, change in sorted(wip_changes):
        if t > start:
            span = min(t, end) - previous
            if span > 0:
                area += wip * span
                previous = min(t, end)
        wip += change
        if start <= t <= end:
            peak = max(peak, wip)
    area += wip * max(0.0, end - previous)
    lead = sorted(t - released[unit] for t, unit in exits if start - EPS <= t <= end + EPS and unit in released)
    p95 = lead[min(len(lead) - 1, int(0.95 * len(lead)))] if lead else None

    # A station limits the line while every one of its machines works or is stopped.
    own = lambda s: [(a, c) for a, c, _, machine in downs[s] if machine is not None]
    active = {s: _merge(all_busy(phases[s] + own(s), machines_of(params.station(s))) + [(a, c) for a, c, _, machine in downs[s] if machine is None]) for s in ids}
    share = _bottleneck_share(active, windows, end)

    economics = params.economics
    down_hours = sum(raw[s]['down'] for s in ids) / 3600
    contribution = good * economics['marginPerUnit'] - scrap * economics['scrapCostPerUnit']
    downtime_cost = down_hours * economics['downtimeCostPerHour']
    running_cost = planned / 3600 * economics['runningCostPerHour']
    powers = [station.get('powerKw') for station in stations]
    kwh = None if any(power is None for power in powers) else sum(power * per_station[s]['busy'] / 3600 for s, power in zip(ids, powers))

    return {
        'shift': {'start': start, 'end': end, 'plannedSeconds': _r(planned), 'breaks': shift['breaks']},
        'output': {
            'good': good,
            'scrap': scrap,
            'target': target,
            'attainment': _r(_ratio(good, target)) if target else None,
            'hit': (good >= target) if target else None,
        },
        'units': unit_balance(log, start, end),
        'throughputPerHour': _r(good / (planned / 3600) if planned > 0 else 0.0),
        'oee': {
            'oee': _r(oee), 'availability': _r(availability), 'performance': _r(performance), 'quality': _r(quality),
            'bottleneck': bottleneck, 'idealCycle': _r(cycle),
        },
        'losses': {key: _r(value) for key, value in losses.items()},
        'downtime': {'seconds': _r(down_hours * 3600), 'stops': sum(per_station[s]['stops'] for s in ids)},
        'bottleneckShare': share,
        'wip': {'mean': _r(area / (end - start) if end > start else 0.0), 'max': peak},
        'leadTime': {'mean': _r(sum(lead) / len(lead) if lead else None), 'p95': _r(p95), 'max': _r(lead[-1] if lead else None)},
        'quality': {'firstPassYield': _r(quality)},
        'money': {
            'currency': economics['currency'],
            'contribution': _r(contribution, 2),
            'scrapCost': _r(scrap * economics['scrapCostPerUnit'], 2),
            'downtimeCost': _r(downtime_cost, 2),
            'runningCost': _r(running_cost, 2),
            'profit': _r(contribution - running_cost - downtime_cost, 2),
            'assumed': bool(economics.get('assumed')),
        },
        'energy': {'kwh': _r(kwh), 'perGoodUnit': _r(_ratio(kwh, good)) if kwh is not None else None},
        'stations': per_station,
    }


def _pct(value):
    return '—' if value is None else f'{value * 100:.1f} %'


def kpi_table(log, k):
    names = {station['id']: f"{station.get('code') or ''} {station.get('name') or station['id']}".strip() for station in log['stations']}
    out, oee, losses, money = k['output'], k['oee'], k['losses'], k['money']
    hours = k['shift']['plannedSeconds'] / 3600
    target = f" · target {out['target']} ({_pct(out['attainment'])}, {'hit' if out['hit'] else 'missed'})" if out['target'] else ''
    lines = [
        f"{log['name']} · one shift ({hours:g} h working) · scenario {log['scenario']} · seed {log['seed']}",
        f"output {out['good']} good, {out['scrap']} scrap{target}",
        f"units: {balance_text(k['units'])}",
        f"throughput {k['throughputPerHour']}/h · WIP mean {k['wip']['mean']}, max {k['wip']['max']} · lead time mean {k['leadTime']['mean']} s, p95 {k['leadTime']['p95']} s",
        f"OEE {_pct(oee['oee'])} = availability {_pct(oee['availability'])} × performance {_pct(oee['performance'])} × quality {_pct(oee['quality'])} (at {names[oee['bottleneck']]}, ideal {oee['idealCycle']} s)",
        f"losses (units): capacity {losses['capacity']:.1f} − breakdowns {losses['breakdowns']:.1f} − starved {losses['starved']:.1f} − blocked {losses['blocked']:.1f} − speed {losses['speed']:.1f} − after bottleneck {losses['afterBottleneck']:.1f} = {losses['good']} good",
        f"money ({money['currency']}{', rates assumed' if money['assumed'] else ''}): contribution {money['contribution']:.2f} · scrap cost {money['scrapCost']:.2f} · downtime cost {money['downtimeCost']:.2f} · running cost {money['runningCost']:.2f} · profit {money['profit']:.2f}",
        '',
        f"{'station':<28}{'units':>6}{'OEE':>8}{'avail':>8}{'util':>7}{'starv %':>8}{'block %':>8}{'down min':>9}{'stops':>6}{'bneck %':>8}",
    ]
    planned = k['shift']['plannedSeconds']
    for s, st in k['stations'].items():
        lines.append(
            f"{names[s][:27]:<28}{st['units']:>6}{_pct(st['oee']):>8}{_pct(st['availability']):>8}{st['utilisation']:>7.2f}"
            f"{st['starved'] / planned * 100:>7.1f}%{st['blocked'] / planned * 100:>7.1f}%{st['down'] / 60:>9.1f}{st['stops']:>6}{k['bottleneckShare'][s] * 100:>7.1f}%"
        )
    causes = [(names[s], name, entry) for s, st in k['stations'].items() for name, entry in st['downtime'].items()]
    if causes:
        lines.append('downtime: ' + ' · '.join(f"{who} {name} {entry['seconds'] / 60:.1f} min ({entry['stops']} stops)" for who, name, entry in sorted(causes, key=lambda c: -c[2]['seconds'])))
    return '\n'.join(lines)
