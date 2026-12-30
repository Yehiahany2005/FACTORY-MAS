import { cycleStation, defineStation, words } from '../../../kit/StationManifest.js';

export default defineStation({
  id: 'rim-line-sonnet-edited-st2',
  name: 'ST2 · Painting (rim-line-sonnet-edited-st2) (edited)',
  type: 'Spray booth with turntable, six-axis painting robot, camera check and reject pusher',
  description: 'A machined rim rides into a closed glass-fronted booth, is clamped on a turntable and sprayed glossy black in two passes by a six-axis arm, dries, and is checked by a camera. Good rims leave on the belt; bad ones are pushed onto the reject table.',
  async create({ scene, renderer, cameraManager, controls }) {
    const { RimPaintingStation } = await import('./RimPaintingStation.js');
    return cycleStation(new RimPaintingStation({ scene, renderer, cameraManager, controls }));
  },
  fields: [
    ['Process State', (s) => words(s.state)],
    ['Current Step', (s) => s.step],
    ['Unit', (s) => s.unit],
    ['Conveyor', (s) => s.conveyor],
    ['Booth Doors', (s) => s.door],
    ['Turntable', (s) => s.turntable],
    ['Painting Robot', (s) => s.robot],
    ['Camera', (s) => s.camera],
    ['Spray Passes', (s) => `${s.passes} / ${s.passTotal}`],
    ['Good Rims', (s) => s.completed],
    ['Rejected Rims', (s) => s.rejects],
  ],
});
