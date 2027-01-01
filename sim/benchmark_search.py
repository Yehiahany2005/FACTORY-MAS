"""The benchmark of the Optimization Search (scripts/benchmark-search.mjs makes its studies and starts it).

    exact   studies small enough to run every configuration, so the true best (on those runs) is known:
            how often does each method find it, and how far off is it otherwise? 10 seeds each
    full    the real lines with everything that may change: the best is unknown, so each method is compared
            with the best that any method found. 5 seeds and 800 tries on BMX, 3 seeds and 500 tries on MIU 01
    runs    3, 5 or 10 runs for a configuration: does the choice after the 30-run check change?
    sum     puts it all together: results/search-benchmark/<date>.json, with its table and chart

Every method gets the same configurations, limits and runs, the same three first ones (today's line, the
smallest and the largest values) and the same number of different configurations. One seen before is not run
again and not counted again, for any method. Every finished search is a file in sim/out/search-benchmark.
"""
import argparse
import datetime
import itertools
import json
import math
import random
import statistics
import sys
import time
from concurrent.futures import ProcessPoolExecutor, as_completed
from pathlib import Path

import benchmark_report
from twinsim import optimize, search_nsga2
from twinsim.experiment import _one
from twinsim.optimize import SEARCH_RUNS, SEARCH_SEEDS, Search, Study, rank

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'sim' / 'out' / 'search-benchmark'
GOALS = ('throughput', 'leadTime')
METHODS = ('nsga2', 'nsga2-cost', 'nsga2-copies', 'random', 'tpe')
FULL = {'bmx': (5, 800, GOALS), 'miu': (3, 500, ('leadTime',))}  # line → seeds, tries, goals: a shift of MIU 01 takes twice as long
# MIU 01 makes 256 units whatever the search may change, and its target is 286: with the target no configuration
# is allowed and there is nothing to compare. Here it only has to keep today's output; its throughput can't move.
NO_TARGET = ('miu',)
LONG = ('bmx', 3, 1600)  # one goal, further than the others: is there anything after 800?
BUDGET = 800
AT = (50, 100, 200, 300, 400, 500, 600, 800, 1000, 1200, 1600)
NEVER = 10 ** 6


# ---- the studies -------------------------------------------------------------------------------------

