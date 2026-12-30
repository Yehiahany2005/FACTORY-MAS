import { cycleStation, defineStation, words } from '../../../kit/StationManifest.js';

export default defineStation({
  id: 'rim-line-sonnet-edited-st1',
  name: 'ST1 · Machining (rim-line-sonnet-edited-st1) (edited)',
  type: 'Six-axis arm loads a CNC that faces a cast rim and drills 5 bolt holes',
  description: 'A cast aluminium rim rides in and stops at a pin. A six-axis arm lifts it by the centre bore into a CNC cell, which cuts the surface smooth and drills five bolt holes; the arm then sets the shiny rim on the outgoing belt.',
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
