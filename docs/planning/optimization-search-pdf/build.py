"""Writes the committee's PDF as a web page (print.mjs turns it into the PDF). Every number comes from the result files
in results/search-benchmark or is worked out here from them.

    python3 build.py <date of the result files> <out.html>
"""
import json
import math
import statistics
import sys
from pathlib import Path

import figures as fig

ROOT = Path(__file__).resolve().parents[3]
DATE, OUT = sys.argv[1], sys.argv[2]
FOLDER = ROOT / 'results' / 'search-benchmark'
read = lambda name: json.loads((FOLDER / f'{DATE}{name}.json').read_text())
B, P, ONE, TWO = read(''), read('-parameters'), read('-bmx-throughput-search-trace'), read('-bmx-lead-time-cost-search-trace')
num = lambda v, d=0: f'{v:,.{d}f}'
esc = fig.esc
LEVERS = ONE['study']['levers']
GENES = len(LEVERS)
CUR = [next(i for i, o in enumerate(lever['options']) if o.get('current')) for lever in LEVERS]
STATION = {'cutting': 'ST1', 'welding': 'ST2', 'painting': 'ST3', 'assembly': 'ST4', 'testing': 'ST5'}


def gene_name(i):
    lever = LEVERS[i]
    kind, station = lever['id'].split(':')[0], STATION[lever['id'].split(':')[1].rsplit('-', 1)[-1]]
    return {'buffer': f'Belt after {station}', 'repair': f'{station}: {lever["name"].split(":")[0]}, repair', 'stop': f'{station}: {lever["name"].split(":")[0]}, in the break'}[kind]


def value(i, at):
    """What an option of a gene means, in words."""
    lever, option = LEVERS[i], LEVERS[i]['options'][at]
    kind = lever['id'].split(':')[0]
    if kind == 'stop':
        return 'when due' if option.get('current') else 'in the break'
    if option.get('current'):
        text = next(o['text'] for o in lever['options'] if not o.get('current'))
        now = text.split(': ')[1].split(' → ')[0].replace('MTTR ', '')
        return f'{now}{"" if kind == "repair" else " places"}'
    return option['text'].split(' → ')[-1]


def rows_of(trace):
    """Every configuration of the search proper, in order, with the child it was."""
    points, out, at = trace['result']['search']['points'], [], 0
    for g, generation in enumerate(trace['trace']['generations']):
        for child in generation['children']:
            out.append({'generation': g, 'child': child, 'point': points[at]})
            at += 1
    return out


ROWS = rows_of(ONE)


def example():
    """A child of two different parents, changed by mutation, that was the best within the limits when it appeared."""
    best, found = -math.inf, None
    for row in ROWS:
        _, goal, _, ok = row['point']
        c = row['child']
        if ok and goal > best:
            best = goal
            if c.get('crossover') and c['redrawn'] and len(c['tournaments']) == 2:
                found = row
    return found


EX = example()


def table(head, body, cls='', widths=None):
    cols = f'<colgroup>{"".join(f"<col style=\"width:{w}%\">" for w in widths)}</colgroup>' if widths else ''
    return f'<table class="{cls}">{cols}<thead><tr>{"".join(f"<th>{c}</th>" for c in head)}</tr></thead><tbody>{"".join("<tr>" + "".join(f"<td>{c}</td>" for c in row) + "</tr>" for row in body)}</tbody></table>'


def figure(picture, words):
    return f'<figure>{picture}<figcaption>{words}</figcaption></figure>'


tag = lambda kind: f'<span class="tag t-{kind.split()[0].lower()}">{kind}</span>'
note = lambda title, words: f'<aside><b>{title}</b> {words}</aside>'
pct = lambda v: f'{v * 100:.1f} %'
CHAPTERS = []


def chapter(title, body):
    CHAPTERS.append(title)
    n = len(CHAPTERS)
    return f'<section id="c{n}"><h1><span>{n}</span>{title}</h1>{body}</section>'


# ---- numbers used in more than one place ------------------------------------------------------------
S1, S2, R1, R2 = ONE['result']['search'], TWO['result']['search'], ONE['result'], TWO['result']
GAIN = R1['verdict']['gain']
COMB = S1['combinations']
YEARS = COMB * 5 * ONE['shiftMs'] / 1000 / 3600 / 24 / 365
TIDY = ONE['trace']['tidied']
FULL = B['full']['bmx throughput']
SEARCHED = S1['generations'][-1]['tried']
COPIES = sum(g['copies'] for g in ONE['trace']['generations'])
COPIES2, MADE2 = sum(g['copies'] for g in TWO['trace']['generations']), sum(g['made'] for g in TWO['trace']['generations'])
NO_MUTATION = (1 - 1 / GENES) ** GENES
TODAY5 = S1['today']['kpis']['output']
WINNER = R1['winner']
texts = [c['text'] for c in WINNER['changes']]
stops8 = [(k, v) for k, v in B['stopping'].items() if k != 'exact miu throughput']
OLD = json.loads((FOLDER / '2026-12-31.json').read_text())  # the benchmark before that correction
cov = lambda data: data['twoGoals']['full bmx throughput, cost']['methods']['nsga2-cost']['median']
reach = lambda p: (sum(e[p]['gain'] > .95 for _, v in stops8 for e in v.values()), sum(len(v) for _, v in stops8))


# ---- chapters ---------------------------------------------------------------------------------------
html = []
html.append(chapter('The problem', f'''
<p class="lead">A production line already exists. Which of its settings should change, so that it makes more, makes it sooner, earns more or uses less electricity?</p>
<p>The Optimization Search only <b>tunes</b>. It may change three kinds of settings, and it buys no machines:</p>
<ul><li>how many <b>places</b> each belt between two stations has (its buffer);</li><li>how long each <b>repair or cleaning</b> takes (down to half of today's time);</li><li>whether a planned stop is done <b>during the break</b>.</li></ul>
<h2>Why a formula isn't enough</h2>
<p>The settings act on each other. A longer belt helps only if the station before it is sometimes blocked, and that depends on when the next station breaks down, which is random. No formula gives the output of such a line, so each configuration is <b>simulated</b>: one shift, event by event, in Python with SimPy. The search only sees what goes in and what comes out. That makes it <b>black-box</b> optimization: no gradient, whole-number settings, and a result with luck in it.</p>
<h2>Why not simply try everything?</h2>
{table(['Line', 'Stations', 'Settings', 'Combinations'], [[B['exact']['rims throughput']['line'], 2, 7, num(B['exact']['rims throughput']['combinations'])], [FULL['line'], 5, FULL['levers'], num(FULL['combinations'])], [B['full']['miu leadTime']['line'], 8, B['full']['miu leadTime']['levers'], num(B['full']['miu leadTime']['combinations'])]], 'num')}
<p>BMX has 4 belts with 10 possible values each, 10 repair times with 3, and 5 planned stops with 2: 10<sup>4</sup> × 3<sup>10</sup> × 2<sup>5</sup> = {num(COMB)}. One simulated shift takes about {ONE['shiftMs']:.0f} ms and each configuration gets 5 shifts, so trying all of them on one processor core would take about <b>{num(YEARS)} years</b>. Adding one setting multiplies that again.</p>
<p>So we need a method that tries a few hundred configurations and spends them well. When a study has <b>at most 1,000</b> combinations, the program does run every one of them, and no algorithm is used.</p>
{note('The right name for it', 'The method is <b>simulation-based optimization</b>, and NSGA-II is a <b>metaheuristic</b>: a general search strategy that finds good answers without proof that they are the best. We say "best found", never "optimal". No AI model takes part in the search.')}
'''))

