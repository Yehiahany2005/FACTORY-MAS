import { StationController } from '../../../kit/StationController.js';
import { buildPainting } from './RimPaintingEquipment.js';
import { RimPaintingCycle } from './RimPaintingCycle.js';

export class RimPaintingStation extends StationController {
  constructor(options) {
    super({
      ...options,
      buildParts: () => buildPainting(),
      createCycle: (parts, onUpdate) => new RimPaintingCycle({ parts, onUpdate }),
    });
  }
}
