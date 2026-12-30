import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ROLES, RUNS_ON, PRESETS, EFFORTS, defaultCrew } from '../../../agent/server/crew.mjs';
import { buildParts, finishedStage,
  BUILD_STAGES, FLOW, GROUPS, buildNowText, buildStage, answersMessage, crewMakeup, modelLineup, modelLook, buildProgress, builtStation, changeRow, clarifierThread, clock, criteriaOf, crewMembers,
  changesOf, guessSections, guessSubject, guessesOf, layoutPlan, mockAllCrew, mockMode, mockProblems, mockScenarios, nodeOf, liveCrew, phasesOf, preparingNote, previousRevision, questionsOf, replyIntro, topicGroups, briefSections, questionLimit, reachOf, roleChoices, roundProblems, sandboxProblem, specNumbers, timelineOf, topicCounts, withRole, writingNow, writingRows, lineBuildNow, lineBuildRows, lineRetryable, lineRetryPlan, lineRetryQuestion, lineReviewable, lineSimAgain, reviewOutcome, simOutcome, problemGroups, problemProof, problemCountsText,
} from './model.js';

const json = (file) => JSON.parse(readFileSync(new URL(`../../../${file}`, import.meta.url), 'utf8'));
const prices = json('agent/config/prices.json');
const mockSets = { clarifier: [{ id: 'bearing-press', name: 'Bearing press' }], specWriter: [], builder: [{ id: 'bearing-press', name: 'Bearing press build' }] };
const payload = (crew = defaultCrew()) => ({ roles: ROLES, runsOn: RUNS_ON, efforts: EFFORTS, presets: PRESETS, crew, mockSets, prices });

/** A clarifier as the server's view gives it, from a saved conversation, `turns` replies in. */
function clarifierAt(turns) {
  const saved = json('src/station-builder/test-data/bearing-press-clarifier.json');
  const log = saved.log.slice(0, turns).map((entry) => ({ user: entry.user, turn: entry.turn }));
  return { log, brief: log.at(-1)?.turn.brief ?? null, done: log.at(-1)?.turn.kind === 'done', questionsAsked: 2, topicTitles: { product: 'The product', space: 'Floor space' } };
}

describe('the crew', () => {
  it('puts every server role in a crew, with the builder leading the Scene crew', () => {
    const members = crewMembers(ROLES);
    expect(members.map((m) => m.group).every((g) => GROUPS.some((x) => x.id === g))).toBe(true);
    expect(members.filter((m) => m.group === 'scene')[0].id).toBe('builder');
    expect(members.find((m) => m.id === 'checks').llm).toBe(false);
    expect(members.find((m) => m.id === 'planner').llm).toBe(false);
    expect(members.find((m) => m.id === 'orchestrator').group).toBe('running');
  });

  it('offers only benchmarked models on the subscription, and saved runs on Mock', () => {
    const builder = ROLES.find((r) => r.id === 'builder');
    const live = roleChoices(builder, payload());
    expect(live.models.map((m) => m.value)).toEqual(Object.keys(builder.tested));
    expect(live.runsOn.find((r) => r.value === 'api').disabled).toBe(true);
    expect(live.price).toMatch(/^\$2 in/);
    const onMock = roleChoices(builder, payload(withRole(defaultCrew(), 'builder', { runsOn: 'mock' })));
    expect(onMock.modelLabel).toBe('Saved run');
    expect(onMock.modelValue).toBe('bearing-press');
  });

  it('tells the AI agents apart from plain-code steps and roles still to come', () => {
    const scene = crewMembers(ROLES).filter((m) => m.group === 'scene');
    const { agents, steps, later } = crewMakeup(scene);
    expect(agents.map((m) => m.id)).toEqual(['builder', 'reviewer', 'fixer', 'partEditor']);
    expect(steps.map((m) => m.id)).toEqual(['checks']);
    expect(later.map((m) => m.id).sort()).toEqual(['planner']);
    const running = crewMakeup(crewMembers(ROLES).filter((m) => m.group === 'running'));
    expect(running.agents).toHaveLength(0);
    expect(running.steps.map((m) => m.id)).toEqual(['orchestrator']);
  });

  it('lines up every known model by tier, locking the ones not benchmarked in the role', () => {
    const builder = ROLES.find((r) => r.id === 'builder');
    const lineup = modelLineup(builder, payload());
    expect(lineup.map((x) => x.id)).toEqual(['haiku', 'sonnet', 'opus']);
    expect(lineup.map((x) => x.tested)).toEqual([false, true, true]);
    expect(lineup.find((x) => x.id === 'opus').proof.perStation).toBe(3.45);
    expect(modelLook('opus', prices.models)).toMatchObject({ tier: 3, short: 'Opus', version: '5.5' });
    expect(modelLook('mystery', {})).toMatchObject({ tier: 2, short: 'mystery' });
  });

  it('flows from the clarifier to the review, with the fix looping back to the review', () => {
    expect(FLOW.map((s) => s.node)).toEqual(['clarify', 'spec', 'approve', 'build', 'checks', 'review', 'fix']);
    expect(FLOW.find((s) => s.node === 'fix').loopsTo).toBe('review');
  });

  it('names what keeps the sandbox from running', () => {
    expect(sandboxProblem({ docker: false })).toMatch(/Docker/);
    expect(sandboxProblem({ docker: true, image: true, token: false })).toBe('Not signed in');
    expect(sandboxProblem({ docker: true, image: true, token: true })).toBeNull();
    expect(sandboxProblem({ docker: true, image: false, imageBuilding: true, token: true })).toMatch(/being built/);
  });

  it('says when a step waits for the sandbox image, naming who waits', () => {
    expect(preparingNote({ busy: { role: 'clarifier', label: 'The clarifier is replying' } })).toBeNull();
    expect(preparingNote(null)).toBeNull();
    const note = preparingNote({ busy: { role: 'specWriter', preparing: true } });
    expect(note.title).toBe('Preparing the sandbox');
    expect(note.lede).toMatch(/Spec writer/);
    expect(note.lines).toHaveLength(3);
  });
});

