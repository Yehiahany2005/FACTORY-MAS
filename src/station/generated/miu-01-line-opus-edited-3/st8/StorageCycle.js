// src/station/generated/miu-01-line-opus-edited-3/st8/StorageCycle.js
import { StepSequencer } from '../../../kit/StepSequencer.js';
import { smoother } from '../../../kit/Motion.js';
import { productHandle, standAlonePorts } from '../../../kit/Ports.js';
import { group } from '../../../kit/Geometry.js';
import { createProduct, setStage } from '../product/index.js';
import { STORAGE, STORAGE_STATES, placeCenter } from './StorageDefinition.js';

/**
 * The storage area's process, written around its ports (kit Ports.js). `plan()` takes the next
 * wrapped pallet (stage 'moved'), and queues its three steps: the jack fetches it from where ST7 set
 * it down (nothing stands between the two stations) and brings it to the next free place, sets it down (stage 'stored') and leaves. The stored pallet stays in its place until
 * reset (the end of the shift). Alone, the input makes a new pallet every cycle.
 *
 * A stored pallet must still be accounted for by the line (it finishes only when every unit was
 * put out at the end or counted as a reject), so once a pallet is stored the station hands the
 * line a receipt for it through `ports.output.put` (same serial, stage and data, but its own empty
 * root): the line counts it as completed and disposes the receipt, while the pallet itself stays
 * on the floor, owned by this station. See NOTES.md.
 */
export class StorageCycle {
  constructor({ parts, onUpdate, definition = STORAGE }) {
    this.parts = parts;
    this.definition = definition;
    this.onUpdate = onUpdate;
    this.speed = 1;
    this.running = false;
    this.items = new Set();
    this.ports = standAlonePorts({ make: (serial) => createProduct({ stage: 'moved', serial }) });
    this.sequencer = new StepSequencer({
      plan: () => this.plan(),
      onStepStart: (step) => {
        this.status.state = step.state;
        this.status.step = step.label;
        Object.assign(this.status, step.status);
      },
    });
    this.reset();
  }

  queue(state, label, duration, status = {}, callbacks = {}) {
    this.sequencer.queue(state, label, duration, status, callbacks);
  }

  start() {
    this.running = true;
    this.emit();
  }

  reset() {
    this.running = false;
    this.sequencer.clear();
    // Every pallet still in the station goes (the end of the shift).
    this.items.forEach((product) => product.dispose());
    this.items.clear();
    this.ports.reset?.();
    this.placeJack(...this.definition.jack.park, 0);
    this.status = {
      state: STORAGE_STATES.IDLE,
      step: 'Ready',
      unit: '—',
      jack: 'PARKED',
      setDown: 0,
      completed: 0,
      places: 8,
      free: 8,
      cars: 0,
      rejects: 0,
      speed: this.speed,
    };
    this.taken = 0;
    this.emit();
  }

  setSpeed(speed) {
    this.speed = speed;
    this.status.speed = speed;
  }

  update(delta) {
    if (this.running) this.sequencer.advance(delta * this.speed);
    this.emit();
  }

  emit() {
    this.onUpdate?.(this.status, this.running);
  }

  /** Jack origin at [x, z]; forks raised `lift` (0 down … 1 carrying). */
  placeJack(x, z, lift) {
    const { root, lift: forks } = this.parts.jack;
    root.position.set(x, 0, z);
    forks.position.y = this.definition.jack.forkLift * lift;
  }

  plan() {
    const { timing } = this.definition;
    if (this.taken >= this.status.places) {
      this.queue(STORAGE_STATES.FULL, 'All 8 places taken', timing.wait, { jack: 'PARKED', unit: '—' });
      return;
    }
    const product = this.ports.input.take();
    if (!product) {
      this.queue(STORAGE_STATES.WAITING, this.ports.input.waiting, timing.wait, { jack: 'PARKED', unit: '—' });
      return;
    }
    this.taken += 1;
    this.planPallet(product, this.taken);
  }

