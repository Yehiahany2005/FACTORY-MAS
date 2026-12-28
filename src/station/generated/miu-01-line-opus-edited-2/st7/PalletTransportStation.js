// src/station/generated/miu-01-line-opus-edited-2/st7/PalletTransportStation.js
import { StationController } from '../../../kit/StationController.js';
import { buildPalletTransport } from './PalletTransportEquipment.js';
import { PalletTransportCycle } from './PalletTransportCycle.js';

/**
 * The station controller: the kit's StationController gives the standard station interface; the
 * station only says how to build its parts and its cycle.
 */
export class PalletTransportStation extends StationController {
  constructor(options) {
    super({
      ...options,
      buildParts: () => buildPalletTransport(),
      createCycle: (parts, onUpdate) => new PalletTransportCycle({ parts, onUpdate }),
    });
  }
}
