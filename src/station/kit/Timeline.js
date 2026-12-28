import * as THREE from 'three';
import { smoother } from './Motion.js';

/**
 * Several things that move at the same time on one clock: two arms, a hoist, clamps. Each gets a
 * channel with its moves; events (a gripper takes a part, a stage changes) happen at their moment,
 * with everything standing where it should at that moment, whatever the frame rate or the speed.
 *
 *   const plan = new Timeline();
 *   const arm = plan.robot(robot);                 a channel for a robot (Robots.js), from where its tool is
 *   const clamp = plan.value(0, (v) => …);         a channel for one number
 *   arm.to(2, 3.5, { x, y, z, yaw });              from second 2 to 3.5, to there (eased); between moves it holds
 *   plan.at(3.5, () => …);                         once, at second 3.5
 *   plan.each((t) => …);                           every frame, after everything has moved
 *   queueTimeline(machine, plan, [{ state, label, until, status }, …]);
 *
 * queueTimeline puts it on a machine's sequencer as steps that follow each other, each `until` its
 * second, so the read-outs, the pace and the simulation's log see ordinary steps.
 */
export class Timeline {
  constructor() {
    this.channels = [];
    this.events = [];
    this.followers = [];
    this.now = 0;
    this.sorted = false;
  }

  channel(start, blend, apply) {
    const moves = [];
    let near = 0; // where the last answer was: time mostly goes on by one frame
    const poseAt = (t) => {
      if (near && t < moves[near - 1].end) near = 0;
      while (near < moves.length && t >= moves[near].end) near += 1;
      const before = near ? moves[near - 1].goal : start;
      const move = moves[near];
      if (!move || t < move.start) return before;
      return blend(before, move.goal, move.ease((t - move.start) / (move.end - move.start)));
    };
    let last = null;
    const channel = {
      to(begin, end, to, ease = smoother) {
        if (moves.length && begin < moves.at(-1).end - 1e-6) throw new Error(`Timeline: a move begins at ${begin} s, before the last one ends (${moves.at(-1).end} s)`);
        const before = moves.at(-1)?.goal ?? start;
        moves.push({ start: begin, end, ease, goal: typeof before === 'object' ? { ...before, ...to } : to });
        return channel;
      },
      at: poseAt,
      get end() { return moves.at(-1)?.end ?? 0; },
      get goal() { return poseAt(Infinity); },
      apply(t) {
        const pose = poseAt(t);
        if (pose === last || (last && typeof pose === 'object' && pose.x === last.x && pose.y === last.y && pose.z === last.z && pose.yaw === last.yaw)) return;
        last = pose;
        apply(pose);
      },
    };
    this.channels.push(channel);
    return channel;
  }

  robot(robot, start = robot.state) {
    const { x, y, z, yaw } = start;
    const { lerp } = THREE.MathUtils;
    // The wrist turns by the numbers it is given, so it unwinds as it wound and never runs out of turns.
    const straight = (a, b, t) => ({ x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t), yaw: lerp(a.yaw, b.yaw, t) });
    return this.channel({ x, y, z, yaw }, (a, b, t) => (robot.blend ? robot.blend(a, b, t) : straight(a, b, t)), (pose) => robot.setTool(pose));
  }

  value(start, apply) {
    return this.channel(start, THREE.MathUtils.lerp, apply);
  }

  at(t, run) { this.events.push({ t, run }); }

  each(run) { this.followers.push(run); }

  place(t) {
    this.channels.forEach((channel) => channel.apply(t));
    this.followers.forEach((run) => run(t));
  }

  /** On to second `t`: the events on the way happen in order, each with everything in its place. */
  run(t) {
    if (!this.sorted) {
      this.events.sort((a, b) => a.t - b.t);
      this.sorted = true;
    }
    while (this.events.length && this.events[0].t <= t + 1e-9) {
      const event = this.events.shift();
      this.place(event.t);
      event.run();
    }
    this.now = t;
    this.place(t);
  }
}

export function queueTimeline(machine, plan, steps) {
  let from = 0;
  steps.forEach(({ state, label, until, status = {}, onStart, onEnd }) => {
    const start = from;
    const length = until - start;
    if (length < -1e-9) throw new Error(`Timeline: "${label}" ends before it begins`);
    machine.queue(state, label, length, status, { onStart, onUpdate: (progress) => plan.run(start + progress * length), onEnd });
    from = until;
  });
}
