import { cycleStation, defineStation, words } from '../../../kit/StationManifest.js';

export default defineStation({
  id: 'bmx-bike-line-sonnet-v3-st3',
  name: 'ST3 · Painting (bmx-bike-line-sonnet-v3-st3) (version 3)',
  type: 'Spray booth paints the hanging BMX frame and fork glossy blue (booth A) or red (booth B), one side after the other',
  description: 'The bare welded frame arrives on the overhead hook and stops in the spray booth. A spray head sprays one side in four rows, the hook turns the frame 180°, the other side is sprayed, the frame dries and leaves on the hook, glossy blue in booth A and glossy red in booth B.',
  async create({ scene, renderer, cameraManager, controls }) {
    const { PaintingStation } = await import('./PaintingStation.js');
    return cycleStation(new PaintingStation({ scene, renderer, cameraManager, controls }));
  },
  fields: [
    ['Process State', (s) => words(s.state)],
    ['Current Step', (s) => s.step],
    ['Unit', (s) => s.unit],
    ['Hook', (s) => s.hook],
    ['Spray Head', (s) => s.head],
    ['Spray Side', (s) => `${s.pass} / ${s.passes}`],
    ['Paint Coverage', (s) => `${s.paint} %`],
    ['Units Completed', (s) => s.completed],
    ['Machine Cycles', (s) => s.cycles],
  ],
});
