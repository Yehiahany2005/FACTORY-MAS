"""The optimizer: the best settings of an existing line, found by plain code (sim/README.md, "The Optimizer").

    python -m twinsim.optimize <model.py> <params.json> <study.json> [--out result.json] [--stop-file f] [--workers N]

It tunes what the line already has (belt places, repair times, when a planned stop is done); it buys
nothing. A study says what may change and what "best" means:

    { "goal": "throughput" | "profit" | "leadTime" | "energy",
      "levers": [ { "id", "name", "options": [ { "text", "set": {"/pointer": value}, "cost", "current"? } ] } ],
      "secondGoal": null,     another goal, or "cost" (of the changes): the answer is then a trade-off curve
      "keepOutput": true,     no fewer good units than the line makes now (within SLACK)
      "within": 0.01,         results this close to the best count as equal: the cheaper one is taken
      "spread": 500,          a change's one-off cost is spread over this many shifts (profit goal)
      "limit": 1000,          different configurations at most; when there are no more than that, all are tried
      "population": 40, "patience": 8, "seed": 1,     of the genetic algorithm (search_nsga2.py)
      "starts": [[0, 2, …]] } configurations for its first generation, as option positions, one for each lever

Three stages, each on its own seeds, so no result is judged by the luck that found it:

    1. search   the average of SEARCH_RUNS runs, seeds 401-405, for each combination: all of them when there
                are at most `limit`, else NSGA-II, a genetic algorithm (the same search every time). Every
                combination meets the same luck, so what differs between two is what was changed. With one goal
                NSGA-II's answer is then tidied: each change is undone in turn, and stays undone if nothing is lost
    2. check    five of the best, at different prices (`finalists`), on seeds 1-30, beside the line as it is; when none of them holds the
                limits there, the one that came nearest with one lever moved a step, up to MAX_ROUNDS times. With one
                goal the winner of NSGA-II is tidied here once more, now that 30 runs judge the limits
    3. confirm  the winner against the line as it is on fresh seeds 101-130 it was not chosen on, paired,
                with 95 % ranges. If they don't show the gain, the verdict says so

The production target is a limit, not a goal: in the search a combination's average must reach it, and
after it the low end of its 95 % range must. "No fewer units than now" is held the same way, by the low
end of the paired difference, and more strictly in stage 2 than in stage 3: a choice made on some shifts
looks a little better on them than it will on others. The line as it is takes part in every stage, so the answer
can be to change nothing.

With a second goal the search ends in a curve: the configurations where one goal can't get better without the
other getting worse. At most FRONT of them, spread along it, go through stage 2, and all that hold the limits
and aren't beaten there through stage 3. One is suggested, the nearest to the best of both (`suggest`).
"""
import argparse
import itertools
import json
import math
import os
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from .experiment import COMPARED, LINE_METRICS, _one, experiment
from .params import Params, ParamsError
from .run import load_model
from .search_nsga2 import area, dominates, front_of, nsga2

FORMAT = 'twinsim-optimization'
FORMAT_VERSION = 1
LIMIT = 1000  # different configurations, when the study names no other
POPULATION = 40
PATIENCE = 8
SEARCH_SEEDS = 401
SEARCH_RUNS = 5
CONFIRM = 5
FRONT = 8
MAX_ROUNDS = 4
CHECK_SEEDS = 1
FRESH_SEEDS = 101
RUNS = 30
SLACK = 0.005  # "no fewer units than now" allows this share: less than one shift's luck
# goal → its KPI, whether more of it is better (1) or less (-1)
GOALS = {'throughput': ('output', 1), 'profit': ('profit', 1), 'leadTime': ('leadTimeMean', -1), 'energy': ('energyPerUnit', -1)}
METRICS = ('output', 'profit', 'contribution', 'leadTimeMean', 'wipMean', 'energyPerUnit', 'energyKwh', 'oee', 'scrap')


class Stopped(Exception):
    """The user pressed Stop."""


