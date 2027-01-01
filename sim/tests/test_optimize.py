"""The optimizer (twinsim/optimize.py): the search, the limits, the check on fresh seeds."""
import itertools
import json
import subprocess
import sys
from pathlib import Path

import pytest

from conftest import line, station
from twinsim.optimize import FORMAT, SEARCH_RUNS, SEARCH_SEEDS, Search, Stopped, Study, finalists, main, optimize, rank, spread_out, suggest
from twinsim.kpis import kpis
from twinsim.params import Params, ParamsError
from twinsim.run import simulate
from twinsim.search_nsga2 import area, dominates, front_of, nsga2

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


# ---- the genetic algorithm ----------------------------------------------------------------------------

BIG = [belt(0, [1, 2, 3, 4, 5]), belt(1, [1, 2, 3, 4, 5]), repair(1, [15, 30, 45, 60])]


def made_up(levers=8, values=6, **more):
    """A study whose configurations are worked out by a formula instead of a simulation: the best is every lever at
    position 4, today's line is every lever at 2, and output falls below today's wherever lever 0 is under 2."""
    options = [{'id': f'l{n}', 'name': f'l{n}', 'options': [{'text': f'{v}', 'set': {} if v == 2 else {f'/{n}': v}, 'cost': 0 if v == 2 else 10, 'current': v == 2} for v in range(values)]} for n in range(levers)]
    checked = Study({'goal': 'throughput', 'levers': options, **more}, shift())
    ran = []

    def run_many(sets):
        out = []
        for changed in sets:
            choice = tuple(changed.get(f'/{n}', 2) for n in range(levers))
            ran.append(choice)
            out.append({'output': 1000 - sum((v - 4) ** 2 for v in choice) - (100 if choice[0] < 2 else 0), 'leadTimeMean': 50 + sum(choice), 'profit': 1.0, 'energyPerUnit': None})
        return out
    return Search(checked, run_many, lambda *_: None), ran


def test_nsga2_finds_what_brute_force_finds(solve):
    every = solve(shift(), study('leadTime', BIG, within=0))
    found = solve(shift(), study('leadTime', BIG, within=0, limit=90, population=16))
    assert every['search']['algorithm'] == 'every' and every['search']['stopped'] == 'every'
    assert found['search']['algorithm'] == 'nsga2' and found['search']['tried'] <= 90
    assert found['search']['best'][0] == every['search']['best'][0]
    assert found['winner'] == every['winner']


def test_nsga2_gets_near_the_best_of_a_million():
    search, _ = made_up()
    assert search.study.combinations == 6 ** 8
    nsga2(search)
    assert search.best() >= 995  # the best is 1000, today's line 968
    assert len(search.seen) <= 1000


def test_a_configuration_is_run_once_and_the_limit_counts_different_ones():
    search, ran = made_up(limit=150, patience=1000)
    assert nsga2(search) == 'limit'
    assert len(ran) == len(set(ran)) == len(search.seen) == 150


def test_the_first_ones_become_parents(monkeypatch):
    # Optuna gives a trial from enqueue_trial no generation of its own, and then never picks it as a parent.
    optuna, made = pytest.importorskip('optuna'), []
    create = optuna.create_study
    monkeypatch.setattr(optuna, 'create_study', lambda **kwargs: made.append(create(**kwargs)) or made[-1])
    search, _ = made_up(limit=100, starts=[[3] * 8])
    nsga2(search)
    trials = [t for t in made[0].get_trials() if t.state.name == 'COMPLETE']
    size = search.study.population
    assert {t.system_attrs['NSGAIISampler:generation'] for t in trials[:size]} == {0}
    assert all(t.system_attrs['NSGAIISampler:generation'] == 1 for t in trials[size:2 * size])


def test_todays_line_the_ends_and_the_starts_come_first():
    start = (3, 4, 3, 4, 3, 4, 3, 4)
    search, ran = made_up(limit=60, starts=[list(start)])
    nsga2(search)
    assert ran[:4] == [(2,) * 8, (0,) * 8, (5,) * 8, start]
    with pytest.raises(ParamsError, match='start'):
        made_up(starts=[[0, 1]])


def test_it_stops_when_nothing_gets_better_any_more():
    search, _ = made_up(levers=3, values=6, limit=200, patience=3, population=10)
    assert nsga2(search) == 'converged'
    late = [g['best'] for g in search.generations]
    assert len(late) >= 4 and late[-1] <= late[-4] * 1.001 + 1e-9


def test_it_tries_the_last_ones_and_stops_when_there_are_no_others():
    search, _ = made_up(levers=2, values=3, limit=1000, patience=1000, population=8)
    assert nsga2(search) == 'every' and len(search.seen) == 9


