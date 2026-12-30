import { ApiUnavailable, api } from '../station-builder/common/api.js';

/*
 * The part editor's side of the agent server (npm run agent, agent/server/): what it knows of a
 * line, and the user's actions on it. Every answer but save's is the line as it now stands:
 *   { folder, edits, stations, job, crew }   (agent/editor/editor.mjs, view())
 */
const at = (line, action = '') => `/lines/${encodeURIComponent(line)}${action && `/${action}`}`;

/** The line from the server, or { offline: why } when there is none to ask. */
export async function openLine(line) {
  try {
    return await api(at(line));
  } catch (error) {
    if (error instanceof ApiUnavailable) return { offline: 'The editor agent is not running. Start it with npm run agent, then open it again.' };
    if (error.status === 404) return { offline: 'The agent server is an older one. Stop it and start npm run agent again, then open it again.' };
    throw error;
  }
}

/** The editor's way to the server for one finished line, by its name. */
export const lineApi = {
  open: openLine,
  state: (line) => api(at(line)),
  act: (line, action, body = {}) => api(at(line, action), { method: 'POST', body }),
};

/**
 * The same for the line of a build, while it is built and after (agent/server/build-look.mjs).
 * `version()`: the version of the finished line to look at, or null for the one in use.
 */
export function buildApi(id, version = () => null) {
  const path = `/builds/${encodeURIComponent(id)}/look`;
  const read = () => api(version() ? `${path}?version=${version()}` : path);
  return {
    open: read,
    state: read,
    act: (_, action, body = {}) => api(`${path}/${action}`, { method: 'POST', body }),
  };
}

const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/** Resolves once the dev server lists a line that was just saved (it looks for new files itself). */
export async function listed(line, { tries = 40 } = {}) {
  for (let i = 0; i < tries; i += 1) {
    const registry = await fetch('/src/station/registry.js', { cache: 'no-store' }).then((answer) => answer.text()).catch(() => '');
    if (registry.includes(`/${line}/line/manifest.js`)) return true;
    await pause(500);
  }
  return false;
}