class Study:
    """The study checked, with every combination as a tuple of option indices, one for each lever."""

    def __init__(self, raw, data):
        self.goal = raw.get('goal')
        if self.goal not in GOALS:
            raise ParamsError(f"the goal is one of {', '.join(GOALS)}, not {self.goal!r}")
        self.second = raw.get('secondGoal') or None
        if self.second and (self.second == self.goal or self.second not in (*GOALS, 'cost')):
            raise ParamsError(f"the second goal is another of {', '.join(GOALS)}, or cost, not {self.second!r}")
        self.levers = raw.get('levers') or []
        if not self.levers:
            raise ParamsError('choose at least one thing that may change')
        for lever in self.levers:
            if sum(bool(o.get('current')) for o in lever['options']) != 1 or len(lever['options']) < 2:
                raise ParamsError(f"'{lever['id']}' needs today's value and at least one other")
            for option in lever['options']:
                if not (isinstance(option.get('cost', 0), (int, float)) and option.get('cost', 0) >= 0):
                    raise ParamsError(f"'{lever['id']}': a cost is a number of at least 0")
        self.keep_output = raw.get('keepOutput', True)
        self.within = float(raw.get('within', 0.01))
        self.spread = max(1, int(raw.get('spread', 500)))
        self.limit = max(1, int(raw.get('limit') or LIMIT))
        self.population = max(4, int(raw.get('population') or POPULATION))
        self.patience = max(1, int(raw.get('patience') or PATIENCE))
        self.seed = int(raw.get('seed') or 1)
        self.starts = [tuple(choice) for choice in raw.get('starts') or []]
        for choice in self.starts:
            if len(choice) != len(self.levers) or not all(isinstance(i, int) and 0 <= i < len(lever['options']) for i, lever in zip(choice, self.levers)):
                raise ParamsError('a start names one option of every lever')
        self.current = tuple(next(i for i, o in enumerate(lever['options']) if o.get('current')) for lever in self.levers)
        self.combinations = math.prod(len(lever['options']) for lever in self.levers)
        self.target = (data['operations'].get('target') or {}).get('perShift')

    def options(self, choice):
        return [lever['options'][i] for lever, i in zip(self.levers, choice)]

    def set_of(self, choice):
        return {pointer: value for option in self.options(choice) for pointer, value in option.get('set', {}).items()}

    def cost_of(self, choice):
        return round(sum(option.get('cost', 0) for option in self.options(choice) if not option.get('current')), 2)

    def changed(self, choice):
        return [i for i, (a, b) in enumerate(zip(choice, self.current)) if a != b]

    def steps(self, choice):
        """The combinations with one lever moved to the option next to it."""
        return [choice[:i] + (choice[i] + by,) + choice[i + 1:] for i, lever in enumerate(self.levers) for by in (-1, 1) if 0 <= choice[i] + by < len(lever['options'])]

    def score(self, value, cost, goal=None):
        """More is better. Only money can have the cost taken off it; for the others it is shown beside the gain."""
        goal = goal or self.goal
        if value is None:
            return -math.inf
        return value * GOALS[goal][1] - (cost / self.spread if goal == 'profit' else 0)

    def second_score(self, read, cost):
        """The same for the second goal, None without one. read(kpi) gives the KPI's value."""
        if not self.second:
            return None
        return -cost if self.second == 'cost' else self.score(read(GOALS[self.second][0]), cost, self.second)

    def shortfall(self, output, change, today, slack=SLACK):
        """How many units a result is short of its limits (0: it holds them). In the search `output`
        and `change` (against today's line, paired) are averages, after it the low ends of their ranges."""
        short = 0.0
        if self.target:
            short = max(short, self.target - output)
        if self.keep_output:
            short = max(short, -today * slack - change)
        return short

    def shortfall_on_seeds(self, scenario, base, slack=SLACK):
        today = base['kpis']['output']
        change = scenario['vsBase']['output']['low'] if scenario is not base else 0
        return self.shortfall(scenario['kpis']['output']['low'], change, today['mean'], slack)


