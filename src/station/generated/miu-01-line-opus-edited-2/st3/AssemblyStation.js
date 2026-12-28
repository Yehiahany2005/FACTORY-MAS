// src/station/generated/miu-01-line-opus-edited-2/st3/AssemblyStation.js
import { StationController } from '../../../kit/StationController.js';
import { buildAssembly } from './AssemblyEquipment.js';
import { AssemblyCycle } from './AssemblyCycle.js';

/**
 * The station controller. The kit's StationController gives the standard station interface;
 * the station only says how to build its parts and its cycle.
 */
export class AssemblyStation extends StationController {
  constructor(options) {
    super({
      ...options,
      buildParts: () => buildAssembly(),
      createCycle: (parts, onUpdate) => new AssemblyCycle({ parts, onUpdate }),
    });
  }
}
