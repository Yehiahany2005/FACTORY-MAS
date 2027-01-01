import { Taps, copiesOf, machinesOf } from './lineTaps.js';

const PHASES = ['intake', 'work', 'output'];

/**
 * Records what the 3D line does as a twinlog (sim/FORMAT.md, source 'twin'): the same events a
 * SimPy model writes, so the two can be compared (the Sim validator's conformance check) and
 * the 3D run can be summarised like a SimPy run.
 *
 *   const recorder = new TwinRecorder(line, params, { rejects: false })
 *   recorder.attach()    after line.build(); line.reset() starts a new recording
 *   …run the line…
 *   recorder.log()       the twinlog (summary null: sim/summarize.py works it out)
 *   recorder.detach()
 *
 * `params` is the line's params.json (agent/sim/params.mjs): station i of the line is
 * params.stations[i], the belt after it params.belts[i]; `stateToPhase` gives each step's phase.
 * `rejects: false` makes every unit good (product.data.reject = false), for comparing with a
 * SimPy run without scrap; leave it out to keep the stations' own reject rules.
 *
 * Times are the line's clock (frame time × speed since Start), made exact inside a frame by how
 * far each station's sequencer (`StepSequencer.now`) has moved in it. A station paused by a
 * breakdown keeps the line's time. Like the driver, it only wraps the ports and the sequencers'
 * step starts; no station code changes. Attach it after a SimLineDriver to record what a played
 * log really did.
 */
export class TwinRecorder {
  constructor(line, params, { rejects = null, scenario = '3d', seed = 0 } = {}) {
    this.line = line;
    this.params = params;
    this.rejects = rejects;
    this.scenario = scenario;
    this.seed = seed;
    this.taps = new Taps();
    this.events = [];
  }

  attach() {
    const { line, params, taps } = this;
    if (!line.stations) throw new Error('build the line before recording it');
    if (line.stations.length !== params.stations.length) {
      throw new Error(`params.json has ${params.stations.length} stations, the line ${line.stations.length}`);
    }
    this.clear();
    taps.wrap(line, 'update', (update) => (delta) => {
      const running = line.visible && line.state === 'RUNNING';
      if (running) {
        this.frameStart = this.time;
        this.time += delta * line.speed;
        line.stations.forEach((station, i) => machinesOf(station).forEach((sequencer, machine) => { this.state[i].machines[machine].seqStart = sequencer.now; }));
      }
      update(delta);
    });
    taps.wrap(line, 'reset', (reset) => () => {
      this.resetting = true;
      reset();
      this.resetting = false;
      this.clear();
    });
    line.stations.forEach((station, i) => {
      copiesOf(station).forEach(({ ports }, copy) => {
        taps.wrap(ports.input, 'take', (take) => () => this.take(i, take(), copy));
        taps.wrap(ports.output, 'ready', (ready) => () => {
          const open = ready();
          if (!open) this.blocked(i);
          return open;
        });
        taps.wrap(ports.output, 'put', (put) => (product) => {
          this.handedOn(i, product, copy);
          put(product);
        });
        // A reject gate behind the station takes a bad unit instead (kit/RejectGate.js).
        if (ports.output.reject) taps.wrap(ports.output, 'reject', (reject) => (product) => {
          if (this.mine(i).unit != null) this.rejected(i);
          Object.assign(this.mine(i), { count: 0, ridingIn: false });
          reject(product);
        });
      });
      if (station.copies) this.followLanes(i, station);
      machinesOf(station).forEach((sequencer, machine) => {
        // Whose step is running: ports are asked, and steps begin, only while that machine's sequencer advances.
        taps.wrap(sequencer, 'advance', (advance) => (time) => {
          this.state[i].machine = machine;
          advance(time);
        });
        const { onStepStart } = sequencer;
        taps.set(sequencer, 'onStepStart', (step) => {
          this.stepStarted(i, step);
          onStepStart?.(step);
        });
      });
    });
    return this;
  }

