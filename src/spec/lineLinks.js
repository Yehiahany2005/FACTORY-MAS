/*
 * Are a line's stations joined into one chain? The one check for the documents
 * (validateLineSpec.js), the simulation (agent/sim/params.mjs, python.mjs) and the 3D line
 * (src/station/kit/Line.js), so a link one of them refuses is refused by all. Plain code.
 *
 *   linkProblems({ stations, links }) → [{ kind, message, fix }]      empty when the chain is whole
 *
 *   stations   in line order: [{ id, code?, takes?, gives? }]; the stages are compared when both
 *              ends of a link say them
 *   links      the belts: [{ from, to }], station ids
 *
 * kind: 'unknown' (a link to a station the line doesn't have), 'loop', 'duplicate' (the same link
 * twice, or two links out of or into one station), 'missing' (two neighbours nothing joins),
 * 'order' (a link that skips or goes back), 'stage' (the next station takes another stage).
 */

/** What to do about each kind. */
const FIXES = {
  unknown: 'name a station of this line',
  loop: 'let each station hand on to the next one only, and the last one to none',
  duplicate: 'keep one belt between two stations',
  missing: 'add the belt that joins them',
  order: 'join each station to the one right after it',
  stage: 'let the first give what the second takes',
};

export function linkProblems({ stations, links }) {
  const problems = [];
  const add = (kind, message) => problems.push({ kind, message, fix: FIXES[kind] });
  const at = new Map(stations.map((station, index) => [station.id, index]));
  const name = (id) => stations[at.get(id)]?.code ?? id;

  const known = links.filter(({ from, to }) => {
    const lost = [from, to].filter((id) => !at.has(id));
    lost.forEach((id) => add('unknown', `the link ${name(from)} → ${name(to)} names '${id}', which is not a station of this line`));
    return !lost.length;
  });

  const seen = new Set();
  const single = known.filter(({ from, to }) => {
    const key = `${from} ${to}`;
    if (seen.has(key)) add('duplicate', `${name(from)} → ${name(to)} is there twice; two stations are joined by one belt`);
    return !seen.has(key) && seen.add(key);
  });
  ['from', 'to'].forEach((end) => stations.forEach(({ id }) => {
    const mine = single.filter((link) => link[end] === id);
    if (mine.length > 1) add('duplicate', `${name(id)} has ${mine.length} links ${end === 'from' ? 'out' : 'in'} (${mine.map((link) => name(link[end === 'from' ? 'to' : 'from'])).join(', ')}); a station has one`);
  }));

  // A loop: following the links from a station comes back to it.
  const next = new Map(single.map(({ from, to }) => [from, to]));
  const inLoop = new Set();
  stations.forEach(({ id }) => {
    const path = [id];
    for (let to = next.get(id); to !== undefined && !inLoop.has(to) && path.length <= stations.length; to = next.get(to)) {
      if (to === id) {
        path.forEach((station) => inLoop.add(station));
        add('loop', `${[...path, id].map(name).join(' → ')} is a loop: a product would never leave the line`);
        break;
      }
      path.push(to);
    }
  });

  stations.slice(1).forEach((station, i) => {
    const before = stations[i];
    if (!single.some(({ from, to }) => from === before.id && to === station.id)) add('missing', `nothing joins ${name(before.id)} to ${name(station.id)}`);
  });
  single.forEach(({ from, to }) => {
    if (inLoop.has(from) && inLoop.has(to)) return;
    if (at.get(to) !== at.get(from) + 1) add('order', `${name(from)} → ${name(to)} ${at.get(to) > at.get(from) ? 'skips the stations between them' : 'goes back up the line'}`);
    const { gives } = stations[at.get(from)];
    const { takes } = stations[at.get(to)];
    if (gives && takes && gives !== takes) add('stage', `${name(from)} gives '${gives}', but ${name(to)} takes '${takes}'`);
  });
  return problems;
}

/** The links a line's order means: each station to the next. */
export const chainOf = (stations) => stations.slice(1).map((station, i) => ({ from: stations[i].id, to: station.id }));