def test_changes_that_do_nothing_are_undone_at_the_end():
    # Only the first belt matters; the pick to tidy has the other two changed as well.
    raw = {'goal': 'leadTime', 'keepOutput': False, 'limit': 1, 'levers': [belt(i, [3, 4, 5]) for i in range(2)] + [repair(1, [60, 30])]}
    checked = Study(raw, shift())
    search = Search(checked, lambda sets: [{'output': 10, 'leadTimeMean': 100 - 20 * (s.get('/belts/0/capacity', 3) - 3)} for s in sets], lambda *_: None)
    search.evaluate([checked.current])
    search.evaluate([(2, 2, 1)], beyond=True)
    assert search.full
    tidied = search.tidy(search.seen[(2, 2, 1)], 0.01)
    assert tidied['choice'] == (2, 0, 0)
    assert len(search.seen) == 5  # each of the three changes undone once, although the limit was reached


def test_the_ones_checked_are_not_five_copies_of_the_best():
    checked = Study({'goal': 'leadTime', 'levers': [belt(0, list(range(3, 13)))]}, shift())
    rows = [{'choice': (i,), 'score': 100 - i / 100, 'cost': 900 if i < 7 else 100 * (10 - i)} for i in range(1, 10)]
    order = [row['choice'] for row in finalists(checked, rows, [rows[4]])]
    assert order[:5] == [(9,), (5,), (1,), (7,), (8,)]
    assert len(order) == len(set(order)) == 9
    more = [{'choice': (i,), 'score': 100 - i / 100, 'cost': 1000 - 100 * i} for i in range(10)]  # each one cheaper
    assert [row['choice'] for row in finalists(checked, more)][:5] == [(9,), (0,), (2,), (5,), (7,)]
    assert finalists(checked, []) == []


def test_the_seed_makes_the_search():
    one, two, other = (made_up(seed=seed)[0] for seed in (1, 1, 2))
    for search in (one, two, other):
        nsga2(search)
    assert list(one.seen) == list(two.seen) and list(one.seen) != list(other.seen)


def test_two_goals_give_a_curve_nothing_on_it_beats():
    search, _ = made_up(secondGoal='cost')
    nsga2(search)
    both = lambda row: (row['score'], row['score2'])  # noqa: E731
    curve = front_of(search.good(), both)
    assert len(curve) > 3
    assert not any(dominates(both(a), both(b)) for a in search.good() for b in curve)
    assert all(search.short(row) <= 0 for row in curve)
    assert search.areas() == sorted(search.areas())


def test_two_goals_from_the_search_to_the_fresh_runs(solve):
    result = solve(shift(), study('throughput', BIG, secondGoal='leadTime', keepOutput=False))
    front = result['front']
    assert 1 <= len(front) <= 8 and sum(point['suggested'] for point in front) == 1
    chosen = next(point for point in front if point['suggested'])
    assert result['winner'] == {key: chosen[key] for key in ('id', 'changes', 'set', 'cost')} and result['verdict'] == chosen['verdict']
    held = [c for c in [result['check']['today'], *result['check']['candidates']] if c['why'] in ('winner', 'curve')]
    pairs = [(c['kpis']['output']['mean'], -c['kpis']['leadTimeMean']['mean']) for c in held]
    assert not any(dominates(a, b) for a in pairs for b in pairs)
    assert len(result['fresh']['scenarios']) == 1 + len(front)
    assert all({'id', 'ok', 'gain', 'gain2'} == set(point['verdict']) for point in front)


def test_the_cost_as_second_goal_needs_no_range(solve):
    result = solve(shift(), study('leadTime', secondGoal='cost', keepOutput=False))
    assert result['front'] and all(point['verdict']['gain2'] is None for point in result['front'])


def test_the_area_the_spread_and_the_suggestion():
    assert area([(1, 1)], (0, 0), (1, 1)) == 1
    assert area([(1, 0.5), (0.5, 1)], (0, 0), (1, 1)) == pytest.approx(0.75)
    assert area([(3, 7)], (1, 7), (5, 7)) == 0.5  # they differ on one goal only
    curve = [{'score': 10 - n, 'score2': n * n, 'cost': 0, 'choice': (n,)} for n in range(11)]
    taken = spread_out(curve, 4)
    assert len(taken) == 4 and taken[0] is curve[0] and taken[-1] is curve[-1]
    knee = [{'score': a, 'score2': b, 'cost': 0, 'choice': (a,)} for a, b in ((0, 10), (8, 9), (10, 0))]
    assert suggest(knee, knee) is knee[1]


def test_a_target_out_of_reach_ends_a_search_with_two_goals_too(solve):
    result = solve(shift(target=10_000), study(secondGoal='cost'))
    assert result['verdict']['id'] == 'none' and result['winner'] is None and result['front'] is None


@pytest.mark.parametrize('more, says', [({'secondGoal': 'leadTime'}, 'second goal'), ({'secondGoal': 'co2'}, 'second goal')])
def test_a_wrong_search_is_refused(more, says):
    with pytest.raises(ParamsError, match=says):
        Study(study(**more), shift())


def test_the_other_commands_run_without_optuna():
    code = "import sys; sys.modules['optuna'] = None; sys.modules['numpy'] = None; import twinsim.optimize, twinsim.run, twinsim.experiment, twinsim.lint"
    subprocess.run([sys.executable, '-c', code], cwd=Path(__file__).resolve().parents[1], check=True)
