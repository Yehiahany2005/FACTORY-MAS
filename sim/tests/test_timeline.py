"""The shift minute by minute (twinsim/timeline.py): its last minute is the shift's KPIs, its lanes
are shares of each minute, and its events are the log's."""
import json

import pytest

from conftest import TOY, line, station
from twinsim import Params
from twinsim.kpis import all_busy, kpis
from twinsim.recorder import machine_waits
from twinsim.run import main, simulate
from twinsim.timeline import shift_timeline

MODEL = TOY / 'model.py'


@pytest.fixture(scope='module')
def shift():
    data = json.loads((TOY / 'params.json').read_text(encoding='utf-8'))
    params = Params.from_data(data, seed=7, options={'shift': True})
    log = simulate(MODEL, params)
    return log, params, shift_timeline(log, params)


def test_the_last_minute_is_the_shifts_kpis(shift):
    log, params, t = shift
    k = kpis(log, params)
    s = t['series']
    assert t['format'] == 'twinsim-timeline' and t['final'] == k
    assert s['good'][-1] == k['output']['good'] and s['scrap'][-1] == k['output']['scrap']
    assert s['planned'][-1] == pytest.approx(k['shift']['plannedSeconds'])
    for key in ('oee', 'availability', 'performance', 'quality'):
        assert s[key][-1] == pytest.approx(k['oee'][key], abs=1e-4)
    assert s['contribution'][-1] == pytest.approx(k['money']['contribution'], abs=0.01)
    assert s['downtimeCost'][-1] == pytest.approx(k['money']['downtimeCost'], abs=0.01)
    assert s['downMinutes'][-1] == pytest.approx(k['downtime']['seconds'] / 60, abs=1e-3)


def test_each_stations_last_minute_is_its_kpis(shift):
    _, _, t = shift
    planned = t['final']['shift']['plannedSeconds']
    for station, k in t['final']['stations'].items():
        s = t['stationSeries'][station]
        assert s['units'][-1] == k['units'] and s['scrap'][-1] == k['scrap']
        assert s['oee'][-1] == pytest.approx(k['oee'], abs=1e-4)
        assert s['utilisation'][-1] == pytest.approx(k['utilisation'], abs=1e-4)
        assert s['downMinutes'][-1] == pytest.approx(k['down'] / 60, abs=1e-3)
        assert s['starvedShare'][-1] == pytest.approx(k['starved'] / planned, abs=1e-4)
        assert s['blockedShare'][-1] == pytest.approx(k['blocked'] / planned, abs=1e-4)
        assert all(b >= a for a, b in zip(s['units'], s['units'][1:]))


def test_one_point_a_minute_and_counts_never_go_down(shift):
    _, _, t = shift
    s = t['series']
    assert len(s['t']) == 480 and s['t'][0] == 60 and s['t'][-1] == 28800
    assert all(b >= a for a, b in zip(s['good'], s['good'][1:]))
    # In the break nothing is planned and nothing comes out after the line has emptied.
    assert s['planned'][250] == s['planned'][245] == 14400
    assert s['targetPace'][-1] == pytest.approx(t['target'])


def test_lanes_are_shares_of_each_minute(shift):
    log, params, t = shift
    k = t['final']
    for station, lane in t['lanes'].items():
        assert all(0 <= v <= 1 for values in lane.values() for v in values)
        assert lane['break'][245] == 1 and lane['break'][0] == 0
        # Each minute's share is rounded to 3 decimals: over 480 minutes at most 480 × 0.0005 × 60 s off.
        rounding = len(lane['down']) * 0.0005 * 60
        assert sum(lane['down']) * 60 == pytest.approx(k['stations'][station]['down'], abs=rounding)
        assert sum(lane['blocked']) * 60 == pytest.approx(k['stations'][station]['blocked'], abs=rounding)
        # In a break, nothing but the break.
        assert lane['blocked'][245] == lane['busy'][245] == lane['starved'][245] == 0


def test_events_are_the_logs_breaks_breakdowns_and_scrap(shift):
    log, _, t = shift
    kinds = [e['kind'] for e in t['events']]
    assert kinds.count('break') == 1
    assert kinds.count('scrap') == t['final']['output']['scrap']
    downs = sum(1 for e in log['events'] if e['kind'] == 'down' and e['t'] <= t['end'])
    assert kinds.count('down') == downs
    times = [e.get('start', e.get('t')) for e in t['events']]
    assert times == sorted(times)


