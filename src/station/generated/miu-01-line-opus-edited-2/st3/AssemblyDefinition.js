// src/station/generated/miu-01-line-opus-edited-2/st3/AssemblyDefinition.js
/**
 * ST3 · Assembly (MIU 01 toy car line). A painted car rides the belt from the input port to a
 * locating fixture at x = 0, where a stop pin holds it between two guide bars. After a vision
 * check a SCARA standing between the belt and the parts table fits the window insert, the four
 * wheels, the two headlights, the two taillights and the spoiler, taking each from its tray and
 * pressing it home. A final check, then the pin sinks and the car rides on to the output port.
 * One car every 80 s (intake 6.9 + work 66.5 + output 6.6).
 *
 * Station frame, metres / seconds: product flows along +X, z = 0 is the belt centre line, +Z is
 * the operator side, y is up and the floor is y = 0.
 */
const BELT_Y = 0.9;
const TRAY_Y = 0.85;

export const ASSEMBLY = {
  code: 'ST3',
  title: 'Assembly',
  color: '#c0392b',
  bounds: { minX: -2.35, maxX: 2.35, minZ: -1.75, maxZ: 1.75 },
  walkwayZ: 1.2,
  belt: { start: -2.35, end: 2.35, height: BELT_Y, width: 0.22, speed: 0.2, ramp: 0.3 },
  ports: {
    input: { at: [-1.2, BELT_Y, 0], edge: [-2.35, BELT_Y, 0] },
    output: { at: [1.2, BELT_Y, 0], edge: [2.35, BELT_Y, 0] },
  },
  workX: 0,
  fixture: {
    position: [0, BELT_Y, 0],
    pin: { x: 0.07, radius: 0.008, height: 0.03, sunk: 0.034 },
    guide: { length: 0.2, width: 0.01, height: 0.015, z: 0.075 },
    plate: [0.05, 0.004, 0.05],
  },
  table: { position: [0, 0, -0.95], length: 1.7, width: 0.5, height: TRAY_Y },
  tray: { height: 0.03, floor: 0.008, rim: 0.006, depth: 0.12 },
  trays: [
    { id: 'WheelTray', x: -0.5, length: 0.28 },
    { id: 'WindowTray', x: -0.28, length: 0.12 },
    { id: 'HeadlightTray', x: -0.1, length: 0.14 },
    { id: 'TaillightTray', x: 0.1, length: 0.14 },
    { id: 'SpoilerTray', x: 0.3, length: 0.1 },
  ],
  trayZ: -0.95,
  // Parts in build order: tray, start pose (station frame), grip width, press step and press
  // direction (the part is set down `press.depth` short of its seat and pushed home).
  parts: [
    { id: 'WindowInsert', name: 'Window insert', tray: 'WindowTray', start: [-0.28, 0.864, -0.95], gap: 0.044, kind: 'window', press: { label: 'Pressing window insert home', duration: 3, dir: [0, -1, 0] } },
    { id: 'WheelFrontNear', name: 'Wheel front near', tray: 'WheelTray', start: [-0.59, 0.87, -0.95], gap: 0.01, kind: 'wheel', press: { label: 'Pressing wheel onto axle', duration: 3, dir: [0, 0, -1] } },
    { id: 'WheelFrontFar', name: 'Wheel front far', tray: 'WheelTray', start: [-0.53, 0.87, -0.95], gap: 0.01, kind: 'wheel', press: { label: 'Pressing wheel onto axle', duration: 3, dir: [0, 0, 1] } },
    { id: 'WheelRearNear', name: 'Wheel rear near', tray: 'WheelTray', start: [-0.47, 0.87, -0.95], gap: 0.01, kind: 'wheel', press: { label: 'Pressing wheel onto axle', duration: 3, dir: [0, 0, -1] } },
    { id: 'WheelRearFar', name: 'Wheel rear far', tray: 'WheelTray', start: [-0.41, 0.87, -0.95], gap: 0.01, kind: 'wheel', press: { label: 'Pressing wheel onto axle', duration: 3, dir: [0, 0, 1] } },
    { id: 'HeadlightNear', name: 'Headlight near', tray: 'HeadlightTray', start: [-0.13, 0.863, -0.95], gap: 0.012, kind: 'light', press: { label: 'Pressing headlight into nose', duration: 2, dir: [-1, 0, 0] } },
    { id: 'HeadlightFar', name: 'Headlight far', tray: 'HeadlightTray', start: [-0.07, 0.863, -0.95], gap: 0.012, kind: 'light', press: { label: 'Pressing headlight into nose', duration: 2, dir: [-1, 0, 0] } },
    { id: 'TaillightNear', name: 'Taillight near', tray: 'TaillightTray', start: [0.07, 0.863, -0.95], gap: 0.012, kind: 'light', press: { label: 'Pressing taillight into tail', duration: 2, dir: [1, 0, 0] } },
    { id: 'TaillightFar', name: 'Taillight far', tray: 'TaillightTray', start: [0.13, 0.863, -0.95], gap: 0.012, kind: 'light', press: { label: 'Pressing taillight into tail', duration: 2, dir: [1, 0, 0] } },
    { id: 'Spoiler', name: 'Spoiler', tray: 'SpoilerTray', start: [0.3, 0.864, -0.95], gap: 0.044, kind: 'spoiler', press: { label: 'Snapping spoiler on', duration: 3, dir: [0, -1, 0] } },
  ],
  pressDepth: 0.003,
  scara: { position: [0, 0, -0.4], links: [0.55, 0.5], armHeight: 1.45, maxGap: 0.26, home: { x: 0, y: 1.1, z: -0.75, yaw: 0 } },
  openGap: 0.06,
  travelHeight: 0.08, // above the car's origin: clearY = 0.98
  timing: {
    stop: 0.3, locate: 0.3, vision: 4, home: 1.5, finalCheck: 3, release: 0.3, wait: 0.5,
    pick: { approach: 0.6, descend: 0.35, grip: 0.2, lift: 0.35, transfer: 0.8, place: 0.5, release: 0.2 },
  },
  controlPanel: { position: [-1.8, 0, 0.85], yaw: 0.3 }, // 17.2°
  stackLight: { position: [1.9, 0, -0.9] },
  sign: { z: -1.3 },
  camera: { post: [0.42, 0, 0.32], head: [0.2, 1.2, 0.16] },
};

export const ASSEMBLY_STATES = Object.freeze({
  IDLE: 'IDLE',
  INFEED: 'INFEED',
  ASSEMBLING: 'ASSEMBLING',
  PRESSING: 'PRESSING',
  CHECKING: 'CHECKING',
  OUTPUT: 'OUTPUT',
  WAITING: 'WAITING',
  HOLDING: 'HOLDING',
});

export const STATE_COLORS = Object.freeze({
  IDLE: '#f2a516',
  INFEED: '#4fb3e8',
  ASSEMBLING: '#e3a52b',
  PRESSING: '#5d8de0',
  CHECKING: '#d6e4ec',
  OUTPUT: '#39c46a',
  WAITING: '#f2a516',
  HOLDING: '#f2a516',
});
