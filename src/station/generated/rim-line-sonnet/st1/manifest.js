import { cycleStation, defineStation, words } from '../../../kit/StationManifest.js';

export default defineStation({
  id: 'rim-line-sonnet-st1',
  name: 'ST1 · Machining (rim-line-sonnet-st1)',
  type: 'Rim line, station 1: a six-axis arm loads a CNC that cuts and drills the rim',
  description: 'A six-axis arm lifts each cast rim off the infeed belt by its centre bore and sets it on the CNC table. The door closes, the CNC cuts the surface smooth and drills 5 bolt holes, then the arm puts the shiny silver rim on the outgoing belt.',
  async create({ scene, renderer, cameraManager, controls }) {
    const { MachiningStation } = await import('./MachiningStation.js');
    return cycleStation(new MachiningStation({ scene, renderer, cameraManager, controls }));
  },
  fields: [
    ['Process State', (s) => words(s.state)],
    ['Current Step', (s) => s.step],
    ['Unit', (s) => s.unit],
    ['Belt', (s) => s.conveyor],
    ['Arm', (s) => s.arm],
    ['Gripper', (s) => s.gripper],
    ['CNC Door', (s) => s.door],
    ['CNC', (s) => s.cnc],
    ['Rim Surface', (s) => s.surface],
    ['Bolt Holes', (s) => `${s.holes} / ${s.holesTotal}`],
    ['Rims Completed', (s) => s.completed],
    ['Machine Cycles', (s) => s.cycles],
  ],
});
