import { StationController } from '../../../kit/StationController.js';
import { buildBrakeTest } from './BrakeTestEquipment.js';
import { BrakeTestCycle } from './BrakeTestCycle.js';

export class BrakeTestStation extends StationController {
  constructor(options) {
    super({
      ...options,
      buildParts: () => buildBrakeTest(),
      createCycle: (parts, onUpdate) => new BrakeTestCycle({ parts, onUpdate }),
    });
  }
}
