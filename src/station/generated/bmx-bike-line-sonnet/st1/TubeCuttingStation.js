import { StationController } from '../../../kit/StationController.js';
import { buildTubeCutting } from './TubeCuttingEquipment.js';
import { TubeCuttingCycle } from './TubeCuttingCycle.js';

export class TubeCuttingStation extends StationController {
  constructor(options) {
    super({
      ...options,
      buildParts: () => buildTubeCutting(),
      createCycle: (parts, onUpdate) => new TubeCuttingCycle({ parts, onUpdate }),
    });
  }
}
