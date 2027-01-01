import { cycleStation, defineStation, words } from '../../../kit/StationManifest.js';

export default defineStation({
  id: 'bmx-bike-line-sonnet-v2-st2',
  name: 'ST2 · Frame welding (bmx-bike-line-sonnet-v2-st2) (version 2)',
  type: 'Three cells: a SCARA loads the tubes into a fixture, a welding robot joins them, a hook lifts the frame out',
  description: 'Tube trays arrive on the belt. In each of three cells a SCARA lays the ten tubes into a fixture that clamps them, a six-axis robot welds six joints, the fixture stands the frame up and a hook of the overhead conveyor lifts it out, staggered so a frame leaves every 150 s.',
  async create({ scene, renderer, cameraManager, controls }) {
    const { WeldingStation } = await import('./WeldingStation.js');
    return cycleStation(new WeldingStation({ scene, renderer, cameraManager, controls }));
  },
  fields: [
    ['Process State', (s) => words(s.state)],
    ['Current Step', (s) => s.step],
    ['Unit', (s) => s.unit],
    ['Robot A', (s) => `${s.robotA} · ${s.framesA} frames`],
    ['Robot B', (s) => `${s.robotB} · ${s.framesB} frames`],
    ['Robot C', (s) => `${s.robotC} · ${s.framesC} frames`],
    ['Tubes Loaded', (s) => `${s.tubes} / ${s.tubeTotal}`],
    ['Joints Welded', (s) => `${s.joints} / ${s.jointTotal}`],
    ['Weld Arc', (s) => s.weld],
    ['Frames Completed', (s) => s.completed],
  ],
});
