"""Planned stops done in a break, the running cost and the energy (sim/KPIS.md)."""
import pytest

from conftest import line, station
from twinsim import Params, ParamsError
from twinsim.kpis import kpis
from twinsim.run import simulate


def shift_line(**parts):
    """One station, 10 s a unit, an 8 h shift with a 30 min break after 4 h."""
    data = line([station('st1', intake=2, work=6, output=2, **parts)])
    data['operations'] = {'shift': {'lengthHours': 8, 'breaks': [{'name': 'Break', 'afterHours': 4, 'minutes': 30}]}}
    return data


def shift_kpis(flow_model, data, seed=1):
    params = Params.from_data(data, seed=seed, options={'shift': True})
    log = simulate(flow_model, params)
    return log, kpis(log, params)


@pytest.fixture
def no_luck(monkeypatch):
    """Every stop comes after its average time and takes its average time, so a shift can be worked out by hand."""
    monkeypatch.setattr(Params, 'expovariate', lambda self, mean, rng: float(mean))


def test_a_planned_stop_in_the_break_costs_no_working_time(flow_model, no_luck):
    clean = {'resource': 'm', 'name': 'Cleaning', 'mtbf': 15000, 'mttr': 600, 'planned': True}
    _, due = shift_kpis(flow_model, shift_line(breakdowns=[clean]))
    log, placed = shift_kpis(flow_model, shift_line(breakdowns=[{**clean, 'inBreak': True}]))
    never, _ = shift_kpis(flow_model, shift_line())
    # Left alone it is due after 15 000 s of work and takes 10 minutes; in the break it takes none.
    assert due['downtime'] == {'seconds': 600, 'stops': 1}
    assert placed['downtime'] == {'seconds': 0, 'stops': 1}
    assert placed['output']['good'] - due['output']['good'] == 60
    assert [e['t'] for e in log['events'] if e['kind'] in ('down', 'up')] == [14400, 15000]
    assert [e for e in log['events'] if e['kind'] == 'exit'] == [e for e in never['events'] if e['kind'] == 'exit']


def test_a_planned_stop_longer_than_the_break_holds_the_station_after_it(flow_model, no_luck):
    clean = {'resource': 'm', 'name': 'Cleaning', 'mtbf': 15000, 'mttr': 2400, 'planned': True, 'inBreak': True}
    log, k = shift_kpis(flow_model, shift_line(breakdowns=[clean]))
    assert [e['t'] for e in log['events'] if e['kind'] in ('down', 'up')] == [14400, 16800]
    assert k['downtime']['seconds'] == 600  # the 10 minutes past the break's end
    assert next(e['t'] for e in log['events'] if e['kind'] == 'start' and e['t'] > 14400) == 16800


def test_a_planned_stop_is_brought_forward_to_a_break_but_never_put_off_until_one(flow_model, no_luck):
    clean = {'resource': 'm', 'name': 'Cleaning', 'mtbf': 6000, 'mttr': 60, 'planned': True, 'inBreak': True}
    log, _ = shift_kpis(flow_model, shift_line(breakdowns=[clean]))
    downs = [e['t'] for e in log['events'] if e['kind'] == 'down']
    assert 14400 in downs and len(downs) > 3


def test_planned_stops_in_a_break_work_on_seeds_with_two_machines(flow_model):
    clean = {'resource': 'm', 'name': 'Cleaning', 'mtbf': 9000, 'mttr': 300, 'planned': True, 'inBreak': True}
    for seed in (1, 2, 3):
        log, _ = shift_kpis(flow_model, shift_line(capacity=2, breakdowns=[clean]), seed=seed)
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
