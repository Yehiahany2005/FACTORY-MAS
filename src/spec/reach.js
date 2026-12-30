/** Metres a tool may be outside its stated workspace (the kit robots allow the same). */
export const REACH_SLACK = 0.05;

/** Why a robot's tool can't get to a station-frame point, or null when it can. */
export function reachProblem(robot, point) {
  const { workspace } = robot;
  if (!workspace) return null;
  const axes = [['x', 0], ['y', 1], ['z', 2]];
  for (const [axis, i] of axes) {
    const range = workspace[axis];
    if (range && (point[i] < range[0] - REACH_SLACK || point[i] > range[1] + REACH_SLACK)) return `${axis} = ${point[i].toFixed(3)} is outside ${robot.id}'s ${axis} range [${range.join(', ')}]`;
  }
  if (workspace.reach != null) {
    const distance = Math.hypot(point[0] - robot.position[0], point[2] - robot.position[2]);
    if (distance > workspace.reach + REACH_SLACK) return `${distance.toFixed(3)} m from ${robot.id}'s base, beyond its reach of ${workspace.reach} m`;
  }
  return null;
}
