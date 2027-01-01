// Looks that were kept in the Editor Agent and are not saved yet: they wait on Compare, the only place where a
// version is saved. Noted for this browser tab, so they are still there after the page moved to another step or
// was loaded again. The edits themselves are the server's (agent/server/build-look.mjs).
const STORE = 'twingen.waitingLooks';
/** Asks the Simulation step to open on Compare (sim-view.js reads it on arrival). */
const OPEN_TAB = 'twingen.agent.simTab';

/** `looks`: { edits: [what was asked], before, after (where the line's files are), scene }, or null for none. */
export function noteLooks(build, looks) {
  try {
    if (looks?.edits.length) sessionStorage.setItem(STORE, JSON.stringify({ build, ...looks }));
    else if (waitingLooks(build)) sessionStorage.removeItem(STORE);
  } catch { /* private mode: the Editor Agent still has them */ }
}

export function waitingLooks(build) {
  try {
    const looks = JSON.parse(sessionStorage.getItem(STORE));
    return looks?.build === build ? looks : null;
  } catch { return null; }
}

/** From any step to Compare. */
export function openCompare() {
  sessionStorage.setItem(OPEN_TAB, 'compare');
  location.hash = '#/simulation';
}
