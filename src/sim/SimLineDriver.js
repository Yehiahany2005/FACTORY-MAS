import { LogTimeline } from './LogTimeline.js';
import { Taps, machinesOf } from './lineTaps.js';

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
 * because that machine's sequencer is the one advancing.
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
 * - **Breakdowns.** Between a station's `down` and `up` its sequencer is paused, `status.state`
 *   is `DOWN`, `status.step` names the breakdown and the stack light shows `alarm`.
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
      taken: 0, down: null, machine: 0,
      machines: machinesOf(_station).map(() => ({ held: null, done: false, seqStart: 0, count: 0, ridingIn: false })),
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
      const { ports } = station.cycle;
      taps.wrap(ports.input, 'take', (take) => () => this.take(i, take));
      taps.wrap(ports.output, 'ready', (ready) => () => this.ready(i, ready));
      taps.wrap(ports.output, 'put', (put) => (product) => {
        const mine = this.mine(i);
        if (mine.held != null && product.serial !== mine.held) product.logUnit = mine.held;
        Object.assign(mine, { held: null, done: false, count: 0, ridingIn: false });
        put(product);
      });
      machinesOf(station).forEach((sequencer, machine) => {
        taps.wrap(sequencer, 'advance', (advance) => (time) => {
          const { down } = this.state[i];
          this.state[i].machine = machine;
          if (!down || down.ending) advance(time);
        });
        taps.set(sequencer, 'stretch', (step, queued) => this.stretch(i, step, queued));
      });
      taps.wrap(station.cycle, 'update', (update) => (delta) => {
        update(delta);
        this.showDown(i, station);
      });
    });
    this.showTimeline();
    return this;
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
      machinesOf(station).forEach((sequencer, machine) => { state.machines[machine].seqStart = sequencer.now; });
      const down = this.timeline.downAt(i, this.frameStart);
      if (down && !state.down) state.down = { ...down, before: null };
      else if (!down && state.down) state.down = { ...state.down, ending: true };
    });
  }

  endFrame() {
    this.line.stations.forEach((station, i) => {
      if (this.state[i].down?.ending) this.state[i].down = null;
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

  take(i, take) {
    const state = this.mine(i);
    const next = this.timeline.takes[i][this.state[i].taken];
    if (!next || this.at(i) + EPS < next.t) return null;
    const product = take();
    if (!product) return null;
    this.state[i].taken += 1;
    if ((product.logUnit ?? product.serial) !== next.unit) {
      this.problems.push(`${this.label(i)} took unit ${product.logUnit ?? product.serial} where the log has unit ${next.unit}`);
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

  ready(i, ready) {
    const state = this.mine(i);
    if (state.held != null) {
      state.done = true;
      const leave = this.timeline.leaveTime(i, state.held);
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
    const { taken } = this.state[i];
    const now = this.at(i);
    const phase = this.timeline.phaseOf(i, step.state);
    const packs = this.timeline.packsAt(i);
    if (packs > 1 && state.count > 0 && (state.count < packs || state.ridingIn)) {
      // Units riding in: in time for the next one, and for the last, within half of the intake phase.
      state.ridingIn = false;
      const intake = this.timeline.phaseEnd(i, state.held, 'intake');
      const room = state.count < packs ? this.timeline.takes[i][taken]?.t - now : (intake - now) / 2;
      return step.duration > 0 && Number.isFinite(room) ? Math.min(step.duration, Math.max(MIN_POLL, room)) : step.duration;
    }
    if (!phase || state.held == null) {
      if (!(step.duration > 0)) return step.duration;
      // A wait or hold step: end it when the log's next take or leave is due (never later than planned).
      const due = state.held == null
        ? this.timeline.takes[i][taken]?.t
        : state.done ? this.timeline.leaveTime(i, state.held) : null;
      if (due == null) return step.duration;
      return Math.min(step.duration, Math.max(MIN_POLL, due - now));
    }
    const end = this.timeline.phaseEnd(i, state.held, phase);
    if (end == null) return step.duration;
    let nominal = step.duration;
    for (const next of queued) {
      if (this.timeline.phaseOf(i, next.state) !== phase) break;
      nominal += next.duration;
    }
    if (!(nominal > 0) || !(step.duration > 0)) return step.duration;
    // A breakdown before the phase ends pauses the station anyway: only the time it works counts.
    const working = end - now - this.timeline.downBetween(i, now, end);
    const factor = Math.min(this.maxStretch, Math.max(1 / this.maxCatchUp, working / nominal));
    return step.duration * factor;
  }

  // ---- what the line shows ---------------------------------------------------------------------

  showDown(i, station) {
    const state = this.state[i];
    const { status } = station.cycle;
    if (state.down && !state.down.ending) {
      if (!state.down.before) state.down.before = { state: status.state, step: status.step };
      status.state = 'DOWN';
      status.step = `Breakdown: ${state.down.name}`;
      station.parts?.stackLight?.set('alarm');
    } else if (state.down?.before && status.state === 'DOWN') {
      const { active } = machinesOf(station)[state.machine];
      status.state = active?.state ?? state.down.before.state;
      status.step = active?.label ?? state.down.before.step;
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