def rank(study, rows):
    """Best first. rows: [{ choice, score, cost, ... }], all of them within the limits. Whatever is within
    `within` of the best counts as equal, and among equals the cheapest, then the fewest changes, comes first."""
    if not rows:
        return []
    top = max(row['score'] for row in rows)
    near = [row for row in rows if row['score'] >= top - abs(top) * study.within - 1e-12]
    first = min(near, key=lambda r: (r['cost'], len(study.changed(r['choice'])), -r['score'], r['choice']))
    rest = sorted((row for row in rows if row is not first), key=lambda r: (-r['score'], r['cost'], len(study.changed(r['choice'])), r['choice']))
    return [first, *rest]


def finalists(study, rows, tidied=()):
    """One goal: the order for the 30-run check. The preferred one, the tidied ones, then the best that each price
    buys among those within `within` of the best: five near-copies of the best would all be dear, and would
    all fail together. The rest follow by the goal."""
    ranked = rank(study, rows)
    if not ranked:
        return []
    top = max(row['score'] for row in rows)
    near = [row for row in rows if row['score'] >= top - abs(top) * study.within - 1e-12]
    ladder = spread_out(front_of(near, _priced), CONFIRM, _priced)
    return list({row['choice']: row for row in [ranked[0], *tidied, *ladder, *ranked]}.values())


class Search:
    """Stage 1: every combination on the same few seeds, each worked out once."""

    def __init__(self, study, run_many, report):
        self.study, self.run_many, self.report = study, run_many, report
        self.seen = {}
        self.generation = -1  # 0 is the first; the searches without generations stay at -1
        self.generations = []

    def evaluate(self, choices, beyond=False):
        """Runs those not run yet, never more than the limit in all (unless `beyond`); returns the rows of those it has."""
        fresh = [c for c in dict.fromkeys(choices) if c not in self.seen]
        if not beyond:
            fresh = fresh[:max(0, self.study.limit - len(self.seen))]
        for choice, metrics in zip(fresh, self.run_many([self.study.set_of(c) for c in fresh])):
            cost = self.study.cost_of(choice)
            self.seen[choice] = {'choice': choice, 'cost': cost, 'metrics': metrics, 'generation': max(0, self.generation), 'score': self.study.score(metrics[GOALS[self.study.goal][0]], cost), 'score2': self.study.second_score(metrics.get, cost)}
        if fresh:
            self.report(self, [self.seen[c] for c in fresh])
        return [self.seen[c] for c in choices if c in self.seen]

    @property
    def full(self):
        return len(self.seen) >= self.study.limit

    def short(self, row):
        today = self.seen[self.study.current]['metrics']['output']
        return self.study.shortfall(row['metrics']['output'], row['metrics']['output'] - today, today)

    def good(self):
        """Those within the limits."""
        return [row for row in self.seen.values() if min(row['score'], row['score2'] or 0) > -math.inf and self.short(row) <= 0]

    def best(self):
        """The best value of the goal so far within the limits, or None."""
        good = self.good()
        return max(good, key=lambda row: row['score'])['metrics'][GOALS[self.study.goal][0]] if good else None

    def close_generation(self):
        self.generations.append({'tried': len(self.seen), 'best': self.best(), 'withinLimits': len(self.good())})

    def areas(self):
        """With two goals: how much of the box between the worst and the best of both the curve covered after each generation."""
        good = self.good()
        both = lambda row: (row['score'], row['score2'])  # noqa: E731
        low, high = [min(both(r)[i] for r in good) for i in (0, 1)], [max(both(r)[i] for r in good) for i in (0, 1)]
        return [round(area([both(r) for r in good if r['generation'] <= n], low, high), 4) for n in range(len(self.generations))]

    def point(self, row):
        """A configuration as the page draws it: [generation, goal, second goal or cost, 1 within the limits]."""
        second = self.study.second
        across = row['cost'] if second in (None, 'cost') else row['metrics'][GOALS[second][0]]
        return [row['generation'], row['metrics'][GOALS[self.study.goal][0]], across, int(self.short(row) <= 0)]

    def tidy(self, row, within):
        """Undoes the changes of a configuration one at a time, the dearest first, and leaves one undone when the rest
        still holds the limits and stays within `within` (a share) of the best. A genetic algorithm that looks at
        the goal alone carries changes along that do nothing. A few runs more than the limit are allowed for it."""
        while True:
            start = row
            for i in sorted(self.study.changed(row['choice']), key=lambda i: (-self.study.levers[i]['options'][row['choice'][i]].get('cost', 0), i)):
                undone = self.evaluate([row['choice'][:i] + (self.study.current[i],) + row['choice'][i + 1:]], beyond=True)[0]
                top = max(r['score'] for r in self.good())
                if self.short(undone) <= 0 and undone['score'] >= top - abs(top) * within - 1e-12:
                    row = undone
            if row is start:
                return row

    def everything(self, batch=64):
        every = itertools.product(*(range(len(lever['options'])) for lever in self.study.levers))
        while chunk := list(itertools.islice(every, batch)):
            self.evaluate(chunk)