html.append(chapter('Optuna', f'''
<p class="lead">Optuna is an open-source Python library for optimization. It decides which values to try next; it knows nothing about factories.</p>
<p>It was introduced in 2019 by Akiba and others for tuning machine-learning models, and the same paper shows it outside machine learning, for example on the settings of a database and a video encoder [2]. It uses three words:</p>
{table(['Word', 'In Optuna', 'In our search'], [['Study', 'one whole optimization', 'one press of Start, for one goal (or two)'], ['Trial', 'one evaluation of one set of values', 'one configuration of the line'], ['Sampler', 'the algorithm that proposes the values', '<code>NSGAIISampler</code>, the genetic algorithm']])}
<h2>Who does what</h2>
<div class="cols"><div><h3>Optuna does</h3><ul><li>draws the random configurations of the first generation</li><li>sorts by dominance and crowding distance, and picks the 40 survivors</li><li>picks parents, crosses them and mutates the child</li></ul></div><div><h3>Our own code does</h3><ul><li>decides what may change, the allowed values and costs, and leaves out what can't be built</li><li>simulates each configuration on the same 5 random seeds</li><li>works out the score and how far it is outside the limits</li><li>throws away children tried before; nothing is simulated twice</li><li>decides when to stop</li><li>undoes useless changes, checks on 30 runs, confirms on 30 new ones</li></ul></div></div>
<p>We use Optuna's <b>ask and tell</b> way of working: we <i>ask</i> for 40 configurations, simulate them side by side, and <i>tell</i> it the results. So the program keeps control of the simulation and can be stopped at any moment.</p>
<h2>Why a library, and why this one</h2>
<ul>
<li><b>Why a library.</b> The first version was our own local search. It worked (chapter 11), but nobody outside the project knew it, and it handled one goal only. A published algorithm in a widely used library can be looked up, criticised and repeated.</li>
<li><b>Why Optuna.</b> It has NSGA-II with constraints, its ask-and-tell fits a simulation we start ourselves, and other samplers can be swapped in, which is how the benchmark compares NSGA-II with TPE. Its licence (MIT) allows it.</li>
<li><b>What we didn't do.</b> We did not compare it with other genetic-algorithm libraries, such as pymoo or DEAP.</li>
</ul>
<h2>Version</h2>
<p><b>Optuna 5.1.0</b> with <b>numpy 2.4.6</b>, both fixed in <code>sim/requirements.txt</code> and in the sandbox's Dockerfile. The random draws depend on the code of both, so another version could search differently. With the versions and the seed fixed, the same study gives the same answer every time.</p>
'''))

crowd, cm, ca, cb, cdx, cdy = fig.crowding(S2['curve'])
ok2 = [q for q in S2['points'] if q[3]]
curve2 = sorted(S2['curve'], key=lambda q: q[2])
pc, pa = max(zip(curve2[1:], curve2[2:]), key=lambda two: two[0][1] - two[1][1])  # the biggest step on the curve
worse = min((q for q in ok2 if q[2] > pa[2] and q[1] > pa[1]), key=lambda q: abs(q[2] - pa[2] - 800) / 800 + abs(q[1] - pa[1] - 600) / 600)
pt = lambda q: f'€{num(q[2])} and {q[1] / 60:.1f} min'
html.append(chapter('NSGA-II from the beginning', f'''
<p class="lead">NSGA-II stands for "Non-dominated Sorting Genetic Algorithm II". It was published by Deb, Pratap, Agarwal and Meyarivan in 2002 [1].</p>
<h2>The idea of a genetic algorithm</h2>
<p>Keep a group of answers. Let the better ones have "children" that mix their settings. Change a few settings at random. Keep the best of old and new, and repeat.</p>
{table(['Term', 'Meaning', 'In our search'], [['Gene', 'one thing that can vary', f'one setting of the line, {GENES} on BMX'], ['Chromosome', 'all genes of one answer', 'one list of whole numbers'], ['Individual', 'one answer', 'one configuration of the line'], ['Population', 'the group kept', '40 configurations'], ['Generation', 'one round', '40 new configurations, simulated together'], ['Fitness', 'how good an individual is', 'the goal, from 5 simulated shifts'], ['Elitism', 'the best are never lost', 'parents compete with their children']])}
<h2>Dominance: comparing on two goals</h2>
<p>A configuration <b>dominates</b> another if it is at least as good on both goals and better on one. Three configurations from a real BMX search, with cost and lead time both as low as possible:</p>
<ul><li>A: {pt(pa)} &nbsp; B: {pt(worse)} &nbsp; C: {pt(pc)}</li><li><b>A dominates B</b>: it is cheaper and quicker.</li><li><b>A and C don't dominate each other</b>: C is cheaper, A is quicker. Both stay.</li></ul>
<h2>Non-dominated sorting</h2>
<p>All configurations nobody dominates are <b>rank 0</b>, the first front. Take them away: those nobody dominates now are rank 1, and so on. A lower rank is better. The first front is the trade-off curve found so far (the <b>Pareto front</b>).</p>
<h2>Crowding distance: keeping the curve spread out</h2>
<div class="side"><div><p>Within one front, a configuration with its neighbours far away is worth more, because it covers a part of the curve nobody else covers. Its <b>crowding distance</b> is the gap between its two neighbours on each goal, each divided by the whole range of that goal, added up.</p>
<p>For the blue point, on the curve of a real search: {cdx:.2f} (cost) + {cdy:.2f} (lead time) = <b>{cdx + cdy:.2f}</b>. The two ends of a front count as infinitely far away from others, so they are kept first.</p></div><div>{crowd}</div></div>
<h2>Elitism</h2>
<p>Parents and children are put together (80), sorted by rank and then by crowding distance, and the first 40 become the next parents. A good configuration can only be pushed out by better ones. In genetic-algorithm terms it is a <b>(μ + λ)</b> scheme with μ = λ = 40.</p>
<h2>What happens with only one goal</h2>
<p>NSGA-II was made for several goals. We run it with one goal by giving it a second one that is always 0. Then:</p>
<ul><li>dominance becomes simply "has the better value", so every different value is a rank of its own;</li><li>crowding distance has nothing left to separate: it is 0 among configurations of the same value;</li><li>what remains is a plain genetic algorithm with elitism: the best 40 of 80 stay, and parents win a tournament of two.</li></ul>
<p>We say this openly: <b>with one goal, the "NS" in NSGA-II does no work</b>. We use the same algorithm for both cases so there is one search to test and explain, and because it did as well as the others with one goal (chapter 11).</p>
'''))

