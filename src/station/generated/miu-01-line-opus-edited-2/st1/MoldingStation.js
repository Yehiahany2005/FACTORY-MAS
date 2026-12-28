// src/station/generated/miu-01-line-opus-edited-2/st1/MoldingStation.js
import { StationController } from '../../../kit/StationController.js';
import { buildMolding } from './MoldingEquipment.js';
import { MoldingCycle } from './MoldingCycle.js';

/** ST1 · Molding: the kit's StationController with this station's parts and cycle. */
export class MoldingStation extends StationController {
  constructor(options) {
    super({
      ...options,
      buildParts: () => buildMolding(),
      createCycle: (parts, onUpdate) => new MoldingCycle({ parts, onUpdate }),
    });
  }
}
