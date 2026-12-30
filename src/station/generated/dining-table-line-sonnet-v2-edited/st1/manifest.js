import { cycleStation, defineStation, words } from '../../../kit/StationManifest.js';

export default defineStation({
  id: 'dining-table-line-sonnet-v2-edited-st1',
  name: 'ST1 · Tabletop preparation (dining-table-line-sonnet-v2-edited-st1) (edited)',
  type: 'Gantry drills a mounting hole in the middle of an oak tabletop',
  description: 'A table rolls in on a roller conveyor, stops against a pin and is held by two side clamps while a Cartesian gantry with a dust-hooded drill head drills one hole in the middle. Then the clamps open and the table leaves.',
  async create({ scene, renderer, cameraManager, controls }) {
    const { St1Station } = await import('./St1Station.js');
    return cycleStation(new St1Station({ scene, renderer, cameraManager, controls }));
  },
  fields: [
    ['Process State', (s) => words(s.state)],
    ['Current Step', (s) => s.step],
    ['Table', (s) => s.unit],
    ['Conveyor', (s) => s.conveyor],
    ['Side Clamps', (s) => s.clamp],
    ['Drill', (s) => s.drill],
    ['Holes Drilled', (s) => `${s.holes} / ${s.holeTotal}`],
    ['Tables Completed', (s) => s.completed],
  ],
});
