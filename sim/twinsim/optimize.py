"""The optimizer: the best settings of an existing line, found by plain code (sim/README.md, "The Optimizer").

    python -m twinsim.optimize <model.py> <params.json> <study.json> [--out result.json] [--stop-file f] [--workers N]

It tunes what the line already has (belt places, repair times, when a planned stop is done); it buys
nothing. A study says what may change and what "best" means:

    { "goal": "throughput" | "profit" | "leadTime" | "energy",
      "levers": [ { "id", "name", "options": [ { "text", "set": {"/pointer": value}, "cost", "current"? } ] } ],
      "keepOutput": true,     no fewer good units than the line makes now (within SLACK)
      "within": 0.01,         results this close to the best count as equal: the cheaper one is taken
      "spread": 500 }         a change's one-off cost is spread over this many shifts (profit goal)

Three stages, each on its own seeds, so no result is judged by the luck that found it:

    1. search   the average of SEARCH_RUNS runs, seeds 401-405, for each combination: all of them when there
                are at most `limit`, else a guided search of that many (the same one every time). Every
                combination meets the same luck, so what differs between two is what was changed
    2. check    the best five on seeds 1-30, beside the line as it is; when none of them holds the
                limits there, the one that came nearest with one lever moved a step, up to MAX_ROUNDS times
    3. confirm  the winner against the line as it is on fresh seeds 101-130 it was not chosen on, paired,
                with 95 % ranges. If they don't show the gain, the verdict says so

The production target is a limit, not a goal: in the search a combination's average must reach it, and
after it the low end of its 95 % range must. "No fewer units than now" is held the same way, by the low
end of the paired difference, and more strictly in stage 2 than in stage 3: a choice made on some shifts
looks a little better on them than it will on others. The line as it is takes part in every stage, so the answer
can be to change nothing.
"""
import argparse
import itertools
import json
import math
import os
import random
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from .experiment import COMPARED, LINE_METRICS, _one, experiment
from .params import Params, ParamsError
from .run import load_model

FORMAT = 'twinsim-optimization'
FORMAT_VERSION = 1
LIMIT = 400
SEARCH_SEEDS = 401
SEARCH_RUNS = 5
CONFIRM = 5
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
        self.limit = max(1, int(raw.get('limit', LIMIT)))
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

    def score(self, value, cost):
        """More is better. Only money can have the cost taken off it; for the others it is shown beside the gain."""
        if value is None:
            return -math.inf
        return value * GOALS[self.goal][1] - (cost / self.spread if self.goal == 'profit' else 0)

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


