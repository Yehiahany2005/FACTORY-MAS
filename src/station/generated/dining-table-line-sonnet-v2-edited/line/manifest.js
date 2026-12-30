import { defineStation } from '../../../kit/StationManifest.js';
import { lineFields } from '../../../kit/Line.js';

// Written by the program from the approved line spec (line-spec.json beside this file) and the
// stations' approved specs, after the builder built the product and every station (step 1.4 of the
// line builder, agent/line-builder/line-files.mjs). Don't edit it by hand: a new build writes it again.
const STATIONS = ["ST1 Tabletop preparation","ST2 Leg assembly","ST3 Painting and inspection"];

export default defineStation({
  id: "dining-table-line-sonnet-v2-edited",
  name: "Wooden dining table line (edited)",
  type: "Generated line: 3 stations joined by the kit (L)",
  description: "Oak tabletops are drilled, fitted with four legs and flipped upright, then sprayed dark walnut, dried and camera-checked, on an L-shaped line.",
  async create({ scene, renderer, cameraManager, controls }) {
    const [{ ProductionLine, lineRuntime }, product, ...modules] = await Promise.all([
      import('../../../kit/Line.js'),
      import('../product/index.js'),
      import('../st1/St1Station.js'),
      import('../st2/LegAssemblyStation.js'),
      import('../st3/St3Station.js'),
    ]);
    const line = new ProductionLine({
      scene,
      renderer,
      name: "Wooden dining table line",
      stations: [
      {
        id: "ST1",
        name: STATIONS[0],
        Station: modules[0].St1Station,
        ports: { input: { at: [-0.9,0.85,0], edge: [-2.2,0.85,0] }, output: { at: [0.9,0.85,0], edge: [2.2,0.85,0] } },
        footprint: { center: [0,0.05], size: [4.4,3.1] },
        takes: "bare-top", gives: "drilled",
      },
      {
        id: "ST2",
        name: STATIONS[1],
        Station: modules[1].LegAssemblyStation,
        ports: { input: { at: [-1.7,0.85,0], edge: [-2.3,0.85,0] }, output: { at: [1.7,0.85,0], edge: [2.3,0.85,0] } },
        footprint: { center: [0,0], size: [5,3.6] },
        takes: "drilled", gives: "upright",
      },
      {
        id: "ST3",
        name: STATIONS[2],
        Station: modules[2].St3Station,
        ports: { input: { at: [-1.7,0.85,0], edge: [-2,0.85,0] }, output: { at: [14.75,0.85,0], edge: [15.7,0.85,0] } },
        footprint: { center: [6.6,0], size: [18.2,4.5] },
        takes: "upright", gives: "finished",
      },
      ],
      layout: {"template":"L","gap":3,"radius":1,"aisle":1.5,"turnAfter":1},
      product: { create: product.createProduct, stage: "bare-top" },
      runSize: 10,
      belt: { width: 0.9, speed: 0.15, pitch: 1.7 },
      links: [{"from":"ST1","to":"ST2"},{"from":"ST2","to":"ST3"}],
    });
    return lineRuntime(line, { cameraManager, controls });
  },
  fields: lineFields(STATIONS),
});
