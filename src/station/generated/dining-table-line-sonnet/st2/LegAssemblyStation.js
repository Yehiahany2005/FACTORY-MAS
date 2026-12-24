import { StationController } from '../../../kit/StationController.js';
import { buildLegAssembly } from './LegAssemblyEquipment.js';
import { LegAssemblyCycle } from './LegAssemblyCycle.js';

export class LegAssemblyStation extends StationController {
  constructor(options) {
    super({
      ...options,
      buildParts: () => buildLegAssembly(),
      createCycle: (parts, onUpdate) => new LegAssemblyCycle({ parts, onUpdate }),
    });
  }
}
