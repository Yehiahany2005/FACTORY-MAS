"""The two ways to run a shift (sim/KPIS.md, "Two ways to run"): deterministic (one shift, worked out
exactly) and seeds (random, many shifts)."""
import json

import pytest

from conftest import SIM, TOY, line, station
from twinsim import Params, ParamsError
from twinsim.experiment import default_scenarios, experiment, main, table
from twinsim.kpis import kpis
from twinsim.params import mean_time
from twinsim.run import simulate
from twinsim.stats import exact, paired, scale

MODEL = TOY / 'model.py'
GENERATED = SIM.parent / 'src' / 'station' / 'generated'
LINES = [TOY, GENERATED / 'bluetooth-speaker-line-opus' / 'sim', GENERATED / 'dining-table-line-sonnet' / 'sim']


def exact_shift(data, seed=1, model=MODEL, **options):
    params = Params.from_data(data, seed=seed, options={'shift': True, 'mode': 'deterministic', **options})
    return simulate(model, params), params


def one_station(**parts):
    return line([station('st1', **parts)], run_size=200, horizon=100000)


def run(flow_model, data, seed=1):
    return simulate(flow_model, Params.from_data(data, seed=seed, options={'mode': 'deterministic'}))


# ---- what takes the draws' place ---------------------------------------------------------------

def test_a_phase_takes_the_mean_of_its_distribution():
    triangular = {'distribution': 'triangular', 'min': 1, 'typical': 2, 'max': 6}
    assert mean_time(triangular) == 3
    assert mean_time({**triangular, 'distribution': 'uniform'}) == 3.5
    assert mean_time({**triangular, 'distribution': 'fixed'}) == 2
    params = Params.from_data(one_station(), options={'mode': 'deterministic'})
    assert params.sample(triangular, params.rng('x')) == 3
    nominal = Params.from_data(one_station(), options={'mode': 'deterministic', 'variability': False})
    assert nominal.sample(triangular, nominal.rng('x')) == 2


def test_failures_come_every_mtbf_the_first_after_half_and_repairs_take_the_mttr(flow_model):
    stop = {'resource': 'm', 'name': 'Jam', 'mtbf': 40, 'mttr': 7}
    log = run(flow_model, one_station(breakdowns=[stop]))  # 4 s of work a unit
    downs = [e['t'] for e in log['events'] if e['kind'] == 'down']
    ups = [e['t'] for e in log['events'] if e['kind'] == 'up']
    # 20 s of work, then 40 s of work (and the 7 s repair) between the starts of two stops.
    assert downs[:4] == [20, 67, 114, 161]
    assert {round(b - a, 6) for a, b in zip(downs, ups)} == {7}


def test_scrap_is_counted_out_evenly_and_starts_half_an_interval_in(flow_model):
    log = run(flow_model, one_station(scrap=0.1))
    rejected = [e['unit'] for e in log['events'] if e['kind'] == 'reject']
    assert rejected == list(range(5, 200, 10))  # 0.5 + 5 × 0.1 = 1, then every tenth unit
    assert len(rejected) == 20


def test_rounding_never_moves_a_scrapped_unit(flow_model):
    log = run(flow_model, one_station(scrap=0.02))
    assert [e['unit'] for e in log['events'] if e['kind'] == 'reject'] == [25, 75, 125, 175]


# ---- the same for every seed ----------------------------------------------------------------------

@pytest.mark.parametrize('folder', LINES, ids=lambda folder: folder.name if folder == TOY else folder.parent.name)
def test_a_deterministic_shift_is_the_same_for_every_seed(folder):
    data = json.loads((folder / 'params.json').read_text(encoding='utf-8'))
    first, _ = exact_shift(data, seed=1, model=folder / 'model.py')
    again, _ = exact_shift(data, seed=1, model=folder / 'model.py')
    other, _ = exact_shift(data, seed=99, model=folder / 'model.py')
    assert first == again
    assert first['events'] == other['events']
    assert {e['kind'] for e in first['events']} >= {'down', 'up'}


def test_the_toy_cars_deterministic_shift(toy_params):
    log, params = exact_shift(toy_params)
    k = kpis(log, params)
    # Its own phases take their means, and what the KPIs add up from still adds up.
    check = toy_params['stations'][2]
    cycle = sum(mean_time(phase) for phase in check['phases'].values())
    assert k['output']['good'] + k['output']['scrap'] <= 27000 / cycle
    losses = k['losses']
    rest = losses['capacity'] - losses['breakdowns'] - losses['starved'] - losses['blocked'] - losses['speed'] - losses['afterBottleneck']
    assert rest == pytest.approx(losses['good'], abs=1e-3)
    assert log['options']['mode'] == 'deterministic'


