import { cycleStation, defineStation, words } from '../../../kit/StationManifest.js';

export default defineStation({
  id: 'bmx-bike-line-sonnet-v3-st4',
  name: 'ST4 · Parts assembly (bmx-bike-line-sonnet-v3-st4) (version 3)',
  type: 'Four benches, each with a fitting arm and a nutrunner arm, fit the parts to a painted BMX frame',
  description: 'A painted frame, blue or red as painted, arrives on its hook and turns off the rail over a free bench. The hook lowers it into the stand, whose jaws hold it. The fitting arm places wheels, chain, pedals, brakes, seat and handlebar and holds each one while the nutrunner arm tightens it. The same hook lifts the finished bike out. Four benches work side by side.',
  async create({ scene, renderer, cameraManager, controls }) {
    const { PartsAssemblyStation } = await import('./PartsAssemblyStation.js');
    return cycleStation(new PartsAssemblyStation({ scene, renderer, cameraManager, controls }));
  },
  fields: [
    ['Process State', (s) => words(s.state)],
    ['Current Step', (s) => s.step],
    ['Unit', (s) => s.unit],
    ['Hook', (s) => s.hook],
    ['Fitting Arm', (s) => s.robot],
    ['Gripper', (s) => s.gripper],
    ['Nutrunner', (s) => s.driver],
    ['Parts Fitted', (s) => `${s.installed} / ${s.total}`],
    ['Bench 1', (s) => s.bench1],
    ['Bench 2', (s) => s.bench2],
    ['Bench 3', (s) => s.bench3],
    ['Bench 4', (s) => s.bench4],
    ['Bikes Completed', (s) => s.completed],
  ],
});