  planPallet(product, place) {
    const { jack, timing, places } = this.definition;
    const { root } = this.parts;
    const [parkX, parkZ] = jack.park;
    const [placeX, placeZ] = placeCenter(place);
    const aisle = Math.abs(placeX - parkX);
    const forward = jack.aisleZ - placeZ;
    const path = aisle + forward;
    // Pallet height above the floor for a given fork lift (0…1): it rides on the raised forks.
    // Where ST7 set it down, in this station's frame; alone, a new pallet appears at the parked jack.
    let from = null;
    let floorY = 0;
    let shares = null; // of the first step: the empty way there, the lift, the way to the place
    const palletY = (lift) => places.standY + Math.max(0, jack.carryY - jack.forkLift * (1 - lift));
    const carry = (x, z, lift) => {
      this.placeJack(x, z, lift);
      product.root.position.set(x, palletY(lift), z);
    };
    // Along the aisle, then forward; distance s along that path.
    const at = (s) => (s <= aisle
      ? [parkX + Math.sign(placeX - parkX) * s, jack.aisleZ]
      : [placeX, jack.aisleZ - (s - aisle)]);
    const unit = String(place);

    /** Along the aisle at `aisleZ` between [x0, z0] and [x1, z1], forward or back at each end. */
    const over = ([x0, z0], [x1, z1], s) => {
      const legs = [Math.abs(jack.aisleZ - z0), Math.abs(x1 - x0), Math.abs(jack.aisleZ - z1)];
      if (s <= legs[0]) return [x0, z0 + Math.sign(jack.aisleZ - z0) * s];
      if (s <= legs[0] + legs[1]) return [x0 + Math.sign(x1 - x0) * (s - legs[0]), jack.aisleZ];
      return [x1, jack.aisleZ + Math.sign(z1 - jack.aisleZ) * (s - legs[0] - legs[1])];
    };
    const way = ([x0, z0], [x1, z1]) => Math.abs(jack.aisleZ - z0) + Math.abs(x1 - x0) + Math.abs(jack.aisleZ - z1);

    this.queue(STORAGE_STATES.INFEED, 'Pallet jack bringing pallet', timing.jackIn, { jack: 'DRIVING', setDown: 0, unit }, {
      onStart: () => {
        const waiting = Boolean(product.root.parent);
        root.attach(product.root);
        product.root.rotation.set(0, 0, 0);
        this.items.add(product);
        from = waiting ? [product.root.position.x, product.root.position.z] : [parkX, parkZ];
        floorY = waiting ? product.root.position.y : places.standY;
        product.root.position.set(from[0], floorY, from[1]);
        const there = way([parkX, parkZ], from);
        const drive = (1 - timing.liftShare) / (there + way(from, [placeX, placeZ]));
        shares = [there * drive, there * drive + timing.liftShare];
      },
      onUpdate: (progress) => {
        if (progress < shares[0]) {
          this.placeJack(...over([parkX, parkZ], from, way([parkX, parkZ], from) * smoother(progress / shares[0])), 0);
        } else if (progress < shares[1]) {
          const lift = smoother((progress - shares[0]) / timing.liftShare);
          this.placeJack(...from, lift);
          product.root.position.y = Math.max(floorY, palletY(lift));
        } else {
          carry(...over(from, [placeX, placeZ], way(from, [placeX, placeZ]) * smoother((progress - shares[1]) / (1 - shares[1]))), 1);
        }
      },
    });

    this.queue(STORAGE_STATES.STORING, 'Setting pallet down in free place', timing.setDown, { jack: 'LOWERING' }, {
      onUpdate: (progress) => carry(placeX, placeZ, 1 - smoother(progress)),
      onEnd: () => {
        carry(placeX, placeZ, 0);
        setStage(product, 'stored');
      },
    });

    this.queue(STORAGE_STATES.OUTPUT, 'Pallet jack leaving', timing.jackOut, { jack: 'RETURNING', setDown: 1 }, {
      onUpdate: (progress) => this.placeJack(...at(path * (1 - smoother(progress))), 0),
      onEnd: () => {
        this.placeJack(parkX, parkZ, 0);
        this.status.completed += 1;
        this.status.free = this.status.places - this.status.completed;
        this.status.cars = this.status.completed * this.definition.carsPerPallet;
        this.status.jack = 'PARKED';
        this.handOnReceipt(product);
      },
    });
  }

  /** The pallet stays; the line gets a stand-in with the same serial so it counts the unit. */
  handOnReceipt(product) {
    const receipt = productHandle(group(null, `Stored receipt ${product.serial}`), { serial: product.serial, stage: product.stage, data: product.data });
    this.ports.output.put(receipt);
  }
}