describe('the brief', () => {
  it('shows the conversation and the questions still open', () => {
    const c = clarifierAt(1);
    expect(clarifierThread(c).map((m) => m.from)).toEqual(['you', 'clarifier']);
    const questions = questionsOf(c);
    // The product is a line topic (D42); floor space belongs to the line's one station.
    expect(questions.map((q) => q.id)).toEqual(['product', 'st1/space']);
    expect(questions.every((q) => !q.answered && q.defaultLabel)).toBe(true);
  });

  it('marks a question answered once the brief settles its topic, and a taken default as such', () => {
    const questions = questionsOf(clarifierAt(3));
    expect(questions.find((q) => q.id === 'product')).toMatchObject({ answered: true, by: 'user' });
    expect(questions.find((q) => q.id === 'st1/space')).toMatchObject({ answered: true, by: 'default' });
  });

  it('sends the answers of one turn as one message', () => {
    const questions = questionsOf(clarifierAt(1));
    const text = answersMessage(questions, { product: { text: '35 mm, 300 mm long' }, 'st1/space': { byDefault: true } });
    expect(text).toBe(`- The product: 35 mm, 300 mm long\n- Floor space: your default is fine (${questions[1].defaultLabel}).`);
    expect(answersMessage(questions, { 'st1/space': { byDefault: true } })).not.toMatch(/^- /);
  });

  it('counts the topics by where their value came from', () => {
    const counts = topicCounts(clarifierAt(1).brief);
    // A line of one station (D40): the 8 line topics and the station's 14.
    expect(counts.total).toBe(22);
    expect(counts.open).toBe(2);
    expect(counts.settled).toBe(20);
  });
});

describe('where the work has got', () => {
  it('opens Documents once the brief is confirmed and Build once the spec is approved', () => {
    expect(reachOf(null)).toBe(2);
    expect(reachOf({ clarifier: { done: false } })).toBe(2);
    expect(reachOf({ clarifier: { done: true }, spec: null })).toBe(3);
    expect(reachOf({ clarifier: { done: true }, spec: { current: { meta: { status: 'approved' } } } })).toBe(4);
    // Step 5 opens once the server says the line's model was accepted (view(build).simulation.ready).
    expect(reachOf({ clarifier: { done: true }, spec: { current: { meta: { status: 'approved' } } }, simulation: { ready: false } })).toBe(4);
    expect(reachOf({ clarifier: { done: true }, spec: { current: { meta: { status: 'approved' } } }, simulation: { ready: true } })).toBe(5);
  });

  it('knows the built station only once the build has finished', () => {
    expect(builtStation({ build: { status: 'running', station: 'x' } })).toBeNull();
    expect(builtStation({ build: { status: 'passed', station: 'x' } })).toBe('x');
  });

  it('follows the pipeline from the build to the review', () => {
    expect(nodeOf({ build: { status: 'running' }, review: null })).toBe('build');
    expect(nodeOf({ build: { status: 'passed' }, review: null })).toBe('checks');
    expect(nodeOf({ build: { status: 'passed' }, review: { status: 'running', rounds: [] } })).toBe('review');
    expect(nodeOf({ build: { status: 'passed' }, review: { status: 'accepted', rounds: [] } })).toBe('done');
  });
});

describe('the spec', () => {
  const spec = json('agent/server/test-data/recordings/spec-writer/pizza-topping.json').spec;

  it('gives the headline figures', () => {
    const n = specNumbers(spec);
    expect(n.perHour).toBe(360);
    expect(n.cycle).toBe(10);
    expect(n.equipment).toBe(spec.equipment.filter((e) => e.kind !== 'floor').length);
    expect(n.footprint).toBe('4.7 × 3.1');
  });

  it('finds the time per unit however the spec names it', () => {
    const pizza = json('agent/server/test-data/recordings/spec-writer/pizza-topping.json').spec;
    expect(specNumbers(pizza)).toMatchObject({ perHour: 360, cycle: 10 });
    expect(specNumbers({ acceptance: [{ check: { kind: 'unitInterval', target: 15 } }] })).toMatchObject({ perHour: 240, cycle: 15 });
  });

  it('lays the process out in order, branches outside the cycle', () => {
    const t = timelineOf(spec);
    expect(t.rows.length).toBe(spec.process.steps.length);
    expect(t.rows[0].start).toBe(0);
    expect(t.rows[1].start).toBe(t.rows[0].duration);
    const branched = timelineOf({ process: { steps: [{ name: 'a', duration: 2 }, { name: 'b', duration: 5, onlyFor: 'reject' }, { name: 'c', duration: 1 }] } });
    expect(branched.total).toBe(3);
    expect(branched.rows[1]).toMatchObject({ branch: true, start: null });
    expect(branched.rows[2].start).toBe(2);
  });

  it('reads the change lines the server describes', () => {
    expect(changeRow('Time per unit: 20 → 10')).toEqual({ op: 'replace', label: 'Time per unit', from: '20', value: '10' });
    expect(changeRow('Added: Camera = "on"')).toMatchObject({ op: 'add', label: 'Camera', value: '"on"' });
    expect(changeRow('Removed: Stack light (was 1)')).toMatchObject({ op: 'remove', label: 'Stack light', from: '1' });
  });

  it('undoes to the revision before the current one', () => {
    expect(previousRevision({ current: { meta: { revision: 3 } }, history: [{ revision: 1 }, { revision: 2 }, { revision: 3 }] })).toBe(2);
    expect(previousRevision({ current: { meta: { revision: 1 } }, history: [{ revision: 1 }] })).toBeNull();
  });
});

