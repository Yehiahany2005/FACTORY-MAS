// src/station/generated/miu-01-line-opus-edited-2/st4/manifest.js
import { cycleStation, defineStation, words } from '../../../kit/StationManifest.js';

export default defineStation({
  id: 'miu-01-line-opus-edited-2-st4',
  name: 'ST4 · Boxing (miu-01-line-opus-edited-2-st4) (edited 2)',
  type: 'MIU 01 line, station 4: a SCARA boxes each toy car in a clear box',
  description: 'A finished MIU 01 car rides in on the belt and stops at the pick-up spot. A SCARA behind the belt sets a black base on the belt, places the car on it, lowers a clear cover over the car and presses it shut. After a camera check the belt carries the boxed car out.',
  async create({ scene, renderer, cameraManager, controls }) {
    const { BoxingStation } = await import('./BoxingStation.js');
    return cycleStation(new BoxingStation({ scene, renderer, cameraManager, controls }));
  },
  fields: [
    ['Process State', (s) => words(s.state)],
    ['Current Step', (s) => s.step],
    ['Unit', (s) => s.unit],
    ['Belt', (s) => s.conveyor],
    ['Robot', (s) => s.robot],
    ['Gripper', (s) => s.gripper],
    ['Parts Placed', (s) => `${s.fitted} / ${s.fitTotal}`],
    ['Cover', (s) => s.snap],
    ['Cars Boxed', (s) => s.completed],
  ],
});
