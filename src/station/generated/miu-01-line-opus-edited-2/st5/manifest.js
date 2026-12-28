// src/station/generated/miu-01-line-opus-edited-2/st5/manifest.js
import { cycleStation, defineStation, words } from '../../../kit/StationManifest.js';

export default defineStation({
  id: 'miu-01-line-opus-edited-2-st5',
  name: 'ST5 · Carton packing (miu-01-line-opus-edited-2-st5) (edited 2)',
  type: 'Carton erector, packing gantry, flap folder and tape sealer',
  description: 'An erector builds a carton from a flat blank and pushes it onto the belt, an overhead gantry packs 4 boxed MIU 01 cars into it, 2 wide by 2 high, the flap folder closes the top and the tape sealer tapes it shut. One sealed carton leaves every 180 s.',
  async create({ scene, renderer, cameraManager, controls }) {
    const { CartonPackingStation } = await import('./CartonPackingStation.js');
    return cycleStation(new CartonPackingStation({ scene, renderer, cameraManager, controls }));
  },
  fields: [
    ['Process State', (s) => words(s.state)],
    ['Current Step', (s) => s.step],
    ['Unit', (s) => s.unit],
    ['Gantry', (s) => s.robot],
    ['Gripper', (s) => s.gripper],
    ['Boxes in Carton', (s) => `${s.boxes} / ${s.boxTotal}`],
    ['Carton Sealed', (s) => s.sealed],
    ['Cartons Done', (s) => s.completed],
  ],
});
