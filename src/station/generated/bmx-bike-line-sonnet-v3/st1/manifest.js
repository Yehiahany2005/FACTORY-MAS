import { cycleStation, defineStation, words } from '../../../kit/StationManifest.js';

export default defineStation({
  id: 'bmx-bike-line-sonnet-v3-st1',
  name: 'ST1 · Tube cutting (bmx-bike-line-sonnet-v3-st1) (version 3)',
  type: 'BMX line station 1: a mitre saw cuts long tubes, a SCARA lays the set in a tray',
  description: 'First station of the BMX bike line. An empty tray is pushed out of a magazine onto the belt. A mitre saw cuts two long silver steel tubes into ten short tubes with 30° ends, which collect on a table. A pick arm lays them flat in the tray, and the tray leaves to welding.',
  async create({ scene, renderer, cameraManager, controls }) {
    const { TubeCuttingStation } = await import('./TubeCuttingStation.js');
    return cycleStation(new TubeCuttingStation({ scene, renderer, cameraManager, controls }));
  },
  fields: [
    ['Process State', (s) => words(s.state)],
    ['Current Step', (s) => s.step],
    ['Unit', (s) => s.unit],
    ['Belt', (s) => s.belt],
    ['Saw', (s) => s.saw],
    ['Pick Arm', (s) => s.robot],
    ['Gripper', (s) => s.gripper],
    ['Tubes Cut', (s) => `${s.cuts} / ${s.setTotal}`],
    ['Tubes in Tray', (s) => `${s.placed} / ${s.setTotal}`],
    ['Trays Completed', (s) => s.completed],
    ['Machine Cycles', (s) => s.cycles],
  ],
});
