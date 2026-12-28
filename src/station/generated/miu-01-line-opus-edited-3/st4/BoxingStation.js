// src/station/generated/miu-01-line-opus-edited-3/st4/BoxingStation.js
import { StationController } from '../../../kit/StationController.js';
import { buildBoxing } from './BoxingEquipment.js';
import { BoxingCycle } from './BoxingCycle.js';

/**
 * The station controller. The kit's StationController gives the standard station interface;
 * the station only says how to build its parts and its cycle.
 */
export class BoxingStation extends StationController {
  constructor(options) {
    super({
      ...options,
      buildParts: () => buildBoxing(),
      createCycle: (parts, onUpdate) => new BoxingCycle({ parts, onUpdate }),
    });
  }
}
