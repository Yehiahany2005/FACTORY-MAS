import { cycleStation, defineStation, words } from '../../../kit/StationManifest.js';

export default defineStation({
  id: 'bmx-bike-line-sonnet-st2',
  name: 'ST2 · Frame welding (bmx-bike-line-sonnet-st2)',
  type: 'Three six-axis arms weld tube sets into BMX frames and hang them on a hook conveyor',
  description: 'Tube trays arrive on the belt. Three weld robots each load six tubes into their own jig, weld six joints and hang the silver frame on the overhead hook conveyor, staggered so a frame leaves every 150 s.',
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