class Search:
    """Stage 1: every combination on the same few seeds, each worked out once."""

    def __init__(self, study, run_many, report):
        self.study, self.run_many, self.report = study, run_many, report
        self.seen = {}

    def evaluate(self, choices):
        """Runs those not run yet, never more than the limit in all; returns the rows of those it has."""
        fresh = [c for c in dict.fromkeys(choices) if c not in self.seen][:max(0, self.study.limit - len(self.seen))]
        for choice, metrics in zip(fresh, self.run_many([self.study.set_of(c) for c in fresh])):
            cost = self.study.cost_of(choice)
            self.seen[choice] = {'choice': choice, 'cost': cost, 'metrics': metrics, 'score': self.study.score(metrics[GOALS[self.study.goal][0]], cost)}
        if fresh:
            self.report(len(self.seen))
        return [self.seen[c] for c in choices if c in self.seen]

    @property
    def full(self):
        return len(self.seen) >= self.study.limit

    def short(self, row):
        today = self.seen[self.study.current]['metrics']['output']
        return self.study.shortfall(row['metrics']['output'], row['metrics']['output'] - today, today)

    def better(self, row):
        """Sorts a row: within the limits before outside them, nearer to them first, then the score."""
        short = self.short(row)
        return (short <= 0, -short if short > 0 else 0, row['score'], -row['cost'], tuple(-i for i in row['choice']))

    def everything(self, batch=64):
        every = itertools.product(*(range(len(lever['options'])) for lever in self.study.levers))
        while chunk := list(itertools.islice(every, batch)):
            self.evaluate(chunk)

    def guided(self):
        """From today's settings, then from others: change one lever at a time to its best value until
        none helps, then two at a time. The starts are drawn with a fixed seed, so it is the same search every time."""
        levers = self.study.levers
        draw = random.Random(1)
        smallest = tuple(0 for _ in levers)
        largest = tuple(len(lever['options']) - 1 for lever in levers)
        starts = itertools.chain([self.study.current, smallest, largest], (tuple(draw.randrange(len(lever['options'])) for lever in levers) for _ in itertools.count()))
        idle = 0
        for start in starts:
            before = len(self.seen)
            if self.full or idle >= 50:  # everything near has been seen
                return
            rows = self.evaluate([start])
            if not rows:
                return
            here = rows[0]
            while not self.full:
                ones = [here['choice'][:i] + (o,) + here['choice'][i + 1:] for i, lever in enumerate(levers) for o in range(len(lever['options'])) if o != here['choice'][i]]
                best = max(self.evaluate(ones), key=self.better, default=here)
                if self.better(best) <= self.better(here):
                    pairs = [self._step(here['choice'], i, a, j, b) for i, j in itertools.combinations(range(len(levers)), 2) for a in (-1, 1) for b in (-1, 1)]
                    best = max(self.evaluate([p for p in pairs if p]), key=self.better, default=here)
                    if self.better(best) <= self.better(here):
                        break
                here = best
            idle = idle + 1 if len(self.seen) == before else 0

    def _step(self, choice, i, a, j, b):
        moved = list(choice)
        moved[i] += a
        moved[j] += b
        return tuple(moved) if all(0 <= moved[k] < len(self.study.levers[k]['options']) for k in (i, j)) else None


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
    search = Search(study, run_many, lambda done: report(stage='search', done=done, of=of))
    try:
        report(stage='search', done=0, of=of)
        search.evaluate([study.current])
        exhaustive = study.combinations <= study.limit
        if exhaustive:
            search.everything()
        else:
            search.guided()
    finally:
        if pool:
            pool.shutdown(cancel_futures=True)

    today = search.seen[study.current]
    good = [row for row in search.seen.values() if search.short(row) <= 0 and row['score'] > -math.inf]
    order = rank(study, good)
    changed = [row for row in order if row['choice'] != study.current]
    # The five to check: the preferred one first, then the best by the goal alone.
    result = {
        'format': FORMAT, 'formatVersion': FORMAT_VERSION, 'line': data.get('line'), 'name': data.get('name'), 'modelHash': load_model(model_path)[1],
        'goal': study.goal, 'metric': GOALS[study.goal][0], 'better': GOALS[study.goal][1], 'target': study.target, 'keepOutput': study.keep_output, 'within': study.within, 'spread': study.spread, 'slack': SLACK,
        'search': {'seeds': [seeds[0], seeds[-1]], 'combinations': study.combinations, 'tried': len(search.seen), 'every': exhaustive, 'withinLimits': len(good),
                   'today': _search_row(study, today), 'best': [_search_row(study, row) for row in changed[:CONFIRM]]},
        'check': None, 'winner': None, 'fresh': None, 'verdict': None,
    }

    goal = GOALS[study.goal][0]
    compared = tuple(dict.fromkeys((*COMPARED, 'wipMean', 'energyPerUnit')))

    def on_seeds(rows, first_seed):
        if stopped():
            raise Stopped
        scenarios = [{'id': f"c{n}", 'name': describe_choice(study, row['choice']), 'set': study.set_of(row['choice'])} for n, row in rows]
        return experiment(model_path, data, scenarios=scenarios, runs=RUNS, first_seed=first_seed, reference=False, workers=workers, compared=compared)

    # Stage 2: on 30 runs, today's line beside them.
    candidates, rounds, base, batch = [], 0, None, list(enumerate(changed[:CONFIRM]))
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
    current = {'id': 'today', 'choice': study.current, 'changes': [], 'set': {}, 'cost': 0, 'kpis': _pick(now), 'vsToday': None, 'score': study.score(now[goal]['mean'], 0), 'short': 0 if now_ok else round(study.target - now['output']['low'], 1), 'ok': now_ok}
    ranked = rank(study, [c for c in [current, *candidates] if c['ok']])
    winner = ranked[0] if ranked else None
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
    report(stage='confirm', done=0, of=1)
    fresh = on_seeds([(int(winner['id'][1:]), winner)], FRESH_SEEDS)
    result['fresh'] = fresh
    before, after = fresh['scenarios']
    gain = after['vsBase'][goal]
    if study.goal == 'profit':
        gain = _shifted(gain, winner['cost'] / study.spread)
    real = gain['low'] > 0 if GOALS[study.goal][1] > 0 else gain['high'] < 0
    held = study.shortfall_on_seeds(after, before) <= 0
    result['verdict'] = {'id': 'confirmed' if real and held else 'limits' if real else 'luck', 'ok': real and held, 'gain': gain}
    report(stage='confirm', done=1, of=1)
    return result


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
            'kpis': _pick(kpis), 'vsToday': scenario['vsBase'], 'score': study.score(kpis[GOALS[study.goal][0]]['mean'], row['cost']), 'short': round(short, 1), 'ok': short <= 0}


def _why(study, row, winner, top):
    """Why a configuration was not taken: 'winner', 'limits', 'dearer' (as good, but costs or changes more) or 'behind'."""
    if row is winner:
        return 'winner'
    if not row['ok']:
        return 'limits'
    return 'dearer' if row['score'] >= top - abs(top) * study.within - 1e-12 else 'behind'


def _public(row):
    return {key: value for key, value in row.items() if key not in ('choice', 'score')}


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
