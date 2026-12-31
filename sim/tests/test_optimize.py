"""The optimizer (twinsim/optimize.py): the search, the limits, the check on fresh seeds."""
import itertools
import json

import pytest

from conftest import line, station
from twinsim.optimize import FORMAT, SEARCH_RUNS, SEARCH_SEEDS, Stopped, Study, main, optimize, rank
from twinsim.kpis import kpis
from twinsim.params import Params, ParamsError
from twinsim.run import simulate

JAM = {'resource': 'm', 'name': 'Jam', 'mtbf': 200, 'mttr': 60}


def shift(hours=0.5, target=None, breakdowns=True):
    """Three stations with a slow middle one that jams, for a short shift."""
    data = line([
        station('a', work=3.0),
        station('b', work=6.0, breakdowns=[JAM] if breakdowns else []),
        station('c', work=4.0),
    ])
    data['operations'] = {'shift': {'lengthHours': hours, 'breaks': []}, 'warmupHours': 0, 'target': {'perShift': target}}
    data['economics'] = {'currency': 'EUR', 'marginPerUnit': 5, 'scrapCostPerUnit': 2, 'downtimeCostPerHour': 200}
    return data


def belt(index, values, current=3, cost=100):
    return {'id': f'belt:{index}', 'name': f'belt {index}', 'options': [
        {'text': f'belt {index}: {v}', 'set': {} if v == current else {f'/belts/{index}/capacity': v}, 'cost': 0 if v == current else cost, 'current': v == current} for v in values]}


def repair(index, values, current=60, cost=500):
    return {'id': f'repair:{index}', 'name': f'repair {index}', 'options': [
        {'text': f'repair {v} s', 'set': {} if v == current else {f'/stations/{index}/breakdowns/0/mttr': v}, 'cost': 0 if v == current else cost, 'current': v == current} for v in values]}


def study(goal='leadTime', levers=None, **more):
    return {'goal': goal, 'levers': levers or [belt(0, [1, 2, 3]), belt(1, [1, 2, 3]), repair(1, [30, 45, 60])], **more}


def lead_time(model, data, sets):
    """The average over the seeds the search uses, worked out on its own."""
    def once(seed):
        params = Params.from_data(data, seed=seed, overrides=sets, options={'shift': True})
        return kpis(simulate(model, params), params)['leadTime']['mean']
    return sum(once(seed) for seed in range(SEARCH_SEEDS, SEARCH_SEEDS + SEARCH_RUNS)) / SEARCH_RUNS


@pytest.fixture
def solve(flow_model):
    return lambda data, raw, **more: optimize(flow_model, data, raw, workers=4, **more)


def test_all_combinations_match_a_brute_force_check(flow_model, solve):
    data, raw = shift(), study(within=0, keepOutput=False)
    result = solve(data, raw)
    assert result['format'] == FORMAT
    assert result['search']['every'] and result['search']['tried'] == 27
    best = min(
        lead_time(flow_model, data, {k: v for option in options for k, v in option['set'].items()})
        for options in itertools.product(*(lever['options'] for lever in raw['levers'])) if any(option['set'] for option in options))
    assert result['search']['best'][0]['kpis']['leadTimeMean'] == pytest.approx(best, abs=1e-3)


@pytest.mark.parametrize('goal', ['leadTime', 'throughput', 'profit'])
def test_the_guided_search_finds_what_brute_force_finds(solve, goal):
    data = shift()
    levers = [belt(0, [1, 2, 3, 4, 5]), belt(1, [1, 2, 3, 4, 5]), repair(1, [15, 30, 45, 60])]
    every = solve(data, study(goal, levers, within=0))
    guided = solve(data, study(goal, levers, within=0, limit=60))
    assert not guided['search']['every'] and guided['search']['tried'] <= 60
    assert guided['search']['best'][0] == every['search']['best'][0]


def test_the_same_search_gives_the_same_winner(solve):
    data, raw = shift(), study(limit=20)
    assert json.dumps(solve(data, raw)) == json.dumps(solve(data, raw))


def test_the_winner_is_checked_on_fresh_paired_seeds(solve):
    result = solve(shift(), study(keepOutput=False))
    assert result['search']['seeds'] == [SEARCH_SEEDS, SEARCH_SEEDS + SEARCH_RUNS - 1]
    assert result['check']['seeds'] == [1, 30]
    assert result['fresh']['seeds'][0] == 101 and len(result['fresh']['seeds']) == 30
    assert [s['set'] for s in result['fresh']['scenarios']] == [{}, result['winner']['set']]
    gain = result['verdict']['gain']
    assert result['verdict']['id'] == 'confirmed' and gain['low'] <= gain['mean'] <= gain['high'] < 0


