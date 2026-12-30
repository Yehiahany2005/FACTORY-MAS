import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { autopilotNext } from './autopilot.js';
import { FIX_REQUEST, fixRequest } from './check-words.js';

const json = (file) => JSON.parse(readFileSync(new URL(`../../../${file}`, import.meta.url), 'utf8'));

/** A build as the server's view gives it, its Clarifier `turns` replies into a saved conversation. */
function buildAt(turns, extra = {}) {
  const saved = json('agent/server/test-data/recordings/clarifier/car-paint-line.json');
  const log = saved.log.slice(0, turns).map((entry) => ({ user: entry.user, turn: entry.turn }));
  const done = log.at(-1)?.turn.kind === 'done';
  return { id: 'b1', busy: null, error: null, clarifier: { log, brief: log.at(-1)?.turn.brief ?? null, done, topicTitles: {} }, spec: null, build: null, review: null, ...extra };
}
const spec = (over = {}) => ({ runsOn: 'subscription', current: { meta: { status: 'draft', revision: 1 } }, problems: [], approvable: true, proposal: null, thread: [], ...over });

describe('autopilot', () => {
  it('waits for you to describe the station, and while an agent works', () => {
    expect(autopilotNext(buildAt(0))).toBeNull();
    expect(autopilotNext({ ...buildAt(1), busy: { label: 'clarifier' } })).toBeNull();
  });

  it('takes the suggested answers, then confirms the summary', () => {
    const asking = autopilotNext(buildAt(1));
    expect(asking.action).toBe('takeDefaults');
    expect(asking.arg.length).toBeGreaterThan(0);
    const saved = json('agent/server/test-data/recordings/clarifier/car-paint-line.json');
    const summaryAt = saved.log.findIndex((entry) => entry.turn.kind === 'summary') + 1;
    expect(autopilotNext(buildAt(summaryAt)).action).toBe('confirm');
  });

  it('approves a spec whose checks pass, accepts a proposed fix, and asks for one at most twice', () => {
    const done = buildAt(json('agent/server/test-data/recordings/clarifier/car-paint-line.json').log.length);
    expect(done.clarifier.done).toBe(true);
    expect(autopilotNext(done)).toBeNull(); // the Spec writer starts by itself
    expect(autopilotNext({ ...done, spec: spec() }).action).toBe('specApprove');
    expect(autopilotNext({ ...done, spec: spec({ approvable: false, proposal: { request: FIX_REQUEST } }) }).action).toBe('specAccept');
    // What can't work as asked, and gives another result, is the user's to decide.
    const changed = (result) => spec({ documents: [{ doc: 's2', code: 'ST2', assumptions: [{ change: { asked: 'a', why: 'b', used: 'c', result } }] }] });
    expect(autopilotNext({ ...done, spec: changed('same') }).action).toBe('specApprove');
    expect(autopilotNext({ ...done, spec: changed('different') }).pause).toMatch(/can’t physically work as asked/);
    const broken = spec({ approvable: false, problems: ['/layout/footprint: …'] });
    expect(autopilotNext({ ...done, spec: broken })).toMatchObject({ action: 'specChange', arg: fixRequest(broken.problems) });
    const twice = { ...broken, thread: [{ request: fixRequest(broken.problems) }, { request: FIX_REQUEST }] };
    expect(autopilotNext({ ...done, spec: twice }).pause).toMatch(/after 2 fixes/);
    expect(autopilotNext({ ...done, spec: { ...broken, runsOn: 'mock' } }).pause).toMatch(/same saved run/);
  });

  it('starts the build, then the review once it passes; a failed build waits for you', () => {
    const done = buildAt(json('agent/server/test-data/recordings/clarifier/car-paint-line.json').log.length);
    const approved = spec({ current: { meta: { status: 'approved', revision: 1 } }, approvable: false });
    expect(autopilotNext({ ...done, spec: approved }).action).toBe('buildStart');
    expect(autopilotNext({ ...done, spec: approved, build: { status: 'running' } })).toBeNull();
    expect(autopilotNext({ ...done, spec: approved, build: { status: 'passed' } }).action).toBe('reviewStart');
    expect(autopilotNext({ ...done, spec: approved }).arg).toEqual({ stops: false });
    expect(autopilotNext({ ...done, spec: approved, build: { kind: 'line', status: 'waiting', waits: { at: 'x' }, steps: [{ status: 'passed' }] } })).toMatchObject({ action: 'buildGoOn', arg: { stops: false } });
    // A line is reviewed inside its Build step: nothing more to start (the server would refuse it).
    expect(autopilotNext({ ...done, spec: approved, build: { kind: 'line', status: 'passed' } })).toBeNull();
    expect(autopilotNext({ ...done, spec: approved, build: { status: 'failed' } }).pause).toMatch(/code criteria fail/);
    expect(autopilotNext({ ...done, spec: approved, build: { status: 'passed' }, review: { status: 'accepted' } })).toBeNull();
  });
});