describe('the build and the review', () => {
  const saved = json('src/station-builder/test-data/bearing-press-build.json');

  it('lights the builder’s steps from its events', () => {
    expect(buildProgress([]).at).toBe(0);
    expect(buildProgress([{ kind: 'tool', text: 'Wrote BearingPress.js' }]).at).toBe(1);
    expect(buildProgress([{ kind: 'tool', text: 'Ran npm run verify -- x' }]).at).toBe(2);
    const whole = buildProgress(saved.events);
    expect(whole.finished).toBe(true);
    expect(whole.at).toBeGreaterThanOrEqual(2);
  });

  it('says the builder’s work as building, then checking, without its files or commands', () => {
    const at = (text) => buildProgress([{ kind: 'tool', text }]);
    expect([at('Read kit/HANDBOOK.md'), at('Wrote St1.js'), at('Ran npm run verify -- x'), at('Wrote NOTES.md')].map(buildStage)).toEqual([0, 0, 1, 1]);
    expect(buildNowText(at('Wrote St1.js'))).toBe('Making the machines and their movements…');
    expect(buildNowText(at('Wrote Product.js'), true)).toBe('Making the parts…');
    expect(Object.values(BUILD_STAGES).map((stages) => stages.length)).toEqual([2, 3, 3]);
  });

  it('splits the criteria into code ones and the visual review’s', () => {
    const c = criteriaOf(saved.report);
    expect(c.code.length + c.reviewer.length).toBe(saved.report.criteria.length);
    expect(c.failed).toBe(0);
    expect(c.passed).toBe(c.code.length);
  });

  it('finds every problem of a review round with its screenshots', () => {
    const round = json('agent/server/test-data/recordings/review/st2-loop.json').rounds[0];
    const problems = roundProblems(round);
    expect(problems.length).toBe(round.major + round.minor);
    expect(problems.some((p) => p.files.length > 0)).toBe(true);
  });

  it('writes seconds as minutes', () => {
    expect(clock(0)).toBe('0:00');
    expect(clock(125.4)).toBe('2:05');
  });
});

