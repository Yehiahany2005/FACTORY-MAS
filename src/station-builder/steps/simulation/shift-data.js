// Whole shifts minute by minute, as the server plays them (GET …/sim/shift): for the 3D view and for the
// output line on Compare. A shift loaded once is kept, so moving between the two doesn't run it again.
import { api } from '../../common/api.js';
import { stationStates } from '../../../sim/shiftStates.js';
import { markersOf } from './theatre-model.js';

const KEPT = 10;
const cache = new Map();

/** `run`: what the shift was run on (runOf); a change of settings or version is another run. */
export function shiftOf(run, scenario, seed, stations) {
  const key = `${run}:${scenario}:${seed}`;
  if (!cache.has(key)) {
    const build = run.split(':')[0];
    const promise = api(`/builds/${encodeURIComponent(build)}/sim/shift?scenario=${encodeURIComponent(scenario)}&seed=${seed}`)
      .then((shift) => ({ ...shift, key, states: stationStates(shift.log), markers: markersOf(shift.timeline, stations) }));
    promise.catch(() => cache.delete(key));
    cache.set(key, promise);
    while (cache.size > KEPT) cache.delete(cache.keys().next().value);
  }
  return cache.get(key);
}

export const runOf = (build, sim) => `${build.id}:${sim.line}:${sim.rev}`;
