import { cycleStation, defineStation, words } from '../../../kit/StationManifest.js';

export default defineStation({
  id: 'bmx-bike-line-sonnet-v3-st5',
  name: 'ST5 · Brake testing (bmx-bike-line-sonnet-v3-st5) (version 3)',
  type: 'BMX line station 5: hoist, roller test stand and brake squeezers',
  description: 'The finished bike, blue or red as painted, arrives on its overhead hook and is lowered by it onto four rollers; the empty hook runs on to the hook return. The rollers spin both wheels to test speed, the front and then the rear brake are squeezed until the wheel stops, a green light shows and a worker rolls the bike out to storage.',
  async create({ scene, renderer, cameraManager, controls }) {
    const { BrakeTestStation } = await import('./BrakeTestStation.js');
    return cycleStation(new BrakeTestStation({ scene, renderer, cameraManager, controls }));
  },
  fields: [
    ['Process State', (s) => words(s.state)],
    ['Current Step', (s) => s.step],
    ['Unit', (s) => s.unit],
    ['Hoist', (s) => s.hoist],
    ['Rollers', (s) => s.rollers],
    ['Brake Squeezers', (s) => s.brake],
    ['Green Light', (s) => s.lamp],
    ['Wheel Speed', (s) => `${s.wheelRpm} rpm`],
    ['Brakes Tested', (s) => `${s.brakes} / ${s.brakeTotal}`],
    ['Bikes Tested', (s) => s.completed],
    ['Machine Cycles', (s) => s.cycles],
  ],
});
