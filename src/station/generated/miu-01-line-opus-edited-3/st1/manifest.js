// src/station/generated/miu-01-line-opus-edited-3/st1/manifest.js
import { cycleStation, defineStation, words } from '../../../kit/StationManifest.js';

export default defineStation({
  id: 'miu-01-line-opus-edited-3-st1',
  name: 'ST1 · Molding (miu-01-line-opus-edited-3-st1) (edited 3)',
  type: 'Injection-molding machine and take-out SCARA: one gray toy car body every 40 s',
  description: 'Station 1 of the MIU 01 toy car line. The injection-molding machine closes its mould, injects and cools the plastic, and opens, pushing a plain matte gray car body onto the ejector tray. A small SCARA lifts the body onto the outfeed belt, which carries it to the output end towards Painting.',
  async create({ scene, renderer, cameraManager, controls }) {
    const { MoldingStation } = await import('./MoldingStation.js');
    return cycleStation(new MoldingStation({ scene, renderer, cameraManager, controls }));
  },
  fields: [
    ['Process State', (s) => words(s.state)],
    ['Current Step', (s) => s.step],
    ['Unit', (s) => s.unit],
    ['Mould', (s) => s.mould],
    ['SCARA', (s) => s.robot],
    ['Gripper', (s) => s.gripper],
    ['Bodies Made', (s) => s.completed],
    ['Machine Cycles', (s) => s.cycles],
  ],
});
