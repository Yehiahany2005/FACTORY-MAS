import { defineStation } from '../../../kit/StationManifest.js';
import { lineFields } from '../../../kit/Line.js';

// Written by the program from the approved line spec (line-spec.json beside this file) and the
// stations' approved specs, after the builder built the product and every station (step 1.4 of the
// line builder, agent/line-builder/line-files.mjs). Don't edit it by hand: a new build writes it again.
const STATIONS = ["ST1 Machining","ST2 Painting"];

export default defineStation({
  id: "rim-line-sonnet-v4",
  name: "Rim machining and painting line (version 4)",
  type: "Generated line: 2 stations joined by the kit (straight)",
  description: "Cast aluminium rims are machined smooth with bolt holes, then sprayed glossy black and camera-checked; bad ones go to a reject table.",
  async create({ scene, renderer, cameraManager, controls }) {
    const [{ ProductionLine, lineRuntime }, product, ...modules] = await Promise.all([
      import('../../../kit/Line.js'),
      import('../product/index.js'),
      import('../st1/MachiningStation.js'),
      import('../st2/RimPaintingStation.js'),
    ]);
    const line = new ProductionLine({
      scene,
      renderer,
      name: "Rim machining and painting line",
      stations: [
      {
        id: "ST1",
        name: STATIONS[0],
        Station: modules[0].MachiningStation,
        ports: { input: { at: [-2.2,0.9,0], edge: [-3,0.9,0] }, output: { at: [2.5,0.9,0], edge: [3,0.9,0] } },
        footprint: { center: [0,0], size: [6,5] },
        takes: "cast", gives: "machined",
        group: {"machines":2,"places":[{"in":0,"out":1},{"in":0,"out":11}]},
      },
      {
        id: "ST2",
        name: STATIONS[1],
        Station: modules[1].RimPaintingStation,
        ports: { input: { at: [-1.6,0.9,0], edge: [-2.75,0.9,0] }, output: { at: [2.5,0.9,0], edge: [2.75,0.9,0] } },
        footprint: { center: [0,0], size: [5.5,4.5] },
        takes: "machined", gives: "painted",
      },
      ],
      layout: {"template":"straight","gap":2.4,"radius":0.8,"aisle":1.5},
      product: { create: product.createProduct, stage: "cast" },
      runSize: 320,
      belt: { width: 0.55, speed: 0.2, pitch: 0.6 },
      links: [{"from":"ST1","to":"ST2"}],
    });
    return lineRuntime(line, { cameraManager, controls });
  },
  fields: lineFields(STATIONS),
});