ex_gen = EX['generation']
sel = ONE['trace']['generations'][ex_gen]['selection']
ex_new = sum(p['generation'] == ex_gen - 1 for p in sel['parents'])
a, b = (t['drawn'][t['won']] for t in EX['child']['tournaments'])
ascore, bscore = (t['scores'][t['won']] for t in EX['child']['tournaments'])
before, after = EX['child']['before'], EX['child']['genes']
shown = [i for i in range(GENES) if len({a[i], b[i], before[i], after[i]}) > 1]
same = GENES - len(shown)
tour = []
for name, t in zip('AB', EX['child']['tournaments']):
    lost = 1 - t['won']
    tour.append([f'Parent {name}', f"{t['scores'][0]:.1f} units{'' if t['short'][0] <= 0 else ', breaks a limit'}", f"{t['scores'][1]:.1f} units{'' if t['short'][1] <= 0 else ', breaks a limit'}", f"{'first' if t['won'] == 0 else 'second'} ({t['scores'][t['won']]:.1f})"])
gens = S1['generations']
html.append(chapter('Our version, step by step', f'''
<p class="lead">This chapter follows one real search: BMX, goal "highest throughput". The numbers are from <code>{DATE}-bmx-throughput-search-trace.json</code>, where every parent, crossover and mutation was written down.</p>
{figure(fig.flow(), 'The whole search. Green boxes are where configurations are made or simulated.')}
<h2>Step 1: the first generation</h2>
<p>40 configurations: the line <b>as it is</b>, the one with every setting at its <b>smallest</b> value, the one with every setting at its <b>largest</b>, and 37 <b>random</b> ones. The line as it is made {TODAY5:.1f} units on average over the 5 search shifts. The best of this generation that holds the limits made {gens[0]['best']:.1f}; {gens[0]['withinLimits']} of 40 held them.</p>
<h2>Step 2: choosing the parents</h2>
<p>We follow generation {ex_gen}. Its parents were chosen from {sel['from']} configurations: {sel['from'] - 40 if sel['from'] > 40 else 0} parents and {min(40, sel['from'])} children of the generation before. {ex_new} of the children made it.</p>
{figure(fig.generation(40 if sel['from'] > 40 else 0, 40, 40 - ex_new, ex_new, ex_gen), f'Elitist selection before generation {ex_gen} of this search.') if sel['from'] > 40 else ''}
<h2>Step 3: making one child</h2>
<p>Each parent is the winner of a <b>tournament of two</b>, drawn at random from the 40:</p>
{table(['', 'First drawn', 'Second drawn', 'Winner'], tour)}
<p>Then every gene comes from A or from B with equal chance (<b>uniform crossover</b>), and each gene is drawn again at random with chance 1 in {GENES} (<b>mutation</b>). The {len(shown)} genes where anything differed:</p>
{table(['Gene', 'Parent A', 'Parent B', 'After crossover', 'After mutation'], [[esc(gene_name(i)), esc(value(i, a[i])), esc(value(i, b[i])), esc(value(i, before[i])), (f'<b class="mut">{esc(value(i, after[i]))}</b>' if after[i] != before[i] else 'drawn again, same value' if i in EX['child']['redrawn'] else esc(value(i, after[i])))] for i in shown], 'genes', [32, 17, 17, 17, 17])}
<p>In the other {same} genes the parents were the same and nothing mutated. The child made <b>{EX['point'][1]:.1f} units</b>, more than both parents ({ascore:.1f} and {bscore:.1f}), and was the best found so far.</p>
<h2>Step 4: again and again</h2>
{figure(fig.search_dots({'points': S1['points'][:SEARCHED], 'generations': gens, 'better': 1}, 'Good units per shift, average of 5 runs'), f'Every configuration of this search in the order it was tried. The best stopped rising after {next(g["tried"] for g in gens if g["best"] == gens[-1]["best"])} tries; {len(gens)} generations were run. A few far below are drawn at the bottom edge.')}
<p>The program made {num(SEARCHED + COPIES)} children and first configurations. {COPIES} were copies of something already tried and were made again. The search ended after <b>{SEARCHED}</b> different configurations because 8 generations in a row brought nothing better. That is about 1 in {COMB / SEARCHED / 1e6:.0f} million of all combinations.</p>
<h2>Step 5: undoing what does nothing</h2>
<p>A genetic algorithm that looks at one goal doesn't care about useless changes. If a longer belt neither helps nor hurts, it may stay in by chance. So each change is undone in turn, the dearest first, and stays undone if the limits still hold and the result is still within 1 % of the best. Here the preferred configuration went from €{num(TIDY[0]['cost'])} to €{num(TIDY[0]['toCost'])} and the top scorer from €{num(TIDY[1]['cost'])} to €{num(TIDY[1]['toCost'])} (held to 0.25 %). This is a <b>backward elimination</b> after the genetic algorithm, and it is our own code.</p>
<h2>Step 6: check and confirm</h2>
<p>Five finalists ran on 30 other shifts beside the line as it is. Several were within 1 % of each other, so the cheapest was taken and its changes were undone once more, now judged on 30 runs. What was left was confirmed on 30 new shifts:</p>
<div class="result"><div><b>{len(texts)}</b><span>changes, €{num(WINNER['cost'])} once (assumed price)</span></div><div><b>+{GAIN['mean']:.1f}</b><span>units a shift; 95 % range +{GAIN['low']:.1f} to +{GAIN['high']:.1f}</span></div><div class="wide">{'<br>'.join(esc(t) for t in texts)}</div></div>
<p>The whole run took {ONE['seconds']:.0f} seconds on {ONE['workers']} processor cores of a laptop that was busy with other work.</p>
'''))

best = TIDY[1]['to']
html.append(chapter('The encoding', f'''
<p class="lead">How a production line becomes a list of numbers, and back.</p>
<p>Each setting that may change is <b>one gene</b>. Its value is the <b>position</b> in an ordered list of allowed values, starting from 0. So a gene is always a whole number. This is <b>integer encoding</b>, not binary.</p>
{table(['Setting', 'Allowed values', 'Number of values'], [['Places on a belt', 'whole numbers from 1 to twice today\'s places (at least 4 more, at most 200). If that is more than 10 values, 10 are kept, closer together at the low end, where one place changes the most', 'up to 10'], ['Repair time', 'half of today\'s time, three quarters, and today\'s', '3'], ['Planned stop', 'when it is due, or in the break', '2']], widths=[20, 62, 18])}
<h2>A real chromosome, decoded</h2>
<p>The best on the 5 search runs of chapter 4, after useless changes were undone. Highlighted genes differ from the line as it is:</p>
<div class="chrom">{''.join(f'<span class="{"on" if best[i] != CUR[i] else ""}"><i>{i}</i>{best[i]}</span>' for i in range(GENES))}</div>
{table(['Gene', 'Position', 'Means', 'Today'], [[f'{i} · {esc(gene_name(i))}', best[i], esc(value(i, best[i])), esc(value(i, CUR[i]))] for i in range(GENES) if best[i] != CUR[i]])}
<h2>Why this encoding</h2>
<ul>
<li><b>Every chromosome is a line that can be built.</b> Each value first goes through the same check as a change made by hand on the page. One the line can't have, for example a belt that doesn't fit on the floor, is left out of the list before the search. So no repair of broken children is needed.</li>
<li><b>The order is kept.</b> The lists run from small to large, so "nearer" in the gene is nearer in the factory.</li>
<li><b>Why not binary?</b> A 10-value gene doesn't fill 4 bits, so some bit patterns would mean nothing, and one flipped bit could jump across the whole range.</li>
<li><b>Limits of it.</b> Our crossover and mutation don't use the order: a mutated gene jumps to any allowed value. We accept that because the lists are short.</li>
</ul>
{note('Longer belts', 'A longer belt makes the line physically longer. Belts that fit one by one may not fit together, so the longest are left out until all belts at their longest fit at once.')}
'''))

