"""Several machines side by side: each stops on its own, and the copies of a station share its units over lanes."""
import pytest

from conftest import line, station
from test_blocks import run, times
from twinsim import Params
from twinsim.kpis import kpis, unit_balance
from twinsim.run import simulate
from twinsim.timeline import shift_timeline

JAM = {'resource': 'm', 'name': 'Jam', 'mtbf': 20, 'mttr': 30}


def lanes(count, first=False, last=False, places=1, travel=5.0, spacing=1.0, merge=1.0):
    way = {'travelSeconds': travel, 'spacingSeconds': spacing, 'places': places}
    return [{'in': None if first else dict(way), 'out': None if last else {**way, 'mergeSeconds': merge}} for _ in range(count)]


def doubled(copies=2, **station_options):
    """a (fast) → b, standing there `copies` times → c (fast)."""
    middle = station('b', 1, 8, 1, capacity=copies, **station_options)
    middle['lanes'] = lanes(copies)
    return line([station('a', 0.5, 0.5, 0.5), middle, station('c', 0.5, 0.5, 0.5)], run_size=12)


def test_one_machine_stops_while_the_others_work_on(flow_model):
    log = run(flow_model, line([station('a', 1, 8, 1, capacity=2, breakdowns=[JAM])], run_size=30))
    downs = [e for e in log['events'] if e['kind'] == 'down']
    assert {e['machine'] for e in downs} == {1, 2}
    # While one is down, the other one starts units.
    spans = [(d['t'], next(u['t'] for u in log['events'] if u['kind'] == 'up' and u['machine'] == d['machine'] and u['t'] > d['t'])) for d in downs]
    starts = times(log, 'start', phase='work')
    assert any(a < t < b for a, b in spans for t in starts)
    # A stop of one of two counts for half the station.
    assert log['summary']['stations']['a']['down'] == pytest.approx(sum(b - a for a, b in spans) / 2, abs=0.01)


def test_a_stop_of_the_whole_station_halts_every_machine(flow_model):
    log = run(flow_model, line([station('a', 1, 8, 1, capacity=2, breakdowns=[{**JAM, 'wholeStation': True}])], run_size=30))
    downs = [e for e in log['events'] if e['kind'] == 'down']
    assert downs and all('machine' not in e for e in downs)
    for down in downs:
        up = next((e['t'] for e in log['events'] if e['kind'] == 'up' and e['t'] > down['t']), None)
        assert up is None or not [t for t in times(log, 'start') if down['t'] < t < up]


def test_a_station_with_one_machine_names_none(flow_model):
    log = run(flow_model, line([station('a', 1, 8, 1, breakdowns=[JAM])], run_size=10))
    assert all('machine' not in e for e in log['events'])


def test_copies_share_the_units_over_their_lanes(flow_model):
    log = run(flow_model, doubled())
    assert log['summary']['finished'] and log['summary']['exited'] == 12
    assert unit_balance(log)['ok']
    assert [e['copy'] for e in log['events'] if e['kind'] == 'split'][:4] == [1, 2, 1, 2]
    # Down the lane takes its time, and the unit keeps to the copy it was sent to.
    for split in (e for e in log['events'] if e['kind'] == 'split'):
        arrive = next(e for e in log['events'] if e['kind'] == 'arrive' and e['station'] == 'b' and e['unit'] == split['unit'])
        assert arrive['source'] == 'lane' and arrive['machine'] == split['copy']
        assert arrive['t'] >= split['t'] + 5.0 - 1e-9
    # Together they are about twice as fast, and what they finish goes back on the line a pitch apart.
    alone = doubled()
    alone['stations'][1]['resources']['m']['capacity'] = 1
    alone['stations'][1]['lanes'] = lanes(1)
    assert log['summary']['makespan'] < 0.65 * run(flow_model, alone)['summary']['makespan']
    leaves = times(log, 'leave', station='b')
    assert all(b - a >= 1.0 - 1e-9 for a, b in zip(leaves, leaves[1:]))


def test_the_first_and_the_last_station_have_lanes_on_one_side_only(flow_model):
    first, last = station('a', 1, 8, 1, capacity=3), station('b', 1, 8, 1, capacity=3)
    first['lanes'], last['lanes'] = lanes(3, first=True), lanes(3, last=True)
    log = run(flow_model, line([first, last], run_size=9))
    assert log['summary']['finished'] and log['summary']['exited'] == 9
    assert {e['station'] for e in log['events'] if e['kind'] == 'split'} == {'b'}
    assert {e['station'] for e in log['events'] if e['kind'] == 'clear'} == {'a'}


def test_a_whole_pack_goes_to_one_copy_and_waiting_for_it_counts(flow_model):
    data = doubled()
    data['stations'][1]['packs'] = 3
    data['stations'][1]['lanes'] = lanes(2, places=3)
    data['stations'][0]['phases']['work'] = {**data['stations'][0]['phases']['work'], 'min': 9, 'typical': 9, 'max': 9}
    log = run(flow_model, data)
    assert [e['copy'] for e in log['events'] if e['kind'] == 'split'] == [1, 1, 1, 2, 2, 2] * 2
    assert log['summary']['exited'] == 12 and unit_balance(log)['ok']
    # 30 s for three units to come and 10 s to pack them: a copy waits most of the time.
    entry = log['summary']['stations']['b']
    assert entry['starved'] > entry['busy']


def test_the_shift_counts_one_of_two_machines_as_half_a_station(flow_model):
    data = doubled(breakdowns=[{**JAM, 'mtbf': 400, 'mttr': 200}])
    params = Params.from_data(data, seed=3, options={'shift': True})
    log = simulate(flow_model, params)
    result = kpis(log, params)
    down = [e for e in log['events'] if e['kind'] == 'down']
    assert {e['machine'] for e in down} == {1, 2}
    entry = result['stations']['b']
    assert entry['repairSeconds'] == pytest.approx(2 * entry['down'], rel=0.01)
    timeline = shift_timeline(log, params)
    assert timeline['final']['output'] == result['output']
    assert timeline['stations'][1]['machines'] == timeline['stations'][1]['copies'] == 2
    assert all(e.get('machine') in (1, 2) for e in timeline['events'] if e['kind'] == 'down')


def test_no_copy_waits_for_ever_when_the_line_behind_is_full(flow_model):
    """The copies go back in the order they come, also when one has the longer way in and the next station is slow."""
    middle = station('b', 1, 8, 1, capacity=2)
    ways = lanes(2, spacing=5.0)
    ways[0]['out']['mergeSeconds'], ways[1]['out']['mergeSeconds'] = 6.1, 6.6
    middle['lanes'] = ways
    log = run(flow_model, line([station('a', 0.5, 0.5, 0.5), middle, station('c', 1, 30, 1)], run_size=40))
    assert log['summary']['finished']
    clears = [e['copy'] for e in log['events'] if e['kind'] == 'clear']
    assert abs(clears.count(1) - clears.count(2)) <= 2
