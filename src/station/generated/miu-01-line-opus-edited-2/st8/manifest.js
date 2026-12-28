// src/station/generated/miu-01-line-opus-edited-2/st8/manifest.js
import { cycleStation, defineStation, words } from '../../../kit/StationManifest.js';

export default defineStation({
  id: 'miu-01-line-opus-edited-2-st8',
  name: 'ST8 · Storage area (miu-01-line-opus-edited-2-st8) (edited 2)',
  type: 'Marked floor storage: a pallet jack sets each wrapped pallet in one of 8 places',
  description: 'The end of the MIU 01 toy car line. A pallet jack brings each wrapped pallet of 64 cars along the front aisle, sets it down in the next free marked place (back row first, then the front row) and drives back. Pallets stay until the end of the shift; when all 8 places are taken the station shows FULL.',
  async create({ scene, renderer, cameraManager, controls }) {
    const { StorageStation } = await import('./StorageStation.js');
    return cycleStation(new StorageStation({ scene, renderer, cameraManager, controls }));
  },
  fields: [
    ['Process State', (s) => words(s.state)],
    ['Current Step', (s) => s.step],
    ['Unit', (s) => s.unit],
    ['Pallet Jack', (s) => s.jack],
    ['Pallets Stored', (s) => `${s.completed} / ${s.places}`],
    ['Free Places', (s) => s.free],
    ['Cars Stored', (s) => s.cars],
  ],
});
