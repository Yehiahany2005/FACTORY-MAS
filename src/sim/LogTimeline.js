/** Whether a stop halts this machine: its own, or one of the whole station (which names no machine). */
const halts = (down, machine) => !down.machine || !machine || down.machine === machine;

/**
 * A twinlog (sim/FORMAT.md) indexed for the 3D line: what each station does with each unit, and
 * when. The log player (SimLineDriver.js) asks it questions while the line runs; it never changes.
 *
 *   const timeline = new LogTimeline(log)
 *   timeline.stations                 the log's stations in line order ({ id, code, label, stateToPhase })
 *   timeline.takes[i]                 station i's units in the order it takes them: [{ unit, t, source, machine? }]
 *   timeline.splits[i]                where station i stands several times: the copy each unit goes to, [{ unit, t, copy }]
 *   timeline.outs[i]                  the units station i hands on, in that order
 *   timeline.handTime(i, unit)        when its machine hands the unit on: onto its own lane there, else leaveTime
 *   timeline.leaveTime(i, unit)       when station i hands the unit on (leave or exit), or null
 *   timeline.phaseEnd(i, unit, phase) when the phase ends for the unit at station i, or null
 *   timeline.rejectedAt(unit)         the index of the station that rejects the unit, or -1
 *   timeline.downAt(i, t, machine)    the stop that halts this machine (1, 2, …) of station i at time t: its own or
 *                                     the whole station's ({ start, end, name, machine? }), or null
 *   timeline.downBetween(i, a, b, machine)  the seconds it is stopped between times a and b
 *   timeline.phaseOf(i, state)        the phase of a step state at station i ('intake' | 'work' | 'output'), or null
 *   timeline.packsAt(i)               how many units station i packs into one (1 when it doesn't pack)
 *   timeline.end                      when the run ends (the summary's makespan, else the last event)
 */
export class LogTimeline {
  constructor(log) {
    this.log = log;
    this.stations = log.stations;
    const index = new Map(log.stations.map((station, i) => [station.id, i]));
    const count = log.stations.length;
    this.takes = Array.from({ length: count }, () => []);
    this.leaves = Array.from({ length: count }, () => new Map());
    this.phases = Array.from({ length: count }, () => new Map());
    this.downs = Array.from({ length: count }, () => []);
    this.outs = Array.from({ length: count }, () => []);
    this.splits = Array.from({ length: count }, () => []);
    this.clears = Array.from({ length: count }, () => new Map());
    this.rejects = new Map();
    let last = 0;
    log.events.forEach((event) => {
      last = Math.max(last, event.t);
      const i = index.get(event.station);
      if (i === undefined) return;
      switch (event.kind) {
        case 'arrive':
          this.takes[i].push({ unit: event.unit, t: event.t, source: event.source, ...(event.machine ? { machine: event.machine } : {}) });
          break;
        case 'finish':
          this.phases[i].set(`${event.unit}:${event.phase}`, event.t);
          break;
        case 'leave':
        case 'exit':
          this.leaves[i].set(event.unit, event.t);
          this.outs[i].push(event.unit);
          break;
        case 'split':
          this.splits[i].push({ unit: event.unit, t: event.t, copy: event.copy });
          break;
        case 'clear':
          this.clears[i].set(event.unit, event.t);
          break;
        case 'reject':
          this.rejects.set(event.unit, i);
          break;
        case 'down':
          this.downs[i].push({ start: event.t, end: Infinity, name: event.name, ...(event.machine ? { machine: event.machine } : {}) });
          break;
        case 'up': {
          const open = this.downs[i].findLast((down) => down.end === Infinity && down.machine === event.machine);
          if (open) open.end = event.t;
          break;
        }
        default:
      }
    });
    this.end = log.summary?.makespan ?? last;
  }

  leaveTime(i, unit) {
    return this.leaves[i]?.get(unit) ?? null;
  }

  handTime(i, unit) {
    return this.clears[i]?.get(unit) ?? this.leaveTime(i, unit);
  }

  phaseEnd(i, unit, phase) {
    return this.phases[i]?.get(`${unit}:${phase}`) ?? null;
  }

  rejectedAt(unit) {
    return this.rejects.get(unit) ?? -1;
  }

  downAt(i, t, machine = null) {
    return this.downs[i]?.find((down) => halts(down, machine) && t >= down.start && t < down.end) ?? null;
  }

  downBetween(i, from, to, machine = null) {
    return (this.downs[i] ?? []).filter((down) => halts(down, machine)).reduce((sum, down) => sum + Math.max(0, Math.min(to, down.end) - Math.max(from, down.start)), 0);
  }

  /** How many units station i packs into each one it hands on (1 when it doesn't pack). */
  packsAt(i) {
    return this.stations[i]?.packs ?? 1;
  }

  phaseOf(i, state) {
    return this.stations[i]?.stateToPhase?.[state] ?? null;
  }
}