def _average(runs):
    """The metrics of one combination over its runs; None where a run has no value (nothing came out)."""
    out = {}
    for name in METRICS:
        values = [LINE_METRICS[name](run['kpis']) for run in runs]
        out[name] = None if None in values else round(sum(values) / len(values), 4)
    return out


def _shifted(stats, by):
    """A range with a fixed amount taken off it."""
    return {key: (value if value is None or key in ('n', 'sd') else round(value - by, 4)) for key, value in stats.items()}


def optimize(model_path, data, raw, workers=None, report=lambda **_: None, stopped=lambda: False):
    """Runs a study and returns twinsim-optimization v1. `report(stage=, done=, of=)` follows it;
    `stopped()` is asked between batches and ends it with Stopped."""
    study = Study(raw, data)
    for lever in study.levers:  # a bad pointer fails here, before any run
        for option in lever['options']:
            Params.from_data(data, overrides=option.get('set') or {})
    data = Params.from_data(data).data
    workers = max(1, workers or os.cpu_count() or 1)
    pool = ProcessPoolExecutor(max_workers=workers) if workers > 1 else None
    seeds = range(SEARCH_SEEDS, SEARCH_SEEDS + SEARCH_RUNS)
    many = pool.map if pool else map

    def run_many(sets):
        out = []
        for at in range(0, len(sets), 32):
            if stopped():
                raise Stopped
            runs = list(many(_one, [(str(model_path), data, seed, overrides, {}, 'search') for overrides in sets[at:at + 32] for seed in seeds]))
            out += [_average(runs[i:i + SEARCH_RUNS]) for i in range(0, len(runs), SEARCH_RUNS)]
        return out

    of = min(study.combinations, study.limit)

    def tell(search, rows):
        if study.current in search.seen:
            report(stage='search', done=len(search.seen), of=of, generation=max(0, search.generation), best=search.best(), points=[search.point(row) for row in rows])

    search, tidied = Search(study, run_many, tell), []
    try:
        report(stage='search', done=0, of=of)
        exhaustive = study.combinations <= study.limit
        if exhaustive:
            search.evaluate([study.current])
            search.everything()
            stopped_by = 'every'
        else:
            stopped_by = nsga2(search)
            if not study.second and search.good():
                for row, within in ((rank(study, search.good())[0], study.within), (max(search.good(), key=lambda r: r['score']), study.within / 4)):
                    tidied.append(search.tidy(row, within))
    finally:
        if pool:
            pool.shutdown(cancel_futures=True)

    today = search.seen[study.current]
    good = search.good()
    # The ones to check: with one goal the preferred one first (`finalists`), with two along the curve.
    curve = front_of(sorted(good, key=lambda r: (r['cost'], len(study.changed(r['choice'])), r['choice'])), _both) if study.second else []
    order = spread_out(curve, FRONT) if study.second else finalists(study, good, tidied)
    changed = [row for row in order if row['choice'] != study.current]
    most = FRONT if study.second else CONFIRM
    result = {
        'format': FORMAT, 'formatVersion': FORMAT_VERSION, 'line': data.get('line'), 'name': data.get('name'), 'modelHash': load_model(model_path)[1],
        'goal': study.goal, 'metric': GOALS[study.goal][0], 'better': GOALS[study.goal][1], 'target': study.target, 'keepOutput': study.keep_output, 'within': study.within, 'spread': study.spread, 'slack': SLACK,
        'search': {'seeds': [seeds[0], seeds[-1]], 'combinations': study.combinations, 'tried': len(search.seen), 'every': exhaustive, 'withinLimits': len(good),
                   'today': _search_row(study, today), 'best': [_search_row(study, row) for row in changed[:most]],
                   'algorithm': 'every' if exhaustive else 'nsga2', 'stopped': stopped_by, 'limit': study.limit, 'generations': search.generations, 'points': [search.point(row) for row in search.seen.values()],
                   **({'population': study.population, 'patience': study.patience, 'seed': study.seed} if search.generations else {})},
        'secondGoal': study.second, 'check': None, 'winner': None, 'fresh': None, 'verdict': None, 'front': None,
    }
    if study.second:
        result['search']['curve'] = [search.point(row) for row in curve]
        if search.generations and good:
            for generation, covered in zip(search.generations, search.areas()):
                generation['area'] = covered

    goal = GOALS[study.goal][0]
    compared = tuple(dict.fromkeys((*COMPARED, 'wipMean', 'energyPerUnit')))

    def on_seeds(rows, first_seed):
        if stopped():
            raise Stopped
        scenarios = [{'id': f"c{n}", 'name': describe_choice(study, row['choice']), 'set': study.set_of(row['choice'])} for n, row in rows]
        return experiment(model_path, data, scenarios=scenarios, runs=RUNS, first_seed=first_seed, reference=False, workers=workers, compared=compared)

    # Stage 2: on 30 runs, today's line beside them.
    candidates, rounds, base, batch = [], 0, None, list(enumerate(changed[:most]))
    while True:
        report(stage='check', done=len(candidates), of=len(candidates) + len(batch))
        seen = on_seeds(batch, CHECK_SEEDS)
        base = seen['scenarios'][0]
        for (n, row), scenario in zip(batch, seen['scenarios'][1:]):
            candidates.append(_seeds_row(study, row, scenario, base, f'c{n}'))
        rounds += 1
        if rounds == MAX_ROUNDS or not candidates or any(c['ok'] for c in candidates):
            break
        # None holds the limits once luck is in it: the next ones are a step away from the nearest miss.
        tried = {c['choice'] for c in candidates} | {study.current}
        nearest = min(candidates, key=lambda c: (c['short'], -c['score'], c['choice']))
        near = [c for c in study.steps(nearest['choice']) if c not in tried]
        batch = [(n, {'choice': c, 'cost': study.cost_of(c)}) for n, c in enumerate(near, start=len(candidates))]
        if not batch:
            break
    now = base['kpis']
    now_ok = study.shortfall_on_seeds(base, base) <= 0
    current = {'id': 'today', 'choice': study.current, 'changes': [], 'set': {}, 'cost': 0, 'kpis': _pick(now), 'vsToday': None, 'score': study.score(now[goal]['mean'], 0), 'score2': study.second_score(lambda kpi: now[kpi]['mean'], 0), 'short': 0 if now_ok else round(study.target - now['output']['low'], 1), 'ok': now_ok}
    held = [c for c in [current, *candidates] if c['ok']]
    if study.second:
        standing = [c for c in held if not any(dominates(_both(o), _both(c)) for o in held)]
        winner = suggest([c for c in standing if c is not current] or standing, standing)
        for c in [current, *candidates]:
            c['why'] = 'limits' if not c['ok'] else 'winner' if c is winner else 'curve' if c in standing else 'behind'
    else:
        ranked = rank(study, held)
        winner = ranked[0] if ranked else None
        if winner and not exhaustive:
            # The search undid what did nothing on its 5 runs; the limits are held for sure only on these 30.
            by_choice, i = {c['choice']: c for c in candidates}, 0
            dearest = sorted(study.changed(winner['choice']), key=lambda i: (-study.levers[i]['options'][winner['choice'][i]].get('cost', 0), i))
            for lever in dearest if len(dearest) > 1 else []:
                report(stage='check', done=len(candidates) + i, of=len(candidates) + len(dearest))
                i += 1
                choice = winner['choice'][:lever] + (study.current[lever],) + winner['choice'][lever + 1:]
                undone = by_choice.get(choice)
                if undone is None:
                    n = len(candidates)
                    row = {'choice': choice, 'cost': study.cost_of(choice)}
                    seen = on_seeds([(n, row)], CHECK_SEEDS)['scenarios']
                    undone = _seeds_row(study, row, seen[1], seen[0], f'c{n}')
                top = max(c['score'] for c in held)
                if undone['ok'] and undone['score'] >= top - abs(top) * study.within - 1e-12:
                    if choice not in by_choice:
                        candidates.append(undone)
                        held.append(undone)
                    winner = undone
            ranked = [winner, *(c for c in rank(study, held) if c is not winner)]
        top = max((c['score'] for c in ranked), default=None)
        for c in [current, *candidates]:
            c['why'] = _why(study, c, winner, top)
    result['check'] = {'seeds': [CHECK_SEEDS, CHECK_SEEDS + RUNS - 1], 'rounds': rounds, 'today': _public(current), 'candidates': [_public(c) for c in candidates]}

    # Stage 3: fresh runs it was not chosen on.
    if winner is None:
        result['verdict'] = {'id': 'none', 'ok': False, 'gain': None}
        return result
    result['winner'] = {key: winner[key] for key in ('id', 'changes', 'set', 'cost')}
    if winner is current:
        result['verdict'] = {'id': 'today', 'ok': True, 'gain': None}
        return result
    points = [c for c in standing if c is not current] if study.second else [winner]
    report(stage='confirm', done=0, of=len(points))
    fresh = on_seeds([(int(c['id'][1:]), c) for c in points], FRESH_SEEDS)
    result['fresh'] = fresh
    before, *after = fresh['scenarios']
    judged = {c['id']: judge(study, c, scenario, before) for c, scenario in zip(points, after)}
    if study.second:
        # Of those whose gain is there on the fresh runs too, when there are any: a choice between them isn't luck.
        sure = [c for c in points if judged[c['id']]['ok']]
        winner = suggest(sure or points, [current, *points] if current in standing else points)
        result['winner'] = {key: winner[key] for key in ('id', 'changes', 'set', 'cost')}
        for c in points:
            c['why'] = 'winner' if c is winner else 'curve'
        result['check'].update(today=_public(current), candidates=[_public(c) for c in candidates])
        result['front'] = [{**{key: c[key] for key in ('id', 'changes', 'set', 'cost')}, 'kpis': _pick(scenario['kpis']), 'vsToday': scenario['vsBase'], 'verdict': judged[c['id']], 'suggested': c is winner} for c, scenario in zip(points, after)]
    result['verdict'] = judged[winner['id']]
    report(stage='confirm', done=len(points), of=len(points))
    return result