describe('reading the brief and the spec', () => {
  it('groups the topics, keeps one source when filtered, and never drops a topic', () => {
    const brief = { topics: [{ id: 'purpose', source: 'user', value: 'a' }, { id: 'looks', source: 'assumed', value: 'b' }, { id: 'newTopic', source: 'assumed', value: 'c' }] };
    const all = topicGroups(brief, { purpose: 'What the station does' });
    expect(all.flatMap((g) => g.items.map((t) => t.id))).toEqual(['purpose', 'looks', 'newTopic']);
    expect(all[0].items[0].title).toBe('What the station does');
    expect(topicGroups(brief, {}, 'assumed').flatMap((g) => g.items.map((t) => t.id))).toEqual(['looks', 'newTopic']);
  });

  describe('a line of three stations (D42)', () => {
    const stations = [{ id: 'st1', code: 'ST1', name: 'Cutter' }, { id: 'st2', code: 'ST2', name: 'Oven' }, { id: 'st3', code: 'ST3', name: 'Packer' }];
    const topic = (id, station, source = 'assumed') => ({ id, station, source, value: `${id} of ${station || 'the line'}` });
    const brief = {
      station: 'Bread line',
      stations,
      topics: [topic('stations', '', 'user'), topic('layout', ''), ...stations.flatMap((s) => [topic('purpose', s.id, 'user'), topic('cycleTime', s.id, s.id === 'st2' ? 'open' : 'assumed')])],
    };
    const titles = { stations: 'The stations', layout: 'Layout', purpose: 'What it does', cycleTime: 'Cycle time' };

    it('shows every topic once: the line, then each station in order', () => {
      const sections = briefSections(brief, titles);
      expect(sections.map((p) => p.name)).toEqual(['The line', 'ST1 Cutter', 'ST2 Oven', 'ST3 Packer']);
      const keys = sections.flatMap((p) => p.groups.flatMap((g) => g.items.map((t) => t.id)));
      expect(keys).toHaveLength(brief.topics.length);
      expect(new Set(keys).size).toBe(brief.topics.length);
      expect(sections[2].counts).toMatchObject({ total: 2, settled: 1, open: 1 });
      // Each part names itself for its header: the station's code and bare name, and one line about it.
      expect(sections[0]).toMatchObject({ code: null, icon: 'route' });
      expect(sections[2]).toMatchObject({ code: 'ST2', stationName: 'Oven', lede: 'purpose of st2' });
      expect(briefSections(brief, titles, 'open').map((p) => p.name)).toEqual(['ST2 Oven']);
    });

    it('keeps questions about the same topic of two stations apart, and names the station', () => {
      const ask = (station) => ({ topic: 'cycleTime', station, question: `How fast is ${station}?`, default: '30 s' });
      const c = { brief, topicTitles: titles, log: [{ user: 'x', turn: { kind: 'questions', reply: '', questions: [ask('st1'), ask('st2')] } }] };
      const questions = questionsOf(c);
      expect(questions.map((q) => q.id)).toEqual(['st1/cycleTime', 'st2/cycleTime']);
      expect(questions.map((q) => q.title)).toEqual(['ST1 Cutter · Cycle time', 'ST2 Oven · Cycle time']);
      expect(answersMessage(questions, { 'st1/cycleTime': { text: '20 s' }, 'st2/cycleTime': { byDefault: true } }))
        .toBe('- ST1 Cutter · Cycle time: 20 s\n- ST2 Oven · Cycle time: your default is fine (30 s).');
    });

    it('allows 3 more questions per extra station', () => {
      expect(questionLimit(brief)).toBe(16);
      expect(questionLimit(null)).toBe(10);
    });
  });

  it('takes the numbered questions out of the reply, keeping what is said around them', () => {
    const { before, after } = replyIntro('Clear.\n\n1. **Size?** Default: 30 mm.\n2. Floor? Default: 4 m.\n\nI assumed the rest.');
    expect(before).toEqual(['Clear.']);
    expect(after).toEqual(['I assumed the rest.']);
    expect(replyIntro('Just this.').before).toEqual(['Just this.']);
  });

  it('tells a changed way of working apart from the guesses', () => {
    const change = { asked: 'The belt carries the rim onto the table.', why: 'The spigot stands in its way.', used: 'A robot sets it down.', result: 'same' };
    const assumptions = [{ text: 'a guess' }, { text: 'a change', change }];
    expect(guessesOf(assumptions).map((g) => g.text)).toEqual(['a guess']);
    const { result, ...said } = change;
    expect(result).toBe('same');
    expect(changesOf({ assumptions })).toEqual([{ doc: null, code: null, ...said, decide: false }]);
    expect(changesOf({ documents: [{ doc: 'line', code: 'Line', assumptions: [] }, { doc: 's2', code: 'ST2', assumptions }] })).toMatchObject([{ doc: 's2', code: 'ST2' }]);
  });

  it('names what each guess is about, without the field names', () => {
    expect(guessSubject('Process › Steps › Place Circuit board › Duration')).toBe('Place Circuit board');
    expect(guessSubject('Products › Smart thermostat › Parts › Lid › Looks')).toBe('Lid');
    expect(guessSubject('Products › Smart thermostat › Carrier')).toBe('Carrier');
    expect(guessSubject('Equipment › Pallet conveyor')).toBe('Pallet conveyor');
    const guesses = guessesOf([{ refLabels: ['KPIs › SCARA busy › Target', 'KPIs › Gantry busy › Target'], text: 't', confirmed: true }, { refLabels: ['Equipment › Lid tray'], text: 'u' }]);
    expect(guesses[0]).toMatchObject({ section: 'KPIs', subjects: ['SCARA busy', 'Gantry busy'], confirmed: true });
    expect(guessSections(guesses).map((s) => s.name)).toEqual(['Equipment', 'KPIs']);
  });

  it('numbers the equipment left to right and keeps every marker clear of the others', () => {
    const spec = {
      layout: { footprint: { center: [0, 0], size: [4, 3] }, ports: { input: { at: [-1.5, 0.9, 0], edge: [-2, 0.9, 0] }, output: { at: [1.5, 0.9, 0] } } },
      equipment: [
        { kind: 'floor', name: 'Floor', position: [0, 0, 0], size: [4, 0.02, 3] },
        { name: 'Gantry', kind: 'cartesianGantry', position: [0, 0, 0], size: [1.2, 3, 1.3] },
        { name: 'Conveyor', position: [0, 0, 0], size: [3.8, 0.9, 0.3] },
        { name: 'Panel', position: [-1.9, 0, 1.4], size: [0.6, 1.4, 0.4] },
        { name: 'Camera', position: [0.02, 0, 0.01], size: [0.1, 1.5, 0.1] },
      ],
    };
    const plan = layoutPlan(spec, { radius: 0.15 });
    expect(plan.items.map((i) => i.name)).toEqual(['Panel', 'Gantry', 'Conveyor', 'Camera']);
    expect(plan.items.find((i) => i.name === 'Gantry').overhead).toBe(true);
    expect(plan.drawOrder.at(-1)).toBe(plan.items.find((i) => i.name === 'Gantry').n);
    const m = plan.items.map((i) => i.marker);
    for (let a = 0; a < m.length; a += 1) for (let b = a + 1; b < m.length; b += 1) expect(Math.hypot(m[a].x - m[b].x, m[a].z - m[b].z)).toBeGreaterThanOrEqual(0.3);
    for (const p of m) {
      expect(p.x).toBeGreaterThanOrEqual(-2 + 0.15 - 1e-9);
      expect(p.z).toBeLessThanOrEqual(1.5 - 0.15 + 1e-9);
    }
    expect(plan.input.edge).toEqual({ x: -2, z: 0 });
    expect(plan.output.edge).toEqual({ x: 1.5, z: 0 });
  });

  it('groups the process by phase with each phase’s running time', () => {
    const groups = phasesOf({ rows: [{ phase: 'intake', duration: 1 }, { phase: 'work', duration: 2 }, { phase: 'work', duration: 3, branch: true }, { phase: 'work', duration: 1.5 }] });
    expect(groups.map((g) => [g.name, g.rows.length, g.seconds])).toEqual([['intake', 1, 1], ['work', 3, 3.5]]);
  });
});

