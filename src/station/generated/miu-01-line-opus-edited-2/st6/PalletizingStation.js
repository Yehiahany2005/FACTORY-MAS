// src/station/generated/miu-01-line-opus-edited-2/st6/PalletizingStation.js
import { StationController } from '../../../kit/StationController.js';
import { buildPalletizing } from './PalletizingEquipment.js';
import { PalletizingCycle } from './PalletizingCycle.js';

/** ST6 · Palletizing: the kit's StationController with this station's parts and cycle. */
export class PalletizingStation extends StationController {
  constructor(options) {
    super({
      ...options,
      buildParts: () => buildPalletizing(),
      createCycle: (parts, onUpdate) => new PalletizingCycle({ parts, onUpdate }),
    });
  }
}