def _both(row):
    return (row['score'], row['score2'])


def _near(points, key=_both):
    """Both scores of each point as shares, 0 the worst among the points and 1 the best."""
    lows, highs = zip(*((min(v), max(v)) for v in zip(*map(key, points))))
    return lambda row: tuple((v - low) / (high - low) if high > low else 1.0 for v, low, high in zip(key(row), lows, highs))


def _priced(row):
    return row['score'], -row['cost']


def spread_out(curve, most, key=_both):
    """At most `most` points of a curve: its two ends, then again and again the one farthest from those taken."""
    if len(curve) <= most:
        return list(curve)
    share = _near(curve, key)
    taken = [0, len(curve) - 1]
    while len(taken) < most:
        taken.append(max((i for i in range(len(curve)) if i not in taken), key=lambda i: (min(math.dist(share(curve[i]), share(curve[t])) for t in taken), -i)))
    return [curve[i] for i in sorted(taken)]


def suggest(rows, among):
    """The one of `rows` nearest to the point that is best on both goals, each counted from the worst to the best of `among`."""
    if not rows:
        return None
    share = _near(among)
    return min(rows, key=lambda r: (math.dist(share(r), (1, 1)), r['cost'], r['choice']))


def judge(study, row, scenario, before):
    """What the fresh runs say of a configuration: { id, ok, gain } and, with two goals, gain2 (None for the cost, which is no guess)."""
    def gain_of(goal):
        gain = scenario['vsBase'][GOALS[goal][0]]
        return _shifted(gain, row['cost'] / study.spread) if goal == 'profit' else gain

    real = lambda goal: gain_of(goal)['low'] > 0 if GOALS[goal][1] > 0 else gain_of(goal)['high'] < 0  # noqa: E731
    second = study.second if study.second in GOALS else None
    better = real(study.goal) or bool(second and real(second))
    held = study.shortfall_on_seeds(scenario, before) <= 0
    return {'id': 'confirmed' if better and held else 'limits' if better else 'luck', 'ok': better and held, 'gain': gain_of(study.goal), **({'gain2': gain_of(second) if second else None} if study.second else {})}


