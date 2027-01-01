import { LogTimeline } from './LogTimeline.js';
import { Taps, copiesOf, machinesOf } from './lineTaps.js';

const EPS = 1e-6;
/** The shortest a wait or hold step may be cut to, so a station never spins inside one frame. */
const MIN_POLL = 0.02;

/**
 * Plays a SimPy run (a twinlog, sim/FORMAT.md) on a built ProductionLine: SimPy decides **when**,
 * the 3D line still decides **how** everything moves (D46; docs/architecture/STATION_BUILDER_AGENT.md section 27).
 *
 *   const driver = new SimLineDriver(line, log)
 *   driver.attach()     after line.build() (lineRuntime's show() does it for ?simlog=…)
 *   driver.detach()     the line is self-timed again
 *   driver.time         the log's clock: line seconds since Start (frame time × speed)
 *   driver.lateness     { now, max }: how far the 3D line ran behind the log, in sim seconds
 *
 * A station with several machines side by side (`cycle.sequencers`) works on a unit in each: the
 * driver keeps what each machine holds apart, and knows whose step asks for a unit or hands one on
 * because that machine's sequencer is the one advancing. The log numbers the machines and so says which one is
 * stopped; a station with machines of its own shares its units out itself, so a machine here answers to the
 * number whose unit it holds (`as`). Where the line has the station several times (kit/MachineGroup.js), the log's
 * `split` says which copy a unit goes to, and `clear` when that copy has handed it on.
 *
 * It changes no station code. It works through what every kit station already has:
 * - **Ports.** `input.take()` gives nothing until the log says the station takes its next unit,
 *   so the station shows WAITING with the line's own text; `output.ready()` stays false until the
 *   log's `leave`, so it shows HOLDING. The unit taken is checked against the log's (serials are
 *   the log's units).
 * - **Steps.** The kit StepSequencer's `stretch` hook: as each step begins, its phase (from the
 *   step's state, `stateToPhase` in the log) is stretched so the phase ends at the log's `finish`.
 *   It is anchored to that end, so a phase that starts late runs faster and catches up (at most 3×,
 *   and at most 20× slower). A wait or hold step is cut to end when the log's next take or leave
 *   is due, so a station doesn't lose its poll time.
 * - **Breakdowns.** Between a `down` and its `up` the sequencer of that machine is paused (of all the station's
 *   machines when the log names none), the stack light shows `alarm` and `status.step` names the breakdown;
 *   `status.state` is `DOWN` once no machine of it works on.
 * - **Scrap.** Every unit gets `product.data.reject`: true only at the station the log rejects it
 *   at. Stations follow it (kit handbook 14.1).
 *
 * The line's status shows the timeline (`SimPy log · seed 8 · scenario base · on time`).
 */
export class SimLineDriver {
  constructor(line, log, { maxCatchUp = 3, maxStretch = 20 } = {}) {
    this.line = line;
    this.log = log;
    this.timeline = new LogTimeline(log);
    this.maxCatchUp = maxCatchUp;
    this.maxStretch = maxStretch;
    this.taps = new Taps();
    this.attached = false;
    this.problems = [];
    this.reset();
  }

  /** Why this log can't be played on this line (empty when it can). */
  get mismatch() {
    const problems = [];
    if (!this.line.stations) problems.push('the line is not built yet');
    else if (this.line.stations.length !== this.timeline.stations.length) {
      problems.push(`the log has ${this.timeline.stations.length} stations, the line ${this.line.stations.length}`);
    }
    // A shift log (batch 8) runs as long as the shift, not a number of units: ShiftPlayer.js opens the line's supply.
    if (!this.log.shift && this.line.runSize !== undefined && this.log.runSize !== this.line.runSize) {
      problems.push(`the log runs ${this.log.runSize} units, the line ${this.line.runSize}`);
    }
    return problems;
  }

