import { cycleStation, defineStation, words } from '../../../kit/StationManifest.js';

export default defineStation({
  id: 'dining-table-line-sonnet-v2-edited-st3',
  name: 'ST3 · Painting and inspection (dining-table-line-sonnet-v2-edited-st3) (edited)',
  type: 'Spray booth, drying tunnel, camera check and reject diverter',
  description: 'Two six-axis arms spray the upright table dark walnut in an enclosed booth, a tunnel dries it for five cycles, a camera checks it and a diverter sends defects to a reject lane while good tables collect on the accumulation conveyor.',
  async create({ scene, renderer, cameraManager, controls }) {
    const { St3Station } = await import('./St3Station.js');
    return cycleStation(new St3Station({ scene, renderer, cameraManager, controls }));
  },
  fields: [
    ['Process State', (s) => words(s.state)],
    ['Current Step', (s) => s.step],
    ['Unit', (s) => s.unit],
    ['Conveyor', (s) => s.conveyor],
    ['Spray Guns', (s) => s.sprayGuns],
    ['Camera', (s) => s.camera],
    ['Diverter', (s) => s.diverter],
    ['Tables in Tunnel', (s) => `${s.inTunnel} / ${s.tunnelCapacity}`],
    ['Tables Painted', (s) => s.painted],
    ['Tables Passed', (s) => s.passed],
    ['Tables Rejected', (s) => s.rejected],
    ['Units Completed', (s) => s.completed],
    ['Machine Cycles', (s) => s.cycles],
  ],
});