describe('Mock for the whole crew', () => {
  // The saved runs (agent/mock/), and the older recordings the tests keep: a station of its own, a run without a simulation.
  const manifest = json('agent/mock/manifest.json');
  const saved = json('agent/mock/sim/manifest.json').sets;
  const older = json('agent/server/test-data/recordings/manifest.json');
  const both = (role) => [...manifest[role], ...older[role]];
  const sim = [...saved, ...older.sim];
  const sets = { clarifier: both('clarifier'), specWriter: both('specWriter'), builder: [...both('builder'), { id: 'pizza-topping', name: 'Pizza topping station' }, { id: 'car-paint-line', kind: 'line', name: 'Car paint shop line' }], reviewer: both('review'), fixer: both('review'), simModeller: sim, simFixer: sim, analyst: older.analyst };
  const full = (crew = defaultCrew()) => ({ ...payload(crew), mockSets: sets });

  it('offers one scenario per saved conversation, saying which roles replay another one', () => {
    const scenarios = mockScenarios(full());
    expect(scenarios.map((x) => x.id)).toEqual(['miu-01-line', 'dining-table-line', 'bmx-bike-line', 'rim-line', 'pizza-topping', 'car-paint-line', 'toy-car-line']);
    const pizza = scenarios.find((x) => x.id === 'pizza-topping');
    expect(pizza.own).toEqual(['clarifier', 'specWriter', 'builder']);
    expect(pizza.other.map((o) => o.role)).toEqual(['fixer', 'reviewer']);
    // The saved line (step 1.4): one live run for every role it has; the review of a line isn't
    // offered yet, so the Visual reviewer and Fixer have no part (not another station's review).
    const line = scenarios.find((x) => x.id === 'toy-car-line');
    // The simulation crew's saved sets are of the toy car line (their `scenario`), so they are its own.
    // The Analyst (like the Part editor) stays live on Mock, so it is no part of a saved run.
    expect(line).toMatchObject({ kind: 'line', own: ['clarifier', 'specWriter', 'builder', 'simModeller', 'simFixer'], other: [], complete: true });
    expect(line.none.map((o) => o.role)).toEqual(['fixer', 'reviewer']);
    expect(mockAllCrew(full(), 'toy-car-line').roles.builder.mock).toBe('toy-car-line');
    expect(mockAllCrew(full(), 'toy-car-line').roles.simModeller.mock).toBe('toy-car-reference');
    // A station has no simulation: the simulation crew sits it out.
    expect(pizza.none.map((o) => o.role)).toEqual(['simModeller', 'simFixer']);
    expect(mockAllCrew(full(), 'toy-car-line').roles.analyst.mock).toBe('toy-car-second-st3');
  });

  it('works with the four saved runs the page has: all complete, no alert', () => {
    const only = { ...sets, clarifier: manifest.clarifier, specWriter: manifest.specWriter, builder: manifest.builder, reviewer: manifest.review, fixer: manifest.review, simModeller: saved, simFixer: saved, analyst: [] };
    const offered = (crew = defaultCrew()) => ({ ...payload(crew), mockSets: only });
    expect(mockScenarios(offered())).toMatchObject([{ id: 'miu-01-line', complete: true, simulated: true }, { id: 'dining-table-line', complete: true, simulated: true }, { id: 'bmx-bike-line', complete: true, simulated: true }, { id: 'rim-line', complete: true, simulated: true }]);
    for (const id of ['miu-01-line', 'dining-table-line', 'bmx-bike-line', 'rim-line']) {
      const crew = mockAllCrew(offered(), id);
      expect(['clarifier', 'specWriter', 'builder', 'simModeller', 'simFixer'].map((role) => crew.roles[role].mock)).toEqual([id, id, id, id, id]);
      expect(crew.roles.reviewer.mock).toBeNull();
      expect(mockMode(offered(crew))).toMatchObject({ mode: 'mock', scenario: id });
      expect(mockProblems(offered(crew))).toEqual([]);
    }
  });

  it('puts every role on Mock on the same station in one step, and back live with the models they had', () => {
    const crew = mockAllCrew(full(), 'pizza-topping');
    // Every role replays, but the Part editor and the Analyst: they stay live and answer what you ask.
    expect(Object.entries(crew.roles).filter(([, r]) => r.runsOn !== 'mock').map(([id]) => id).sort()).toEqual(['analyst', 'partEditor']);
    expect([crew.roles.analyst.runsOn, crew.roles.partEditor.runsOn]).toEqual(['subscription', 'subscription']);
    expect([crew.roles.clarifier.mock, crew.roles.specWriter.mock, crew.roles.builder.mock]).toEqual(['pizza-topping', 'pizza-topping', 'pizza-topping']);
    expect(mockMode(full(crew))).toMatchObject({ mode: 'mock', scenario: 'pizza-topping' });
    expect(mockProblems(full(crew))).toEqual([]);
    crew.roles.builder.model = 'opus';
    const back = liveCrew(full(crew));
    expect(mockMode(full(back)).mode).toBe('live');
    expect(back.roles.builder).toMatchObject({ model: 'opus', mock: 'pizza-topping' });
  });

  it('flags a Spec writer replaying another station than the Clarifier (the spec checks fail)', () => {
    const crew = withRole(mockAllCrew(full(), 'pizza-topping'), 'specWriter', { mock: 'toy-car-line' });
    const problems = mockProblems(full(crew));
    expect(problems).toHaveLength(1);
    expect(problems[0].roles).toEqual(['specWriter']);
    expect(problems[0].text).toMatch(/won’t match the brief/);
  });

  it('flags a role changed back to live by hand, and a mocked spec under a live Clarifier', () => {
    const crew = withRole(mockAllCrew(full(), 'pizza-topping'), 'clarifier', { runsOn: 'subscription' });
    expect(mockMode(full(crew)).mode).toBe('mixed');
    const problems = mockProblems(full(crew));
    expect(problems.map((p) => p.roles)).toEqual([['specWriter'], ['clarifier']]);
    expect(problems[1].text).toMatch(/Changed by hand: Clarifier runs live/);
  });
});