def reduced(levers, params, most=2400):
    """At most `most` combinations: every belt with a few values, and the repairs of the stops that cost the most time."""
    belts = [lever for lever in levers if lever['id'].startswith('buffer')]
    keep = 4 if len(belts) <= 4 else 3
    few = []
    for lever in belts:
        options, now = lever['options'], next(i for i, o in enumerate(lever['options']) if o.get('current'))
        wanted = {0, now, len(options) - 1, (now + len(options)) // 2} if keep == 4 else {0, now, len(options) - 1}
        few.append({**lever, 'options': [options[i] for i in sorted(wanted)]})
    stations = {s['id']: s for s in params['stations']}

    def lost(lever):
        _, station, n = lever['id'].split(':')
        stop = stations[station]['breakdowns'][int(n)]
        return stop['mttr'] / stop['mtbf']
    repairs = sorted((lever for lever in levers if lever['id'].startswith('repair')), key=lost, reverse=True)
    for lever in repairs:
        if math.prod(len(item['options']) for item in few) * len(lever['options']) <= most:
            few.append(lever)
    return few


def study_of(line, goal, exact, **more):
    levers = line['levers']
    if exact and math.prod(len(lever['options']) for lever in levers) > 2400:
        levers = reduced(levers, line['params'])
    return Study({'goal': goal, 'levers': levers, 'keepOutput': True, 'within': 0.01, **more}, line['params'])


# ---- the methods: each fills search.seen up to the limit ---------------------------------------------

def firsts(study):
    return list(dict.fromkeys([study.current, tuple(0 for _ in study.levers), tuple(len(lever['options']) - 1 for lever in study.levers)]))


def random_search(search):
    draw = random.Random(search.study.seed)
    search.evaluate(firsts(search.study))
    while not search.full:
        search.evaluate([tuple(draw.randrange(len(lever['options'])) for lever in search.study.levers)])


def tpe(search):
    import optuna
    optuna.logging.set_verbosity(optuna.logging.ERROR)
    study = search.study
    two = bool(study.second)
    sampler = optuna.samplers.TPESampler(seed=study.seed, multivariate=True)
    made = optuna.create_study(directions=['maximize'] * (2 if two else 1), sampler=sampler)
    for choice in firsts(study):
        made.enqueue_trial({f'{i}': v for i, v in enumerate(choice)})
    for _ in range(3 * study.limit):  # it repeats itself: those tries are free, but not without end
        if search.full:
            return
        trial = made.ask()
        choice = tuple(trial.suggest_int(f'{i}', 0, len(lever['options']) - 1) for i, lever in enumerate(study.levers))
        row = search.evaluate([choice])[0]
        trial.set_constraint('units short', search.short(row))
        made.tell(trial, [row['score'], row['score2']] if two else row['score'])


def run_method(method, search):
    if method == 'random':
        random_search(search)
    elif method == 'tpe':
        tpe(search)
    else:
        kept, new_only = search_nsga2.objectives, search_nsga2.NEW_ONLY
        search_nsga2.NEW_ONLY = method != 'nsga2-copies'
        if method == 'nsga2-cost':  # one goal, weighed against the cost of the changes as well
            search_nsga2.objectives = lambda study, row: (row['score'], -row['cost'])
        try:
            search_nsga2.nsga2(search)
        finally:
            search_nsga2.objectives, search_nsga2.NEW_ONLY = kept, new_only


# ---- running -----------------------------------------------------------------------------------------

LINES, TABLES = {}, {}


def start(lines_file):
    LINES.update(json.loads(Path(lines_file).read_text()))
    for key in NO_TARGET:
        LINES[key]['params']['operations']['target'] = None


def averages(line, sets, first=SEARCH_SEEDS, runs=SEARCH_RUNS):
    return [optimize._average([_one((line['model'], line['params'], seed, changed, {}, 'search')) for seed in range(first, first + runs)]) for changed in sets]


def table_of(key):
    if key not in TABLES:
        TABLES[key] = {tuple(choice): metrics for choice, metrics in json.loads((OUT / f'table-{key}.json').read_text())}
    return TABLES[key]


def job(name, key, method, goal, seed, limit, exact, second=None):
    """One search from beginning to end → a file with every configuration in the order it was tried."""
    file = OUT / f'{name}.json'
    if file.exists():
        return name, 0
    began = time.process_time()
    line = LINES[key]
    study = study_of(line, goal, exact, seed=seed, limit=limit, patience=60, **({'secondGoal': second} if second else {}))
    if exact:
        table = table_of(key)
        lookup = {json.dumps(study.set_of(choice), sort_keys=True): metrics for choice, metrics in table.items()}
        search = Search(study, lambda sets: [lookup[json.dumps(s, sort_keys=True)] for s in sets], lambda *_: None)
    else:
        # The longer search begins like the shorter one with the same seed, so that part isn't run twice.
        before = OUT / f"{name.replace('long-', 'full-')}.json"
        known = {json.dumps(study.set_of(tuple(c)), sort_keys=True): {**dict.fromkeys(optimize.METRICS), **m} for c, m in json.loads(before.read_text())} if name.startswith('long-') and before.exists() else {}

        def run_many(sets):
            return [known.get(json.dumps(s, sort_keys=True)) or averages(line, [s])[0] for s in sets]
        search = Search(study, run_many, lambda *_: None)
    run_method(method, search)
    file.write_text(json.dumps([[list(choice), {k: row['metrics'][k] for k in ('output', 'leadTimeMean')}] for choice, row in search.seen.items()]))
    return name, time.process_time() - began


def product(name, key, goal, seed):
    """NSGA-II as the product runs it, on a full line: its own stopping rule, then the changes that do nothing undone."""
    file = OUT / f'{name}.json'
    line = LINES[key]
    study = study_of(line, goal, False, seed=seed)
    known = {json.dumps(study.set_of(tuple(c)), sort_keys=True): {**dict.fromkeys(optimize.METRICS), **m} for c, m in json.loads((OUT / f'full-{key}-nsga2-{goal}-{seed}.json').read_text())}
    search = Search(study, lambda sets: [known.get(json.dumps(s, sort_keys=True)) or averages(line, [s])[0] for s in sets], lambda *_: None)
    began, out = time.process_time(), {}

    def note(step):
        good = search.good()
        pick = rank(study, good)[0]
        out[step] = {'tried': len(search.seen), 'best': abs(max(r['score'] for r in good)), 'pick': abs(pick['score']), 'cost': pick['cost'], 'changes': len(study.changed(pick['choice']))}
    out['stopped'] = search_nsga2.nsga2(search)
    note('searched')
    search.tidy(rank(study, search.good())[0], study.within)
    note('tidied')
    file.write_text(json.dumps(out))
    return name, time.process_time() - began


def chunk(key, choices, first, runs):
    study = study_of(LINES[key], 'throughput', True)
    return list(zip(choices, averages(LINES[key], [study.set_of(c) for c in choices], first, runs)))


def run_jobs(pool, jobs, title, work=job):
    began, futures = time.time(), [pool.submit(work, *j) for j in jobs if not (OUT / f'{j[0]}.json').exists()]
    print(f'{title}: {len(jobs)} searches, {len(futures)} to run', flush=True)
    for n, done in enumerate(as_completed(futures), 1):
        name, cpu = done.result()
        if n % max(1, len(futures) // 12) == 0 or n == len(futures):
            print(f'  {n}/{len(futures)} after {time.time() - began:.0f} s ({name}, {cpu:.0f} s of work)', flush=True)


def tables(pool, first=SEARCH_SEEDS, runs=SEARCH_RUNS, tag='', only=None):
    for key, line in LINES.items():
        file = OUT / f'table-{key}{tag}.json'
        if file.exists() or (only and key != only):
            continue
        study = study_of(line, 'throughput', True)
        every = list(itertools.product(*(range(len(lever['options'])) for lever in study.levers)))
        began = time.time()
        parts = pool.map(chunk, *zip(*((key, every[i:i + 24], first, runs) for i in range(0, len(every), 24))))
        file.write_text(json.dumps([row for part in parts for row in part]))
        print(f'table {key}{tag}: every one of {len(every)} configurations in {time.time() - began:.0f} s', flush=True)


def exact_jobs(lines):
    return [(f'exact-{k}-{m}-{g}-{s}', k, m, g, s, BUDGET, True) for k in lines for m in METHODS for g in GOALS for s in range(1, 11)] + [
        (f'exact2-{k}-{m}-{s}', k, m, 'throughput', s, BUDGET, True, 'leadTime') for k in lines for m in ('nsga2', 'random', 'tpe') for s in range(1, 11)]


def full_jobs():
    jobs = [(f'full-{k}-{m}-{g}-{s}', k, m, g, s, tries, False) for k, (seeds, tries, goals) in FULL.items() for s in range(1, seeds + 1) for m in ('nsga2', 'nsga2-cost', 'tpe', 'random') for g in goals if m != 'random' or g == goals[0]]
    return jobs


def product_jobs():
    return [(f'product-{k}-{g}-{s}', k, g, s) for k, (seeds, _, goals) in FULL.items() for s in range(1, seeds + 1) for g in goals]


def long_jobs():
    key, seeds, tries = LONG
    return [(f'long-{key}-nsga2-throughput-{s}', key, 'nsga2', 'throughput', s, tries, False) for s in range(1, seeds + 1)]


# ---- what came out -----------------------------------------------------------------------------------

def replay(line, name, goal, exact, second=None):
    """The rows of a finished search in the order they were tried, with their scores and whether they hold the limits."""
    study = study_of(line, goal, exact, **({'secondGoal': second} if second else {}))
    search = Search(study, None, None)
    for choice, metrics in json.loads((OUT / f'{name}.json').read_text()):
        choice, cost = tuple(choice), study.cost_of(tuple(choice))
        full = {**dict.fromkeys(optimize.METRICS), **metrics}
        search.seen[choice] = {'choice': choice, 'cost': cost, 'metrics': full, 'score': study.score(full[optimize.GOALS[goal][0]], cost), 'score2': study.second_score(full.get, cost)}
    return study, search, [(row, search.short(row) <= 0) for row in search.seen.values()]


def best_after(rows, tries):
    return max((row['score'] for row, ok in rows[:tries] if ok), default=None)


def middle(values):
    return {'median': round(statistics.median(values), 4), 'min': round(min(values), 4), 'max': round(max(values), 4)}


def summary(replays, reference, today, budget, study):
    """replays: one list of rows for each seed. The gain is counted from today's line (0) to the reference (1)."""
    share = lambda score: (score - today) / (reference - today) if reference > today else 1.0  # noqa: E731
    ends = [best_after(rows, budget) for rows in replays]
    picks = [rank(study, [row for row, ok in rows[:budget] if ok])[0] for rows in replays]
    first = lambda rows, level: next((n for n in range(1, len(rows) + 1) if rows[n - 1][1] and share(rows[n - 1][0]['score']) >= level), None)  # noqa: E731
    reached = [first(rows, 0.95) for rows in replays]
    return {
        'seeds': len(replays), 'best': middle([abs(e) for e in ends]), 'gain': middle([share(e) for e in ends]),
        'foundBest': sum(e >= reference - 1e-9 for e in ends), 'within1percent': sum(e >= reference - abs(reference) * 0.01 for e in ends),
        'pickCost': middle([p['cost'] for p in picks]), 'pickChanges': middle([len(study.changed(p['choice'])) for p in picks]), 'pickScore': middle([abs(p['score']) for p in picks]),
        'after': {n: middle([share(best_after(rows, n)) for rows in replays]) for n in AT if n <= max(len(rows) for rows in replays)},
        'triesTo95': {'reached': sum(r is not None for r in reached), 'median': statistics.median([r for r in reached if r]) if any(reached) else None},
    }


def stopping(line, name, goal, exact, patience=(2, 3, 5, 8, 12)):
    """NSGA-II replayed with other patience: when it would have stopped, and with what."""
    study, search, rows = replay(line, name, goal, exact)
    seen = {row['choice']: row for row, _ in rows}
    out = {}
    for wait in patience:
        again = Study({'goal': goal, 'levers': study.levers, 'keepOutput': True, 'patience': wait, 'limit': len(rows), 'seed': int(name.rsplit('-', 1)[1])}, line['params'])
        by_set = {json.dumps(study.set_of(c), sort_keys=True): r['metrics'] for c, r in seen.items()}
        fresh = Search(again, lambda sets: [by_set[json.dumps(s, sort_keys=True)] for s in sets], lambda *_: None)
        why = search_nsga2.nsga2(fresh)
        out[wait] = {'tried': len(fresh.seen), 'stopped': why, 'generations': len(fresh.generations), 'best': max((r['score'] for r in fresh.good()), default=None)}
    return out


def curves(line, prefix, methods, seeds, exact, first, second, everything=None):
    """Two goals: the area under the curve, on one box for all methods."""
    both = lambda row: (row['score'], row['score2'])  # noqa: E731
    found = {m: [[row for row, ok in replay(line, f'{prefix.format(m=m)}-{s}', first, exact, second)[2] if ok] for s in seeds] for m in methods}
    pool = [both(r) for runs in found.values() for rows in runs for r in rows] + (everything or [])
    low, high = [min(p[i] for p in pool) for i in (0, 1)], [max(p[i] for p in pool) for i in (0, 1)]
    whole = search_nsga2.area(pool, low, high)
    return {'of': 'every configuration' if everything else 'everything any method found', 'area': round(whole, 4), 'methods': {m: middle([search_nsga2.area([both(r) for r in rows], low, high) / whole for rows in runs]) for m, runs in found.items()}}


def put_together():
    result = {'withoutTarget': list(NO_TARGET), 'format': 'search-benchmark', 'formatVersion': 1, 'date': datetime.date.today().isoformat(), 'budget': BUDGET, 'runsEach': SEARCH_RUNS, 'exact': {}, 'full': {}, 'twoGoals': {}, 'stopping': {}, 'long': {}, 'product': {}}
    for key, line in LINES.items():
        table = table_of(key)
        for goal in GOALS:
            study = study_of(line, goal, True)
            search = Search(study, None, None)
            for choice, metrics in table.items():
                cost = study.cost_of(choice)
                search.seen[choice] = {'choice': choice, 'cost': cost, 'metrics': metrics, 'score': study.score(metrics[optimize.GOALS[goal][0]], cost), 'score2': None}
            good, today = search.good(), search.seen[study.current]
            reference, pick = max(r['score'] for r in good), rank(study, good)[0]
            result['exact'][f'{key} {goal}'] = {
                'line': line['name'], 'stations': line['stations'], 'levers': len(study.levers), 'combinations': len(table), 'withinLimits': len(good), 'today': abs(today['score']), 'trueBest': abs(reference), 'truePick': {'score': abs(pick['score']), 'cost': pick['cost'], 'changes': len(study.changed(pick['choice']))},
                'methods': {m: summary([replay(line, f'exact-{key}-{m}-{goal}-{s}', goal, True)[2] for s in range(1, 11)], reference, today['score'], BUDGET, study) for m in METHODS}}
            result['stopping'][f'exact {key} {goal}'] = {s: stopping(line, f'exact-{key}-nsga2-{goal}-{s}', goal, True) for s in range(1, 11)}
            for runs in result['stopping'][f'exact {key} {goal}'].values():
                for end in runs.values():
                    end['gain'] = round((end['best'] - today['score']) / (reference - today['score']), 4) if reference > today['score'] else 1.0
        study = study_of(line, 'throughput', True, secondGoal='leadTime')
        now = table[study.current]['output']
        every = [(m['output'], -m['leadTimeMean']) for m in table.values() if study.shortfall(m['output'], m['output'] - now, now) <= 0]
        result['twoGoals'][f'exact {key} throughput, leadTime'] = curves(line, f'exact2-{key}-{{m}}', ('nsga2', 'random', 'tpe'), range(1, 11), True, 'throughput', 'leadTime', every)
    for key, (seeds, budget, goals) in FULL.items():
        line = LINES[key]
        for goal in goals:
            study = study_of(line, goal, False)
            name = lambda m, s: f'full-{key}-{m}-{goals[0] if m == "random" else goal}-{s}'  # noqa: E731, B023
            runs = {m: [replay(line, name(m, s), goal, False)[2] for s in range(1, seeds + 1)] for m in ('nsga2', 'nsga2-cost', 'random', 'tpe')}
            long = [replay(line, f'long-{key}-nsga2-{goal}-{s}', goal, False)[2] for s in range(1, LONG[1] + 1)] if (key, goal) == (LONG[0], 'throughput') else []
            reference = max(best_after(rows, NEVER) for rows in [r for some in runs.values() for r in some] + long)
            today = next(row['score'] for row, _ in runs['nsga2'][0] if row['choice'] == study.current)
            result['full'][f'{key} {goal}'] = {'line': line['name'], 'stations': line['stations'], 'tries': budget, 'levers': len(study.levers), 'combinations': study.combinations, 'today': abs(today), 'bestAnyFound': abs(reference), 'methods': {m: summary(some, reference, today, budget, study) for m, some in runs.items()}}
            if long:
                result['long'][f'{key} {goal}'] = summary(long, reference, today, LONG[2], study)
            ends = {s: stopping(line, name('nsga2', s), goal, False) for s in range(1, seeds + 1)}
            for some in ends.values():
                for end in some.values():
                    end['gain'] = round((end['best'] - today) / (reference - today), 4) if reference > today else 1.0
            result['stopping'][f'full {key} {goal}'] = ends
            result['product'][f'{key} {goal}'] = {s: json.loads((OUT / f'product-{key}-{goal}-{s}.json').read_text()) for s in range(1, seeds + 1)}
        for goal in goals:  # nsga2-cost is the same search as with the cost as the second goal
            result['twoGoals'][f'full {key} {goal}, cost'] = curves(line, f'full-{key}-{{m}}-{goal}', ('nsga2-cost', 'tpe'), range(1, seeds + 1), False, goal, 'cost')
    runs_file = OUT / 'runs.json'
    if runs_file.exists():
        result['runs'] = json.loads(runs_file.read_text())
    folder = ROOT / 'results' / 'search-benchmark'
    folder.mkdir(parents=True, exist_ok=True)
    file = folder / f"{result['date']}.json"
    file.write_text(json.dumps(result, indent=1) + '\n')
    benchmark_report.write(file.relative_to(ROOT), folder)
    print(file.relative_to(ROOT))


def shift_row(key, choice, seed):
    study = study_of(LINES[key], 'throughput', True)
    kpis = _one((LINES[key]['model'], LINES[key]['params'], seed, study.set_of(tuple(choice)), {}, 'runs'))['kpis']
    return [kpis['output']['good'], kpis['leadTime']['mean']]


def runs_each(pool, key='rims'):
    """Every configuration ranked on 3, 5 and 10 runs; the best five of each then on 30 others, as in the product."""
    line = LINES[key]
    study = study_of(line, 'throughput', True)
    every = list(itertools.product(*(range(len(lever['options'])) for lever in study.levers)))
    seeds = range(SEARCH_SEEDS, SEARCH_SEEDS + 10)
    flat = list(pool.map(shift_row, *zip(*((key, c, s) for c in every for s in seeds)), chunksize=100))
    by = {c: flat[i * 10:(i + 1) * 10] for i, c in enumerate(every)}
    checked, answer = {}, {}
    for goal in GOALS:
        study = study_of(line, goal, True)
        column = 0 if goal == 'throughput' else 1
        value = lambda rows: sum(r[column] for r in rows) / len(rows) * (1 if goal == 'throughput' else -1)  # noqa: E731, B023
        units = lambda rows: sum(r[0] for r in rows) / len(rows)  # noqa: E731
        answer[goal] = {}
        for count in (3, 5, 10):
            now = units(by[study.current][:count])
            rows = [{'choice': c, 'cost': study.cost_of(c), 'score': value(by[c][:count])} for c in every if study.shortfall(units(by[c][:count]), units(by[c][:count]) - now, now) <= 0]
            five = [r['choice'] for r in rank(study, rows)[:5]]
            for c in [c for c in [study.current, *five] if c not in checked]:
                checked[c] = list(pool.map(shift_row, [key] * 30, [c] * 30, range(1, 31)))
            now30 = units(checked[study.current])
            held = [{'choice': c, 'cost': study.cost_of(c), 'score': value(checked[c])} for c in dict.fromkeys([study.current, *five]) if study.shortfall(units(checked[c]), units(checked[c]) - now30, now30) <= 0]
            pick = rank(study, held)[0]
            answer[goal][count] = {'pick': list(pick['choice']), 'on30runs': round(abs(pick['score']), 3), 'cost': pick['cost'], 'firstFive': [list(c) for c in five]}
    (OUT / 'runs.json').write_text(json.dumps({'line': line['name'], 'configurations': len(every), 'goals': answer}))
    print('runs:', json.dumps(answer), flush=True)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('lines')
    parser.add_argument('--workers', type=int, default=4)
    parser.add_argument('--part', choices=('exact', 'full', 'runs', 'sum'))
    args = parser.parse_args()
    start(args.lines)
    part = lambda name: args.part in (None, name)  # noqa: E731
    with ProcessPoolExecutor(args.workers, initializer=start, initargs=(args.lines,)) as pool:
        if part('exact'):
            tables(pool)
            run_jobs(pool, exact_jobs(LINES), 'exact')
        if part('runs') and not (OUT / 'runs.json').exists():
            runs_each(pool)
        if part('full'):
            run_jobs(pool, full_jobs(), 'full')
            run_jobs(pool, long_jobs(), 'long')
            run_jobs(pool, product_jobs(), 'product', product)
    if part('sum'):
        put_together()


if __name__ == '__main__':
    sys.exit(main())