def test_the_cli_writes_the_timeline(tmp_path, capsys):
    out = tmp_path / 'timeline.json'
    main([str(MODEL), str(TOY / 'params.json'), '--shift', '--timeline', str(out)])
    assert json.loads(out.read_text())['format'] == 'twinsim-timeline'
    with pytest.raises(SystemExit):
        main([str(MODEL), str(TOY / 'params.json'), '--timeline', str(out)])


@pytest.mark.parametrize('mode', ['deterministic', 'seeds'])
def test_a_line_that_packs_counts_the_same_units_in_the_kpis_the_timeline_and_the_summary(flow_model, mode):
    # Imported here: the packing line lives with the block tests.
    from test_blocks import packing_line
    params = Params.from_data(packing_line(scrap=0.05), seed=7, options={'shift': True, 'mode': mode})
    log = simulate(flow_model, params)
    shift, minutes = kpis(log, params), shift_timeline(log, params)
    units, good = shift['units'], shift['output']['good']
    assert good > 0 and good % 4 == 0 and good == log['summary']['exited']
    assert units['ok'] and units['good'] == good and units['scrapped'] == log['summary']['rejected']
    assert minutes['series']['good'][-1] == good and minutes['final'] == shift


def two_booths():
    """A quick station, one with two machines side by side (each takes 40 s), and a quick one."""
    return line([station('a', 1, 14, 1), station('b', 5, 30, 5, capacity=2), station('c', 1, 14, 1)], run_size=400, horizon=60000)


def test_two_machines_side_by_side_share_the_stations_time(flow_model):
    params = Params.from_data(two_booths(), seed=7, options={'shift': True, 'mode': 'deterministic'})
    log = simulate(flow_model, params)
    shift, minutes = kpis(log, params), shift_timeline(log, params)
    booths = shift['stations']['b']
    # 40 s a unit on two machines: one unit every 20 s, against 16 s at the stations around it.
    assert booths['idealCycle'] == 20
    assert booths['utilisation'] > 0.95
    assert booths['utilisation'] + (booths['starved'] + booths['blocked']) / shift['shift']['plannedSeconds'] <= 1.0001
    assert shift['bottleneckShare']['b'] > 0.9 and shift['oee']['bottleneck'] == 'b'
    assert minutes['final'] == shift
    assert all(0 <= share <= 1 for lane in minutes['lanes']['b'].values() for share in lane)


def test_the_summary_counts_a_station_of_two_machines_once(flow_model):
    log = simulate(flow_model, Params.from_data(two_booths(), seed=7, options={'variability': False, 'breakdowns': False, 'scrap': False}))
    assert [entry.get('machines') for entry in log['stations']] == [None, 2, None]
    share = log['summary']['stations']['b']
    assert 0.9 < share['utilisation'] <= 1
    assert share['busy'] + share['starved'] + share['blocked'] <= log['summary']['makespan'] + 1


def test_a_station_with_a_free_machine_is_not_the_bottleneck(flow_model):
    # The two machines need 24 s a unit: one every 12 s. The station after them needs 16 s.
    data = line([station('a', 1, 8, 1), station('b', 2, 20, 2, capacity=2), station('c', 1, 14, 1)], run_size=400, horizon=60000)
    params = Params.from_data(data, seed=7, options={'shift': True, 'mode': 'deterministic'})
    log = simulate(flow_model, params)
    share = kpis(log, params)['bottleneckShare']
    assert share['c'] > 0.9 and share['b'] < 0.1
    assert log['summary']['bottleneck'] != 'b'


def test_waits_are_counted_for_each_idle_machine():
    # One of two machines holds a unit from 0 to 10; both are free after it.
    assert machine_waits([(4, 14)], [(0, 10)], 2) == [[4, 10], [10, 14], [10, 14]]
    assert machine_waits([(4, 14)], [(0, 10)], 1) == [(4, 14)]
    assert all_busy([(0, 10), (4, 14)], 2) == [(4, 10)]
