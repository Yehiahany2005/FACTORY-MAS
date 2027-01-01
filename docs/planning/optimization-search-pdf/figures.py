"""The pictures of the PDF, each drawn as SVG from the result files (data.py). Nothing here is made up."""
import math

INK, SOFT, LINE, TEAL, PALE = '#16302e', '#5c6f6d', '#dfe7e6', '#0f766e', '#e6f3f1'
AMBER, RED, BLUE = '#b45309', '#b3402a', '#2a78d6'
METHOD = {'nsga2': ('#2a78d6', 'NSGA-II'), 'local': ('#eb6834', 'Local search'), 'tpe': ('#1baf7a', 'TPE'), 'random': ('#eda100', 'Random')}


def esc(text):
    return str(text).replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;')


def text(x, y, words, size=10.5, color=SOFT, anchor='start', weight=400):
    return f'<text x="{x:.1f}" y="{y:.1f}" font-size="{size}" fill="{color}" text-anchor="{anchor}" font-weight="{weight}">{esc(words)}</text>'


def svg(w, h, parts):
    return f'<svg viewBox="0 0 {w} {h}" xmlns="http://www.w3.org/2000/svg" role="img">{"".join(parts)}</svg>'


def nice(low, high, n=5):
    step = (high - low) / n or 1
    mag = 10 ** math.floor(math.log10(step))
    step = next(m * mag for m in (1, 2, 2.5, 5, 10) if m * mag >= step)
    first = math.ceil(low / step - 1e-9) * step
    return [round(first + i * step, 6) for i in range(int((high - first) / step + 1e-9) + 1)]


def axes(x0, y0, w, h, xs, ys, fx, fy, xname, yname, xfmt='{:,.0f}', yfmt='{:g}'):
    out = [f'<path d="M{x0} {fy(v):.1f}h{w}" stroke="{LINE}"/>' + text(x0 - 7, fy(v) + 3.5, yfmt.format(v), anchor='end') for v in ys]
    out += [text(fx(v), y0 + h + 16, xfmt.format(v), anchor='middle') for v in xs]
    return out + [text(x0 + w / 2, y0 + h + 34, xname, anchor='middle'), text(x0 - 34, y0 - 12, yname)]