def test_no_result_misses_the_target(solve):
    free = solve(shift(), study(keepOutput=False))
    today = free['check']['today']['kpis']['output']['low']
    target = int(today) - 1
    held = solve(shift(target=target), study(keepOutput=False))
    assert held['winner'] is not None
    for row in held['search']['best']:
        assert row['kpis']['output'] >= target
    winner = next(c for c in [held['check']['today'], *held['check']['candidates']] if c['why'] == 'winner')
    assert winner['kpis']['output']['low'] >= target
    for row in held['check']['candidates']:
        assert (row['why'] == 'limits') == (row['kpis']['output']['low'] < target)


def test_a_target_out_of_reach_has_no_winner(solve):
    result = solve(shift(target=10_000), study())
    assert result['winner'] is None and result['fresh'] is None
    assert result['verdict']['id'] == 'none'
    assert result['search']['withinLimits'] == 0


def test_keeping_the_output_is_a_limit(solve):
    result = solve(shift(), study())
    if result['fresh']:
        before, after = result['fresh']['scenarios']
        if result['verdict']['ok']:
            assert after['vsBase']['output']['low'] >= -0.005 * before['kpis']['output']['mean']
    for row in result['check']['candidates']:
        if row['ok']:
            assert row['vsToday']['output']['low'] >= -0.0025 * result['check']['today']['kpis']['output']['mean']


def test_changing_nothing_can_be_the_answer(solve):
    # Without breakdowns the middle station sets the pace: more belt places add nothing.
    result = solve(shift(breakdowns=False), study('throughput', [belt(0, [3, 4, 5]), belt(1, [3, 4])]))
    assert result['verdict'] == {'id': 'today', 'ok': True, 'gain': None}
    assert result['winner']['changes'] == [] and result['winner']['cost'] == 0


def test_the_cheaper_one_within_one_percent_is_taken():
    raw = study(levers=[belt(0, [1, 2, 3])])
    rows = [{'choice': (0,), 'score': 100.0, 'cost': 300}, {'choice': (1,), 'score': 99.2, 'cost': 100}, {'choice': (2,), 'score': 98.0, 'cost': 0}]
    checked = Study(raw, shift())
    assert [r['choice'] for r in rank(checked, rows)] == [(1,), (0,), (2,)]
    checked.within = 0
    assert rank(checked, rows)[0]['choice'] == (0,)


def test_the_cost_comes_off_the_profit(solve):
    cheap = solve(shift(), study('profit', [repair(1, [15, 60], cost=1)], spread=500))
    dear = solve(shift(), study('profit', [repair(1, [15, 60], cost=10_000_000)], spread=500))
    assert cheap['verdict']['id'] == 'confirmed'
    gross = cheap['fresh']['scenarios'][1]['vsBase']['profit']['mean']
    assert cheap['verdict']['gain']['mean'] == pytest.approx(gross - 1 / 500, abs=1e-3)
    assert dear['verdict']['id'] == 'today'


def test_it_reports_and_stops(solve):
    said = []
    solve(shift(), study(keepOutput=False), report=lambda **line: said.append(line))
    assert [s for s in dict.fromkeys(line['stage'] for line in said)] == ['search', 'check', 'confirm']
    assert max(line['done'] for line in said if line['stage'] == 'search') == 27
    with pytest.raises(Stopped):
        solve(shift(), study(), stopped=lambda: True)


@pytest.mark.parametrize('raw, says', [
    ({'goal': 'co2', 'levers': [belt(0, [1, 3])]}, 'goal'),
    ({'goal': 'profit', 'levers': []}, 'at least one'),
    ({'goal': 'profit', 'levers': [belt(0, [1, 2])]}, "today's value"),
    ({'goal': 'profit', 'levers': [belt(0, [1, 3], cost=-5)]}, 'cost'),
])
def test_a_wrong_study_is_refused(solve, raw, says):
    with pytest.raises(ParamsError, match=says):
        solve(shift(), raw)


def test_the_command_writes_its_result_and_obeys_the_stop_file(flow_model, tmp_path, capsys):
    params, wants, out, stop = (tmp_path / name for name in ('params.json', 'study.json', 'out.json', 'stop'))
    params.write_text(json.dumps(shift()))
    wants.write_text(json.dumps(study(levers=[belt(0, [2, 3])], keepOutput=False)))
    call = [str(flow_model), str(params), str(wants), '--out', str(out), '--stop-file', str(stop), '--workers', '1']
    assert main(call) == 0
    assert json.loads(out.read_text())['format'] == FORMAT
    assert json.loads(capsys.readouterr().out.splitlines()[0])['stage'] == 'search'
    out.unlink()
    stop.touch()
    assert main(call) == 0
    assert not out.exists() and '"stopped"' in capsys.readouterr().out
