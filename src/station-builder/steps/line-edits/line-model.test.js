import { describe, expect, it } from 'vitest';
import { closedBy, effort, hasLimit, inStation, limitFor, limitOf, progress, showsBest, spentOn, turnOf } from './line-model.js';

const draft = (more = {}) => ({ n: 2, revision: 1, status: 'editing', steps: [{ text: 'ST1 holds 4' }], thread: [], waiting: [], built: {}, stations: [{ id: 'a', code: 'ST1' }], proposal: null, test: null, ...more });
const states = (steps) => steps.map(({ key, state }) => `${key} ${state}`);

describe('Line Edits, what the conversation shows', () => {
  it('says what a plan costs, or that it is free', () => {
    expect(effort({ cost: { low: 0, high: 0 }, minutes: [2, 2] })).toBe('Free, about 2 minutes');
    expect(effort({ cost: { low: 0.8, high: 2.7 }, minutes: [6, 19] })).toBe('About $0.80 to $2.70, 6 to 19 minutes');
  });

  it('shows how far a version is, with the station builder only where one is needed', () => {
    const turn = { status: 'making' };
    expect(states(progress({ turn, draft: draft({ test: { status: 'running', phase: 'scene', revision: 1 } }) }))).toEqual(['documents done', 'test now']);
    expect(states(progress({ turn, draft: draft({ status: 'building', waiting: ['a'] }) }))).toEqual(['documents done', 'stations now', 'test next']);
    expect(states(progress({ turn: { status: 'approve' }, draft: draft({ waiting: ['a'] }) }))).toEqual(['documents now', 'stations next', 'test next']);
    expect(states(progress({ turn: { status: 'stopped', message: 'Stopped.' }, draft: draft() }))).toEqual(['documents done', 'test bad']);
  });

  it('shows the Editor Agent and the Visual reviewer on a full change, and what it may cost', () => {
    const turn = { status: 'making' };
    const full = (more, own = {}) => progress({ turn, draft: draft({ status: 'building', waiting: ['a'], full: { costUsd: 0.5, documentsUsd: 0.25, made: null, phase: 'editing', doing: null, review: null, ...more }, ...own }) });
    expect(states(full({ doing: 'Testing the whole line' }))).toEqual(['documents done', 'change now', 'look next', 'test next']);
    expect(full({ doing: 'Testing the whole line' })[1].text).toBe('Testing the whole line');
    expect(states(full({ phase: 'reviewing' }))).toEqual(['documents done', 'change done', 'look now', 'test next']);
    expect(states(full({ made: { revision: 1 }, phase: null, review: { seen: true } }, { status: 'testing', waiting: [] }))).toEqual(['documents done', 'change done', 'look done', 'test now']);
    expect([hasLimit({ way: 'line', ready: true }), hasLimit({ way: 'line', ready: false }), hasLimit({ way: 'numbers', ready: true })]).toEqual([true, false, false]);
    expect(['3', '$4,5', '0', 'x', '20'].map(limitOf)).toEqual([3, 4.5, null, null, null]);
    expect(spentOn(draft({ full: { costUsd: 0.5, documentsUsd: 0.25 } }))).toBe(0.75);
  });

  it('shows the Builder when a change brings a new station, and that documents may stay', () => {
    const turn = { status: 'making' };
    const full = (more, own = {}) => progress({ turn, draft: draft({ status: 'building', waiting: ['a'], full: { costUsd: 0, made: null, phase: 'product', doing: null, review: null, plan: { stations: [{}] }, ...more }, ...own }) });
    expect(states(full({}))).toEqual(['documents done', 'fresh now', 'change next', 'look next', 'test next']);
    expect(full({ phase: 'building', doing: 'Building ST5' })[1].text).toBe('Building ST5');
    expect(states(full({ phase: 'editing' }, { built: { b: {} } }))).toEqual(['documents done', 'fresh done', 'change now', 'look next', 'test next']);
    expect(full({ phase: 'editing', plan: { onlyCode: true } })[0].text).toBe('They stay as they are');
    expect([limitFor({ cost: { high: 9 } }), limitFor({ stations: [{}], cost: { high: 6.2 } }), limitFor({ stations: [{}], cost: { high: 40 } })]).toEqual([3, 7, 15]);
  });

  it('shows a version begun with the form as well, and leaves a quick look to the editor', () => {
    expect(turnOf({ versions: { draft: draft() } }).turn.status).toBe('begun');
    expect(turnOf({ versions: { draft: draft({ test: { status: 'passed', revision: 1 } }) } }).turn.status).toBe('made');
    expect(turnOf({ lineEdits: { turn: { status: 'made' } }, versions: { draft: null } }).turn).toBe(null);
    // Made, then changed again: it waits for its "Make it".
    expect(turnOf({ lineEdits: { turn: { status: 'made' } }, versions: { draft: draft() } }).turn.status).toBe('begun');
    expect(turnOf({ lineEdits: { turn: { status: 'visual' } }, versions: { draft: null } }).turn).toBe(null);
  });

  it('closes the box while a version waits, and says why', () => {
    expect(closedBy({ turn: { status: 'made' } }, null)).toMatch(/save this version/);
    expect(closedBy({ turn: null }, { label: 'Running the shifts' })).toMatch(/Running the shifts/);
    expect(closedBy({ turn: { status: 'plan' } }, null)).toBe(null);
  });

  it('shows a product where it is finished and not packed yet', () => {
    const station = (folder, ...parts) => ({ folder, spec: { products: [{ id: 'Car', parts: parts.map((id) => ({ id })) }] } });
    const line = [station('st1', 'Body'), station('st2', 'Body', 'WheelA'), station('st3', 'Body', 'ClearCover'), station('st4', 'Carton')];
    expect(showsBest(line, 'Car')).toBe('st2');
    expect(showsBest(line, 'Carton')).toBe('st4');
    expect(showsBest(line, 'Window')).toBe(null);
  });
});

describe('A request written while one station is shown', () => {
  const stations = [{ spec: { products: [{ name: 'Wooden table', parts: [{ name: 'Oak tabletop' }, { name: 'Leg' }] }] } }];
  it('is about that station when it names nothing else', () => {
    expect(inStation('Make it two seconds faster', 'ST2', stations)).toBe('In ST2: Make it two seconds faster');
  });
  it('is sent as written when it names a station, the line, the product or a part of it', () => {
    for (const request of ['Make ST3 faster', 'Paint the whole line grey', 'Make the product blue', 'Make every station quieter', 'Make the legs thicker']) expect(inStation(request, 'ST2', stations)).toBe(request);
  });
});
