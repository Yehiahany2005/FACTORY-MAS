import { cycleStation, defineStation, words } from '../../../kit/StationManifest.js';

export default defineStation({
  id: 'rim-line-sonnet-v5-st3',
  name: 'ST3 · Storage hut (rim-line-sonnet-v5-st3)',
  type: 'Rim line station 1: a hut with a magazine and a pusher that puts cast rims on a belt',
  description: 'A covered hut holds the cast rims. A pusher slides the bottom rim of the magazine stack onto a belt, the stack settles one rim down, and the belt carries the rim out through the opening in the hut wall to the output port.',
  async create({ scene, renderer, cameraManager, controls }) {
    const { St3Station } = await import('./St3Station.js');
    return cycleStation(new St3Station({ scene, renderer, cameraManager, controls }));
  },
  fields: [
    ['Process State', (s) => words(s.state)],
    ['Current Step', (s) => s.step],
    ['Unit', (s) => s.unit],
    ['Pusher', (s) => s.pusher],
    ['Belt', (s) => s.conveyor],
    ['Rim Pushed Out', (s) => `${s.pushed} / 1`],
    ['Units Completed', (s) => s.completed],
    ['Machine Cycles', (s) => s.cycles],
  ],
});
