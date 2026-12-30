import { StationController } from '../../../kit/StationController.js';
import { buildWelding } from './St2Equipment.js';
import { WeldingCycle } from './St2Cycle.js';

/** ST2 · Frame welding: the kit's controller with this station's parts and cycle. */
export class WeldingStation extends StationController {
  constructor(options) {
    super({
      ...options,
      buildParts: () => buildWelding(),
      createCycle: (parts, onUpdate) => new WeldingCycle({ parts, onUpdate }),
    });
  }
}
