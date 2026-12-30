import { cycleStation, defineStation, words } from '../../../kit/StationManifest.js';

export default defineStation({
  id: 'bmx-bike-line-sonnet-st4',
  name: 'ST4 · Parts assembly (bmx-bike-line-sonnet-st4)',
  type: 'Four benches with six-axis arms fit the parts to a painted BMX frame',
  description: 'A painted frame arrives on the overhead hook and stops over a free bench. The bench arm lowers it onto a stand, fits wheels, pedals, chain, brakes, seat and handlebar with timed tightening, and hangs the finished bike back on the hook. Four benches work side by side.',
  async create({ scene, renderer, cameraManager, controls }) {
    const { PartsAssemblyStation } = await import('./PartsAssemblyStation.js');
    return cycleStation(new PartsAssemblyStation({ scene, renderer, cameraManager, controls }));
  },
  fields: [
    ['Process State', (s) => words(s.state)],
    ['Current Step', (s) => s.step],
    ['Unit', (s) => s.unit],
    ['Hook', (s) => s.hook],
    ['Arm', (s) => s.robot],
    ['Gripper', (s) => s.gripper],
    ['Parts Fitted', (s) => `${s.installed} / ${s.total}`],
    ['Bench 1', (s) => s.bench1],
    ['Bench 2', (s) => s.bench2],
    ['Bench 3', (s) => s.bench3],
    ['Bench 4', (s) => s.bench4],
    ['Bikes Completed', (s) => s.completed],
  ],
});
