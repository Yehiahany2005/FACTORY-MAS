// ST3 Storage hut: a pusher slides the bottom rim of a magazine stack onto a belt that carries
// it out of the hut through an opening in the right wall to the output port.
export const ST3_STATES = Object.freeze({
  IDLE: 'IDLE',
  WAITING: 'WAITING',
  LOADING: 'LOADING',
  RELEASING: 'RELEASING',
  CONVEYING: 'CONVEYING',
  HOLDING: 'HOLDING',
});

export const ST3 = Object.freeze({
  code: 'ST3',
  title: 'Storage hut',
  color: '#7a8b6f',
  bounds: Object.freeze({ minX: -3.2, maxX: 3.2, minZ: -1.8, maxZ: 1.8 }),
  walkwayZ: 1.5,
  takes: 'cast',
  beltHeight: 0.9,
  ports: Object.freeze({
    input: Object.freeze({ at: [-2.55, 0.9, 0], edge: [-3.2, 0.9, 0] }),
    output: Object.freeze({ at: [2.6, 0.9, 0], edge: [3.2, 0.9, 0] }),
  }),
  belt: Object.freeze({ from: -2.28, to: 3.2, width: 0.55, speed: 0.2, ramp: 0.25 }),
  hut: Object.freeze({ x0: -3.1, x1: -0.9, z0: -1.3, z1: 1.3, wall: 0.1, eaves: 2.4, ridge: 2.7, wallColor: '#c9c2b0', roofColor: '#4d5157' }),
  opening: Object.freeze({ halfWidth: 0.4, height: 1.4 }),
  magazine: Object.freeze({
    shelfTop: 0.9,
    frameColor: '#4a4f55',
    postColor: '#e0b020',
    cylinderColor: '#2c5d8f',
    pusherBack: -2.8,
    pusherForward: -2.3,
    pusherY: 0.99,
    slot: 0.2,
    stackCount: 5,
  }),
  timing: Object.freeze({ ready: 2, push: 3, back: 1.5, carry: 23.5, wait: 0.5 }),
  panelY: 1,
  pallets: Object.freeze({ x: [-1.95, -1.45], z: -0.85, rimsEach: 4 }),
});
