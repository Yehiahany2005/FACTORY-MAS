// The places of the simulation's workspace and the way between them. The page (sim-view.js) says how to
// go; every part of it only asks: goTo('compare'), see({ a: 'base', b: 'what-if-1' }).
//
//   Line       the line now: in 3D with its figures, station by station, and why it does as it does
//   Improve    change it yourself, ask the Analyst, or search for the best settings
//   Compare    configurations side by side, and the only place where a change is saved
// The 3D view over the whole window (theatre-room.js) opens from Line's own picture and wherever a result is shown.
export const PLACES = [
  ['line', 'route', 'Line'],
  ['improve', 'sparkles', 'Improve'],
  ['compare', 'git-compare-arrows', 'Compare'],
];
/** Beside them, quieter: what you need now and then. */
export const TOOLS = [
  ['versions', 'history', 'Versions'],
  ['settings', 'settings-2', 'Settings'],
];

const way = { go: () => {}, see: () => {}, edit: () => {} };
export const setWay = (next) => Object.assign(way, next);

/** Opens a place; `focus`: a selector to put the cursor in, or `at`: an id to bring into view. */
export const goTo = (place, options = {}) => way.go(place, options);
/** Opens the 3D view on a pair of configurations, a shift and a moment (sim-theatre.js show). */
export const see = (request = {}) => way.see(request);
/** Opens Line Edits, where a version is made in words and in 3D. */
export const editLine = (options) => way.edit(options);
