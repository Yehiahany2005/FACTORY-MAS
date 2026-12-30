import { StationController } from '../../../kit/StationController.js';
import { buildPartsAssembly } from './PartsAssemblyEquipment.js';
import { PartsAssemblyCycle } from './PartsAssemblyCycle.js';

export class PartsAssemblyStation extends StationController {
  constructor(options) {
    super({
      ...options,
      buildParts: () => buildPartsAssembly(),
      createCycle: (parts, onUpdate) => new PartsAssemblyCycle({ parts, onUpdate }),
    });
  }
}