describe('the writing screen (Documents step, while the spec writer works)', () => {
  const at = (s) => new Date(Date.UTC(2026, 11, 15, 21, 0, s)).toISOString();
  const progress = {
    items: [
      { key: 'Line', code: 'Line', name: 'The line spec', status: 'done', startedAt: at(0), endedAt: at(8), rounds: 0, problems: 0 },
      { key: 'st1', code: 'ST1', name: 'Drill axle holes', status: 'done', startedAt: at(8), endedAt: at(248), rounds: 1, problems: 0 },
      { key: 'st2', code: 'ST2', name: 'Insert axles', status: 'repairing', startedAt: at(248), rounds: 1, problems: 2, found: ['a', 'b'] },
      { key: 'st3', code: 'ST3', name: 'Check wheels', status: 'waiting' },
      { key: 'Layout', code: 'Floor', name: 'The line on the floor', status: 'waiting' },
    ],
  };

  it('gives each document the time it took and what is happening to it', () => {
    const rows = writingRows(progress);
    expect(rows.map((r) => r.took)).toEqual(['0:08', '4:00', null, null, null]);
    expect(rows[2].label).toBe('The checks found 2 problems: the model is fixing them (round 1 of 3)');
    expect(rows[2].found).toEqual(['a', 'b']);
    expect(rows[3].found).toEqual([]);
    expect(writingRows(null)).toEqual([]);
  });

  it('says which station is being worked on and how long a station takes', () => {
    const now = writingNow(progress);
    expect(now.text).toBe('Fixing 2 problems in ST2 Insert axles (2 of 3 stations)');
    expect(now.typical).toBe('A station has taken about 4:00 so far');
    expect(now.active.key).toBe('st2');
    const done = { items: progress.items.map((i) => ({ ...i, status: 'done' })) };
    expect(writingNow(done).text).toBe('Every document is written');
    expect(writingNow({ items: [] }).text).toBe('Starting');
  });
});

