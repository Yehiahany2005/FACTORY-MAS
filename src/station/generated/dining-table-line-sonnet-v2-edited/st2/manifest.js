import { cycleStation, defineStation, words } from '../../../kit/StationManifest.js';

export default defineStation({
  id: 'dining-table-line-sonnet-v2-edited-st2',
  name: 'ST2 · Leg assembly (dining-table-line-sonnet-v2-edited-st2) (edited)',
  type: 'A six-axis arm fits a wide-base leg into an upside-down table, a cradle flips it upright',
  description: 'A drilled, upside-down tabletop rolls in on a roller conveyor and stops. A six-axis arm takes a wide-base oak leg from a rack and slides it into the middle hole. A flip cradle clamps the table end, lifts it, turns it 180 degrees, lowers it and releases it, and the upright table rolls out.',
  async create({ scene, renderer, cameraManager, controls }) {
    const { LegAssemblyStation } = await import('./LegAssemblyStation.js');
    return cycleStation(new LegAssemblyStation({ scene, renderer, cameraManager, controls }));
  },
  fields: [
    ['Process State', (s) => words(s.state)],
    ['Current Step', (s) => s.step],
    ['Unit', (s) => s.unit],
    ['Conveyor', (s) => s.conveyor],
    ['Arm', (s) => s.robot],
    ['Gripper', (s) => s.gripper],
    ['Cradle', (s) => s.cradle],
    ['Legs Fitted', (s) => `${s.legs} / ${s.legTotal}`],
    ['Tables Completed', (s) => s.completed],
  ],
});
