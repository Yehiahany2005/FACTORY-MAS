"""How much the genetic algorithm's own numbers matter: one of them changed at a time, on the two small studies of the
search benchmark that are hard enough to tell them apart (every configuration is known there, so no simulation runs).

    sim/.venv/bin/python sim/benchmark_parameters.py [--seeds 20] [--workers 4]     after scripts/benchmark-search.mjs

→ results/search-benchmark/<date>-parameters.json. Every search gets 800 tries and never stops by itself, so what is
compared is how soon the best is found, not the stopping rule. That one is tested after it (`stopping`): the search as the
product runs it, on seeds the benchmark didn't use, ending after 5 or 8 generations without a gain, and with the cost as a
hidden second goal.
"""
import argparse
import datetime
import json
import statistics
from concurrent.futures import ProcessPoolExecutor

import optuna

import benchmark_search as bench
from twinsim import search_nsga2
from twinsim.optimize import Search

STUDIES = (('rims', 'leadTime'), ('bmx', 'leadTime'))
TRIES = 800
SETTINGS = {
    'used': {}, 'population 10': {'population_size': 10}, 'population 20': {'population_size': 20}, 'population 80': {'population_size': 80},
    'crossover 0.5': {'crossover_prob': 0.5}, 'crossover 1.0': {'crossover_prob': 1.0},
    'mutation 0.5/n': {'mutation': 0.5}, 'mutation 2/n': {'mutation': 2}, 'mutation 4/n': {'mutation': 4},
}


def one(job):
    name, key, goal, seed = job
    line, change = bench.LINES[key], dict(SETTINGS[name])
    study = bench.study_of(line, goal, True, seed=seed, limit=TRIES, patience=10 ** 6, **({'population': change['population_size']} if 'population_size' in change else {}))
    table = {json.dumps(study.set_of(choice), sort_keys=True): metrics for choice, metrics in bench.table_of(key).items()}
    search = Search(study, lambda sets: [table[json.dumps(s, sort_keys=True)] for s in sets], lambda *_: None)
    if 'mutation' in change:
        change['mutation_prob'] = change.pop('mutation') / len(study.levers)
    plain = optuna.samplers.NSGAIISampler
    optuna.samplers.NSGAIISampler = lambda **given: plain(**{**given, **change})
    try:
        search_nsga2.nsga2(search)
    finally:
        optuna.samplers.NSGAIISampler = plain
    every = Search(study, None, None)
    for choice, metrics in bench.table_of(key).items():
        every.seen[choice] = {'choice': choice, 'metrics': metrics, 'score': study.score(metrics[bench.optimize.GOALS[goal][0]], 0), 'score2': None}
    best = max(row['score'] for row in every.good())
    found = next((n for n, row in enumerate(search.seen.values(), 1) if row['score'] >= best - 1e-9 and search.short(row) <= 0), None)
    return name, f'{key} {goal}', found


STOPS = {'patience 5': (5, False), 'patience 8': (8, False), 'patience 8, cost as a hidden second goal': (8, True)}


def stop(job):
    """One search with the product's own stopping rule → the share of the gain it has, and its tries."""
    name, key, goal, seed = job
    line, (patience, hidden) = bench.LINES[key], STOPS[name]
    study = bench.study_of(line, goal, True, seed=seed, limit=1000, patience=patience)
    table = {json.dumps(study.set_of(choice), sort_keys=True): metrics for choice, metrics in bench.table_of(key).items()}
    search = Search(study, lambda sets: [table[json.dumps(s, sort_keys=True)] for s in sets], lambda *_: None)
    bench.run_method('nsga2-cost' if hidden else 'nsga2', search)
    every = Search(study, lambda sets: [table[json.dumps(s, sort_keys=True)] for s in sets], lambda *_: None)
    every.evaluate([study.current, *bench.table_of(key)], beyond=True)
    now, best = every.seen[study.current]['score'], max(row['score'] for row in every.good())
    return name, f'{key} {goal}', (max(row['score'] for row in search.good()) - now) / (best - now), len(search.seen)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--seeds', type=int, default=20)
    parser.add_argument('--workers', type=int, default=4)
    args = parser.parse_args()
    lines = str(bench.OUT / 'lines.json')
    jobs = [(name, key, goal, seed) for name in SETTINGS for key, goal in STUDIES for seed in range(1, args.seeds + 1)]
    out, stops = {name: {} for name in SETTINGS}, {name: {} for name in STOPS}
    later = [(name, key, goal, seed) for name in STOPS for key, goal in STUDIES for seed in range(101, 131)]
    with ProcessPoolExecutor(args.workers, initializer=bench.start, initargs=(lines,)) as pool:
        for name, study, found in pool.map(one, jobs):
            out[name].setdefault(study, []).append(found)
        for name, study, gain, tried in pool.map(stop, later):
            stops[name].setdefault(study, []).append((gain, tried))
    ended = {name: {study: {'seeds': len(rows), 'over95percent': sum(gain > 0.95 for gain, _ in rows), 'foundBest': sum(gain > 1 - 1e-9 for gain, _ in rows), 'worst': round(min(gain for gain, _ in rows), 4), 'triesMedian': statistics.median(tried for _, tried in rows)} for study, rows in studies.items()} for name, studies in stops.items()}
    never = TRIES + 1
    result = {name: {study: {'found': sum(f is not None for f in tries), 'seeds': len(tries), 'median': statistics.median([f or never for f in tries]), 'within400': sum(f is not None and f <= 400 for f in tries), 'worst': max(f or never for f in tries), 'tries': tries} for study, tries in studies.items()} for name, studies in out.items()}
    date = datetime.date.today().isoformat()
    file = bench.ROOT / 'results' / 'search-benchmark' / f'{date}-parameters.json'
    file.parent.mkdir(parents=True, exist_ok=True)
    file.write_text(json.dumps({'format': 'search-parameters', 'formatVersion': 1, 'date': date, 'tries': TRIES, 'used': {'population': 40, 'crossover': 0.9, 'swapping': 0.5, 'mutation': '1/n'}, 'settings': result, 'stopping': ended}, indent=1) + '\n')
    for name, studies in result.items():
        print(f'{name:16}', *(f"{study}: {r['found']}/{r['seeds']} found, median {r['median']:g}, within 400 {r['within400']}, worst {r['worst']}" for study, r in studies.items()), sep='  ')
    for name, studies in ended.items():
        print(name, studies)


if __name__ == '__main__':
    main()