describe('a line build (the Build step of a line, step 1.4)', () => {
  const at = (s) => new Date(Date.UTC(2026, 11, 15, 22, 0, s)).toISOString();
  const record = {
    status: 'running',
    steps: [
      { key: 'product', code: 'Product', name: 'Wooden toy car', status: 'passed', startedAt: at(0), finishedAt: at(50), result: { report: { passed: true, problems: [], stages: ['body', 'drilled', 'axled'] } } },
      { key: 'st1', code: 'ST1', name: 'Drill axle holes', status: 'failed', startedAt: at(50), finishedAt: at(110), result: { report: { problems: [{ check: 'outside' }], criteria: [{ checkedBy: 'code', result: 'pass' }, { checkedBy: 'code', result: 'fail' }, { checkedBy: 'reviewer', result: 'notChecked' }] } } },
      { key: 'st2', code: 'ST2', name: 'Insert axles', status: 'running', startedAt: at(110) },
      { key: 'line', code: 'Line', name: 'Toy car line, joined', status: 'waiting' },
    ],
  };

  it('says what each finished step came to, and how long it took', () => {
    const rows = lineBuildRows(record);
    expect(rows.map((row) => row.took)).toEqual(['0:50', '1:00', null, null]);
    expect(rows[0].outcome).toBe('Checked: 3 stages made, named and disposed');
    expect(rows[1].outcome).toBe('1 of 2 checks passed, 1 check problem');
    expect(rows[2].outcome).toBeNull();
    expect(lineBuildRows(null)).toEqual([]);
  });

  it('offers Try again on a failed step, free for the line check, asked first for a Builder run', () => {
    const ended = (statuses, extra = {}) => ({
      kind: 'line', status: 'failed', runsOn: 'local',
      steps: ['product', 'st1', 'st2', 'line'].map((key, i) => ({ key, code: key === 'product' ? 'Product' : key === 'line' ? 'Line' : key.toUpperCase(), status: statuses[i], costUsd: key === 'line' ? 0 : 1.5 })),
      ...extra,
    });
    const lineFailed = ended(['passed', 'passed', 'passed', 'failed']);
    expect(lineRetryable(lineFailed, 'line')).toBe(true);
    expect(lineRetryable(lineFailed, 'st1')).toBe(false);
    expect(lineRetryable({ ...lineFailed, runsOn: 'mock' }, 'line')).toBe(false);
    expect(lineRetryable({ ...lineFailed, status: 'running' }, 'line')).toBe(false);
    expect(lineRetryQuestion(lineFailed, 'line')).toBeNull();

    const stationFailed = ended(['passed', 'failed', 'passed', 'failed']);
    expect(lineRetryPlan(stationFailed, 'st1').steps.map((step) => step.code)).toEqual(['ST1', 'Line']);
    expect(lineRetryQuestion(stationFailed, 'st1')).toMatch(/^Build ST1 again\? It is a new Builder run in the sandbox, about 25–35 minutes, paid\. Its last try cost \$1\.50\./);

    const productFailed = ended(['failed', 'skipped', 'skipped', 'skipped']);
    expect(lineRetryable(productFailed, 'product')).toBe(true);
    expect(lineRetryable(ended(['failed', 'skipped', 'skipped', 'failed']), 'line')).toBe(false);
    expect(lineRetryQuestion(productFailed, 'product')).toMatch(/^Build the product, ST1, ST2 again\? They are 3 new Builder runs/);
  });

  it('names the step at work, then how the build ended', () => {
    expect(lineBuildNow(record)).toMatchObject({ text: 'Building ST2 Insert axles (3 of 4)', index: 2, done: 2, total: 4 });
    const line = { key: 'line', code: 'Line', status: 'passed', result: { report: { passed: true, line: { finished: true, completed: 20, runSize: 20, rejected: 1, seconds: 430 } } } };
    const done = { status: 'failed', steps: [...record.steps.slice(0, 2), { ...record.steps[2], status: 'passed', finishedAt: at(170) }, line] };
    expect(lineBuildNow(done).text).toBe('Built with problems in ST1');
    expect(lineBuildRows(done)[3].outcome).toBe('Ran the whole run: 20 of 20 done, 1 rejected within 430 s');
    const skipped = { status: 'failed', steps: [{ key: 'product', code: 'Product', status: 'failed', result: { report: { passed: false, problems: ['a', 'b'], stages: [] } } }, { key: 'st1', code: 'ST1', status: 'skipped', result: { why: 'The product failed its check, and every station builds on it.' } }] };
    expect(lineBuildRows(skipped).map((row) => row.outcome)).toEqual(['The product check found 2 problems', 'The product failed its check, and every station builds on it.']);
  });

  it('shows each step\'s visual review under its build, and offers Review again when it wasn\'t accepted', () => {
    expect(reviewOutcome(null)).toBeNull();
    expect(reviewOutcome({ status: 'running', rounds: [] }).text).toBe('Being reviewed: taking the screenshots');
    expect(reviewOutcome({ status: 'running', rounds: [{ round: 0 }] }).text).toBe('Being reviewed: 1 round judged');
    expect(reviewOutcome({ status: 'accepted', end: { fixRounds: 0 } }).text).toBe('Review accepted as built');
    expect(reviewOutcome({ status: 'accepted', end: { fixRounds: 1 } }).text).toBe('Review accepted after 1 fix round');
    expect(reviewOutcome({ status: 'handedOver', end: { fixRounds: 2 } }).text).toBe('Built, but the review still sees problems after 2 fix rounds');
    const counts = { found: 7, fixed: 6, open: 1, questions: 0, notReal: 2, finished: false };
    expect(reviewOutcome({ status: 'handedOver', counts }).text).toBe('The best version is used. 1 thing is left: 7 found, 6 fixed, 1 open');
    expect(reviewOutcome({ status: 'accepted', counts: { ...counts, fixed: 7, open: 0, finished: true } }).text).toBe('Looked at and finished: 7 found, 7 fixed');
    expect(reviewOutcome({ status: 'accepted', counts: { found: 0, fixed: 0, open: 0, questions: 0, notReal: 2, finished: true } }).text).toBe('Looked at and finished: nothing real found (2 checked and closed)');
    expect(reviewOutcome({ status: 'failed', why: 'Claude\'s limit is reached.', counts }).text).toBe('Claude\'s limit is reached. So far: 7 found, 6 fixed, 1 open');
    expect(reviewOutcome({ status: 'running', now: { what: 'Fixing 3 of 7: the tube floats above the ramp' } }).text).toBe('Fixing 3 of 7: the tube floats above the ramp');
    expect(reviewOutcome({ status: 'skipped', why: 'The reviewer is on Saved Runs.' }).text).toBe('Not reviewed: The reviewer is on Saved Runs.');

    // "Skip review": what code measured is still said, and what no picture shows is no problem.
    const you = { status: 'skipped', byYou: '2026-12-31T00:00:00.000Z' };
    expect(reviewOutcome(you).text).toBe('Accepted by you, not reviewed');
    expect(reviewOutcome({ ...you, counts: { ...counts, found: 1, fixed: 0, open: 1 } }).text).toBe('Accepted by you, not reviewed. Measured by code: 1 found, 0 fixed, 1 open');
    expect(reviewOutcome({ status: 'accepted', counts: { found: 0, fixed: 0, open: 0, questions: 0, notReal: 0, notShown: 1, finished: true } }).text).toBe('Looked at and finished: nothing found, 1 not shown clearly');

    // A built station under review is the step at work.
    const reviewing = { kind: 'line', status: 'running', runsOn: 'local', steps: [
      { key: 'product', code: 'Product', status: 'passed' },
      { key: 'st1', code: 'ST1', name: 'Drill', status: 'passed', review: { status: 'running', rounds: [] } },
      { key: 'line', code: 'Line', status: 'waiting', review: null },
    ] };
    expect(lineBuildNow(reviewing)).toMatchObject({ text: 'Reviewing ST1 Drill (2 of 3)', index: 1, reviewing: true });
    expect(lineBuildRows(reviewing)[1].reviewed).toEqual({ status: 'running', text: 'Being reviewed: taking the screenshots' });

    const ended = { ...reviewing, status: 'passed', steps: [
      reviewing.steps[0],
      { ...reviewing.steps[1], review: { status: 'handedOver', end: { fixRounds: 2 } } },
      { key: 'line', code: 'Line', status: 'passed', review: { status: 'accepted', end: { fixRounds: 0 } } },
    ] };
    expect(lineReviewable(ended, 'st1')).toBe(true);
    expect(lineReviewable(ended, 'line')).toBe(false);
    expect(lineReviewable(ended, 'product')).toBe(false);
    expect(lineReviewable({ ...ended, runsOn: 'mock' }, 'st1')).toBe(false);
    expect(lineReviewable({ ...ended, status: 'running' }, 'st1')).toBe(false);
  });
});

