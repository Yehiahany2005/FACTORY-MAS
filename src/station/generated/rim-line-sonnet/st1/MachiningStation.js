import { StationController } from '../../../kit/StationController.js';
import { buildMachining } from './MachiningEquipment.js';
import { MachiningCycle } from './MachiningCycle.js';

/** The station controller: builds the parts and the cycle, nothing else. */
export class MachiningStation extends StationController {
  constructor(options) {
    super({
      ...options,
      buildParts: () => buildMachining(),
      createCycle: (parts, onUpdate) => new MachiningCycle({ parts, onUpdate }),
    });
  }
}
