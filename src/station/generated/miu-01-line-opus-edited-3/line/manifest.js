import { defineStation } from '../../../kit/StationManifest.js';
import { lineFields } from '../../../kit/Line.js';

// Written by the program from the approved line spec (line-spec.json beside this file) and the
// stations' approved specs, after the builder built the product and every station (step 1.4 of the
// line builder, agent/line-builder/line-files.mjs). Don't edit it by hand: a new build writes it again.
const STATIONS = ["ST1 Molding","ST2 Painting","ST3 Assembly","ST4 Boxing","ST5 Carton packing","ST6 Palletizing","ST7 Pallet transport","ST8 Storage area"];

export default defineStation({
  id: "miu-01-line-opus-edited-3",
  name: "MIU 01 toy car line (edited 3)",
  type: "Generated line: 8 stations joined by the kit (straight)",
  description: "Gray car bodies are molded, painted, assembled, boxed, packed in cartons, stacked on pallets, wrapped and taken to storage.",
  async create({ scene, renderer, cameraManager, controls }) {
    const [{ ProductionLine, lineRuntime }, product, ...modules] = await Promise.all([
      import('../../../kit/Line.js'),
      import('../product/index.js'),
      import('../st1/MoldingStation.js'),
      import('../st2/PaintingStation.js'),
      import('../st3/AssemblyStation.js'),
      import('../st4/BoxingStation.js'),
      import('../st5/CartonPackingStation.js'),
      import('../st6/PalletizingStation.js'),
      import('../st7/PalletTransportStation.js'),
      import('../st8/StorageStation.js'),
    ]);
    const line = new ProductionLine({
      scene,
      renderer,
      name: "MIU 01 toy car line",
      stations: [
      {
        id: "ST1",
        name: STATIONS[0],
        Station: modules[0].MoldingStation,
        ports: { input: { at: [-2,0.9,0], edge: [-2.35,0.9,0] }, output: { at: [2.2,0.9,0], edge: [2.35,0.9,0] } },
        footprint: { center: [0,0], size: [4.7,3.5] },
        takes: "raw", gives: "body",
      },
      {
        id: "ST2",
        name: STATIONS[1],
        Station: modules[1].PaintingStation,
        ports: { input: { at: [-1.9,0.9,0], edge: [-2.35,0.9,0] }, output: { at: [1.9,0.9,0], edge: [2.35,0.9,0] } },
        footprint: { center: [0,0], size: [4.7,4.6] },
        takes: "body", gives: "painted",
      },
      {
        id: "ST3",
        name: STATIONS[2],
        Station: modules[2].AssemblyStation,
        ports: { input: { at: [-1.2,0.9,0], edge: [-2.35,0.9,0] }, output: { at: [1.2,0.9,0], edge: [2.35,0.9,0] } },
        footprint: { center: [0,0], size: [4.7,3.5] },
        takes: "painted", gives: "assembled",
      },
      {
        id: "ST4",
        name: STATIONS[3],
        Station: modules[3].BoxingStation,
        ports: { input: { at: [-1.7,0.9,0], edge: [-2.35,0.9,0] }, output: { at: [1.7,0.9,0], edge: [2.35,0.9,0] } },
        footprint: { center: [0,0], size: [4.7,3.5] },
        takes: "assembled", gives: "boxed",
      },
      {
        id: "ST5",
        name: STATIONS[4],
        Station: modules[4].CartonPackingStation,
        ports: { input: { at: [-2.28,0.9,0], edge: [-2.35,0.9,0] }, output: { at: [2,0.9,0], edge: [2.35,0.9,0] } },
        footprint: { center: [0,0.15], size: [4.7,3.5] },
        takes: "boxed", gives: "cartoned",
      },
      {
        id: "ST6",
        name: STATIONS[5],
        Station: modules[5].PalletizingStation,
        ports: { input: { at: [-0.85,0.9,0], edge: [-1.9,0.9,0] }, output: { at: [2.85,0.9,0], edge: [3.6,0.9,0] } },
        footprint: { center: [0.85,0], size: [5.5,4.6] },
        takes: "cartoned", gives: "palletized",
      },
      {
        id: "ST7",
        name: STATIONS[6],
        Station: modules[6].PalletTransportStation,
        ports: { input: { at: [-6.2,0.9,0], edge: [-8,0.9,0] }, output: { at: [5.5,0.9,0], edge: [8,0.9,0] } },
        footprint: { center: [0,0], size: [16,3.2] },
        takes: "palletized", gives: "moved",
      },
      {
        id: "ST8",
        name: STATIONS[7],
        Station: modules[7].StorageStation,
        ports: { input: { at: [-3.4,0.9,0], edge: [-3.9,0.9,0] }, output: { at: [3.4,0.9,0], edge: [3.9,0.9,0] } },
        footprint: { center: [0,0.1], size: [7.8,4.6] },
        takes: "moved", gives: "stored",
      },
      ],
      layout: {"template":"straight","gap":1,"radius":0.8,"aisle":1.2,"gaps":[1,1,1,1.6,6.4,2.4,0.2]},
      product: { create: product.createProduct, stage: "raw" },
      runSize: 320,
      belt: { width: 0.22, speed: 0.2, pitch: 0.2, capacities: [5,5,5,8,32,null,null] },
      joins: [null,null,null,null,null,{"kind":"carried","height":0.06,"width":1.5,"speed":0.2},{"kind":"direct"}],
      links: [{"from":"ST1","to":"ST2"},{"from":"ST2","to":"ST3"},{"from":"ST3","to":"ST4"},{"from":"ST4","to":"ST5"},{"from":"ST5","to":"ST6"},{"from":"ST6","to":"ST7"},{"from":"ST7","to":"ST8"}],
    });
    return lineRuntime(line, { cameraManager, controls });
  },
  fields: lineFields(STATIONS),
});