def box(x, y, w, h, title, lines=(), fill='#ffffff', stroke=TEAL, size=11.5):
    out = [f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="7" fill="{fill}" stroke="{stroke}" stroke-width="1.2"/>']
    top = y + h / 2 - (len(lines) * 13) / 2 + 4
    out.append(text(x + w / 2, top, title, size, INK, 'middle', 650))
    return ''.join(out + [text(x + w / 2, top + 14 + 13 * i, line, 10, SOFT, 'middle') for i, line in enumerate(lines)])


def arrow(points, color=SOFT, label=None, at=None):
    (xa, ya), (xb, yb) = points[-2:]
    a = math.atan2(yb - ya, xb - xa)
    tip = ' '.join(f'{xb - 7 * math.cos(a + s):.1f},{yb - 7 * math.sin(a + s):.1f}' for s in (0.45, -0.45))
    return f'<path d="M{" L".join(f"{x} {y}" for x, y in points)}" fill="none" stroke="{color}" stroke-width="1.4"/><polygon points="{xb},{yb} {tip}" fill="{color}"/>' + (text(*at, label, 10, color, 'middle', 600) if label else '')


def flow():
    """The whole search, from the study to the answer."""
    p = [
        box(10, 14, 200, 48, 'The study', ['goal, limits, what may change'], PALE),
        box(10, 96, 200, 62, 'At most 1,000 combinations?', ['yes: run every one,', 'no algorithm is needed']),
        box(10, 192, 200, 62, 'First generation: 40', ['today, smallest, largest, starts,', 'the rest random']),
        box(262, 192, 200, 62, 'Simulate on 5 runs', ['seeds 401–405, the same', 'for every configuration'], PALE),
        box(514, 192, 176, 62, 'Anything better?', ['by more than 0.1 %', 'than the last gain']),
        box(514, 96, 176, 62, 'Keep the best 40', ['of parents and children', 'together (elitism)']),
        box(262, 96, 200, 62, 'Make 40 children', ['tournament, crossover,', 'mutation; no copies'], PALE),
        box(514, 300, 176, 62, 'Undo useless changes', ['one goal only', '(5 runs)']),
        box(262, 300, 200, 62, 'Check on 30 runs', ['5 finalists (two goals: 8),', 'seeds 1–30'], PALE),
        box(10, 300, 200, 62, 'Confirm on 30 new runs', ['seeds 101–130, beside', 'the line as it is'], PALE),
        arrow([(110, 62), (110, 95)]), arrow([(110, 158), (110, 191)], label='no', at=(124, 179)),
        arrow([(210, 223), (261, 223)]), arrow([(462, 223), (513, 223)]),
        arrow([(602, 192), (602, 159)], TEAL, 'go on', (624, 179)), arrow([(514, 127), (463, 127)], TEAL), arrow([(362, 158), (362, 191)], TEAL),
        arrow([(602, 254), (602, 299)]), text(592, 281, '8 generations without, or 1,000 tried', 10, SOFT, 'end', 600),
        arrow([(514, 331), (463, 331)]), arrow([(262, 331), (211, 331)]),
        text(486, 86, 'the loop', 10, TEAL, 'middle', 650),
    ]
    return svg(700, 372, p)


def generation(parents, children, kept_old, kept_new, n):
    """Selection: parents and children together, the best 40 stay."""
    def grid(x, y, count, strong, color, name):
        out = [text(x, y - 9, name, 11, INK, weight=650)]
        for i in range(count):
            cx, cy = x + 7 + (i % 10) * 15, y + 7 + (i // 10) * 15
            out.append(f'<circle cx="{cx}" cy="{cy}" r="5.4" fill="{color if i < strong else "none"}" stroke="{color}" stroke-width="1.3" opacity="{1 if i < strong else .45}"/>')
        return ''.join(out)
    return svg(700, 190, [
        grid(20, 30, parents, kept_old, TEAL, f'{parents} parents, {kept_old} stay'), grid(20, 120, children, kept_new, BLUE, f'{children} children, {kept_new} stay'),
        arrow([(190, 60), (250, 88)]), arrow([(190, 150), (250, 112)]), box(252, 66, 190, 66, f'{parents + children} sorted', ['limits first, then the goal;', 'ties by crowding distance'], PALE), arrow([(442, 99), (508, 99)]),
        grid(520, 70, 40, kept_old, TEAL, f'The {40} parents of generation {n}'), *[f'<circle cx="{520 + 7 + (i % 10) * 15}" cy="{77 + (i // 10) * 15}" r="5.4" fill="{BLUE}"/>' for i in range(kept_old, 40)],
        text(520, 150, 'filled: stays · empty: dropped', 10)])


def seeds():
    p, rows = [], (('1  Search', '401–405', 5, 'up to 1,000 configurations', PALE), ('2  Check', '1–30', 30, '5 finalists (two goals: 8)', PALE), ('3  Confirm', '101–130', 30, 'the winner (two goals: the curve)', PALE))
    for i, (name, span, n, who, _) in enumerate(rows):
        y = 16 + i * 46
        p += [text(8, y + 13, name, 12, INK, weight=650), text(8, y + 28, who, 10)]
        p += [f'<rect x="{232 + j * 12.4:.1f}" y="{y}" width="9.4" height="26" rx="2" fill="{TEAL}" opacity="{[.45, .7, 1][i]}"/>' for j in range(n)]
        p.append(text(232 + n * 12.4 + 8, y + 17, f'seeds {span}', 10.5, INK))
    return svg(700, 146, p)


def search_dots(trace, goal_name, fmt='{:g}'):
    """Every configuration in the order it was tried, and the best so far within the limits."""
    points, gens = trace['points'], trace['generations']
    better = trace['better']
    w, h, x0, y0 = 600, 210, 62, 30
    values = sorted(p[1] for p in points)
    low, high = values[0] if better < 0 else values[int(len(values) * 0.02)], values[-1] if better > 0 else values[int(len(values) * 0.97)]
    pad = (high - low) * 0.05
    low, high = low - pad, high + pad
    fx, fy = (lambda n: x0 + n / len(points) * w), (lambda v: y0 + h - (min(max(v, low), high) - low) / (high - low) * h)
    p = []
    start = 0
    for i, g in enumerate(gens):
        if i % 2:
            p.append(f'<rect x="{fx(start):.1f}" y="{y0}" width="{fx(g["tried"]) - fx(start):.1f}" height="{h}" fill="#f4f8f7"/>')
        p.append(text((fx(start) + fx(g['tried'])) / 2, y0 - 4, i, 9, SOFT, 'middle'))
        start = g['tried']
    p += axes(x0, y0, w, h, nice(0, len(points), 6), nice(low, high, 5), fx, fy, 'Configurations tried (the small numbers on top are the generations)', '', yfmt=fmt)
    for n, q in enumerate(points):
        p.append(f'<circle cx="{fx(n + .5):.1f}" cy="{fy(q[1]):.1f}" r="2.1" fill="{TEAL if q[3] else "none"}" stroke="{TEAL if q[3] else RED}" stroke-width=".8" opacity="{.5 if q[3] else .55}"/>')
    best, path = None, []
    for n, q in enumerate(points):
        if q[3] and (best is None or (q[1] - best) * better > 0):
            if best is not None:
                path.append((fx(n + .5), fy(best)))
            best = q[1]
            path.append((fx(n + .5), fy(best)))
    path.append((fx(len(points)), fy(best)))
    p.append(f'<path d="M{" L".join(f"{x:.1f} {y:.1f}" for x, y in path)}" fill="none" stroke="{BLUE}" stroke-width="2"/>')
    p += [text(x0 - 40, 12, goal_name, 11, INK, weight=650), f'<circle cx="{x0 + 262}" cy="8" r="3" fill="{TEAL}"/>', text(x0 + 270, 12, 'holds the limits'), f'<circle cx="{x0 + 367}" cy="8" r="2.6" fill="none" stroke="{RED}"/>', text(x0 + 375, 12, "doesn't"), f'<path d="M{x0 + 430} 8h20" stroke="{BLUE}" stroke-width="2"/>', text(x0 + 456, 12, 'best so far')]
    return svg(680, y0 + h + 42, p)


def tradeoff(points, curve, front, today, suggested):
    w, h, x0, y0 = 590, 250, 66, 30
    ok = [q for q in points if q[3]]
    xs, ys = [q[2] for q in ok] + [0], [q[1] / 60 for q in ok]
    fx, fy = (lambda v: x0 + v / max(xs) * w), (lambda v: y0 + h - (v - min(ys) + 1) / (max(ys) - min(ys) + 2) * h)
    p = axes(x0, y0, w, h, nice(0, max(xs), 6), nice(min(ys), max(ys), 5), fx, fy, 'Cost of the changes, € (assumed prices). Further left is cheaper', '', xfmt='{:,.0f}')
    p += [f'<circle cx="{fx(q[2]):.1f}" cy="{fy(q[1] / 60):.1f}" r="2" fill="{SOFT}" opacity=".3"/>' for q in ok]
    line = sorted((q[2], q[1] / 60) for q in curve)
    p.append(f'<path d="M{" L".join(f"{fx(a):.1f} {fy(b):.1f}" for a, b in line)}" fill="none" stroke="{TEAL}" stroke-width="1.6"/>')
    p += [f'<circle cx="{fx(a):.1f}" cy="{fy(b):.1f}" r="3.4" fill="{TEAL}" stroke="#fff" stroke-width="1.2"/>' for a, b in line]
    p.append(f'<rect x="{fx(0) - 5:.1f}" y="{fy(today / 60) - 5:.1f}" width="10" height="10" fill="{AMBER}" stroke="#fff"/>' + text(fx(0) + 10, fy(today / 60) - 6, 'the line as it is', 10.5, INK, weight=600))
    p += [text(x0 - 44, 12, 'Lead time, minutes (lower is better)', 11, INK, weight=650), f'<circle cx="{x0 + 250}" cy="8" r="2.4" fill="{SOFT}" opacity=".5"/>', text(x0 + 258, 12, 'tried, within the limits'), f'<circle cx="{x0 + 400}" cy="8" r="3.4" fill="{TEAL}"/>', text(x0 + 409, 12, 'on the curve: nothing beats it on both')]
    return svg(680, y0 + h + 42, p)


def crowding(curve):
    """Three neighbours on the real curve and the box whose sides are the crowding distance of the middle one."""
    pts = sorted((q[2], q[1] / 60) for q in curve)
    w, h, x0, y0 = 300, 180, 46, 22
    lowx, highx, lowy, highy = pts[0][0], pts[-1][0], min(b for _, b in pts), max(b for _, b in pts)
    fx, fy = (lambda v: x0 + (v - lowx) / (highx - lowx) * w), (lambda v: y0 + h - (v - lowy) / (highy - lowy) * h)
    i = max(range(1, len(pts) - 1), key=lambda k: ((pts[k + 1][0] - pts[k - 1][0]) / (highx - lowx)) * ((pts[k - 1][1] - pts[k + 1][1]) / (highy - lowy)))
    a, m, b = pts[i - 1:i + 2]
    dx, dy = (b[0] - a[0]) / (highx - lowx), (a[1] - b[1]) / (highy - lowy)
    p = [f'<path d="M{x0} {y0}v{h}h{w}" fill="none" stroke="{LINE}" stroke-width="1.4"/>', f'<rect x="{fx(a[0]):.1f}" y="{fy(a[1]):.1f}" width="{fx(b[0]) - fx(a[0]):.1f}" height="{fy(b[1]) - fy(a[1]):.1f}" fill="{PALE}" stroke="{TEAL}" stroke-dasharray="4 3"/>']
    p += [f'<circle cx="{fx(x):.1f}" cy="{fy(y):.1f}" r="{5 if (x, y) == m else 3.6}" fill="{BLUE if (x, y) == m else TEAL}" stroke="#fff"/>' for x, y in pts]
    p += [text(x0 + w / 2, y0 + h + 17, 'cost of the changes', anchor='middle'), text(x0 - 30, 12, 'lead time')]
    return svg(360, y0 + h + 26, p), m, a, b, dx, dy


def benchmark(data):
    panels = (('exact', 'bmx leadTime', 'BMX lead time, small'), ('exact', 'rims leadTime', 'Rims lead time, small'), ('full', 'bmx throughput', 'BMX throughput, full'))
    w, h, gap, left, top = 186, 150, 24, 46, 60
    p, x = [], left
    for color, name in METHOD.values():
        p.append(f'<path d="M{x} 12h20" stroke="{color}" stroke-width="2.4"/>' + text(x + 26, 16, name))
        x += 58 + 7 * len(name)
    for n, (part, key, name) in enumerate(panels):
        x0 = left + n * (w + gap)
        fx, fy = (lambda t, x0=x0: x0 + t / 800 * w), (lambda g: top + (1 - max(g, 0)) * h)
        p.append(text(x0, top - 14, name, 11, INK, weight=650))
        for level in (0, .25, .5, .75, 1):
            p.append(f'<path d="M{x0} {fy(level):.1f}h{w}" stroke="{LINE}"/>' + (text(x0 - 7, fy(level) + 4, f'{level * 100:.0f} %', anchor='end') if n == 0 else ''))
        p += [text(fx(t), top + h + 16, t, anchor='middle') for t in (0, 400, 800)]
        for m in ('random', 'tpe', 'local', 'nsga2'):
            pts = [(0, 0), *((int(t), v['median']) for t, v in data[part][key]['methods'][m]['after'].items() if int(t) <= 800)]
            p.append(f'<path d="M{" L".join(f"{fx(t):.1f} {fy(g):.1f}" for t, g in pts)}" fill="none" stroke="{METHOD[m][0]}" stroke-width="2" stroke-linejoin="round"/>')
    p.append(text(left + (3 * w + 2 * gap) / 2, top + h + 34, 'Configurations tried. Up: share of the best known gain, median over the seeds', anchor='middle'))
    return svg(680, top + h + 44, p)
