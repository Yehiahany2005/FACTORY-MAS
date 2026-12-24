import { StationController } from '../../../kit/StationController.js';
import { buildSt1 } from './St1Equipment.js';
import { St1Cycle } from './St1Cycle.js';

export class St1Station extends StationController {
  constructor(options) {
    super({
      ...options,
      buildParts: () => buildSt1(),
      createCycle: (parts, onUpdate) => new St1Cycle({ parts, onUpdate }),
    });
  }
}
