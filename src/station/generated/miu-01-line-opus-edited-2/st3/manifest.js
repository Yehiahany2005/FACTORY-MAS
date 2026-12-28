// src/station/generated/miu-01-line-opus-edited-2/st3/manifest.js
import { cycleStation, defineStation, words } from '../../../kit/StationManifest.js';

export default defineStation({
  id: 'miu-01-line-opus-edited-2-st3',
  name: 'ST3 · Assembly (miu-01-line-opus-edited-2-st3) (edited 2)',
  type: 'MIU 01 line: a SCARA fits wheels, windows, lights and spoiler to each painted car',
  description: 'A painted MIU 01 car rides the belt to a locating fixture. After a vision check a SCARA robot fits the window insert, four wheels, four lights and the spoiler from five trays on the parts table, pressing each home. After a final check the finished car leaves on the belt, one car every 80 s.',
  async create({ scene, renderer, cameraManager, controls }) {
    const { AssemblyStation } = await import('./AssemblyStation.js');
    return cycleStation(new AssemblyStation({ scene, renderer, cameraManager, controls }));
  },
  fields: [
    ['Process State', (s) => words(s.state)],
    ['Current Step', (s) => s.step],
    ['Car', (s) => s.unit],
    ['Parts Placed', (s) => `${s.placed} / ${s.total}`],
    ['Wheels Fitted', (s) => `${s.wheels} / 4`],
    ['Lights Fitted', (s) => `${s.lights} / 4`],
    ['Cars Assembled', (s) => s.completed],
    ['Cars Scrapped', (s) => s.rejects],
  ],
});