# ---- the seeds mode is what it was ------------------------------------------------------------------

def test_a_document_without_a_mode_runs_on_seeds_and_keeps_its_hash(toy_params):
    plain = Params.from_data(toy_params, seed=3, options={'shift': True})
    said = Params.from_data(toy_params, seed=3, options={'shift': True, 'mode': 'seeds'})
    assert plain.mode == said.mode == 'seeds'
    assert plain.hash == said.hash
    assert Params.from_data(toy_params, options={'shift': True, 'mode': 'deterministic'}).hash != plain.hash


def test_an_unknown_mode_is_refused(toy_params):
    with pytest.raises(ParamsError, match='options.mode'):
        Params.from_data(toy_params, options={'mode': 'average'})


# ---- experiments ------------------------------------------------------------------------------------

def test_exact_has_a_value_and_no_range():
    assert exact([4]) == {'n': 1, 'mean': 4, 'sd': None, 'low': None, 'high': None, 'min': 4, 'max': 4}
    assert exact([None])['mean'] is None
    assert paired([10], [13], exact)['mean'] == 3
    assert scale(exact([4]), -2) == {'n': 1, 'mean': -8, 'sd': None, 'low': None, 'high': None, 'min': -8, 'max': -8}


def test_a_deterministic_experiment_is_one_shift_a_scenario_with_plain_differences(toy_params):
    results = experiment(MODEL, toy_params, scenarios=default_scenarios(toy_params, ['all']), runs=30, workers=1, mode='deterministic')
    assert (results['mode'], results['runs'], results['seeds']) == ('deterministic', 1, [1])
    base, second, reference = results['scenarios']
    assert len(base['perRun']) == 1
    for stats in [*base['kpis'].values(), *second['vsBase'].values(), base['stations'][results['bottleneck']]['oee'], results['week']['output'], results['breakdownCost']['unitsPerShift']]:
        assert stats['low'] is None and stats['high'] is None and stats['sd'] is None
    gain = second['kpis']['output']['mean'] - base['kpis']['output']['mean']
    assert second['vsBase']['output']['mean'] == gain > 0
    money = second['kpis']['contribution']['mean'] - base['kpis']['contribution']['mean']
    assert second['payback']['shifts'] == round(20000 / money, 1)
    assert results['breakdownCost']['unitsPerShift']['mean'] == reference['kpis']['output']['mean'] - base['kpis']['output']['mean']
    text = table(results, {s['id']: s['code'] for s in toy_params['stations']})
    assert 'one deterministic shift' in text and '95 %' not in text and 'reached' in text


def test_a_scenario_cannot_change_the_mode(toy_params):
    sneaky = {'id': 'other-mode', 'name': 'Other mode', 'set': {'/options/mode': 'seeds'}}
    with pytest.raises(ParamsError, match='never compared'):
        experiment(MODEL, toy_params, scenarios=[sneaky], workers=1, mode='deterministic')


def test_the_command_line_takes_the_mode(tmp_path, capsys):
    out = tmp_path / 'results.json'
    args = [str(MODEL), str(TOY / 'params.json'), '--no-reference', '--workers', '1', '--out', str(out)]
    assert main([*args, '--mode', 'deterministic']) == 0
    assert json.loads(out.read_text(encoding='utf-8'))['mode'] == 'deterministic'
    with pytest.raises(SystemExit, match='at least 2'):
        main([*args, '--runs', '1'])


# ---- planned stops in a break, the running cost and the energy ----------------------------------------

def shift_line(**parts):
    """One station, 10 s a unit, an 8 h shift with a 30 min break after 4 h."""
    data = line([station('st1', intake=2, work=6, output=2, **parts)])
    data['operations'] = {'shift': {'lengthHours': 8, 'breaks': [{'name': 'Break', 'afterHours': 4, 'minutes': 30}]}}
    return data


def shift_kpis(flow_model, data, mode='deterministic', seed=1):
    params = Params.from_data(data, seed=seed, options={'shift': True, 'mode': mode})
    log = simulate(flow_model, params)
    return log, kpis(log, params)


