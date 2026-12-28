// src/station/generated/miu-01-line-opus-edited-2/st7/PalletTransportCycle.js
import { StepSequencer } from '../../../kit/StepSequencer.js';
import { smoother, trapezoidTravel } from '../../../kit/Motion.js';
import { standAlonePorts } from '../../../kit/Ports.js';
import { createProduct, setStage } from '../product/index.js';
import { PALLET_TRANSPORT, TRANSPORT_STATES as S } from './PalletTransportDefinition.js';

const unitName = (serial) => `P-${String(serial).padStart(3, '0')}`;

/** Metres covered at `progress` of a move of `distance` that lasts `duration`, with soft ramps. */
function travel(progress, duration, distance, ramp) {
  return trapezoidTravel(progress * duration, distance, Math.abs(distance) / (duration - ramp), ramp);
}

/**
 * The station's process, written around its ports (kit Ports.js). `plan()` first hands on a
 * delivered pallet (or holds while ST8 hasn't taken it), then, with a pallet on the forks, queues
 * the delivery (drive, lower, back out, walk back); otherwise it fills the out-stand from the
 * input (up to two pallets) and queues the pickup (or waits while none is there). Alone, the input
 * makes a new palletized pallet whenever there is room on the out-stand, so two always wait.
 */
export class PalletTransportCycle {
  constructor({ parts, onUpdate, definition = PALLET_TRANSPORT }) {
    this.parts = parts;
    this.definition = definition;
    this.onUpdate = onUpdate;
    this.speed = 1;
    this.running = false;
    this.items = new Set();
    this.stand = []; // pallets on the out-stand, front first
    this.arrivals = []; // taken, not yet on the out-stand
    this.carried = null;
    this.finished = null;
    this.ports = standAlonePorts({ make: (serial) => createProduct({ stage: 'palletized', serial }), waiting: 'Waiting for a pallet from ST6' });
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
    // Pallets still in the station go; a pallet already handed on belongs to the line.
    this.items.forEach((product) => product.dispose());
    this.items.clear();
    this.arrivals.forEach((product) => product.dispose());
    this.stand = [];
    this.arrivals = [];
    this.carried = null;
    this.finished = null;
    this.ports.reset?.();
    this.setJack(this.definition.jack.parkX, 0);
    this.setForks(0);
    this.status = {
      state: S.IDLE,
      step: 'Ready',
      unit: '—',
      jack: 'PARKED',
      load: 'EMPTY',
      waiting: 0,
      delivered: 0,
      completed: 0,
      rejects: 0,
      speed: this.speed,
    };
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

  // ---------------------------------------------------------------- poses
  setJack(x, z) {
    this.parts.jack.root.position.set(x, 0, z);
  }

  /** Forks raised by `lift` metres (0 … jack.fork.raise). */
  setForks(lift) {
    this.parts.jack.forks.position.y = lift;
  }

  /** Puts a pallet with its underside at (x, y, z) of the station frame, whatever its stage's frame. */
  placePallet(product, x, y, z = 0) {
    const offset = product.stage === 'palletized' ? this.definition.pallet.deckTop : 0;
    product.root.position.set(x, y + offset, z);
  }

  /** The pallet's underside on raised forks: they carry it once their top reaches its stringers. */
  palletOnForks(lift, floorY) {
    const { fork } = this.definition.jack;
    return Math.max(floorY, fork.lowTop + lift - this.definition.pallet.entryTop);
  }

  /** A taken pallet joins the station on the out-stand, in the next free place. */
  joinStand(product) {
    const { outStand, palletY } = this.definition;
    this.parts.root.attach(product.root);
    product.root.rotation.set(0, 0, 0);
    this.placePallet(product, outStand.places[this.stand.length], palletY.stand);
    this.items.add(product);
    this.stand.push(product);
    this.status.waiting = this.stand.length;
  }

  /** Takes pallets from the input until the out-stand (and those on the way to it) holds two. */
  refill() {
    while (this.stand.length + this.arrivals.length < this.definition.outStand.places.length) {
      const product = this.ports.input.take();
      if (!product) break;
      this.arrivals.push(product);
    }
  }

  // ---------------------------------------------------------------- plan
  plan() {
    if (this.finished) {
      this.planHandOn();
      return;
    }
    if (this.carried) {
      this.planDelivery();
      return;
    }
    this.refill();
    if (!this.stand.length && !this.arrivals.length) {
      this.queue(S.WAITING, this.ports.input.waiting, this.definition.timing.wait, { jack: 'PARKED', load: 'EMPTY' });
      return;
    }
    if (this.arrivals.length) {
      this.queue(S.PICKUP, 'Pallets on the out-stand', 0, {}, {
        onEnd: () => {
          this.arrivals.forEach((product) => this.joinStand(product));
          this.arrivals = [];
        },
      });
    }
    this.planPickup();
  }

  /** The empty jack drives under the front pallet and lifts it off the out-stand. */
  planPickup() {
    const { jack, outStand, palletY, timing } = this.definition;
    const pickX = outStand.places[0] - jack.palletOffset;
    let product = null;
    this.queue(S.PICKUP, 'Jack moving to pallet', timing.toPallet, { jack: 'TO PALLET', load: 'EMPTY', delivered: 0 }, {
      onStart: () => {
        product = this.stand[0];
        this.status.unit = unitName(product.serial);
        this.status.waiting = this.stand.length;
      },
      onUpdate: (progress) => {
        const distance = pickX - jack.parkX;
        this.setJack(jack.parkX + travel(progress, timing.toPallet, distance, 2), 0);
      },
    });
    this.queue(S.PICKUP, 'Forks raising pallet', timing.raise, { jack: 'LIFTING', load: 'LOADED' }, {
      onStart: () => {
        this.stand.shift();
        this.carried = product;
        this.status.waiting = this.stand.length;
      },
      onUpdate: (progress) => {
        const lift = jack.fork.raise * smoother(progress);
        this.setForks(lift);
        this.placePallet(product, outStand.places[0], this.palletOnForks(lift, palletY.stand));
      },
    });
    this.queue(S.PICKUP, 'Pallet on the forks', 0);
  }

  /** Drive loaded to the drop place, lower, back out and walk the empty jack back. */
  planDelivery() {
    const { jack, outStand, palletY, dropZone, aisle, timing, backOutX, pallet } = this.definition;
    const product = this.carried;
    const pickX = outStand.places[0] - jack.palletOffset;
    const dropJackX = dropZone.center[0] - jack.palletOffset;
    this.refill();
    const arrivals = this.arrivals;
    this.arrivals = [];

    this.queue(S.LOADED, 'Driving pallet to storage', timing.drive, { jack: 'DRIVING', load: 'LOADED' }, {
      onUpdate: (progress) => {
        const x = pickX + travel(progress, timing.drive, dropJackX - pickX, 4);
        this.setJack(x, 0);
        this.placePallet(product, x + jack.palletOffset, palletY.carried);
        // The waiting pallets roll forward behind the one leaving, one pallet length apart.
        let ahead = x + jack.palletOffset;
        this.stand.forEach((waiting, index) => {
          const px = Math.min(outStand.places[index], ahead - pallet.length - 0.01);
          this.placePallet(waiting, px, palletY.stand);
          ahead = px;
        });
        // A new pallet comes onto the out-stand once its place is free.
        while (arrivals.length) {
          const last = this.stand[this.stand.length - 1];
          const free = !last || last.root.position.x >= outStand.places[this.stand.length - 1] - 1e-6;
          if (!free) break;
          this.joinStand(arrivals.shift());
        }
      },
      onEnd: () => {
        // Whatever didn't fit yet (only in a line) joins now: the stand is at rest.
        arrivals.forEach((waiting) => this.joinStand(waiting));
        arrivals.length = 0;
      },
    });
    this.queue(S.SET_DOWN, 'Forks lowering pallet', timing.lower, { jack: 'LOWERING' }, {
      onUpdate: (progress) => {
        const lift = jack.fork.raise * (1 - smoother(progress));
        this.setForks(lift);
        this.placePallet(product, dropZone.center[0], Math.min(palletY.carried, this.palletOnForks(lift, palletY.drop)), dropZone.center[1]);
      },
      onEnd: () => {
        this.placePallet(product, dropZone.center[0], palletY.drop, dropZone.center[1]);
        setStage(product, 'moved');
        this.carried = null;
        this.finished = product;
      },
    });
    this.queue(S.SET_DOWN, 'Jack backing out of pallet', timing.backOut, { jack: 'BACKING OUT', load: 'EMPTY', delivered: 1 }, {
      onStart: () => { this.status.waiting = this.stand.length; },
      onUpdate: (progress) => this.setJack(dropJackX + (backOutX - dropJackX) * smoother(progress), 0),
    });

    // Back along the side lane: across to it, along it to the parking spot, across to z = 0.
    const laneZ = aisle.returnZ;
    const legs = [Math.abs(laneZ), backOutX - jack.parkX, Math.abs(laneZ)];
    const total = legs[0] + legs[1] + legs[2];
    this.queue(S.EMPTY, 'Walking jack back, empty', timing.walkBack, { jack: 'WALKING BACK', load: 'EMPTY' }, {
      onUpdate: (progress) => {
        let s = travel(progress, timing.walkBack, total, 6);
        if (s <= legs[0]) {
          this.setJack(backOutX, laneZ * smoother(s / legs[0]));
          return;
        }
        s -= legs[0];
        if (s <= legs[1]) {
          this.setJack(backOutX - s, laneZ);
          return;
        }
        s -= legs[1];
        this.setJack(jack.parkX, laneZ * (1 - smoother(s / legs[2])));
      },
      onEnd: () => this.setJack(jack.parkX, 0),
    });
    this.queue(S.EMPTY, 'Jack parked', 0, { jack: 'PARKED' });
  }

  /** Hands the delivered pallet on to ST8, or holds while ST8 hasn't taken the last one. */
  planHandOn() {
    if (!this.ports.output.ready()) {
      this.queue(S.HOLDING, 'Holding: ST8 has not taken the pallet', this.definition.timing.wait, {});
      return;
    }
    const product = this.finished;
    this.queue(S.EMPTY, `Pallet ${product.serial} handed on to ST8`, 0, {}, {
      onEnd: () => {
        this.finished = null;
        this.items.delete(product);
        this.ports.output.put(product);
        this.status.completed += 1;
        this.status.unit = '—';
      },
    });
  }
}
