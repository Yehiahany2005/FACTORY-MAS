import { StationController } from '../../../kit/StationController.js';
import { buildPainting } from './PaintingEquipment.js';
import { PaintingCycle } from './PaintingCycle.js';

export class PaintingStation extends StationController {
  constructor(options) {
    super({
      ...options,
      buildParts: () => buildPainting(),
      createCycle: (parts, onUpdate) => new PaintingCycle({ parts, onUpdate }),
    });
  }
}
