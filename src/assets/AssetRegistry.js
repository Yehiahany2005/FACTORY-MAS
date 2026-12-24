import { ABB_IRB6760_RIG } from '../engine/rigs/abbIrb6760.js';
// ?url makes Vite copy each model into the production build and return its final URL.
import robotUrl from './robot.glb?url';

// The 3D models the stations load by id (src/engine/models/ModelTemplates.js). Station 3 and the
// lubricant factory share the ABB IRB 6760 with its built-in rig (src/station/BuiltInScenes.js).
export const ASSET_REGISTRY = [
  {
    id: 'abb_irb6760',
    name: 'ABB IRB 6760',
    type: 'Industrial Robot',
    model: robotUrl,
    rig: ABB_IRB6760_RIG,
  },
];

export function getAssetConfig(assetId) {
  return ASSET_REGISTRY.find((asset) => asset.id === assetId);
}
