// ST1 · Machining. A cast rim rides in on the infeed belt and stops at a pin. A six-axis arm lifts
// it by its centre bore, sets it on the CNC's rotary table, the door closes, the CNC faces the
// rim smooth and drills 5 bolt holes, the door opens and the arm sets the rim on the outfeed belt.
// Station frame, metres / seconds. The rim's product frame has its origin on the belt (underside),
// the rim's middle (the gripper's tool point) is RIM_MIDDLE above it.
export const MACHINING = {
  code: 'ST1',
  title: 'Machining',
  bounds: { minX: -3, maxX: 3, minZ: -2.5, maxZ: 2.5 },
  belt: { height: 0.9, width: 0.55, speed: 0.2, ramp: 0.3, infeed: [-3, -0.4], outfeed: [0.8, 3] },
  ports: { inputAt: [-2.2, 0.9, 0], outputAt: [2.5, 0.9, 0] },
  pin: { x: -0.455, radius: 0.015, height: 0.12, raise: 0.4 },
  rimMiddle: 0.1,
  pickX: -0.7,
  placeX: 1.1,
  chuck: { x: 0.2, z: -1.7 },
  // The arm stands 0.75 m behind the belt. Its A1 turns +-170 deg, so it faces -155 deg (towards
  // the front left): everything it does then lies in one half-turn (see NOTES.md).
  arm: { position: [0.2, 0, -0.75], heading: (-155 * Math.PI) / 180, maxGap: 0.2 },
  home: { x: 0.2, y: 1.3, z: 0, yaw: 0 },
  travelY: 1.2,
  downY: 1.0,
  waypoints: {
    belt: { x: -0.6, z: 0 }, // in front of the left waypoint, over the belt gap
    left: { x: -0.6, z: -0.85 },
    door: { x: 0.2, z: -1.3 }, // inside the door opening, 0.55 m from the arm's axis
  },
  gripper: { closed: 0.1, open: 0.14 },
  cnc: {
    origin: [0.2, 0, -1.67],
    door: { slide: 0.55, time: 3, closedX: [-0.1, 0.5], z: -1.155 },
    head: { park: -0.5, cutFrom: 0.37, cutTo: 0.525, drill: 0.2 },
    cutterDrop: 0.12,
    drillDrop: 0.19,
    holeOrder: [4, 3, 2, 1, 0],
    jaws: { radius: 0.05, slide: 0.015 },
    cutTurns: 5,
  },
  timing: {
    pin: 0.4,
    pickAbove: 1.6, pickDown: 1.0, pickGrip: 1.0, pickLift: 1.4,
    carryInLeft: 1.2, carryInDoor: 1.4, carryInTable: 1.4,
    setDown: 1.0, setRelease: 1.0, setRise: 0.8, setOut: 1.2,
    doorClose: 3, cut: 27, drill: 16, doorOpen: 3,
    takeIn: 2.0, takeDown: 1.0, takeRelease: 1.0, takeLift: 1.0,
    carryOutDoor: 1.0, carryOutLeft: 0.9, carryOutBelt: 0.6, carryOutPlace: 1.5,
    placeDown: 0.9, placeRelease: 0.7, placeRise: 0.7, placeHome: 1.2,
  },
};

export const MACHINING_STATES = Object.freeze({
  IDLE: 'IDLE', INFEED: 'INFEED', LOADING: 'LOADING', MACHINING: 'MACHINING',
  UNLOADING: 'UNLOADING', OUTFEED: 'OUTFEED', WAITING: 'WAITING', HOLDING: 'HOLDING',
});
