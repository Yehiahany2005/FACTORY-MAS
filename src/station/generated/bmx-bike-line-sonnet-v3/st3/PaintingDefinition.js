// ST3 · Painting: numbers only. The frame arrives hanging on the line's hook, stops in the spray
// booth, is sprayed on one side (4 rows), turned 180° on its hook, sprayed on the other side,
// dries and leaves on the hook. Station frame: +X flows, z = 0 is the hook rail, +Z the operator.
export const PAINTING = {
  code: 'ST3',
  title: 'Painting',
  color: '#c0392b',
  bounds: { minX: -2.35, maxX: 2.35, minZ: -1.9, maxZ: 2.1 },
  walkwayZ: 1.1,
  ports: { inputX: -1.6, outputX: 1.6, hookY: 1.8 },
  rail: { postX: 2.1, postZ: -0.45 },
  booth: { size: [2.2, 2.9, 1.6], postX: 1.05, postZ: 0.75, roofY: 2.55, headRailY: 2.3, headRailZ: -0.7 },
  head: { xMin: -0.5, xMax: 0.5, park: { x: 0.55, y: 1.9 }, rows: [1.88, 1.74, 1.6, 1.5], rowSeconds: 12.5, rowBlend: 1.0, coneLength: 0.2, coneRadius: 0.12 },
  tank: { position: [1.6, 0, -0.85] },
  panel: { position: [-1.55, 0, 1.3], yaw: 0.3 },
  stackLight: { position: [1.95, 0, -1.3] },
  recipe: { speed: 0.3, ramp: 0.27, distance: 1.6 },
  passes: 2,
  // Paint of each copy of the booth: the first is booth A (blue), the second booth B (red).
  booths: { A: 'blue', B: 'red' },
  states: Object.freeze({ IDLE: 'IDLE', INFEED: 'INFEED', PREPARING: 'PREPARING', PAINTING: 'PAINTING', TURNING: 'TURNING', DRYING: 'DRYING', OUTPUT: 'OUTPUT', WAITING: 'WAITING', HOLDING: 'HOLDING' }),
  timing: { stop: 2.4, prep: 10, headStart: 6, spray: 50, turn: 8, headPark: 6, dry: 34, turnBack: [22, 30], release: 2.4 },
  stateColors: { INFEED: '#4fb3e8', PREPARING: '#d6e4ec', PAINTING: '#e0453a', TURNING: '#5d8de0', DRYING: '#e3a52b', OUTPUT: '#39c46a', WAITING: '#f2a516', HOLDING: '#f2a516' },
};
