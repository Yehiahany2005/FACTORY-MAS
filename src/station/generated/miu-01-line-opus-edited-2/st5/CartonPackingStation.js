// src/station/generated/miu-01-line-opus-edited-2/st5/CartonPackingStation.js
import { StationController } from '../../../kit/StationController.js';
import { buildCartonPacking } from './CartonPackingEquipment.js';
import { CartonPackingCycle } from './CartonPackingCycle.js';

/** ST5 · Carton packing: the kit's StationController with this station's parts and cycle. */
export class CartonPackingStation extends StationController {
  constructor(options) {
    super({
      ...options,
      buildParts: () => buildCartonPacking(),
      createCycle: (parts, onUpdate) => new CartonPackingCycle({ parts, onUpdate }),
    });
  }
}
