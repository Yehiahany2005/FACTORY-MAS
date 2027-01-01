// The parts a line adds around its stations: copies side by side (GroupLayout.js, MachineGroup.js) and the reject gate (RejectGate.js).
import { describe, expect, it } from 'vitest';
import { box, group } from './Geometry.js';
import { gateSize, groupLayout } from './GroupLayout.js';
import { ProductionLine } from './Line.js';
import { StepSequencer } from './StepSequencer.js';

globalThis.document ??= { createElement: () => ({ width: 1, height: 1, getContext: () => new Proxy({}, { get: () => () => ({ width: 1 }) }) }) };

/** A station as the kit's contract has it: takes a unit, works `seconds` on it, hands it on. */
const stationOf = (seconds) => class {
  constructor({ scene }) {
    this.scene = scene;
    const cycle = {
      ports: { input: {}, output: {} }, running: false, held: null, status: { state: 'IDLE', step: 'Ready', rejects: 0 },
      reset: () => { cycle.sequencer.clear(); cycle.held = null; },
    };
    cycle.sequencer = new StepSequencer({
      plan: () => {
        const { sequencer, ports } = cycle;
        if (cycle.held) {
          if (!ports.output.ready()) { sequencer.queue('HOLDING', 'Holding', 0.1, {}); return; }
          const unit = cycle.held;
          cycle.held = null;
          ports.output.put(unit);
        }
        const unit = ports.input.take();
        if (!unit) { sequencer.queue('WAITING', 'Waiting', 0.1, {}); return; }
        sequencer.queue('WORKING', 'Working', seconds, {}, { onEnd: () => { cycle.held = unit; } });
      },
      onStepStart: (step) => Object.assign(cycle.status, { state: step.state, step: step.label }),
    });
    this.cycle = cycle;
  }

  build() { this.root = group(this.scene, 'Station'); }
  startCycle() { this.cycle.running = true; }
  resetCycle() { this.cycle.running = false; this.cycle.reset(); }
  setCycleSpeed(speed) { this.speed = speed; }
  update(delta) { if (this.cycle.running) this.cycle.sequencer.advance(delta * (this.speed ?? 1)); }
};

const ports = { input: { at: [-1.5, 0.9, 0], edge: [-2, 0.9, 0] }, output: { at: [1.5, 0.9, 0], edge: [2, 0.9, 0] } };
const footprint = { center: [0, 0], size: [4, 3] };

function lineOf(seconds, more = [{}, {}, {}], runSize = 12) {
  const made = [];
  const line = new ProductionLine({
    scene: group(null, 'Scene'), renderer: null, runSize,
    stations: seconds.map((time, i) => ({ id: `ST${i + 1}`, name: `ST${i + 1}`, Station: stationOf(time), ports, footprint, ...more[i] })),
    layout: { template: 'straight', gap: 2, aisle: 1.5 }, belt: { width: 0.4, speed: 0.5, pitch: 0.5 },
    product: { stage: 'raw', create: ({ serial }) => { const root = group(null, `Unit ${serial}`); box(root, [0.2, 0.2, 0.2], [0, 0.1, 0], undefined, 'Body'); const unit = { serial, root, data: {}, gone: false, dispose() { unit.gone = true; root.removeFromParent(); } }; made.push(unit); return unit; } },
  });
  line.build();
  line.root.visible = true;
  line.start();
  return { line, made };
}

/** Runs the line to its end: seconds, or Infinity when it never comes. */
function finish(line, each = () => {}, limit = 5000) {
  while (line.state !== 'FINISHED') {
    line.update(0.05);
    each();
    if (line.time > limit) return Infinity;
  }
  return line.time;
}

const twice = (machines = 2) => ({ group: { machines, places: Array.from({ length: machines }, () => ({ in: 1, out: 2 })) } });