  reset() {
    this.time = 0;
    this.frameStart = 0;
    this.lateness = { now: 0, max: 0 };
    this.state = (this.line.stations ?? []).map((_station) => ({
      split: 0, back: 0, machine: 0,
      machines: machinesOf(_station).map((_, n) => ({ as: n + 1, held: null, done: false, seqStart: 0, count: 0, ridingIn: false, down: null })),
      copies: copiesOf(_station).map(({ first, count }) => ({ first, count, taken: 0, before: null })),
    }));
    if (this.attached) this.showTimeline();
  }

  attach() {
    const problems = this.mismatch;
    if (problems.length) throw new Error(`This SimPy log doesn't fit the line: ${problems.join('; ')}.`);
    const { line, taps } = this;
    this.attached = true;
    this.reset();

    taps.wrap(line, 'update', (update) => (delta) => {
      const running = line.visible && line.state === 'RUNNING';
      if (running) this.beginFrame(delta * line.speed);
      update(delta);
      if (running) this.endFrame();
    });
    taps.wrap(line, 'reset', (reset) => () => {
      reset();
      this.reset();
    });

    line.stations.forEach((station, i) => {
      copiesOf(station).forEach(({ station: one, ports }, copy) => {
        taps.wrap(ports.input, 'take', (take) => () => this.take(i, take, copy));
        taps.wrap(ports.output, 'ready', (ready) => () => this.ready(i, ready));
        taps.wrap(ports.output, 'put', (put) => (product) => {
          const mine = this.mine(i);
          if (mine.held != null && product.serial !== mine.held) product.logUnit = mine.held;
          Object.assign(mine, { held: null, done: false, count: 0, ridingIn: false });
          put(product);
        });
        if (ports.output.reject) taps.wrap(ports.output, 'reject', (reject) => (product) => {
          Object.assign(this.mine(i), { held: null, done: false, count: 0, ridingIn: false });
          reject(product);
        });
        taps.wrap(one.cycle, 'update', (update) => (delta) => {
          update(delta);
          this.showDown(i, one, copy);
        });
      });
      machinesOf(station).forEach((sequencer, machine) => {
        taps.wrap(sequencer, 'advance', (advance) => (time) => {
          const { down } = this.state[i].machines[machine];
          this.state[i].machine = machine;
          if (!down || down.ending || this.owes(i, down)) advance(time);
        });
        taps.set(sequencer, 'stretch', (step, queued) => this.stretch(i, step, queued));
      });
      if (station.copies) this.followLanes(i, station);
    });
    this.showTimeline();
    return this;
  }

  /** The units between the line and a station's copies: each goes to the copy the log says, and leaves when it says. */
  followLanes(i, station) {
    const { taps, timeline } = this;
    const { ports } = station.cycle;
    if (station.before) {
      taps.set(station, 'route', () => (timeline.splits[i][this.state[i].split]?.copy ?? 1) - 1);
      taps.wrap(ports.input, 'take', (take) => () => {
        const next = timeline.splits[i][this.state[i].split];
        if (!next || this.time + EPS < next.t) return null;
        const product = take();
        if (!product) return null;
        this.state[i].split += 1;
        this.check(i, product, next.unit);
        return product;
      });
    }
    if (station.after) {
      taps.set(station, 'nextOut', (product) => timeline.outs[i][this.state[i].back] === (product.logUnit ?? product.serial));
      taps.wrap(station, 'back', (back) => (product) => {
        this.state[i].back += 1;
        back(product);
      });
      taps.wrap(ports.output, 'ready', (ready) => (product) => {
        const leave = timeline.leaveTime(i, product?.logUnit ?? product?.serial);
        return (leave == null || this.time + EPS >= leave) && ready();
      });
    }
  }

  /** Notes a unit that is not the one the log has there. */
  check(i, product, unit) {
    const serial = product.logUnit ?? product.serial;
    if (serial !== unit) this.problems.push(`${this.label(i)} took unit ${serial} where the log has unit ${unit}`);
  }

  detach() {
    this.taps.restore();
    this.attached = false;
    this.line.timeline = 'Self-timed';
  }

