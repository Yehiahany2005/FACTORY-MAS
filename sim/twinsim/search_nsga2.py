"""The genetic algorithm of the Optimization Search: NSGA-II, from the Optuna library.

    nsga2(search) -> why it stopped: 'every', 'converged' or 'limit'

`search` is optimize.Search: it holds the study, runs configurations (each only once) and knows how far
one is outside the limits. This file only decides which configurations come next:

    gene          one for each lever: the position of its value in the lever's ordered list of options
    individual    one configuration of the line, a tuple of those positions
    generation 0  today's line, the smallest and the largest values, the study's `starts`, then random ones
    generation n  `population` children of the best `population` so far (parents and children compete, so a
                  good one is never lost). Optuna picks each parent in a tournament of two, mixes the two
                  parents gene by gene (uniform crossover) and redraws each gene at random with chance
                  1 / number of genes (mutation)
    fitness       the goal; with two goals both, compared by dominance and crowding distance
    limits        a constraint: whoever holds them beats whoever doesn't, and of two that don't the nearer wins

It ends when `patience` generations in a row brought nothing better by LEAST_GAIN, when `limit` different
configurations were run, or when there are no others left. The seed is fixed: the same study is the same search.

Optuna is imported only here and only when a search needs it, so everything else in sim/ runs without it.
"""
import math

NEW_ONLY = True  # a child that was tried before is thrown away and another one made (measured in results/search-benchmark)
TRIES = 10  # children made for each place in a generation before it stays smaller
LEAST_GAIN = 0.001  # a smaller share than this is no improvement: far below what 5 runs can tell apart


def dominates(a, b):
    """a is at least as good on every objective and better on one (more is better)."""
    return all(x >= y for x, y in zip(a, b)) and any(x > y for x, y in zip(a, b))


def front_of(rows, key):
    """The rows no other row beats, each pair of values once (the first row that has it), best first on the first."""
    front, best = [], -math.inf
    for row in sorted(rows, key=lambda r: tuple(-v for v in key(r))):  # stable: the first found stays first
        if key(row)[1] > best:
            front.append(row)
            best = key(row)[1]
    return front


def area(points, low, high):
    """The hypervolume of two objectives: the share of the box from `low` to `high` the points cover."""
    spans = [h - l for l, h in zip(low, high)]
    if min(spans) <= 0:  # they differ on one objective at most: how far the best one is on it
        return max((max((p[i] - low[i]) / spans[i] for i in (0, 1) if spans[i] > 0) for p in points), default=0.0) if max(spans) > 0 else 0.0
    covered, reached = 0.0, 0.0
    for x, y in sorted(((p[0] - low[0]) / spans[0], (p[1] - low[1]) / spans[1]) for p in points)[::-1]:
        if y > reached:
            covered += x * (y - reached)
            reached = y
    return covered


class Progress:
    """Whether a generation brought anything better than all before it."""

    def __init__(self, search):
        self.search = search
        self.before = None

    def improved(self):
        search = self.search
        good = search.good()
        if not good:  # nothing holds the limits yet: nearer to them is better
            now = ('short', min(search.short(row) for row in search.seen.values()))
            better = self.before is None or now[1] < self.before[1] * (1 - LEAST_GAIN)
        elif not search.study.second:
            now = ('best', max(row['score'] for row in good))
            better = self.before is None or self.before[0] != 'best' or now[1] > self.before[1] + abs(self.before[1]) * LEAST_GAIN
        else:
            both = [(row['score'], row['score2']) for row in good]
            low, high = [min(p[i] for p in both) for i in (0, 1)], [max(p[i] for p in both) for i in (0, 1)]
            now = ('front', [(r['score'], r['score2']) for r in front_of(good, lambda r: (r['score'], r['score2']))])
            better = self.before is None or self.before[0] != 'front' or area(now[1], low, high) > area(self.before[1], low, high) + LEAST_GAIN
        if better or self.before is None:
            self.before = now  # small steps add up: compared with the last one that counted
        return better


def objectives(study, row):
    """What NSGA-II compares. With one goal the second is the same for all, so only the goal counts. Weighing it
    against the cost as well was tried: it used more tries and missed the best 3 times in 60 searches, against 0
    (results/search-benchmark, 2027-01-01-parameters.json, stopping)."""
    return (row['score'], row['score2'] if study.second else 0.0)


def offspring(evolution, study, seen):
    """The next generation: [(trial, choice)]. Copies of what was tried before add nothing, and they crowd
    the parents of the next one, so they are made again. Optuna leaves failed trials out of its generations."""
    import optuna

    children, taken = [], set()
    for _ in range(study.population * (TRIES if NEW_ONLY else 1)):
        trial = evolution.ask()
        trial.relative_params  # noqa: B018  gives the trial its generation: Optuna leaves that out for the enqueued ones, and then they never become parents
        choice = tuple(trial.suggest_int(f'{i}', 0, len(lever['options']) - 1) for i, lever in enumerate(study.levers))
        if NEW_ONLY and (choice in seen or choice in taken):
            evolution.tell(trial, state=optuna.trial.TrialState.FAIL)
            continue
        taken.add(choice)
        children.append((trial, choice))
        if len(children) == study.population:
            break
    return children


def nsga2(search):
    import optuna

    study = search.study
    optuna.logging.set_verbosity(optuna.logging.WARNING)
    sizes = [len(lever['options']) for lever in study.levers]
    sampler = optuna.samplers.NSGAIISampler(population_size=study.population, seed=study.seed)
    evolution = optuna.create_study(directions=['maximize', 'maximize'], sampler=sampler)
    firsts = [study.current, tuple(0 for _ in sizes), tuple(size - 1 for size in sizes), *study.starts]
    for choice in list(dict.fromkeys(firsts))[:study.population]:
        evolution.enqueue_trial({f'{i}': value for i, value in enumerate(choice)})

    progress, idle = Progress(search), 0
    while True:
        children = offspring(evolution, study, search.seen)
        if not children:
            return 'converged'  # only copies come out: everything the parents lead to was tried
        search.generation += 1
        search.evaluate([choice for _, choice in children])
        search.close_generation()
        if len(search.seen) >= study.combinations:
            return 'every'
        if search.full:
            return 'limit'
        for trial, choice in children:
            row = search.seen[choice]
            trial.set_constraint('units short', search.short(row))
            evolution.tell(trial, list(objectives(study, row)))
        idle = 0 if progress.improved() else idle + 1
        if idle >= study.patience:
            return 'converged'