  /** The units between the line and a station's copies (kit/MachineGroup.js): which copy each goes to, and when it is back. */
  followLanes(i, station) {
    const { ports } = station.cycle;
    if (station.before) {
      this.taps.wrap(station, 'sent', (sent) => (product, copy) => {
        this.note(i, 'split', { unit: product.logUnit ?? product.serial, source: this.params.belts[i - 1].id, copy: copy + 1 });
        sent(product, copy);
      });
    }
    if (station.after) {
      this.taps.wrap(ports.output, 'put', (put) => (product) => {
        this.note(i, 'leave', { unit: product.logUnit ?? product.serial, belt: this.params.belts[i].id });
        put(product);
      });
    }
  }

  detach() {
    this.taps.restore();
  }

  clear() {
    this.events = [];
    this.time = 0;
    this.frameStart = 0;
    // Each of a station's machines works on a unit of its own; the station waits for one as a whole.
    this.state = this.line.stations.map((station) => ({
      machine: 0, waiting: copiesOf(station).map(() => false), copies: copiesOf(station).length,
      machines: machinesOf(station).map(() => ({ seqStart: 0, unit: null, phase: null, blocked: false, rejecting: false, count: 0, ridingIn: false })),
    }));
  }

  /** What the machine whose step is running now is doing. */
  mine(i) {
    return this.state[i].machines[this.state[i].machine];
  }

  /** How many units station i packs into one. */
  packsAt(i) {
    return this.params.stations[i].packs ?? 1;
  }

  // ---- events --------------------------------------------------------------------------------

  now(i) {
    const elapsed = machinesOf(this.line.stations[i])[this.state[i].machine].now - this.mine(i).seqStart;
    const t = Math.min(this.time, this.frameStart + Math.max(0, elapsed));
    return Math.round(t * 1e6) / 1e6;
  }

  add(i, kind, fields) {
    if (this.resetting) return;
    this.events.push({ t: this.now(i), kind, station: this.params.stations[i].id, ...fields });
  }

  /** An event of the line around a station, at the end of this frame: no machine's step is running. */
  note(i, kind, fields) {
    if (!this.resetting) this.events.push({ t: Math.round(this.time * 1e6) / 1e6, kind, station: this.params.stations[i].id, ...fields });
  }

  /** Which machine an event is about, at a station with several. */
  machineOf(i) {
    return this.state[i].machines.length > 1 ? { machine: this.state[i].machine + 1 } : {};
  }

  take(i, product, copy = 0) {
    const state = this.mine(i);
    const station = this.state[i];
    if (state.rejecting) this.rejected(i);
    const packs = this.packsAt(i);
    if (!product) {
      if (!station.waiting[copy] && (state.unit == null || state.count < packs)) {
        station.waiting[copy] = this.machineOf(i);
        this.add(i, 'wait', { reason: this.line.stations[i].cycle.ports.input.waiting ?? 'Waiting', ...this.machineOf(i) });
      }
      return product;
    }
    if (this.rejects === false) {
      product.data ??= {};
      product.data.reject = false;
    }
    // A wait ends at the machine that waited: the numbers of a station's machines mean no more than that here.
    const at = station.waiting[copy] || this.machineOf(i);
    station.waiting[copy] = false;
    // A pack goes by the number of the first unit in it, whatever the station calls it.
    const unit = product.logUnit ?? product.serial;
    if (i === 0) this.add(i, 'release', { unit });
    this.add(i, 'arrive', { unit, source: i === 0 ? 'source' : station.copies > 1 ? 'lane' : this.params.belts[i - 1].id, ...at });
    if (packs > 1) {
      if (state.count > 0) this.add(i, 'pack', { unit, into: state.unit });
      else Object.assign(state, { unit, phase: null, blocked: false });
      state.count += 1;
      state.ridingIn = true;
      return product;
    }
    Object.assign(state, { unit, phase: null, blocked: false, rejecting: false });
    // Disposed while the station still holds it: it went into the reject bin. The reject path
    // (paddle back, chute) still belongs to the unit, so the reject is logged when it ends.
    const dispose = product.dispose;
    product.dispose = () => {
      if (state.unit === unit && !this.resetting) state.rejecting = true;
      dispose.call(product);
    };
    return product;
  }