describe('the line\'s simulation (simulation crew, batch 5)', () => {
  it('groups a list of problems: questions and open ones first, none left out', () => {
    const problems = ['found', 'open', 'real', 'fixed', 'notReal'].map((state, i) => ({ id: `P${i}`, state, size: state === 'real' ? 'big' : 'small', tries: [] }));
    const groups = problemGroups(problems);
    expect(problemCountsText({ found: 3, fixed: 1, open: 1, questions: 1, notReal: 0 }, true)).toBe('3 found, 1 fixed, 1 open, 1 not checked yet');
    expect(groups.open.map(({ id }) => id)).toEqual(['P2', 'P1']);
    expect(Object.values(groups).flat()).toHaveLength(problems.length);
    expect(problemProof({ tries: [{ did: 'x', undone: 'the belt stopped' }] }).after.text).toMatch(/undone: the belt stopped/);
    const record = { kind: 'line', status: 'waiting', runsOn: 'subscription', waits: { why: 'ST1 has 1 open problem. The line waits for you.' }, steps: [{ key: 'st1', status: 'passed', review: { status: 'handedOver', counts: { open: 1 } } }] };
    expect(lineBuildNow(record).text).toBe(record.waits.why);
    expect(lineReviewable(record, 'st1')).toBe(true);
  });

  it('has its own crew bay: the Sim modeller leads, then the Sim validator, the Sim fixer and the Analyst', () => {
    expect(GROUPS.map((g) => g.id)).toEqual(['spec', 'scene', 'simulation', 'running']);
    const sim = crewMembers(ROLES).filter((m) => m.group === 'simulation');
    expect(sim.map((m) => [m.id, m.icon, m.llm])).toEqual([
      ['simModeller', 'chart-network', true], ['simValidator', 'shield-check', false], ['simFixer', 'bandage', true], ['analyst', 'chart-column', true],
    ]);
  });

  const steps = (last) => [{ key: 'product', code: 'Product', status: 'passed' }, { key: 'line', code: 'Line', status: last }];
  const sim = (status, extra = {}) => ({ status, phase: null, round: null, rounds: [], ...extra });
  const accepted = sim('accepted', {
    rounds: [{ n: 0, ok: false }, { n: 1, ok: true }],
    params: { shift: { lengthHours: 8 }, target: { perShift: 1530 } },
    validation: { ok: true, problems: [], warnings: [{ check: 'x' }], runs: { shift: { exited: 1668, rejected: 77 } }, conformance: [{ ok: true }] },
  });

  it('says what the simulation came to, with one shift\'s output', () => {
    expect(simOutcome(null)).toBeNull();
    expect(simOutcome(accepted)).toMatchObject({ status: 'accepted', text: 'Model accepted after 1 fix round', rounds: 2, fixRounds: 1, shift: { out: 1668, rejected: 77, hours: 8, target: 1530 } });
    expect(simOutcome(sim('accepted', { rounds: [{ n: 0, ok: true }] })).text).toBe('Model accepted first time');
    expect(simOutcome(sim('needsAttention', { rounds: [{}, {}, {}], validation: { problems: [{}, {}] } })).text).toBe('Needs attention: 2 problems left after 2 fix rounds');
    expect(simOutcome(sim('skipped', { why: 'No Sim modeller.' })).text).toBe('Not modelled: No Sim modeller.');
    expect(simOutcome(sim('running', { phase: 'fixing', round: 1 })).text).toBe('Modelling: the Sim fixer is correcting model.py (round 1 of 2)');
  });

  it('puts the simulation in the build\'s status line while it runs', () => {
    const record = { kind: 'line', status: 'running', steps: steps('passed'), sim: sim('running', { phase: 'recording' }) };
    expect(lineBuildNow(record)).toMatchObject({ text: 'Simulation: the 3D line records its own run', simulating: true, active: null });
    expect(lineBuildNow({ ...record, sim: sim('waiting') }).simulating).toBe(false);
  });

  it('offers Model again on an ended build whose line passed', () => {
    const ended = { kind: 'line', status: 'passed', steps: steps('passed'), sim: accepted };
    expect(lineSimAgain(ended)).toBe(true);
    expect(lineSimAgain({ ...ended, status: 'running' })).toBe(false);
    expect(lineSimAgain({ ...ended, status: 'failed', steps: steps('failed') })).toBe(false);
    expect(lineSimAgain({ ...ended, sim: undefined })).toBe(false);
  });
});

describe('The product a build shows', () => {
  it('is the finished one, not the pallet it leaves on', () => {
    const stages = (...names) => names.map((stage) => ({ stage }));
    expect(finishedStage(stages('molded', 'painted', 'assembled', 'boxed', 'palletized', 'moved'))).toBe('assembled');
    expect(finishedStage(stages('drilled', 'upright', 'finished'))).toBe('finished');
    expect(finishedStage(stages('boxed'))).toBe('boxed');
  });
});

describe('The four parts of a line build', () => {
  const place = (kind, state, key = kind) => ({ key, kind, state });
  it('puts every station in one part, between the product and the assembly', () => {
    const parts = buildParts([place('product', 'done'), place('station', 'done', 'a'), place('station', 'now', 'b'), place('line', 'waiting'), place('sim', 'waiting')]);
    expect(parts.map(({ kind, state, places }) => [kind, state, places.length])).toEqual([['product', 'done', 1], ['station', 'now', 2], ['line', 'later', 1], ['sim', 'later', 1]]);
    expect(parts[1].count).toBe('1 of 2 built');
    expect(parts[2].places[0].joins).toBe(2);
  });
  it('says so when a station has problems, and leaves out a part with no place', () => {
    const parts = buildParts([place('product', 'done'), place('station', 'failed', 'a'), place('station', 'waiting', 'b'), place('line', 'waiting')]);
    expect(parts.map(({ state }) => state)).toEqual(['done', 'failed', 'later']);
  });
});
