// src/station/generated/miu-01-line-opus-edited-3/st8/StorageStation.js
import { StationController } from '../../../kit/StationController.js';
import { buildStorage } from './StorageEquipment.js';
import { StorageCycle } from './StorageCycle.js';

/** ST8 · Storage area: the kit's standard station interface around its parts and cycle. */
export class StorageStation extends StationController {
  constructor(options) {
    super({
      ...options,
      buildParts: () => buildStorage(),
      createCycle: (parts, onUpdate) => new StorageCycle({ parts, onUpdate }),
    });
  }
}
