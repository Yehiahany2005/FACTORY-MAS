// Every figure of two configurations, sorted by what it means: better with B, worse with B, and what
// can't be told apart. The largest change stands first. The plain table is one click away.
import { h, icon } from '../../common/dom.js';
import { asTable, diffMark, part } from './compare-parts.js';
import { GROUPS } from './workspace-model.js';
import { signed } from './sim-model.js';

const size = (row) => Math.abs(row.difference.percent ?? 0);

export function figuresSection(context, figures) {
  const { configs: [a, b] } = context;
  const [table, choice] = asTable(context, 'figures');
  const by = (...tones) => figures.filter((row) => tones.includes(row.difference.tone)).sort((x, y) => size(y) - size(x));
  const [better, worse, open, same] = [by('better'), by('worse'), by('unclear'), by('same')];
  const judged = a.isBase || b.isBase;
  const said = judged ? `Of ${figures.length} figures, B is better in ${better.length} and worse in ${worse.length}. The rest are the same or may be luck.` : 'The averages of both. Compare each with the line now to see what is sure.';
  return part('cv-figures', judged ? 'What got better, what got worse' : 'Every figure', said, choice,
    table ? h('div', { class: 'cv-panel cv-scroll' }, figuresTable(figures)) : [
      judged && h('div', { class: 'cf-tally', 'aria-hidden': 'true' }, [['better', better], ['worse', worse], ['open', [...open, ...same]]].map(([tone, rows]) => rows.map(() => h('i', { class: `is-${tone}` })))),
      h('div', { class: `cf${judged ? '' : ' is-plain'}` },
        judged && column('better', 'trending-up', 'Better with B', better, context, 'Nothing is surely better.'),
        judged && column('worse', 'trending-down', 'Worse with B', worse, context, 'Nothing is surely worse.'),
        h('div', { class: 'cf-col is-open' }, h('h4', {}, icon('scale', 15), judged ? 'No clear difference' : 'Averages', h('b', {}, String(open.length + same.length))),
          h('ul', { class: 'cf-list' }, [...open, ...same].map((row) => h('li', {}, h('span', {}, row.name), h('span', { class: 'cf-ab' }, row.a, icon('arrow-right', 11), h('b', {}, row.b)), h('em', { title: row.difference.range ? `95 % range ${row.difference.range}` : null }, row.difference.text))))))]);
}

function column(tone, mark, title, rows, context, none) {
  return h('div', { class: `cf-col is-${tone}` }, h('h4', {}, icon(mark, 15), title, h('b', {}, String(rows.length))),
    rows.length ? rows.map((row) => tile(row, context)) : h('p', { class: 'cf-none' }, none));
}

function tile({ key, name, a, b, difference: d }, { configs }) {
  const values = configs.map((config) => Math.max(0, config.kpis[key].mean));
  const most = Math.max(...values, 1e-9);
  const share = d.percent !== null && !d.text.endsWith('points') ? `${signed(d.percent, Math.abs(d.percent) < 10 ? 1 : 0)} %` : null;
  return h('article', { class: 'cf-tile' },
    h('div', { class: 'cf-top' }, h('span', {}, name), h('p', {}, h('strong', {}, d.text), share && h('em', {}, share))),
    h('div', { class: 'cf-bars' }, [a, b].map((text, i) => h('p', { class: i ? 'is-b' : 'is-a' }, h('span', {}, h('i', { style: { width: `${(values[i] / most) * 100}%` } })), h('b', {}, text)))),
    d.range && h('small', {}, `95 % range ${d.range}`));
}

export function figuresTable(figures) {
  return h('table', { class: 'cv-figures' },
    h('thead', {}, h('tr', {}, h('td', {}), h('th', { scope: 'col' }, 'A'), h('th', { scope: 'col' }, 'B'), h('th', { scope: 'col' }, 'Difference'), h('th', { scope: 'col' }, '95 % range'))),
    GROUPS.map((group) => {
      const rows = figures.filter((row) => row.group === group);
      return rows.length > 0 && h('tbody', {}, h('tr', { class: 'is-group' }, h('th', { scope: 'rowgroup', colspan: '5' }, group)), rows.map(({ name, a, b, difference: d }) => h('tr', {},
        h('th', { scope: 'row' }, name), h('td', {}, a), h('td', { class: 'is-b' }, b), h('td', {}, diffMark(d)), h('td', { class: 'cv-range' }, d.range ?? ''))));
    }));
}
