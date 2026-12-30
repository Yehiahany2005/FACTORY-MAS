// The brief, one part at a time: a tray for the whole line and a tray with its stations, the same rail as
// the Build step's (build-floor.js), and under it the part you picked, its topics as plain rows in columns.
// Every row's dot says where the value came from, and the filters above count and pick by that. Under the
// part: the description you wrote and what is worth knowing.
//   briefBoard(clarifier, state)   state.briefPart and state.briefFilter remember what is open
import { h, icon } from '../../common/dom.js';
import { SOURCES, briefSections, topicCounts } from '../../common/model.js';
import { part as tray, slot } from '../build/build-floor.js';
import './brief-board.css';

const KINDS = ['user', 'accepted', 'assumed', 'open'];
const LONG = 110; // letters that may need more lines than a row shows
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** A long text cut to a few lines, opened in place. */
function clamped(text, className, long) {
  const words = h('p', { class: className }, text);
  if (!long) return [words];
  words.classList.add('is-cut');
  const more = h('button', {
    type: 'button', class: 'ag-link-btn', 'aria-expanded': 'false',
    onclick: (e) => {
      const open = !words.classList.toggle('is-cut');
      e.currentTarget.setAttribute('aria-expanded', String(open));
      e.currentTarget.textContent = open ? 'Show less' : 'Read all';
    },
  }, 'Read all');
  // Only where something is really cut.
  requestAnimationFrame(() => { if (words.isConnected && words.scrollHeight <= words.clientHeight + 2) more.remove(); });
  return [words, more];
}

const row = (t) => h('div', { class: `bb-row is-${t.source}` },
  h('dt', {}, h('i', { 'aria-hidden': 'true' }), t.title, h('span', { class: 'bb-from' }, t.source === 'assumed' ? 'Assumed' : h('span', { class: 'bb-hidden' }, SOURCES[t.source]?.label ?? t.source))),
  h('dd', {}, clamped(t.value || 'Not settled yet', 'bb-value', t.value.length > LONG)));

/** What a part shows under its name in the rail. */
const noteOf = (counts, filter) => {
  if (filter !== 'all') return `${counts[filter] ?? 0} of ${counts.total}`;
  return counts.open ? `${counts.open} open` : counts.assumed ? `${counts.assumed} assumed` : 'All from you';
};