describe('a station the line has several times', () => {
  it('stands beside itself, clear of its own floor and aisle, with lanes that meet the line', () => {
    const like = { kind: 'belt', width: 0.4, speed: 0.5, pitch: 0.5 };
    const layout = groupLayout({ footprint, input: ports.input, output: ports.output }, { machines: 4, aisle: 1.5, before: like, after: like });
    expect(layout.copies.map(({ z }) => z)).toEqual([0, -4.5, 4.5, -9]);
    layout.lanes.forEach((lane, n) => {
      expect(lane.in.points.at(0)).toEqual([layout.input.at[0], 0]);
      expect(lane.in.points.at(-1)).toEqual([-1.5, layout.copies[n].z]);
      expect(lane.out.points.at(-1)).toEqual([layout.output.at[0], 0]);
    });
    // The line's own belts begin as far inside the group's edge as inside the station's.
    expect(layout.input.at[0] - layout.input.edge[0]).toBeCloseTo(0.5);
    const more = groupLayout({ footprint, input: ports.input, output: ports.output }, { machines: 4, before: like, after: like, gate: 1 });
    expect(more.footprint.size[0] - layout.footprint.size[0]).toBeCloseTo(1);
  });

  it('takes units in at the middle of its copies when asked, and the copies and the way out stay', () => {
    const like = { kind: 'belt', width: 0.4, speed: 0.5, pitch: 0.5 };
    const of = (machines, feed) => groupLayout({ footprint, input: ports.input, output: ports.output }, { machines, aisle: 1.5, before: like, after: like, feed });
    const [two, four] = [of(2, 'middle'), of(4, 'middle')];
    expect(two.input.at[2]).toBe(-2.25);
    expect(two.input.edge[2]).toBe(-2.25);
    expect(two.copies).toEqual(of(2).copies);
    expect(two.output).toEqual(of(2).output);
    // As far to one copy as to the other.
    expect(two.lanes[0].in.length).toBeCloseTo(two.lanes[1].in.length);
    // Of four, the two on one side each have a cross belt of their own.
    const crossOf = (layout, n) => layout.lanes[n].in.points.find(([, z], i, all) => all[i + 1] && all[i + 1][1] !== z)[0];
    expect(crossOf(four, 0)).toBe(crossOf(four, 1));
    expect(crossOf(four, 2)).toBe(crossOf(four, 3));
    expect(crossOf(four, 2)).toBeLessThan(crossOf(four, 0));
    // With three the middle is the first copy: nothing changes.
    expect(of(3, 'middle')).toEqual(of(3));
  });

  it('runs to its end with the station before it in the middle, and no unit is lost', () => {
    const { line } = lineOf([1, 20, 1], [{}, { group: { ...twice().group, feed: 'middle' } }, {}]);
    expect(finish(line)).toBeLessThan(finish(lineOf([1, 20, 1]).line) * 0.75);
    expect(line.completed).toBe(12);
    const [first, group] = line.stations.map(({ root }) => root.position.z);
    expect(first - group).toBeCloseTo(-2.25);
  });

  it('shares the work, keeps every unit, and no unit jumps', () => {
    const alone = finish(lineOf([1, 20, 1]).line);
    const { line, made } = lineOf([1, 20, 1], [{}, twice(), {}]);
    const last = new Map();
    const jumps = [];
    const time = finish(line, () => made.filter(({ gone, root }) => !gone && root.parent).forEach(({ serial, root }) => {
      const at = root.getWorldPosition(root.position.clone());
      const before = last.get(serial);
      // Inside these plain stations a unit isn't moved: only the way between them counts.
      if (before && at.distanceTo(before) > 0.06 && Math.abs(at.z) > 0.01) jumps.push([serial, at.distanceTo(before)]);
      last.set(serial, at);
    }));
    expect(line.completed).toBe(12);
    expect(time).toBeLessThan(alone * 0.7);
    expect(jumps.filter(([, far]) => far > 3.1)).toEqual([]);
    expect(line.stations[1].cycle.sequencers).toHaveLength(2);
  });

  it('lets no copy wait for ever while the line behind it is full', () => {
    // The first copy's way back is the shortest: in the order of who fits first, it would never have a turn.
    const near = { ...ports, output: { at: [1.95, 0.9, 0], edge: [2, 0.9, 0] } };
    const { line } = lineOf([1, 12, 20], [{}, { ...twice(), ports: near }, {}], 30);
    const counts = [0, 0];
    const { sent } = line.stations[1];
    line.stations[1].sent = (product, copy) => { counts[copy] += 1; sent(product, copy); };
    expect(finish(line)).toBeLessThan(Infinity);
    expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(2);
  });
});

describe('a reject gate', () => {
  const gate = { ...gateSize({ pitch: 0.5, width: 0.4 }), share: 0.25 };

  it('takes its share out of the line, spread evenly, and the run still ends', () => {
    const { line, made } = lineOf([1, 4, 1], [{}, { gate }, {}]);
    const plain = finish(lineOf([1, 4, 1]).line);
    const time = finish(line);
    expect([line.completed, line.rejected, line.status.inProcess]).toEqual([9, 3, 0]);
    expect(time).toBeLessThanOrEqual(plain + 0.1);
    // The last bad one lies in the bin, the ones before it are gone.
    const bad = [4, 8, 12].map((serial) => made.find((unit) => unit.serial === serial));
    expect(bad.map(({ gone }) => gone)).toEqual([true, true, false]);
    line.update(0);
    line.reset();
    expect([line.rejected, bad[2].gone]).toEqual([0, true]);
  });

  it('does what the log says, when one is played', () => {
    const { line } = lineOf([1, 4, 1], [{}, { gate }, {}]);
    const { create } = line.product;
    line.product.create = (given) => { const unit = create(given); unit.data.reject = given.serial === 2; return unit; };
    finish(line);
    expect([line.completed, line.rejected]).toEqual([11, 1]);
  });

  it('stands behind every copy of a station, and behind the last station', () => {
    const { line } = lineOf([1, 8, 1], [{}, { ...twice(), gate }, { gate }]);
    finish(line);
    expect(line.rejected).toBeGreaterThan(2);
    expect(line.completed + line.rejected).toBe(12);
    expect(line.status.inProcess).toBe(0);
  });
});