def describe_choice(study, choice):
    return ', '.join(study.options(choice)[i]['text'] for i in study.changed(choice)) or 'The line as it is'


def _changes(study, choice):
    return [{'lever': study.levers[i]['id'], 'option': choice[i], 'text': study.options(choice)[i]['text']} for i in study.changed(choice)]


def _search_row(study, row):
    return {'changes': _changes(study, row['choice']), 'cost': row['cost'], 'kpis': row['metrics']}


def _pick(kpis):
    return {name: kpis[name] for name in (*METRICS, 'hit')}


def _seeds_row(study, row, scenario, base, cid):
    kpis = scenario['kpis']
    short = study.shortfall_on_seeds(scenario, base, SLACK / 2)
    return {'id': cid, 'choice': row['choice'], 'changes': _changes(study, row['choice']), 'set': study.set_of(row['choice']), 'cost': row['cost'],
            'kpis': _pick(kpis), 'vsToday': scenario['vsBase'], 'score': study.score(kpis[GOALS[study.goal][0]]['mean'], row['cost']), 'score2': study.second_score(lambda kpi: kpis[kpi]['mean'], row['cost']), 'short': round(short, 1), 'ok': short <= 0}


def _why(study, row, winner, top):
    """Why a configuration was not taken: 'winner', 'limits', 'dearer' (as good, but costs or changes more) or 'behind'."""
    if row is winner:
        return 'winner'
    if not row['ok']:
        return 'limits'
    return 'dearer' if row['score'] >= top - abs(top) * study.within - 1e-12 else 'behind'


def _public(row):
    return {key: value for key, value in row.items() if key not in ('choice', 'score', 'score2')}


def main(argv=None):
    parser = argparse.ArgumentParser(prog='twinsim.optimize', description='Find the best settings of an existing line, by plain code.')
    parser.add_argument('model')
    parser.add_argument('params')
    parser.add_argument('study')
    parser.add_argument('--out')
    parser.add_argument('--stop-file', help='ends the search when this file appears')
    parser.add_argument('--workers', type=int)
    args = parser.parse_args(argv)
    data, study = (json.loads(Path(file).read_text(encoding='utf-8')) for file in (args.params, args.study))
    say = lambda **line: print(json.dumps(line), flush=True)  # noqa: E731
    try:
        result = optimize(args.model, data, study, workers=args.workers, report=say, stopped=lambda: bool(args.stop_file) and Path(args.stop_file).exists())
    except Stopped:
        say(stage='stopped')
        return 0
    except ParamsError as error:
        raise SystemExit(f'study: {error}') from error
    text = json.dumps(result, ensure_ascii=False)
    if args.out:
        Path(args.out).write_text(text + '\n', encoding='utf-8')
    else:
        print(text)
    return 0


if __name__ == '__main__':
    sys.exit(main())
