// src/station/generated/miu-01-line-opus-edited-3/st2/manifest.js
import { cycleStation, defineStation, words } from '../../../kit/StationManifest.js';

export default defineStation({
  id: 'miu-01-line-opus-edited-3-st2',
  name: 'ST2 · Painting (miu-01-line-opus-edited-3-st2) (edited 3)',
  type: 'Two paint booths: red coat, white stripes and MIU 01 roof writing on toy car bodies',
  description: 'Gray MIU 01 car bodies arrive on the belt; a diverter sends them in turn to two identical paint booths. Each booth closes its tunnel doors, sprays the glossy red base coat, lets it dry, sprays two white stripes and prints MIU 01 on the roof, checks the finish and opens. A merge section brings the painted bodies back to the outfeed belt.',
  async create({ scene, renderer, cameraManager, controls }) {
    const { PaintingStation } = await import('./PaintingStation.js');
    return cycleStation(new PaintingStation({ scene, renderer, cameraManager, controls }));
  },
  fields: [
    ['Process State', (s) => words(s.state)],
    ['Current Step', (s) => s.step],
    ['Unit', (s) => s.unit],
    ['Booth 1', (s) => `${s.booth1} · ${s.booth1Step}`],
    ['Booth 2', (s) => `${s.booth2} · ${s.booth2Step}`],
    ['Paint Layers', (s) => `${s.layers} / ${s.layerTotal}`],
    ['Bodies Painted', (s) => s.completed],
    ['Rejects', (s) => s.rejects],
    ['Machine Cycles', (s) => s.cycles],
  ],
});