html.append(chapter('The operators', f'''
<p class="lead">Selection, crossover and mutation exactly as Optuna 5.1.0 does them, read from its source code (<code>optuna/samplers/nsgaii</code>).</p>
{table(['Operator', 'What happens', 'Number', 'Where from'], [
['Parent selection', 'Two are drawn at random from the 40. If the first dominates the second, it wins; if not, the second wins. The second parent is drawn the same way from those left', 'size 2', tag('Library')],
['Crossover', 'Uniform: each gene from parent A or parent B', '90 % of children; each gene 50 : 50', tag('Library')],
['No crossover', 'The child starts as a copy of one of the 40, drawn at random', '10 % of children', tag('Library')],
['Mutation', 'The gene is drawn again, every allowed value equally likely (uniform reset)', f'1 in {GENES} for each gene on BMX (1/n)', tag('Library')],
['Survivor selection', 'Parents and children together, by rank, then crowding distance', 'best 40 of 80', tag('Library')],
['Copies', 'A child that was tried before is thrown away and another one made', 'at most 400 attempts for 40 children', tag('Ours')],
['First generation', "Today's line, smallest, largest, given starts, the rest random", '40', tag('Ours')]], widths=[17, 50, 20, 13])}
<h2>What mutation does in numbers</h2>
<p>With {GENES} genes and chance 1/{GENES} each, <b>one gene a child is drawn again on average</b>, and {NO_MUTATION * 100:.0f} % of children have none drawn again. A draw can also give the value the gene already had: 1 time in 10 for a belt, 1 in 3 for a repair, 1 in 2 for a planned stop.</p>
<h2>Where this differs from the 2002 paper</h2>
<p>The tournament, the crossover and the mutation are Optuna's choices; the handling of copies is ours:</p>
{table(['', 'Deb and others, 2002 [1]', 'What we run'], [
['Tournament', 'by rank, then by crowding distance', 'by dominance only. If neither dominates, the second drawn wins, which is a coin toss. Optuna\'s source marks this as a point to reconsider'],
['Crossover', 'single-point (binary) or simulated binary, SBX (real numbers)', 'uniform, gene by gene'],
['Mutation', 'bitwise (binary) or polynomial (real numbers)', 'uniform reset'],
['Same as the paper', 'crossover probability 0.9, mutation 1/n', 'crossover probability 0.9, mutation 1/n'],
['Copies', 'not treated', 'thrown away and made again (ours)']], widths=[17, 38, 45])}
<p>So with two goals, crowding distance decides who <b>survives</b>, but not who becomes a <b>parent</b>. The spread of the curve is kept by survival alone.</p>
<h2>Ties</h2>
<p>With one goal, several configurations often have exactly the same value, because units are whole numbers averaged over 5 runs. They share a rank. If the cut at 40 falls inside such a group, all have distance 0, and the library's sorting decides: those that are parents already stay before new children.</p>
<h2>How much do these numbers matter?</h2>
<p>We measured it on the two small studies that are hard enough to tell settings apart, where the true best is known. One number was changed at a time; every search got {P['tries']} tries and {P['settings']['used']['rims leadTime']['seeds']} seeds:</p>
{table(['Setting', 'Rims: found the best', 'Rims: tries (median)', 'BMX: found the best', 'BMX: tries (median)'], [[('<b>Used: population 40, crossover 0.9, mutation 1/n</b>' if k == 'used' else k.capitalize()), *(x for s in ('rims leadTime', 'bmx leadTime') for x in (f"{v[s]['found']} of {v[s]['seeds']}", f"{v[s]['median']:g}" if v[s]['median'] <= P['tries'] else 'over ' + str(P['tries'])))] for k, v in P['settings'].items()], 'num', [40, 15, 15, 15, 15])}
PARAMETERS_TEXT
'''))

tgt = R1['target']
html.append(chapter('The score and the limits', f'''
<p class="lead">What "better" means, and what is not allowed.</p>
<h2>The four goals</h2>
{table(['Goal', 'Formula, for one shift', 'Better'], [
['Highest throughput', 'good units that leave the line', 'more'],
['Highest profit', 'units × margin − scrap × scrap cost − running cost − cost of stops − <b>cost of the changes ÷ 500</b>', 'more'],
['Shortest lead time', 'average time from the start of a unit to its end', 'less'],
['Lowest electricity per good unit', 'power × working hours of every station ÷ good units', 'less']], widths=[27, 58, 15])}
<p>The value is the <b>average of 5 simulated shifts</b>. Only profit is money, so only there can the cost of the changes be taken off. It is spread over 500 shifts, the payback limit, which is an assumption. For the other goals the cost stands beside the gain.</p>
<h2>A second goal</h2>
<p>The user may weigh the goal against another goal, or against the <b>cost of the changes</b>. The two are never added up with weights: that would mean choosing how many units one euro is worth before seeing any result. NSGA-II keeps both and gives the curve; the person chooses.</p>
<h2>The limits</h2>
<ul><li><b>The production target.</b> The average output must reach it (BMX: {tgt} units).</li><li><b>No fewer units than now</b> (can be switched off), with 0.5 % slack, which is less than the luck of one shift.</li></ul>
<p>Both become one number: <b>how many units the configuration is short</b>, the larger of the two shortfalls, and 0 when it holds both. Optuna gets it as a constraint. The rule is the constrained dominance of the 2002 paper:</p>
<ol><li>one that holds the limits beats one that doesn't;</li><li>of two that don't, the one less short wins;</li><li>of two that do, ordinary dominance decides.</li></ol>
<p>So no penalty weight has to be invented, and the search is led towards the allowed region even when it starts outside. In the example of chapter 4, {S1['withinLimits']} of the {S1['tried']} tried held the limits.</p>
<h2>When nothing holds them</h2>
<p>MIU 01 has a target of 286 units, and makes 256 whatever the search may change. The answer is then "nothing holds your limits", not the least bad configuration.</p>
<h2>Equal results</h2>
<p>Two results within <b>1 %</b> of each other count as equal. Then the cheaper one wins, then the one with fewer changes. The line as it is takes part all the way, so the answer can be: change nothing.</p>
'''))

