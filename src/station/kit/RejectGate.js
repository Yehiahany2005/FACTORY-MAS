import * as THREE from 'three';
import { box, cylinder, group, roundedBox } from './Geometry.js';
import { smoother } from './Motion.js';
import { sequencersOf } from './StepSequencer.js';

/**
 * A way out for bad units at a station that was built without one (`gate` in the line spec): a pusher on
 * one side of the belt just behind the station, and a bin on the other. No station code changes.
 *
 *   new RejectGate({ station, root, edge, at, size, share, height, materials })
 *     station   the built station, its ports already joined to the line
 *     root      what the gate stands in, in the station's own frame (flow along +X)
 *     edge, at  x of the station's belt end, and where it hands a unit on: [x, y, z]
 *     size      gateSize()'s answer (GroupLayout.js)
 *     share     the share it rejects when nobody else says which (`product.data.reject`)
 *     height    how high the units are carried there
 *   gate.ports    the line's side of the ports: src/sim/ listens here (lineTaps.js)
 *   gate.rejects  how many it took out (the line adds them up)
 *
 * The station runs every step of a bad unit and hands it on as always; the gate takes it instead of the belt,
 * which needs no room for it. So a good unit meets nothing new, and the times are the simulation's: a bad
 * unit leaves at the end of its output phase. Its way into the bin is only to look at.
 */
const SECONDS = 3;
const RIDE = 0.5;
const PUSH = 0.85;

export class RejectGate {
  constructor({ station, root, edge, at, size, share, height, materials }) {
    Object.assign(this, { station, edge, at, size, share, height, materials });
    this.root = group(root, 'Reject gate');
    this.build();
    this.connect();
    this.reset();
  }

  build() {
    const { materials, size, height } = this;
    const { length, width, depth } = size;
    const x = this.edge + size.start + length / 2;
    const side = width / 2 + 0.08;
    // The bin is open on top, its rim just under the units.
    const rim = Math.max(0.12, Math.min(0.75, height - 0.08));
    const bin = group(this.root, 'Reject bin', [x, 0, -(side + depth / 2)]);
    box(bin, [length, 0.03, depth], [0, 0.045, 0], materials.frameDark, 'Bin floor');
    [-1, 1].forEach((way) => {
      box(bin, [length, rim - 0.03, 0.02], [0, 0.03 + (rim - 0.03) / 2, way * (depth / 2 - 0.01)], materials.emergency, 'Bin wall');
      box(bin, [0.02, rim - 0.03, depth - 0.04], [way * (length / 2 - 0.01), 0.03 + (rim - 0.03) / 2, 0], materials.emergency, 'Bin wall');
    });
    // The pusher across from it, on its own stand.
    const pusher = group(this.root, 'Reject pusher', [x, 0, side + 0.1]);
    const level = Math.max(0.1, height + 0.05);
    cylinder(pusher, 0.03, level, [0, level / 2, 0], materials.frameDark, 'Pusher stand');
    roundedBox(pusher, [0.12, 0.02, 0.2], [0, 0.01, 0], materials.frameDark, 'Pusher foot', 0.006, 1);
    cylinder(pusher, 0.028, 0.24, [0, level, 0.02], materials.aluminium, 'Pusher cylinder', { axis: 'z' });
    this.rod = group(pusher, 'Pusher rod', [0, level, -0.06]);
    this.reach = width + 0.1;
    this.bar = cylinder(this.rod, 0.011, 1, [0, 0, 0], materials.chrome, 'Rod', { axis: 'z' });
    roundedBox(this.rod, [Math.min(0.3, length * 0.7), 0.09, 0.02], [0, 0, 0], materials.safetyYellow, 'Pusher plate', 0.005, 1);
    this.push(0);
    this.inBin = { x, y: 0.06, z: -(side + depth / 2), width: depth };
  }

  /** How far the plate is out, from 0 to 1. */
  push(out) {
    const way = out * this.reach;
    this.rod.position.z = -0.06 - way;
    this.bar.scale.z = Math.max(0.05, way + 0.1);
    this.bar.position.z = (way + 0.1) / 2;
  }

  /** The station keeps its contract; what it hands on goes to the belt or, when it is bad, comes here. */
  connect() {
    const { cycle } = this.station;
    const line = cycle.ports;
    line.output.reject ??= () => {};
    this.ports = line;
    const gate = this;
    sequencersOf(cycle).forEach((sequencer, machine) => {
      const advance = sequencer.advance.bind(sequencer);
      sequencer.advance = (time) => {
        this.machine = machine;
        advance(time);
      };
    });
    cycle.ports = {
      input: {
        get waiting() { return line.input.waiting; },
        get places() { return line.input.places; },
        standing: 0,
        take: () => {
          const product = line.input.take();
          if (!product) return product;
          // A station that turned out to have a bin of its own has dealt with the last one itself.
          const { rejects = 0 } = gate.station.cycle.status;
          if (rejects !== gate.own) gate.bad.delete(gate.machine);
          gate.own = rejects;
          if (gate.isBad(product)) gate.bad.add(gate.machine);
          return product;
        },
      },
      output: {
        ready: (...given) => gate.bad.has(gate.machine) || line.output.ready(...given),
        put: (product) => {
          if (gate.bad.delete(gate.machine)) gate.take(product);
          else line.output.put(product);
        },
      },
    };
  }

  /** Whoever runs the line says so for every unit; alone, the gate takes its share, evenly spread. */
  isBad(product) {
    const said = product.data?.reject;
    if (typeof said === 'boolean') return said;
    this.seen += 1;
    return Math.floor(this.seen * this.share + 1e-9) > Math.floor((this.seen - 1) * this.share + 1e-9);
  }

  take(product) {
    this.rejects += 1;
    this.ports.output.reject(product);
    this.land();
    this.empty();
    this.root.attach(product.root);
    const { position } = product.root;
    const bottom = new THREE.Box3().setFromObject(product.root).min.y - this.root.getWorldPosition(new THREE.Vector3()).y;
    this.going = { product, from: position.clone(), drop: Number.isFinite(bottom) ? position.y - bottom : 0, time: 0 };
  }

  advance(time) {
    const { going } = this;
    if (!going) return;
    going.time += time;
    const at = Math.min(1, going.time / SECONDS);
    const { from, drop, product } = going;
    const ride = smoother(Math.min(1, at / RIDE));
    const across = smoother(Math.max(0, Math.min(1, (at - RIDE) / (PUSH - RIDE))));
    const fall = Math.max(0, (at - PUSH) / (1 - PUSH)) ** 2;
    product.root.position.set(from.x + (this.inBin.x - from.x) * ride, from.y + (this.inBin.y + drop - from.y) * fall, from.z + (this.inBin.z - from.z) * across);
    this.push(at < PUSH ? across : 1 - smoother((at - PUSH) / (1 - PUSH)));
    if (at >= 1) this.land();
  }

  /** The unit on its way is in the bin, where it stays until the next one comes. */
  land() {
    if (!this.going) return;
    const { product, drop } = this.going;
    product.root.position.set(this.inBin.x, this.inBin.y + drop, this.inBin.z);
    this.push(0);
    this.lying = product;
    this.going = null;
  }

  empty() {
    this.lying?.dispose();
    this.lying = null;
  }

  reset() {
    this.land();
    this.empty();
    Object.assign(this, { bad: new Set(), machine: 0, rejects: 0, seen: 0, own: 0 });
  }
}

/** The gates of a station of a line: its own, or those of its copies (MachineGroup.js). */
export const gatesOf = (station) => (station.copies?.map((copy) => copy.station) ?? [station]).map(({ gate }) => gate).filter(Boolean);