  /** What the machine whose step is running now holds (a station's only machine, mostly). */
  mine(i) {
    return this.state[i].machines[this.state[i].machine];
  }

  // ---- the clock -------------------------------------------------------------------------------

  beginFrame(seconds) {
    this.frameStart = this.time;
    this.time += seconds;
    this.line.stations.forEach((station, i) => {
      const state = this.state[i];
      machinesOf(station).forEach((sequencer, n) => {
        const machine = state.machines[n];
        machine.seqStart = sequencer.now;
        const down = this.timeline.downAt(i, this.frameStart, machine.as);
        if (down && !machine.down) machine.down = down;
        else if (!down && machine.down) machine.down = { ...machine.down, ending: true };
      });
    });
  }

  endFrame() {
    this.line.stations.forEach((_, i) => {
      this.state[i].machines.forEach((machine) => { if (machine.down?.ending) machine.down = null; });
    });
    this.showTimeline();
  }

  /** The exact log time at station i inside the frame: its running machine's sequencer goes at the line's speed. */
  at(i) {
    const elapsed = machinesOf(this.line.stations[i])[this.state[i].machine].now - this.mine(i).seqStart;
    return Math.min(this.time, this.frameStart + Math.max(0, elapsed));
  }

  late(i, due) {
    const late = Math.max(0, this.at(i) - due);
    this.lateness.now = late;
    this.lateness.max = Math.max(this.lateness.max, late);
  }

  // ---- ports -----------------------------------------------------------------------------------

  take(i, take, copy = 0) {
    const state = this.mine(i);
    const at = this.state[i].copies[copy];
    const next = this.takesOf(i, copy)[at.taken];
    if (!next || this.at(i) + EPS < next.t) return null;
    // The supply of a first station that stands several times hands out its units in their order.
    if (i === 0 && this.state[i].copies.length > 1 && this.timeline.takes[i][this.state[i].copies.reduce((sum, { taken }) => sum + taken, 0)] !== next) return null;
    const product = take();
    if (!product) return null;
    at.taken += 1;
    this.check(i, product, next.unit);
    // From here this machine is the one the log means by that number; whoever was it gets this one's.
    if (next.machine && state.as !== next.machine) {
      const other = this.state[i].machines.find((machine) => machine.as === next.machine);
      if (other) other.as = state.as;
      state.as = next.machine;
    }
    product.data ??= {};
    product.data.reject = this.timeline.rejectedAt(next.unit) === i;
    this.late(i, next.t);
    if (this.timeline.packsAt(i) > 1) {
      // The pack goes by its first unit; the station disposes the others as it packs them.
      if (state.count === 0) Object.assign(state, { held: next.unit, done: false });
      state.count += 1;
      state.ridingIn = true;
      return product;
    }
    state.held = next.unit;
    state.done = false;
    // A unit the station disposes while it still holds it went into its reject bin.
    const dispose = product.dispose;
    product.dispose = () => {
      if (state.held === next.unit) {
        state.held = null;
        state.done = false;
      }
      dispose.call(product);
    };
    return product;
  }

  /** The units a copy of station i takes, in order; all the station's when it stands once. */
  takesOf(i, copy) {
    const all = this.timeline.takes[i];
    const { copies } = this.state[i];
    if (copies.length === 1) return all;
    this.takesByCopy ??= new Map();
    const key = `${i}/${copy}`;
    if (!this.takesByCopy.has(key)) this.takesByCopy.set(key, all.filter(({ machine }) => machine > copies[copy].first && machine <= copies[copy].first + copies[copy].count));
    return this.takesByCopy.get(key);
  }

  /** What the machine whose step is running takes next, or nothing. */
  nextOf(i) {
    const { machine, copies } = this.state[i];
    const copy = copies.findIndex(({ first, count }) => machine >= first && machine < first + count);
    return this.takesOf(i, copy)[copies[copy].taken];
  }

