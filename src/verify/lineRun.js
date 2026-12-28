/**
 * One run of a built ProductionLine from Start to its end, without drawing (scripts/check-line.mjs):
 *
 *   runToEnd(line, { limit }) → { finished, seconds, jumps, problems }
 *
 * `jumps` is the line's own measure (kit/Line.js): how far a product was set from where it stood as
 * one station handed it on and the next took it. More than JUMP metres is a problem: the viewer sees
 * the product disappear in one place and appear in another. Whether the run finishes is lineRunCheck's
 * to say (StationChecks.js); a run that stops with an error is reported here, by the station's words.
 */
export const JUMP = 0.05;
const WALL_SECONDS = 150; // under the 180 s its caller (scripts/verify-station.mjs) waits

export function runToEnd(line, { limit = Infinity, frame = 1 / 20, now = () => Date.now() } = {}) {
  const started = now();
  let seconds = 0;
  let error = null;
  let frames = 0;
  line.reset();
  line.start();
  try {
    while (line.state !== 'FINISHED' && seconds < limit) {
      line.update(frame);
      seconds += frame;
      frames += 1;
      if (frames % 2000 === 0 && now() - started > WALL_SECONDS * 1000) break;
    }
  } catch (caught) {
    error = caught;
  }
  const jumps = { ...line.jumps };
  const problems = Object.entries(jumps).filter(([, metres]) => metres > JUMP).map(([where, metres]) => ({
    check: 'handover',
    message: `a product jumps ${metres} m (${where}): the station must take it where it stands and leave it where the next one takes it (its spec's input.at and output.at, handbook 14.1)`,
    time: Number(seconds.toFixed(1)),
    count: 1,
  }));
  if (error) {
    const doing = line.stations.map((station, i) => `${line.specs[i].id}: ${station.cycle.status?.step ?? '?'}`).join('; ');
    problems.unshift({ check: 'lineRun', message: `the line stopped with an error after ${seconds.toFixed(1)} s: ${error.message} (${doing})`, time: Number(seconds.toFixed(1)), count: 1 });
  }
  return { finished: line.state === 'FINISHED', seconds: Number(seconds.toFixed(1)), jumps, problems };
}