cands = R1['check']['candidates']
html.append(chapter('Luck in the simulation', f'''
<p class="lead">Breakdowns and defects are random, so the same line gives a different result every shift. A search that forgets this finds lucky configurations, not good ones.</p>
{figure(fig.seeds(), 'Three stages, each on its own random seeds. One bar is one simulated shift.')}
<h2>The same luck for everybody</h2>
<p>Every configuration runs on the same seeds, and each source of chance (the breakdowns of one station, the defects of another) has its own stream of random numbers made from the seed and its name. So two configurations meet the same draws, and what differs between them comes mostly from what was changed. This is known as <b>common random numbers</b>.</p>
<h2>Why 5 runs in the search</h2>
<p>With a fixed amount of computing, more runs for each configuration means fewer configurations. We ranked all {num(B['runs']['configurations'])} configurations of the rim line on 3, 5 and 10 runs, and took each ranking's best five to the 30-run check. The final picks:</p>
{table(['Runs each', 'Throughput of the pick, on 30 runs', 'Lead time of the pick, on 30 runs'], [[n, f"{B['runs']['goals']['throughput'][n]['on30runs']:.1f} units", f"{B['runs']['goals']['leadTime'][n]['on30runs']:.1f} s"] for n in ('3', '5', '10')], 'num')}
<p>The picks are within 1 % of each other, so 5 stays. This was measured on one line only.</p>
<h2>Why check and confirm again</h2>
<p>The best of hundreds on a few runs is partly just lucky there: the <b>winner's curse</b>. So:</p>
<ul><li><b>Check</b> (seeds 1–30): the finalists compete on runs the search never saw. From here on the limits must hold by the <b>low end of the 95 % range</b>, not by the average.</li><li><b>Confirm</b> (seeds 101–130): the gain we report comes from runs that played no part in any choice. If its 95 % range includes zero, the page says "Not confirmed: the gain may be luck".</li></ul>
<h2>The 95 % range</h2>
<p>For each of the 30 seeds we take the difference between the changed line and today's line, then the mean and standard deviation of those 30 differences. The range is mean ± t × s ÷ √30, with the t-value for 29 degrees of freedom. In the example: mean +{GAIN['mean']:.2f}, s = {GAIN['sd']:.2f}, so +{GAIN['low']:.2f} to +{GAIN['high']:.2f}.</p>
<p><b>Two stages are never compared.</b> In the example the line as it is made {TODAY5:.1f} units on the 5 search seeds and {R1['check']['today']['kpis']['output']['mean']:.1f} on the 30 check seeds. Same line, other luck. That is why a result is only ever compared with today's line <b>on the same seeds</b>.</p>
'''))

pats = ('2', '3', '5', '8', '12')
html.append(chapter('When it stops', f'''
<p class="lead">There is no way to know that the best was found, so stopping is a choice. Ours is measured.</p>
{table(['It stops when', 'Number', 'Why'], [
['nothing got better for a while', '<b>8 generations</b> in a row', 'measured, see below'],
['the limit is reached', '<b>1,000</b> different configurations', 'keeps the time short. With one goal the searches ended before it; with two goals it is often what ends them'],
['only copies come out', '400 attempts give nothing new', 'everything the parents lead to was tried'],
['everything was tried', 'all combinations', 'small studies only'],
['the user presses Stop', '', 'looked at between batches']], widths=[32, 30, 38])}
<h2>What counts as "better"</h2>
<ul><li><b>One goal:</b> the best value within the limits rises by more than 0.1 %. Smaller steps add up: each generation is compared with the last one that counted.</li><li><b>Two goals:</b> the <b>hypervolume</b> grows by more than 0.001. That is the area the trade-off curve covers, as a share of the box from the worst to the best of both goals. The box is drawn again each generation, and the old curve is measured in the new box.</li><li><b>Nothing holds the limits yet:</b> the nearest gets 0.1 % nearer.</li></ul>
<h2>Why 8</h2>
<p>We took the searches of the benchmark and asked where each would have stopped with another number, and whether it had <b>more than 95 % of the possible gain</b> by then:</p>
{table(['Study', *(f'{p} generations' for p in pats)], [[k.replace('exact', 'Small').replace('full', 'Full').replace('bmx', 'BMX').replace('miu', 'MIU 01').replace('leadTime', 'lead time'), *(f"{sum(e[p]['gain'] > .95 for e in v.values())} of {len(v)}<small>{sorted(e[p]['tried'] for e in v.values())[len(v) // 2]} tries</small>" for p in pats)] for k, v in stops8] + [['<b>All</b>', *(f'<b>{reach(p)[0]} of {reach(p)[1]}</b>' for p in pats)]], 'num')}
STOPPING_TEXT
<p><b>With two goals</b> the curve keeps growing in small steps, so the limit ends the search more often. In the example of chapter 4 all 1,000 tries were used. The curve covered {pct(S2['generations'][12]['area'])} of its box after {S2['generations'][12]['tried']} tries and {pct(S2['generations'][-1]['area'])} at the end. A higher limit could still add a little.</p>
{note('Why not a fixed number of generations?', 'A fixed number is simpler, and the 2002 paper and [3] both use one. But our lines differ: small ones are finished early and large ones need longer. The old search stopped at 400 tries, and nobody could say why 400.')}
'''))

html.append(chapter('Every choice and its reason', f'''
<p class="lead">{tag('Measured')} we tested it. {tag('Library')} Optuna's default, kept. {tag('Paper')} from a cited paper. {tag('Reasoned')} a judgement, not tested. {tag('Assumed')} a round number with no source yet.</p>
{table(['Choice', 'Value', 'Why, and what else was possible', 'Basis'], [
['Algorithm', 'NSGA-II', 'One algorithm for one goal and two, gives the whole curve; also tried: random search, TPE, our old local search', tag('Measured')],
['Library', 'Optuna 5.1.0', 'Ask-and-tell, constraints, other samplers to compare with. pymoo and DEAP not compared', tag('Reasoned')],
['Encoding', 'position in a list', 'Every chromosome can be built. Binary would leave codes without a meaning', tag('Reasoned')],
['Population', '40', 'POPULATION_WHY', tag('Measured')],
['Crossover', 'uniform, 0.9', 'The library\'s default; 0.9 is also the paper\'s value. 0.5 and 1.0 tried', tag('Measured')],
['Mutation', 'reset, 1/n', 'The library\'s default and the paper\'s value: about one gene a child. 0.5/n, 2/n and 4/n tried', tag('Measured')],
['First generation', '3 set + 37 random', "Today's line must be in the race, and the ends of the ranges are good guesses", tag('Reasoned')],
['Copies', 'made again', 'A copy teaches nothing new. In the benchmark it made no clear difference', tag('Measured')],
['One goal', 'goal alone', 'ONE_GOAL_WHY', tag('Measured')],
['Limits', 'constrained dominance', 'No penalty weight to invent', tag('Paper')],
['Patience', '8 generations', 'Chapter 9. 2, 3, 5 and 12 tried', tag('Measured')],
['Limit', '1,000 tries', 'Enough with one goal. With two the curve still grows a little at the end (chapter 9). It bounds the waiting time', tag('Measured')],
['Smallest gain', '0.1 %', 'Far below what 5 runs can tell apart', tag('Reasoned')],
['Runs in the search', '5', '3 and 10 gave picks within 1 % on one line', tag('Measured')],
['Runs to check and confirm', '30 each', 'The project\'s standard for every result', tag('Reasoned')],
['Finalists', '5, at different prices', 'Five near-copies of the best would fail together', tag('Reasoned')],
['Points on the curve', 'at most 8', 'Enough to see its shape, few enough to confirm each', tag('Reasoned')],
['Counted as equal', '1 %', 'Then the cheaper one wins', tag('Assumed')],
['Undoing changes', 'after the search', 'Chapter 4, "Is undoing changes worth it?"', tag('Measured')],
['Seed', '1, fixed', 'The same study gives the same answer. The tests use 3 to 30 seeds to see how much luck there is', tag('Reasoned')],
['Prices', '€100 a belt, €500 for half the repair time, €50 to move a stop', 'The user can change each one. A longer belt costs the same however much longer it gets', tag('Assumed')]], 'choices', [18, 19, 49, 14])}
'''))