def test_a_planned_stop_in_the_break_costs_no_working_time(flow_model):
    clean = {'resource': 'm', 'name': 'Cleaning', 'mtbf': 30000, 'mttr': 600, 'planned': True}
    _, due = shift_kpis(flow_model, shift_line(breakdowns=[clean]))
    log, placed = shift_kpis(flow_model, shift_line(breakdowns=[{**clean, 'inBreak': True}]))
    never, _ = shift_kpis(flow_model, shift_line())
    # Left alone it is due after 15 000 s of work and takes 10 minutes; in the break it takes none.
    assert due['downtime'] == {'seconds': 600, 'stops': 1}
    assert placed['downtime'] == {'seconds': 0, 'stops': 1}
    assert placed['output']['good'] - due['output']['good'] == 60
    assert [e['t'] for e in log['events'] if e['kind'] in ('down', 'up')] == [14400, 15000]
    assert [e for e in log['events'] if e['kind'] == 'exit'] == [e for e in never['events'] if e['kind'] == 'exit']


def test_a_planned_stop_longer_than_the_break_holds_the_station_after_it(flow_model):
    clean = {'resource': 'm', 'name': 'Cleaning', 'mtbf': 30000, 'mttr': 2400, 'planned': True, 'inBreak': True}
    log, k = shift_kpis(flow_model, shift_line(breakdowns=[clean]))
    assert [e['t'] for e in log['events'] if e['kind'] in ('down', 'up')] == [14400, 16800]
    assert k['downtime']['seconds'] == 600  # the 10 minutes past the break's end
    assert next(e['t'] for e in log['events'] if e['kind'] == 'start' and e['t'] > 14400) == 16800


def test_a_planned_stop_is_brought_forward_to_a_break_but_never_put_off_until_one(flow_model):
    clean = {'resource': 'm', 'name': 'Cleaning', 'mtbf': 6000, 'mttr': 60, 'planned': True, 'inBreak': True}
    log, _ = shift_kpis(flow_model, shift_line(breakdowns=[clean]))
    downs = [e['t'] for e in log['events'] if e['kind'] == 'down']
    assert 14400 in downs and len(downs) > 3


def test_planned_stops_in_a_break_work_on_seeds_with_two_machines(flow_model):
    clean = {'resource': 'm', 'name': 'Cleaning', 'mtbf': 9000, 'mttr': 300, 'planned': True, 'inBreak': True}
    for seed in (1, 2, 3):
        log, _ = shift_kpis(flow_model, shift_line(capacity=2, breakdowns=[clean]), mode='seeds', seed=seed)
        assert any(14400 <= e['t'] < 16200 for e in log['events'] if e['kind'] == 'down')


def test_only_a_planned_stop_can_be_done_in_a_break():
    jam = {'resource': 'm', 'name': 'Jam', 'mtbf': 400, 'mttr': 30, 'inBreak': True}
    with pytest.raises(ParamsError, match='planned stop'):
        Params.from_data(shift_line(breakdowns=[jam]))


def test_profit_counts_every_cost_once(flow_model):
    data = shift_line(scrap=0.1, breakdowns=[{'resource': 'm', 'name': 'Jam', 'mtbf': 9000, 'mttr': 900}])
    data['economics'] = {'marginPerUnit': 12, 'scrapCostPerUnit': 9, 'downtimeCostPerHour': 40, 'runningCostPerHour': 150}
    _, k = shift_kpis(flow_model, data)
    money, out = k['money'], k['output']
    assert money['contribution'] == out['good'] * 12 - out['scrap'] * 9
    assert money['runningCost'] == 7.5 * 150  # the planned hours, stopped or not; the break is not paid here
    assert money['downtimeCost'] == pytest.approx(k['downtime']['seconds'] / 3600 * 40, abs=0.01)
    assert money['profit'] == pytest.approx(money['contribution'] - money['runningCost'] - money['downtimeCost'], abs=0.01)


def test_energy_is_worked_out_only_when_every_power_is_known(flow_model):
    data = shift_line()
    assert shift_kpis(flow_model, data)[1]['energy'] == {'kwh': None, 'perGoodUnit': None}
    data['stations'][0]['powerKw'] = 4
    _, k = shift_kpis(flow_model, data)
    assert k['energy']['kwh'] == pytest.approx(4 * k['stations']['st1']['busy'] / 3600, abs=1e-3)
    assert k['energy']['perGoodUnit'] == pytest.approx(k['energy']['kwh'] / k['output']['good'], abs=1e-4)