  stepStarted(i, step) {
    const state = this.mine(i);
    if (state.unit == null) return;
    // A station that packs starts its phases once the last unit it takes has ridden in.
    if (state.count > 0 && (state.count < this.packsAt(i) || state.ridingIn)) {
      state.ridingIn = false;
      return;
    }
    const phase = this.params.stations[i].stateToPhase?.[step.state] ?? null;
    if (state.rejecting && phase !== state.phase) {
      this.rejected(i);
      return;
    }
    if (phase === state.phase) return;
    // Blocked, the unit has finished its phases and only waits to leave: the hand-on step that
    // follows (0 s) is not a second output phase (SimPy logs finish, block, leave).
    if (state.blocked) return;
    this.closePhase(i);
    if (phase && PHASES.includes(phase)) {
      state.phase = phase;
      this.add(i, 'start', { unit: state.unit, phase });
    }
  }

  closePhase(i) {
    const state = this.mine(i);
    if (state.phase) this.add(i, 'finish', { unit: state.unit, phase: state.phase });
    state.phase = null;
  }

  blocked(i) {
    const state = this.mine(i);
    if (state.unit == null || state.blocked || i === this.line.stations.length - 1) return;
    this.closePhase(i);
    state.blocked = true;
    this.add(i, 'block', { unit: state.unit, belt: this.params.belts[i].id });
  }

  handedOn(i, product, copy = 0) {
    const state = this.mine(i);
    if (state.unit == null) return;
    this.closePhase(i);
    const last = i === this.line.stations.length - 1;
    if (!last && this.state[i].copies > 1) this.add(i, 'clear', { unit: state.unit, copy: copy + 1 });
    else this.add(i, last ? 'exit' : 'leave', last ? { unit: state.unit } : { unit: state.unit, belt: this.params.belts[i].id });
    if (product && product.serial !== state.unit) product.logUnit = state.unit;
    Object.assign(state, { unit: null, blocked: false, count: 0, ridingIn: false });
  }

  rejected(i) {
    const state = this.mine(i);
    this.closePhase(i);
    this.add(i, 'reject', { unit: state.unit, reason: 'reject bin' });
    Object.assign(state, { unit: null, blocked: false, rejecting: false });
  }

  // ---- the log -------------------------------------------------------------------------------

  log() {
    const { params } = this;
    // A reject path still running when the line finished ends now.
    this.state.forEach((station, i) => station.machines.forEach((state, machine) => {
      station.machine = machine;
      if (state.rejecting) this.rejected(i);
    }));
    const events = [...this.events].sort((a, b) => a.t - b.t);
    return {
      format: 'twinlog',
      formatVersion: 1,
      line: params.line,
      name: params.name,
      source: 'twin',
      scenario: this.scenario,
      seed: this.seed,
      options: { variability: false, breakdowns: false, scrap: this.rejects !== false },
      paramsHash: null,
      modelHash: null,
      runSize: params.runSize,
      horizon: params.horizon,
      stations: params.stations.map(({ id, code, name, label, packs, lanes, stateToPhase }, i) => ({
        id, code, name, label, ...(packs > 1 ? { packs } : {}), ...(this.state[i].machines.length > 1 ? { machines: this.state[i].machines.length } : {}), ...(lanes ? { copies: lanes.length } : {}), stateToPhase,
      })),
      belts: params.belts.map(({ id, from, to, capacity }) => ({ id, from, to, capacity })),
      events,
      summary: null,
    };
  }
}
