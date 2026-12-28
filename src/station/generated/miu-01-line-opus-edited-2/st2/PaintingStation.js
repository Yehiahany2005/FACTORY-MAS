// src/station/generated/miu-01-line-opus-edited-2/st2/PaintingStation.js
import { StationController } from '../../../kit/StationController.js';
import { buildPainting } from './PaintingEquipment.js';
import { PaintingCycle } from './PaintingCycle.js';

/** ST2 · Painting: the kit's standard station controller around this station's parts and cycle. */
export class PaintingStation extends StationController {
  constructor(options) {
    super({
      ...options,
      buildParts: () => buildPainting(),
      createCycle: (parts, onUpdate) => new PaintingCycle({ parts, onUpdate }),
    });
  }
}
