# src/: the web app

| Folder | What it is |
|---|---|
| `station-builder/` | the Station Builder page (`agent.html`): the pipeline, grouped by step |
| `station-viewer/` | the Station viewer page (`station.html`): one station in 3D; the checks' test address |
| `brand/` | the Factory MAS logo and its animations |
| `engine/` | the shared 3D foundation: view, loaders, robot motion, models |
| `station/` | every station and line: the kit, hand-written ones, generated ones |
| `sim/` | the 3D side of the simulation (SimPy logs played on the 3D line) |
| `part-editor/` | click a part and say how it should look (Simulation step) |
| `spec/` | station and line spec schemas and validators |
| `verify/` | automatic checks and the test address |
| `assets/` | 3D models and textures |

Details: [docs/STRUCTURE.md](../docs/STRUCTURE.md).
