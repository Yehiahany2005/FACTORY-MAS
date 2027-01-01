"""The table and the chart of the search benchmark, made from its result file: results/search-benchmark/<date>.md
and <date>.svg. Every number in them comes from the JSON beside them.

    python sim/benchmark_report.py results/search-benchmark/<date>.json
"""
import json
import sys
from pathlib import Path

NAMES = {'nsga2': 'NSGA-II (used now)', 'local': 'Local search (before)', 'tpe': 'TPE', 'random': 'Random', 'nsga2-cost': 'NSGA-II, cost as a hidden second goal', 'nsga2-copies': 'NSGA-II, copies allowed'}
COLORS = {'nsga2': '#257de0', 'local': '#f47230', 'tpe': '#00b894', 'random': '#f2a600'}
GOAL = {'throughput': 'throughput', 'leadTime': 'lead time'}
PANELS = (('exact', 'bmx leadTime', 'BMX lead time, small version'), ('exact', 'rims leadTime', 'Rims lead time, small version'), ('full', 'bmx throughput', 'BMX throughput, full size'))

BEFORE = """
## What it shows

- **No method is clearly the best.** On the full-size lines every one of them ends close to the same gain. NSGA-II is not faster than the local search used before it; random search is behind on throughput and where few configurations are good.
- **NSGA-II stays** because it does as well with one goal, and it gives a whole curve with two, which the local search can't.
- **With the cost as the second goal the two are within about 1 % of each other** on the full lines (last table), when everything the local search tried is put on the curve. TPE covers clearly less.

This is the second benchmark. The first one ([2026-12-31.md](2026-12-31.md)) ran a search in which today's line, the smallest and the largest values were tried but
never became parents: Optuna gives configurations handed to it no generation of their own. That was corrected on 1 January 2027 and the NSGA-II rows were run
again; the other methods' rows are the same searches as before. With one goal the results stayed as good; with the cost as a second goal the curves got better.

## The local search used before

It was replaced by NSGA-II on 31 December 2026 and its code was removed on 1 January 2027, so its rows here can't be made again. It worked like this:

1. Start from the line as it is, then from the smallest values, the largest values, and random configurations (fixed seed).
2. Change one setting at a time to every value it may have, and keep the best. Repeat until no single change helps.
3. Then try moving two settings one step each. When that doesn't help either, go to the next start.
4. Stop at 400 configurations, or when 50 starts in a row brought nothing new. (Here it got as many tries as the others.)

It was home-made, handled one goal only, and its limit of 400 had no measurement behind it.
"""


def title(key, item):
    return f"{item['line']}, {GOAL[key.split()[1]]}"


def share(value):
    return f'{value * 100:.1f} %'


def table(head, rows):
    return '\n'.join(['| ' + ' | '.join(head) + ' |', '|' + '---|' * len(head), *('| ' + ' | '.join(str(c) for c in row) + ' |' for row in rows)])


def chart(data):
    width, height, left, top, gap = 290, 210, 46, 74, 34
    out = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {left + 3 * width + 2 * gap + 20} {top + height + 50}" font-family="system-ui, sans-serif" font-size="12" fill="#666666">', '<rect width="100%" height="100%" fill="#ffffff"/>']
    x = left
    colors = {m: c for m, c in COLORS.items() if all(m in data[part][key]['methods'] for part, key, _ in PANELS)}
    for method, color in colors.items():
        out.append(f'<path d="M{x} 20h20" stroke="{color}" stroke-width="2.5"/><text x="{x + 26}" y="24">{NAMES[method]}</text>')
        x += 46 + 7 * len(NAMES[method])
    for n, (part, key, name) in enumerate(PANELS):
        x0 = left + n * (width + gap)
        px, py = (lambda tries: x0 + tries / 800 * width), (lambda gain: top + (1 - max(gain, 0)) * height)
        out.append(f'<text x="{x0}" y="{top - 16}" fill="#191919" font-weight="600" font-size="13">{name}</text>')
        for level in (0, 0.25, 0.5, 0.75, 1):
            out.append(f'<path d="M{x0} {py(level):.1f}h{width}" stroke="#e6e6e6"/>' + (f'<text x="{x0 - 8}" y="{py(level) + 4:.1f}" text-anchor="end">{level * 100:.0f} %</text>' if n == 0 else ''))
        for tries in (0, 200, 400, 600, 800):
            out.append(f'<text x="{px(tries):.1f}" y="{top + height + 18}" text-anchor="middle">{tries}</text>')
        for method, color in reversed(colors.items()):
            points = [(0, 0), *((int(t), v['median']) for t, v in data[part][key]['methods'][method]['after'].items())]
            out.append(f'<path d="M{" L".join(f"{px(t):.1f} {py(g):.1f}" for t, g in points)}" fill="none" stroke="{color}" stroke-width="2" stroke-linejoin="round"/>')
    out.append(f'<text x="{left + (3 * width + 2 * gap) / 2}" y="{top + height + 40}" text-anchor="middle">Configurations tried. Up: the share of the best known gain, median over the seeds</text></svg>')
    return '\n'.join(out) + '\n'


