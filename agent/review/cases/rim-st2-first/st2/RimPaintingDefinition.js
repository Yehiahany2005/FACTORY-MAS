// ST2 · Painting: the numbers of the station (spec.json).
// Process: a machined rim rides in through the entry door onto a turntable inside a closed spray
// booth, is clamped, sprayed in two passes by a six-axis arm while the table turns, dries, rides
// out through the exit door to the camera, and leaves on the belt (good) or is pushed onto the
// reject table (bad).
export const PAINTING = {
  code: 'ST2',
  title: 'Painting',
  bounds: { minX: -2.75, maxX: 2.75, minZ: -2.25, maxZ: 2.25 },
  beltHeight: 0.9,
  beltWidth: 0.55,
  ports: { input: { at: [-1.6, 0.9, 0], edge: [-2.75, 0.9, 0] }, output: { at: [2.5, 0.9, 0], edge: [2.75, 0.9, 0] } },
  belt: { speed: 0.5, ramp: 0.4 },
  cameraX: 2.0,
  booth: { half: 1.25, height: 2.6, doorX: 1.2, doorSlot: 0.9, doorLift: 0.48, doorBottom: 0.92 },
  robot: { position: [0, 0, -0.95], heading: -1.5708, maxGap: 0.2, home: { x: 0.4, y: 1.3, z: -0.55, yaw: 0 }, sprayY: 1.2 },
  sprayZ: [-0.03, -0.16, -0.27],
  pusher: { x: 2.0, restFace: -0.35, stroke: 0.735, rimZ: 0.6, rimRadius: 0.225 },
  rejectTable: { center: [2.0, 0.6], keep: 3, stackStep: 0.2 },
  timing: { door: 1, rimIn: 3.6, clamp: 1, armStart: 2, spray: 14, armHome: 2, dry: 10, unclamp: 0.8, toCamera: 4.4, camera: 2.8, out: 1.4, push: 1.5, pushOut: 1.2, wait: 0.5 },
  rejectRule: { second: 0, every: 50 },
};

export const PAINTING_STATES = Object.freeze({
  IDLE: 'IDLE', INFEED: 'INFEED', PAINTING: 'PAINTING', DRYING: 'DRYING', INSPECTING: 'INSPECTING',
  OUTPUT: 'OUTPUT', REJECTING: 'REJECTING', WAITING: 'WAITING', HOLDING: 'HOLDING',
});
