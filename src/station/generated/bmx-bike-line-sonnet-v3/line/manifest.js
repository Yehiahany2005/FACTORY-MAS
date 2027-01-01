import { defineStation } from '../../../kit/StationManifest.js';
import { lineFields } from '../../../kit/Line.js';

// Written by the program from the approved line spec (line-spec.json beside this file) and the
// stations' approved specs, after the builder built the product and every station (step 1.4 of the
// line builder, agent/line-builder/line-files.mjs). Don't edit it by hand: a new build writes it again.
const STATIONS = ["ST1 Tube cutting","ST2 Frame welding","ST3 Painting","ST4 Parts assembly","ST5 Brake testing"];

export default defineStation({
  id: "bmx-bike-line-sonnet-v3",
  name: "BMX bike production line (version 3)",
  type: "Generated line: 5 stations joined by the kit (straight)",
  description: "Long steel tubes are cut, welded into a frame, painted red, built into a complete bike and brake-tested, in a straight line of five stations.",
  async create({ scene, renderer, cameraManager, controls }) {
    const [{ ProductionLine, lineRuntime }, product, ...modules] = await Promise.all([
      import('../../../kit/Line.js'),
      import('../product/index.js'),
      import('../st1/TubeCuttingStation.js'),
      import('../st2/WeldingStation.js'),
      import('../st3/PaintingStation.js'),
      import('../st4/PartsAssemblyStation.js'),
      import('../st5/BrakeTestStation.js'),
    ]);
    const line = new ProductionLine({
      scene,
      renderer,
      name: "BMX bike production line",
      stations: [
      {
        id: "ST1",
        name: STATIONS[0],
        Station: modules[0].TubeCuttingStation,
        ports: { input: { at: [-0.8,0.9,0], edge: [-2.35,0.9,0] }, output: { at: [1.9,0.9,0], edge: [2.35,0.9,0] } },
        footprint: { center: [0,0], size: [4.7,3.5] },
        takes: "long-tubes", gives: "cut-set",
      },
      {
        id: "ST2",
        name: STATIONS[1],
        Station: modules[1].WeldingStation,
        ports: { input: { at: [-3.9,0.9,0], edge: [-4.5,0.9,0] }, output: { at: [4.4,0.9,0], edge: [4.95,0.9,0] } },
        footprint: { center: [0.225,-0.175], size: [9.45,4.85] },
        takes: "cut-set", gives: "welded",
      },
      {
        id: "ST3",
        name: STATIONS[2],
        Station: modules[2].PaintingStation,
        ports: { input: { at: [-1.6,0.9,0], edge: [-2.35,0.9,0] }, output: { at: [1.6,0.9,0], edge: [2.35,0.9,0] } },
        footprint: { center: [0,0.1], size: [4.7,4] },
        takes: "welded", gives: "painted",
        group: {"machines":2,"places":[{"in":1,"out":1},{"in":1,"out":3}]},
      },
      {
        id: "ST4",
        name: STATIONS[3],
        Station: modules[3].PartsAssemblyStation,
        ports: { input: { at: [-4.53,0.9,0], edge: [-5,0.9,0] }, output: { at: [4.6,0.9,0], edge: [5.35,0.9,0] } },
        footprint: { center: [0.175,-0.175], size: [10.35,4.85] },
        takes: "painted", gives: "assembled",
      },
      {
        id: "ST5",
        name: STATIONS[4],
        Station: modules[4].BrakeTestStation,
        ports: { input: { at: [-1.6,0.9,0], edge: [-2.35,0.9,0] }, output: { at: [1.55,0.9,0], edge: [2.35,0.9,0] } },
        footprint: { center: [0,0.05], size: [4.7,3.5] },
        takes: "assembled", gives: "tested",
      },
      ],
      layout: {"template":"straight","gap":8.2,"radius":0.8,"aisle":1.5,"gaps":[4.6,null,null,null]},
      product: { create: product.createProduct, stage: "long-tubes" },
      runSize: 160,
      belt: { width: 0.5, speed: 0.3, pitch: 0.9, capacities: [5,null,null,5] },
      joins: [null,{"kind":"overhead","height":1.8,"width":0.8,"speed":0.3,"pitch":1.6},{"kind":"overhead","height":1.8,"width":0.8,"speed":0.3,"pitch":1.6},{"kind":"overhead","height":1.8,"width":0.8,"speed":0.3,"pitch":1.6}],
      links: [{"from":"ST1","to":"ST2"},{"from":"ST2","to":"ST3"},{"from":"ST3","to":"ST4"},{"from":"ST4","to":"ST5"}],
    });
    return lineRuntime(line, { cameraManager, controls });
  },
  fields: lineFields(STATIONS),
});