export function briefBoard(c, state) {
  const counts = topicCounts(c.brief);
  const all = briefSections(c.brief, c.topicTitles);
  const ids = all.map(({ id }) => id);
  const kinds = KINDS.filter((k) => counts[k] > 0);
  const stations = all.filter((p) => p.code);
  const wholeName = stations.length === 1 ? 'The setup' : 'The whole line';

  const filters = h('div', { class: 'bb-filters', role: 'group', 'aria-label': 'Show values by where they came from' });
  const rail = h('div', { class: 'bf-rail', role: 'tablist', 'aria-label': 'The parts of the brief' });
  const board = h('div', { class: 'bb-board', id: 'bf-board', role: 'tabpanel' });
  const [putFilters, putRail, putBoard] = [filters, rail, board].map(slot);

  const show = (id, { focus = false } = {}) => {
    state.briefPart = id;
    update();
    const at = rail.querySelector(`[data-node="${id}"]`);
    if (focus) at?.focus({ preventScroll: true });
    const box = rail.parentElement;
    if (at && box.scrollWidth > box.clientWidth) box.scrollLeft += at.getBoundingClientRect().left - box.getBoundingClientRect().left - (box.clientWidth - at.offsetWidth) / 2;
  };
  rail.addEventListener('keydown', (event) => {
    const at = ids.indexOf(state.briefPart);
    const next = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: ids.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    show(ids[(next + ids.length) % ids.length], { focus: true });
  });

  function update() {
    if (!kinds.includes(state.briefFilter)) state.briefFilter = 'all';
    if (!ids.includes(state.briefPart)) [state.briefPart] = ids;
    const { briefFilter: filter, briefPart: picked } = state;

    putFilters(filter, () => ['all', ...kinds].map((k) => h('button', {
      type: 'button', class: `bb-filter is-${k}`, 'aria-pressed': String(filter === k),
      onclick: (e) => {
        state.briefFilter = k;
        update();
        filters.querySelector(`.is-${k}`)?.focus({ preventScroll: true });
        e.preventDefault();
      },
    }, k !== 'all' && h('i', { 'aria-hidden': 'true' }), k === 'all' ? 'Everything' : SOURCES[k].label, h('b', {}, String(k === 'all' ? counts.total : counts[k])))));

    const node = (p) => ({ key: p.id, code: p.code, kind: p.code ? 'station' : 'line', joins: stations.length, name: p.code ? p.stationName ?? p.name : 'Product, layout and belts', state: 'fact', note: noteOf(p.counts, filter) });
    const line = all.filter((p) => !p.code);
    putRail(`${picked}:${filter}`, () => [
      line.length > 0 && tray({ kind: 'line', title: wholeName, places: line.map(node), state: 'fact' }, picked, show),
      stations.length > 0 && tray({ kind: 'station', title: stations.length === 1 ? 'The station' : 'Stations', places: stations.map(node), state: 'fact', count: stations.length > 1 ? String(stations.length) : null }, picked, show),
    ]);

    board.setAttribute('aria-labelledby', `bf-tab-${picked}`);
    putBoard(`${picked}:${filter}`, () => {
      const about = all.find(({ id }) => id === picked);
      const part = filter === 'all' ? about : briefSections(c.brief, c.topicTitles, filter).find(({ id }) => id === picked);
      const next = all[ids.indexOf(picked) + 1];
      return h('div', { class: `bb-part${about.code ? '' : ' is-whole'}` },
        h('header', {},
          h('h2', {}, about.code && h('span', { class: 'bb-code' }, about.code), about.code ? about.stationName ?? about.name : wholeName),
          h('p', {}, about.code ? 'Only about this station' : `What ${stations.length === 1 ? 'the station makes and where it stands' : `${stations.length === 2 ? 'both' : `all ${stations.length}`} stations share`}`)),
        part
          ? h('div', { class: 'bb-columns' }, part.groups.map((group) => h('section', { class: `bb-group is-${group.id}` },
            h('h3', {}, icon(group.icon, 16), group.name),
            h('dl', {}, group.items.map(row)))))
          : h('p', { class: 'bb-none' }, `Nothing here is marked “${SOURCES[filter].label}”.`),
        next && h('footer', {}, h('button', { type: 'button', class: 'ag-btn is-small', onclick: () => { show(next.id); rail.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } }, `Next: ${[next.code, next.stationName ?? next.name].filter(Boolean).join(' ')}`, icon('arrow-right', 14))));
    });
  }
  update();

  const conflicts = (c.brief?.conflicts ?? []).filter((x) => !x.resolved);
  const notes = c.brief?.notes ?? [];
  const request = (c.log[0]?.user ?? '').trim();
  return h('div', { class: 'bb' },
    conflicts.length > 0 && h('div', { class: 'ag-banner' }, icon('triangle-alert', 16), h('div', {}, conflicts.map((x) => h('p', {}, x.text)))),
    h('div', { class: 'bb-top' },
      filters,
      counts.assumed > 0 && h('p', {}, `${plural(counts.assumed, 'value')} assumed by the Clarifier: check those first.`)),
    h('article', { class: 'bf' }, h('div', { class: 'bf-belt' }, rail), board),
    h('div', { class: `bb-more${notes.length ? '' : ' is-one'}` },
      h('section', {}, h('h2', {}, icon('message-square-reply', 16), 'What you wrote'), clamped(request, 'bb-words', request.length > 200)),
      notes.length > 0 && h('section', {}, h('h2', {}, icon('lightbulb', 16), 'Worth knowing'), h('ul', {}, notes.map((n) => h('li', {}, n))))));
}