EXACT = {k: v for k, v in B['exact'].items() if v['trueBest'] != v['today']}
NAMES = {'nsga2': '<b>NSGA-II (used)</b>', 'nsga2-copies': 'NSGA-II, copies allowed', 'nsga2-cost': 'NSGA-II, hidden cost goal', 'local': 'Old local search', 'random': 'Random search', 'tpe': 'TPE'}
SHORT = {'rims throughput': 'Rims, throughput', 'rims leadTime': 'Rims, lead time', 'bmx throughput': 'BMX, throughput', 'bmx leadTime': 'BMX, lead time', 'miu leadTime': 'MIU 01, lead time'}


def exact_cell(r):
    return f"{r['foundBest']} of {r['seeds']}<small>{r['triesTo95']['median']:g} tries{'' if r['triesTo95']['reached'] == r['seeds'] else ', ' + str(r['triesTo95']['reached']) + ' got there'}</small>"


mid = lambda seeds, step, field: sorted(s[step][field] for s in seeds.values())[len(seeds) // 2]
html.append(chapter('The benchmark', f'''
<p class="lead">Does NSGA-II find better configurations than simpler methods with the same number of tries? Short answer: <b>as good as the best of them, not better</b>.</p>
<h2>How it was made fair</h2>
<ul><li>Same configurations, same limits, same 5 seeds, same number of tries for every method, and the same three first configurations.</li><li>Only <b>different</b> configurations count as a try, for every method.</li><li>Methods that use chance were repeated with 10 seeds (small studies), 5 (BMX) or 3 (MIU 01).</li><li>The rule for choosing was written down before the results: NSGA-II, unless another method is clearly better on most lines.</li></ul>
<h2>Against the true best</h2>
<p>Each line was cut down to at most 2,400 combinations and <b>every one was simulated</b>. So the true best on these runs is known. "Found" means the exact best within 800 tries; below it, the tries needed for 95 % of the gain (median).</p>
{table(['Method', *(SHORT[k] for k in EXACT)], [[NAMES[m], *(exact_cell(v['methods'][m]) for v in EXACT.values())] for m in NAMES], 'num bench')}
{figure(fig.benchmark(B), 'How fast each method gets there. The tables hold the same results as numbers.')}
<h2>Full size</h2>
<p>The true best is unknown here, so 100 % is the best that <b>any</b> method found. Share of that gain, median and worst seed:</p>
{table(['Method', *(f"{SHORT[k]}<small>{v['tries']} tries</small>" for k, v in B['full'].items())], [[NAMES[m], *(f"{pct(v['methods'][m]['gain']['median'])}<small>worst {pct(v['methods'][m]['gain']['min'])}</small>" for v in B['full'].values())] for m in NAMES if m != 'nsga2-copies'], 'num bench')}
<h2>Two goals</h2>
<p>The area under the trade-off curve, as a share of the best known curve:</p>
{table(['Study', 'NSGA-II', 'Old local search', 'TPE', 'Random'], [[k.replace('exact', 'Small').replace('full', 'Full').replace('bmx', 'BMX').replace('miu', 'MIU 01').replace('leadTime', 'lead time').replace(', ', ' and '), *((f"{pct(v['methods'][m]['median'])}<small>worst {pct(v['methods'][m]['min'])}</small>" if m in v['methods'] else '–') for m in (next(x for x in v['methods'] if x.startswith('nsga2')), 'local', 'tpe', 'random'))] for k, v in B['twoGoals'].items()], 'num bench')}
<p>The old local search handled one goal only. In the last three rows everything it tried while looking at one goal was put on the curve afterwards.</p>
<h2>What we conclude</h2>
CONCLUSION_TEXT
'''))

html.append(chapter("What it can't do", f'''
<ul class="big">
<li><b>It can't prove the best.</b> On the small studies we know it found the best. On the full-size ones we only know that, with one goal, no other method we tried found anything better.</li>
<li><b>The prices are assumed.</b> Every cost is a round number until someone sets it. The trade-off curve with cost is only as good as they are. A longer belt costs the same whether it gets 1 or 5 places longer, which is too simple; a price for each added place would be better.</li>
<li><b>It trusts the simulation.</b> The best settings of the model are the best settings of the factory only as far as the model is right. The failure and repair times come from the line's documents, and many of those are assumed too.</li>
<li><b>5 runs are few.</b> A good configuration with bad luck in the search can be missed. The later stages remove lucky ones; they can't bring back unlucky ones.</li>
<li><b>Several points, one test each.</b> With two goals up to 8 points are confirmed at once, each with its own 95 % range, and we don't correct for that. The page says how many were tested and that one of them may look good by luck.</li>
<li><b>It tunes, it doesn't invent.</b> It can't add a machine or change the order of the stations. Extra machines are compared on another part of the page.</li>
<li><b>Few lines.</b> The benchmark has three lines and the parameter test two small studies. Another kind of line could behave differently.</li>
</ul>
<h2>What we would do next</h2>
<ol><li>Real prices, and a price for each added place on a belt.</li><li>A few steps of local search from the best configurations of the genetic algorithm (a <b>memetic algorithm</b>), because our old local search reached 95 % of the gain sooner on one small study ({B['exact']['bmx leadTime']['methods']['local']['triesTo95']['median']:g} tries against {B['exact']['bmx leadTime']['methods']['nsga2']['triesTo95']['median']:g}).</li><li>More runs for the promising configurations and fewer for the poor ones.</li><li>The benchmark on more lines, with more seeds at full size.</li></ol>
'''))

QA = f'''
Is this really a genetic algorithm?|Yes. It has a population, tournament selection, crossover, mutation and elitist survival, over generations. With one goal it works as a plain elitist genetic algorithm; with two, as NSGA-II.
Why use a multi-objective algorithm for one goal?|So there is one algorithm to test, explain and maintain. We measured that it finds the best as reliably as the alternatives with one goal. Non-dominated sorting and crowding distance do nothing in that case, and we say so.
What is your chromosome?|A list of whole numbers, one for each setting. Each is the position in the ordered list of allowed values. BMX has {GENES} genes.
Why not a binary or real-valued encoding?|The settings are short lists of allowed values. Whole-number positions cover exactly those, so every chromosome is a line that can be built.
Why a population of 40?|QA_POPULATION
Why crossover 0.9 and mutation 1/n?|They are Optuna's defaults and the values of the 2002 paper. QA_RATES
Which crossover, and why uniform?|Uniform, Optuna's default. Our genes have no natural order along the chromosome, so there are no blocks of neighbours that single-point crossover would protect. We didn't test other kinds.
How do you keep diversity?|Four ways: mutation to any allowed value, no copies, a mild tournament of only two, and with two goals crowding distance when survivors are chosen.
Your tournament ignores crowding distance. Isn't that wrong?|It differs from the 2002 paper. Optuna's tournament uses dominance only, and its source code marks this as a point to reconsider. Crowding distance still decides who survives. We kept the library unchanged, because a modified one is no longer the published tool.
What happens to copies?|A child that was tried before is reported to Optuna as failed, so it doesn't enter the generation, and another child is made. No configuration is simulated twice. In the example {COPIES} copies were made again; in the two-goal example {COPIES2} of {num(MADE2)}.
What if only copies come out?|After 400 attempts for one generation the search takes what it has. If there is nothing new at all, it ends.
Can good solutions be lost?|No. Parents compete with their children (elitism), and the program keeps every simulated configuration. The answer is picked from all of them, not from the last generation.
Does it get stuck in a local optimum?|It can. Mutation can reach any value, and random first configurations spread the start. In the small studies it found the true best in all {sum(v['methods']['nsga2']['seeds'] for v in EXACT.values())} searches. At full size we can't know.
How do you know it is good if you don't know the best?|We cut each line to at most 2,400 combinations, simulated every one, and checked against that.
Is it better than random search?|On the harder studies, yes: for BMX lead time (small) random search found the best in {B['exact']['bmx leadTime']['methods']['random']['foundBest']} of 10 searches, NSGA-II in {B['exact']['bmx leadTime']['methods']['nsga2']['foundBest']} of 10. Where many configurations are good, random search is enough.
Is it better than your old search?|Not with one goal: both find the best, and the old one sometimes needed fewer tries. On the trade-off curve with cost the two are within about 1 % of each other. We changed because NSGA-II is published, handles two goals by design and has a stopping rule we can defend.
Then why not keep the local search?|That is a fair point, and a combination of both is our first idea for the future. For now one recognised algorithm is easier to check than two.
Why not particle swarm?|It was made for continuous values: particles move by a velocity. Ours are short lists, so positions would have to be rounded. It may still work; we didn't test it.
Why not simulated annealing?|It follows one solution at a time. A population gives 40 configurations to simulate side by side and a whole curve in one run. We didn't test it.
Why not TPE, Optuna's usual choice?|We tested it. It is often quick at first, but it found the best less reliably on rims lead time ({B['exact']['rims leadTime']['methods']['tpe']['foundBest']} of 10) and covered less of the curve with two goals at full size.
Why not NSGA-III?|It is meant for many goals at once, where crowding distance works less well. We have at most two.
Why not exact methods, such as integer programming?|They need the goal as equations. Ours comes out of a random simulation.
Why not weigh the two goals into one number?|That needs a price for a minute of lead time before anything is known. One weighted number also gives one point, not the curve. The person chooses after seeing the trade-off.
How does it handle constraints?|Constrained dominance: holding the limits always wins, and among those that don't, the one less short. No penalty weight.
When does it stop?|After 8 generations in a row without a gain of more than 0.1 %, or at 1,000 configurations. 8 was measured: in the benchmark all {reach('8')[1]} searches had more than 95 % of the gain by then.
Your evaluation is random. Doesn't that mislead the algorithm?|Every configuration gets the same 5 seeds, so they share their luck. Inside the search the score is therefore fixed. What remains is checked on 30 other runs and confirmed on 30 more.
Is the result repeatable?|Yes. The seed and the library versions are fixed, so the same study gives the same answer.
Would another seed give another answer?|It can, especially among configurations that are nearly equal. The benchmark's 3 to 10 seeds for each study show how much: on the full-size lines the worst seed reached {pct(min(v['methods']['nsga2']['gain']['min'] for v in B['full'].values()))} of the best known gain.
How long does it take?|The example took {ONE['seconds']:.0f} seconds on {ONE['workers']} cores, the two-goal one {TWO['seconds']:.0f}, on a laptop that was busy with other work. Nearly all of it is simulation. In the product it runs in a closed sandbox with 2 cores, so it takes longer there.
What is the complexity?|The paper gives O(MN²) for sorting, with M goals and N individuals. With M = 2 and N = 80 that is nothing beside the simulation, so the number of simulated configurations is what counts.
What did you program yourselves?|Everything except the operators: the encoding, the simulation, the limits, the handling of copies, the stopping rule, the undoing of useless changes, the check and the confirmation. Chapter 2 has the list.
How did you test the code?|With automatic tests: the algorithm against trying everything, the same study twice, no winner outside the limits, no configuration run twice, the first configurations becoming parents, no point of a curve beaten by another.
Did you find mistakes?|Yes. While writing this document we recorded every parent and found that Optuna doesn't count configurations handed to it as part of a generation. So today's line was tried but never became a parent. We corrected it, added a test and ran the benchmark again. With one goal the results stayed as good. With two goals they got better: on full-size BMX, throughput against cost, the search now covers {pct(cov(B))} of the best known curve, before {pct(cov(OLD))} (median).
Is this artificial intelligence?|Genetic algorithms belong to evolutionary computation, which is often counted as part of AI. But no language model takes part: the search is plain code, and it repeats exactly.
'''.strip().split('\n')
html.append(chapter('Questions to expect', '<dl>' + ''.join(f'<div><dt>{i}. {esc(q)}</dt><dd>{a}</dd></div>' for i, (q, a) in enumerate((line.split('|', 1) for line in QA), 1)) + '</dl>'))

front = R2['front']
by_cost = sorted(front, key=lambda f: f['cost'])
last, before_last = (f['kpis']['leadTimeMean']['mean'] / 60 for f in (by_cost[-1], by_cost[-2]))
DEAREST = f'<p>On the new shifts the dearest point (€{num(by_cost[-1]["cost"])}) is not quicker than the one before it ({last:.1f} and {before_last:.1f} minutes). Such a difference is within luck, and it shows why the curve is confirmed on new runs instead of trusted as the search drew it.</p>' if last >= before_last else ''
sug = next(f for f in front if f['suggested'])
undo = f'''<h2>Is undoing changes worth it?</h2>
<p>What the search kept, before and after the undoing, in the middle of the seeds. This is before the 30-run check, which does it once more:</p>
{table(['Full-size study', 'Changes', 'Cost of the changes', 'Tries'], [[SHORT[k], *(f"{num(mid(v, 'searched', f))} → {num(mid(v, 'tidied', f))}" for f in ('changes', 'cost', 'tried'))] for k, v in B['product'].items()], 'num')}'''
two = f'''<p class="lead">BMX again, now shortest lead time weighed against the cost of the changes. From <code>{DATE}-bmx-lead-time-cost-search-trace.json</code>.</p>
{figure(fig.tradeoff(S2['points'], S2['curve'], front, S2['today']['kpis']['leadTimeMean'], sug), f'{num(S2["tried"])} configurations tried, {len(S2["curve"])} of them on the curve. Average of the 5 search runs.')}
<p>From the curve at most 8 points are taken: the two ends, then again and again the one farthest from those already taken. They run on 30 other shifts beside today's line; those that break a limit or are beaten there are dropped. The others are confirmed on 30 new shifts:</p>
{table(['Cost', 'Changes', 'Lead time', 'Against today (95 % range)', ''], [[f"€{num(f['cost'])}", len(f['changes']), f"{f['kpis']['leadTimeMean']['mean'] / 60:.1f} min", f"{f['vsToday']['leadTimeMean']['mean'] / 60:+.1f} min ({f['vsToday']['leadTimeMean']['low'] / 60:+.1f} to {f['vsToday']['leadTimeMean']['high'] / 60:+.1f})", ('<b>suggested</b>' if f['suggested'] else '') + ('' if f['verdict']['ok'] else ' not confirmed')] for f in sorted(front, key=lambda f: f['cost'])], 'num')}
<p>One is suggested: the <b>nearest to the ideal point</b>, which would have the best value of both goals, with each goal measured from its worst (0) to its best (1). This is only a starting point for the person, who can choose any other. While it holds the target, today's line is always one end of the curve, because it costs nothing.</p>
{DEAREST}'''
html[3] = html[3].replace('</section>', f'{undo}<h2 class="newpage">The same with two goals</h2>{two}</section>')

html.append(chapter('Glossary, code map and references', f'''
<h2>Glossary</h2>
{table(['Term', 'Meaning'], [
['Black-box optimization', 'only inputs and outputs are known, no formula'], ['Chromosome, gene', 'the list of numbers that describes one configuration; one number in it'], ['Common random numbers', 'every configuration is simulated with the same random draws'], ['Constrained dominance', 'dominance that puts holding the limits first'], ['Crowding distance', 'how far apart the neighbours of a point on the curve are'], ['Dominates', 'at least as good on every goal, better on one'], ['Elitism', 'the best survive from one generation to the next'], ['Feasible', 'holds every limit'], ['Hypervolume', 'the area the trade-off curve covers; larger is better'], ['Lead time', 'time from the start of a unit to its end'], ['Metaheuristic', 'a general search strategy without proof of the best answer'], ['MTTR', 'mean time to repair'], ['NSGA-II', 'Non-dominated Sorting Genetic Algorithm II'], ['Pareto front', 'the configurations nothing dominates; here, the trade-off curve'], ['Patience', 'generations in a row without a gain before stopping'], ['Seed', 'the number a stream of random draws starts from; the same seed gives the same draws'], ['TPE', 'Tree-structured Parzen Estimator, a method that learns from past trials where good values are'], ["Winner's curse", 'the best of many noisy results looks better than it is']], widths=[28, 72])}
<h2>Where it is in the code</h2>
{table(['Part', 'File', 'Look for'], [
['The genetic algorithm', 'sim/twinsim/search_nsga2.py', '<code>nsga2</code>, <code>offspring</code>, <code>Progress</code>, <code>area</code>'], ['The three stages, limits, undoing', 'sim/twinsim/optimize.py', '<code>optimize</code>, <code>Study.shortfall</code>, <code>Search.tidy</code>, <code>finalists</code>, <code>suggest</code>, <code>judge</code>'], ['Genes, allowed values, costs, settings', 'agent/sim/optimizer.mjs', '<code>studyOf</code>, <code>places</code>, <code>repairs</code>, <code>SEARCH</code>'], ['Statistics', 'sim/twinsim/stats.py', '<code>describe</code>, <code>paired</code>'], ['Starting it in the sandbox', 'agent/sim/python.mjs', '<code>runOptimizer</code>'], ['The page', 'src/station-builder/steps/simulation/', '<code>optimizer.js</code>, <code>search-chart.js</code>'], ['Tests', 'sim/tests/test_optimize.py', ''], ['Benchmark and parameter test', 'sim/benchmark_search.py, benchmark_parameters.py', ''], ['The recorded searches', 'sim/trace_search.py', '']], 'code', [30, 36, 34])}
<h2>Result files</h2>
<p>In <code>results/search-benchmark/</code>: <code>{DATE}.json</code> (with a table and a chart), <code>{DATE}-parameters.json</code>, the benchmark before the correction of question 33 (<code>2026-12-31.json</code>), and the two <code>{DATE}-…-search-trace.json</code>. All the numbers of this document come from them or from the code.</p>
<h2>References</h2>
<ol class="refs">
<li>K. Deb, A. Pratap, S. Agarwal, T. Meyarivan. "A Fast and Elitist Multiobjective Genetic Algorithm: NSGA-II." <i>IEEE Transactions on Evolutionary Computation</i> 6(2), 182–197, 2002. <span>The algorithm, constrained dominance, crossover 0.9 and mutation 1/n. The authors write that they did not look for the best parameter setting.</span></li>
<li>T. Akiba, S. Sano, T. Yanase, T. Ohta, M. Koyama. "Optuna: A Next-generation Hyperparameter Optimization Framework." 2019, arXiv:1907.10902. <span>The library. NSGA-II came into Optuna later; for that we read the source code of version 5.1.0.</span></li>
<li>C. A. Barrera-Diaz, A. Nourmohammadi, H. Smedberg, T. Aslam, A. H. C. Ng. "An enhanced simulation-based multi-objective optimization approach with knowledge discovery for reconfigurable manufacturing systems." 2022, arXiv:2212.00581. <span>The nearest to our work: NSGA-II with a discrete-event simulation of a production line with buffers, for most throughput and least buffer space. Population 50 and 500 generations; results compared by hypervolume.</span></li>
</ol>
'''))

body = ''.join(html)
# The sentences that say what the measurements showed: written by hand after looking at them.
for key, words in json.loads((Path(__file__).parent / 'words.json').read_text()).items():
    assert key in body, key
    body = body.replace(key, words)
toc = ''.join(f'<li><a href="#c{i}"><b>{i}</b>{t}</a></li>' for i, t in enumerate(CHAPTERS, 1))
cover = f'''<div class="cover"><p class="brand">Factory MAS</p><h1>The Optimization Search, explained</h1><p class="sub">A genetic algorithm that tunes a simulated production line: what it does, every choice in it, and how it was tested</p>
<div class="facts"><div><b>{num(COMB)}</b>possible configurations of a five-station line</div><div><b>{SEARCHED}</b>tried by the genetic algorithm in the example</div><div><b>+{GAIN['mean']:.1f} units</b>a shift, confirmed on 30 new runs (95 % range +{GAIN['low']:.1f} to +{GAIN['high']:.1f})</div></div>
<h2>In one page</h2>
<ul><li><b>Problem.</b> Choose belt sizes, repair times and when planned stops happen, so that a line does better. Each choice is judged by simulating shifts.</li><li><b>Method.</b> NSGA-II, a published genetic algorithm, from the library Optuna 5.1.0. One goal, or two with a trade-off curve.</li><li><b>One generation.</b> 40 configurations. Parents win a tournament of two; children mix them (0.9) and mutate (one gene on average); the best 40 of 80 survive.</li><li><b>It stops</b> after 8 generations without a gain, or at 1,000 configurations.</li><li><b>Against luck.</b> 5 runs to search, 30 others to check, 30 new ones to confirm.</li><li><b>Tested.</b> On small studies it found the true best in every search. It is as good as the other methods we tried, not better.</li><li><b>It doesn't prove</b> that nothing better exists, and the prices in it are assumed.</li></ul>
<h2>Contents</h2><ol class="toc">{toc}</ol><p class="date">{DATE[8:].lstrip('0')} {['January'][int(DATE[5:7]) - 1]} {DATE[:4]}</p></div>'''
css = (Path(__file__).parent / 'style.css').read_text()
Path(OUT).write_text(f'<!doctype html><html lang="en"><meta charset="utf-8"><title>Factory MAS: The Optimization Search, explained</title><style>{css}</style><body>{cover}{body}</body></html>')
print(len(QA), 'questions;', 'example generation', EX['generation'], EX['point'], 'searched', SEARCHED, 'tried', S1['tried'])