  /**
   * Whether the running machine is still behind with what it did before it stopped: a stop often starts the
   * moment a unit is handed on and the next one taken, and a lane may have room for it a frame later.
   */
  owes(i, down) {
    const state = this.mine(i);
    if (state.held != null) return (this.timeline.handTime(i, state.held) ?? Infinity) <= down.start + EPS;
    const next = this.nextOf(i);
    return Boolean(next) && (next.machine ?? state.as) === state.as && next.t <= down.start + EPS;
  }

  ready(i, ready) {
    const state = this.mine(i);
    if (state.held != null) {
      state.done = true;
      const leave = this.timeline.handTime(i, state.held);
      if (leave != null) {
        if (this.at(i) + EPS < leave) return false;
        const open = ready();
        if (open) this.late(i, leave);
        return open;
      }
    }
    return ready();
  }

  // ---- steps -----------------------------------------------------------------------------------

  stretch(i, step, queued) {
    const state = this.mine(i);
    const next = this.nextOf(i);
    const now = this.at(i);
    const phase = this.timeline.phaseOf(i, step.state);
    const packs = this.timeline.packsAt(i);
    if (packs > 1 && state.count > 0 && (state.count < packs || state.ridingIn)) {
      // Units riding in: in time for the next one, and for the last, within half of the intake phase.
      state.ridingIn = false;
      const intake = this.timeline.phaseEnd(i, state.held, 'intake');
      const room = state.count < packs ? next?.t - now : (intake - now) / 2;
      return step.duration > 0 && Number.isFinite(room) ? Math.min(step.duration, Math.max(MIN_POLL, room)) : step.duration;
    }
    if (!phase || state.held == null) {
      if (!(step.duration > 0)) return step.duration;
      // A wait or hold step: end it when the log's next take or leave is due (never later than planned).
      const due = state.held == null
        ? next?.t
        : state.done ? this.timeline.handTime(i, state.held) : null;
      if (due == null) return step.duration;
      return Math.min(step.duration, Math.max(MIN_POLL, due - now));
    }
    const end = this.timeline.phaseEnd(i, state.held, phase);
    if (end == null) return step.duration;
    let nominal = step.duration;
    for (const later of queued) {
      if (this.timeline.phaseOf(i, later.state) !== phase) break;
      nominal += later.duration;
    }
    if (!(nominal > 0) || !(step.duration > 0)) return step.duration;
    // A breakdown before the phase ends pauses the station anyway: only the time it works counts.
    const working = end - now - this.timeline.downBetween(i, now, end, state.as);
    const factor = Math.min(this.maxStretch, Math.max(1 / this.maxCatchUp, working / nominal));
    return step.duration * factor;
  }

  // ---- what the line shows ---------------------------------------------------------------------

  showDown(i, station, copy) {
    const at = this.state[i].copies[copy];
    const machines = this.state[i].machines.slice(at.first, at.first + at.count);
    const stopped = machines.filter(({ down }) => down && !down.ending);
    const { status } = station.cycle;
    if (stopped.length) {
      at.before ??= { state: status.state, step: status.step };
      const all = stopped.length === machines.length;
      if (all) status.state = 'DOWN';
      status.step = all ? `Breakdown: ${stopped[0].down.name}` : `Machine ${stopped.map(({ as }) => as).join(' and ')} stopped: ${stopped[0].down.name}`;
      station.parts?.stackLight?.set('alarm');
    } else if (at.before) {
      const { active } = machinesOf(station)[Math.max(0, Math.min(this.state[i].machine - at.first, at.count - 1))];
      if (status.state === 'DOWN' || /^(Breakdown|Machine .* stopped): /.test(status.step)) {
        status.state = active?.state ?? at.before.state;
        status.step = active?.label ?? at.before.step;
      }
      at.before = null;
    }
  }

  label(i) {
    const station = this.timeline.stations[i];
    return station.label ?? station.code ?? station.id;
  }

  showTimeline() {
    const late = this.lateness.now;
    const pace = late < 0.05 ? 'on time' : `${late.toFixed(1)} s behind`;
    this.line.timeline = `SimPy log · seed ${this.log.seed} · scenario ${this.log.scenario} · ${pace}`;
  }
}
