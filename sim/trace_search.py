"""One Optimization Search of the product with everything the genetic algorithm did written down: the worked example
of the committee's PDF. It runs optimize.optimize() as it is and only listens to it and to Optuna's NSGA-II.

    sim/.venv/bin/python sim/trace_search.py <lines.json> <line> <goal> [--second cost] [--out file] [--workers 4]

lines.json is what scripts/benchmark-search.mjs writes (sim/out/search-benchmark): the studies the server would make.
"""
import argparse
import json
import sys
import time
from pathlib import Path

from optuna.samplers.nsgaii import _child_generation_strategy, _crossover
from optuna.samplers.nsgaii._elite_population_selection_strategy import NSGAIIElitePopulationSelectionStrategy, _rank_population

from twinsim import optimize, search_nsga2
from twinsim.experiment import _one


def genes(params):
    return [params.get(f'{i}') for i in range(len(params))]


def listen():
    """Patches the library's steps with ones that do the same and note it. Returns the notes."""
    notes = {'generations': [], 'tidied': []}
    state = {'tournaments': [], 'child': None, 'parents': None}

    pick, cross, child_of = _crossover._select_parent, _child_generation_strategy.perform_crossover, _child_generation_strategy.NSGAIIChildGenerationStrategy.__call__
    elite, offspring, tidy = NSGAIIElitePopulationSelectionStrategy.__call__, search_nsga2.offspring, optimize.Search.tidy

    def select_parent(study, population, rng, dominates):
        drawn = []

        def judged(a, b, directions):
            drawn[:] = [a, b]
            return dominates(a, b, directions)
        won = pick(study, population, rng, judged)
        state['tournaments'].append({'drawn': [genes(t.params) for t in drawn], 'scores': [t.values[0] for t in drawn], 'short': [max(t.constraints.values(), default=0) for t in drawn], 'won': 0 if won is drawn[0] and drawn[0] is not drawn[1] else 1})
        return won

    def perform_crossover(*args):
        state['tournaments'] = []
        mixed = cross(*args)
        state['crossed'] = genes(mixed)
        return mixed

    def make_child(self, study, space, population):
        state.update(tournaments=[], crossed=None)
        kept = child_of(self, study, space, population)
        state['child'] = {'crossover': state['crossed'] is not None, 'tournaments': state['tournaments'], 'before': state['crossed'], 'redrawn': sorted(int(k) for k in space if k not in kept)}
        return kept

    def select_elite(self, study, population):
        chosen = elite(self, study, list(population))
        ranks = _rank_population(list(population), study.directions, is_constrained=True)
        state['parents'] = {'from': len(population), 'kept': len(chosen), 'ranks': [len(r) for r in ranks], 'parents': [{'genes': genes(t.params), 'values': t.values, 'short': max(t.constraints.values(), default=0), 'generation': t.system_attrs.get('NSGAIISampler:generation')} for t in chosen]}
        return chosen

    def next_generation(evolution, study, seen):
        made, ask = [], evolution.ask

        def settle():  # Optuna makes the child only when its first value is asked for
            if made:
                made[-1] = (made[-1][0], state['child'])

        def asked():
            settle()
            state['child'] = None
            made.append((ask(), None))
            return made[-1][0]
        evolution.ask, state['parents'] = asked, None
        try:
            children = offspring(evolution, study, seen)
            settle()
        finally:
            evolution.ask = ask
        kept = {id(trial) for trial, _ in children}
        notes['generations'].append({
            'made': len(made), 'copies': len(made) - len(children), 'selection': state['parents'],
            'children': [{'genes': genes(trial.params), **(how or {'first': True})} for trial, how in made if id(trial) in kept]})
        return children

    def tidied(self, row, within):
        before = len(self.seen)
        out = tidy(self, row, within)
        notes['tidied'].append({'from': list(row['choice']), 'cost': row['cost'], 'score': row['score'], 'to': list(out['choice']), 'toCost': out['cost'], 'toScore': out['score'], 'within': within, 'runs': len(self.seen) - before})
        return out

    _crossover._select_parent, _child_generation_strategy.perform_crossover = select_parent, perform_crossover
    _child_generation_strategy.NSGAIIChildGenerationStrategy.__call__ = make_child
    NSGAIIElitePopulationSelectionStrategy.__call__ = select_elite
    search_nsga2.offspring, optimize.Search.tidy = next_generation, tidied
    return notes


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('lines')
    parser.add_argument('line')
    parser.add_argument('goal')
    parser.add_argument('--second')
    parser.add_argument('--out')
    parser.add_argument('--workers', type=int, default=4)
    args = parser.parse_args()
    line = json.loads(Path(args.lines).read_text())[args.line]
    study = {'goal': args.goal, 'secondGoal': args.second, 'levers': line['levers'], 'keepOutput': True, 'within': 0.01, 'spread': 500, 'limit': 1000, 'patience': 8, 'population': 40, 'seed': 1}
    notes, times = listen(), []
    for seed in range(1, 41):  # the quickest ones, so that other work on the computer doesn't count
        began = time.perf_counter()
        _one((line['model'], line['params'], seed, {}, {}, 'timing'))
        times.append(time.perf_counter() - began)
    shift, began = sum(sorted(times)[:10]) / 10, time.perf_counter()
    result = optimize.optimize(line['model'], line['params'], study, workers=args.workers)
    levers = [{'id': lever['id'], 'name': lever['name'], 'options': [{'text': o['text'], 'cost': o['cost'], 'set': o['set'], **({'current': True} if o.get('current') else {})} for o in lever['options']]} for lever in line['levers']]
    text = json.dumps({'format': 'search-trace', 'formatVersion': 1, 'line': line['name'], 'lineId': line['id'], 'seconds': round(time.perf_counter() - began, 1), 'workers': args.workers, 'shiftMs': round(shift * 1000, 1), 'study': {**study, 'levers': levers}, 'result': result, 'trace': notes})
    Path(args.out).write_text(text + '\n') if args.out else print(text)


if __name__ == '__main__':
    sys.exit(main())
