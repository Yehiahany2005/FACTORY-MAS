import { StationController } from '../../../kit/StationController.js';
import { buildSt3 } from './St3Equipment.js';
import { St3Cycle } from './St3Cycle.js';

/** The station controller: the kit gives the standard interface. */
export class St3Station extends StationController {
  constructor(options) {
    super({
      ...options,
      buildParts: () => buildSt3(),
      createCycle: (parts, onUpdate) => new St3Cycle({ parts, onUpdate }),
    });
  }
}
