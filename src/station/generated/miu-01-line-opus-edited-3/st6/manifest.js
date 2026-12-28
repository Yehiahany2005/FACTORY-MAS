// src/station/generated/miu-01-line-opus-edited-3/st6/manifest.js
import { cycleStation, defineStation, words } from '../../../kit/StationManifest.js';

export default defineStation({
  id: 'miu-01-line-opus-edited-3-st6',
  name: 'ST6 · Palletizing (miu-01-line-opus-edited-3-st6) (edited 3)',
  type: 'Six-axis arm stacks 16 cartons on a pallet; turntable wrapper stretch-wraps the load',
  description: 'Cartons queue at the end stop of the 0.9 m belt. When 16 are there, an empty euro pallet is pushed from the magazine onto the roller conveyor, a six-axis arm stacks the cartons in one 4×4 layer, the pallet rolls onto the turntable wrapper, the load is stretch-wrapped, turned and released to the out-stand.',
  async create({ scene, renderer, cameraManager, controls }) {
    const { PalletizingStation } = await import('./PalletizingStation.js');
    return cycleStation(new PalletizingStation({ scene, renderer, cameraManager, controls }));
  },
  fields: [
    ['Process State', (s) => words(s.state)],
    ['Current Step', (s) => s.step],
    ['Pallet', (s) => s.unit],
    ['Arm', (s) => s.robot],
    ['Cartons on Pallet', (s) => `${s.cartons} / ${s.cartonTotal}`],
    ['Wrapper', (s) => s.wrap],
    ['Pallets Done', (s) => s.completed],
  ],
});
