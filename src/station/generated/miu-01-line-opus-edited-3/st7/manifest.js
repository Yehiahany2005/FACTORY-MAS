// src/station/generated/miu-01-line-opus-edited-3/st7/manifest.js
import { cycleStation, defineStation, words } from '../../../kit/StationManifest.js';

export default defineStation({
  id: 'miu-01-line-opus-edited-3-st7',
  name: 'ST7 · Pallet transport (miu-01-line-opus-edited-3-st7) (edited 3)',
  type: 'MIU 01 line: wrapped pallets carried to storage with a manual pallet jack',
  description: 'One worker takes each wrapped pallet from the ST6 out-stand with a manual pallet jack, drives it 11.7 m along the marked aisle to the ST8 drop place, sets it down, backs out and walks the empty jack back in a side lane. One trip takes 300 s.',
  async create({ scene, renderer, cameraManager, controls }) {
    const { PalletTransportStation } = await import('./PalletTransportStation.js');
    return cycleStation(new PalletTransportStation({ scene, renderer, cameraManager, controls }));
  },
  fields: [
    ['Process State', (s) => words(s.state)],
    ['Current Step', (s) => s.step],
    ['Unit', (s) => s.unit],
    ['Jack', (s) => s.jack],
    ['Jack Load', (s) => s.load],
    ['Pallets Waiting', (s) => s.waiting],
    ['Trips Done', (s) => s.completed],
  ],
});
