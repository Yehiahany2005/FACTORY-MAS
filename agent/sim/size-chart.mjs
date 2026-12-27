/*
 * The run time against the size of a line, as an SVG for the report and the slides.
 *
 *   sizeChart(rows)  rows: scalability's [{ stations, exactSeconds, seedsSeconds }] → the SVG's text
 */
const INK = '#191919';
const QUIET = '#666666';
const GRID = '#e6e6e6';
const SERIES = [{ key: 'seedsSeconds', name: '30 random shifts', color: '#257de0' }, { key: 'exactSeconds', name: 'One exact shift', color: '#f47230' }];
const [WIDTH, HEIGHT] = [720, 380];
const PLOT = { left: 56, right: 548, top: 72, bottom: 316 };

export function sizeChart(rows) {
  const most = Math.max(...rows.flatMap((row) => SERIES.map(({ key }) => row[key])));
  const step = [1, 2, 5, 10, 20, 50, 100, 200, 500].find((size) => most / size <= 5) ?? 1000;
  const top = Math.ceil(most / step) * step;
  const [first, last] = [0, Math.max(...rows.map(({ stations }) => stations))];
  const x = (stations) => Number((PLOT.left + ((stations - first) / (last - first)) * (PLOT.right - PLOT.left)).toFixed(1));
  const y = (seconds) => Number((PLOT.bottom - (seconds / top) * (PLOT.bottom - PLOT.top)).toFixed(1));
  const text = (at, down, words, { size = 12, color = QUIET, anchor = 'start', weight = 400 } = {}) => `<text x="${at}" y="${down}" font-size="${size}" fill="${color}" text-anchor="${anchor}" font-weight="${weight}">${words}</text>`;
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);
  const lines = SERIES.map(({ key, name, color }) => {
    const points = rows.map((row) => [x(row.stations), y(row[key])]);
    const [endX, endY] = points.at(-1);
    return [
      `<polyline points="${points.map((point) => point.join(',')).join(' ')}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`,
      ...points.map(([cx, cy]) => `<circle cx="${cx}" cy="${cy}" r="4.5" fill="${color}" stroke="#ffffff" stroke-width="2"/>`),
      text(endX + 14, endY + 4, `${name}, ${rows.at(-1)[key].toFixed(1)} s`, { color: INK, size: 13 }),
    ].join('\n');
  });
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" font-family="Helvetica, Arial, sans-serif" role="img" aria-label="Seconds to run a line against its number of stations">`,
    `<rect width="${WIDTH}" height="${HEIGHT}" fill="#ffffff"/>`,
    text(PLOT.left, 28, 'Time to simulate a line, by its number of stations', { size: 16, color: INK, weight: 600 }),
    text(PLOT.left, 48, 'Seconds on one computer; synthetic lines made from the toy car line'),
    ...ticks.map((tick) => `<line x1="${PLOT.left}" x2="${PLOT.right}" y1="${y(tick)}" y2="${y(tick)}" stroke="${tick ? GRID : '#b3b3b3'}"/>\n${text(PLOT.left - 10, y(tick) + 4, tick, { anchor: 'end' })}`),
    ...rows.map(({ stations }) => text(x(stations), PLOT.bottom + 20, stations, { anchor: 'middle' })),
    text((PLOT.left + PLOT.right) / 2, PLOT.bottom + 44, 'Stations', { anchor: 'middle' }),
    ...lines, '</svg>', '',
  ].join('\n');
}