def page(data, source):
    exact, full = data['exact'], data['full']
    moving = {k: v for k, v in exact.items() if v['trueBest'] != v['today']}
    stops = {k: v for k, v in data['stopping'].items() if k.split(' ', 1)[1] in (moving if k.startswith('exact') else full)}
    return f"""# The search benchmark

Made by `python sim/benchmark_report.py {source}`; run it again with `npm run benchmark-search`. Every number is from [{Path(source).name}]({Path(source).name}).

Each method gets the same configurations, limits, runs ({data['runsEach']} for each configuration) and number of tries. The gain is counted from the line as it is (0 %) to the best known (100 %).

![Gain by number of tries]({Path(source).stem}.svg)
{BEFORE if 'local' in next(iter(full.values()))['methods'] else ''}
## Small versions: every configuration was run, so the true best is known

10 seeds, {data['budget']} tries. The full studies are cut to at most 2,400 combinations.

{table(['Line and goal', 'Method', 'Found the best', 'Worst gain', 'Tries to 95 % (median)'], [[title(k, v) if m == 'nsga2' else '', NAMES[m], f"{r['foundBest']} of {r['seeds']}", share(r['gain']['min']), f"{r['triesTo95']['median']:g}" + ('' if r['triesTo95']['reached'] == r['seeds'] else f" ({r['triesTo95']['reached']} of {r['seeds']} got there)")] for k, v in moving.items() for m, r in v['methods'].items()])}

{', '.join(title(k, v) for k, v in exact.items() if k not in moving) or 'None'}: nothing the search may change moves it, so there is nothing to compare.

## Full size: the best is unknown, 100 % is the best any method found

{table(['Line and goal', 'Combinations', 'Tries', 'Method', 'Seeds', 'Gain (median)', 'Worst'], [[title(k, v), f"{v['combinations']:,}", v['tries'], NAMES[m], r['seeds'], share(r['gain']['median']), share(r['gain']['min'])] if m == 'nsga2' else ['', '', '', NAMES[m], r['seeds'], share(r['gain']['median']), share(r['gain']['min'])] for k, v in full.items() for m, r in v['methods'].items()])}

## When to stop

NSGA-II stops after this many generations of 40 in a row without a better result. How many searches got more than 95 % of the gain, and how many tries they took (median):

{table(['Line and goal', *(f'{p} generations' for p in ('2', '3', '5', '8', '12'))], [[k.replace('exact', 'small').replace('leadTime', 'lead time'), *(f"{sum(e[p]['gain'] > 0.95 for e in v.values())} of {len(v)}, {sorted(e[p]['tried'] for e in v.values())[len(v) // 2]} tries" for p in ('2', '3', '5', '8', '12'))] for k, v in stops.items()])}

8 is used. On these seeds 5 would do. The parameter test ([{Path(source).stem}-parameters.json]({Path(source).stem}-parameters.json), `sim/benchmark_parameters.py`) tries 5 and 8 on 30 other seeds of the two harder small studies, and the algorithm's own numbers (population, crossover, mutation).

## Undoing what does nothing

On the goal alone NSGA-II carries changes along that cost money and do nothing. After the search each is undone in turn, and stays undone when the result is still within 1 % of the best (median of the seeds, before → after; the 30-run check does it once more, which isn't in this table):

{table(['Line and goal', 'Tries', 'Changes', 'Cost'], [[title(k, full[k]), *(f"{mid(v, 'searched', f)} → {mid(v, 'tidied', f)}" for f in ('tried', 'changes', 'cost'))] for k, v in data['product'].items()])}

## Two goals: how much of the best known curve is covered

{table(['Study', 'Method', 'Median', 'Worst'], [[k.replace('exact', 'small').replace('leadTime', 'lead time') if n == 0 else '', 'NSGA-II' if m.startswith('nsga2') else NAMES[m], share(r['median']), share(r['min'])] for k, v in data['twoGoals'].items() for n, (m, r) in enumerate(v['methods'].items())])}

## What to keep in mind

- MIU 01 makes 256 units whatever the search may change, and its target is 286. With the target no configuration is allowed, so it was left out here; the line only had to keep today's output. The product keeps the target and says that nothing holds it.
- The full-size lines had fewer seeds (5 and 3) and tries (800 and 500) than the small ones, because each configuration takes simulation time. A small difference there can be luck.
- The gains are on the {data['runsEach']} search runs. The product checks its finalists on 30 others and confirms the winner on 30 more.
- Ranking on 3, 5 or 10 runs gave picks within 1 % of each other on 30 runs ({data['runs']['line']}), so 5 is kept.
"""


def mid(seeds, step, field):
    values = sorted(s[step][field] for s in seeds.values())
    return f'{values[len(values) // 2]:,}'


def write(source, folder):
    data = json.loads((folder / Path(source).name).read_text())
    (folder / Path(source).with_suffix('.svg').name).write_text(chart(data))
    (folder / Path(source).with_suffix('.md').name).write_text(page(data, source))


if __name__ == '__main__':
    write(sys.argv[1], Path(sys.argv[1]).parent)
