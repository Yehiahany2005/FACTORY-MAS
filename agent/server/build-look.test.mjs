import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PartEditing } from '../editor/editor.mjs';
import { BuildVersions, lookKey, lookView, soFar } from './build-look.mjs';
import { defaultCrew } from './crew.mjs';
import { lineSteps } from './line-build.mjs';
import { REPO } from './sandbox.mjs';

const LINE = 'bmx-bike-line-sonnet';
const STATION = path.join(REPO, 'src/station');
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
const part = (...names) => ({ product: true, path: ['BmxBike', ...names].map((name) => ({ name, index: 0 })), name: names.at(-1) ?? 'BMX bike', size: [0.5, 0.5, 0.1], meshes: [{ name: 'x', size: [0.5, 0.5, 0.1], color: names[0] === 'PaintedFrame' ? '#d4141c' : '#1b1c1e' }] });

let root;
beforeEach(() => { root = mkdtempSync(path.join(os.tmpdir(), 'twingen-look-')); });
afterEach(() => rmSync(root, { recursive: true, force: true }));
// The checks load the drafts with their relative imports, so those are written where the app writes them.
const mine = new Set(existsSync(path.join(STATION, 'drafts')) ? readdirSync(path.join(STATION, 'drafts')) : []);
afterAll(() => readdirSync(path.join(STATION, 'drafts')).filter((name) => name.startsWith(`${LINE}-look-`) && !mine.has(name)).forEach((name) => rmSync(path.join(STATION, 'drafts', name), { recursive: true, force: true })));

/** A build of the line whose first `done` steps are finished. */
function building(done, { runsOn = 'mock', station = STATION } = {}) {
  const folder = path.join(station, 'generated', LINE, 'line');
  const current = readJson(path.join(folder, 'line-spec.json'));
  const steps = lineSteps({ current }, LINE);
  steps.slice(0, done).forEach((step) => Object.assign(step, { status: 'passed', look: { at: 'now' } }));
  const stations = current.stations.map((entry) => ({ id: entry.id, code: entry.code, current: readJson(path.join(folder, 'stations', `${entry.code.toLowerCase()}.json`)) }));
  const build = { id: 'abc12345', spec: { kind: 'line', current, stations }, build: { kind: 'line', line: LINE, runsOn, status: 'running', startedAt: 'a', steps } };
  const told = [];
  const versions = () => new BuildVersions(build, { builds: root, station, tell: (body) => told.push(body) });
  const crew = defaultCrew();
  crew.roles.partEditor.runsOn = 'mock';
  const editing = new PartEditing({ crew: () => crew, records: root, builds: versions, station });
  const edit = async (body, request) => { editing.edit(`build:${build.id}`, { ...body, request }); await editing.done; return editing.view(`build:${build.id}`).job; };
  return { build, versions, editing, edit, told };
}

describe('looking at a line while it is built', () => {
  it('shows the product first, then the stations there are, joined from the first one on', () => {
    const { build, versions, editing } = building(1);
    const view = lookView(build, editing);
    expect(view).toMatchObject({ building: true, live: false, stations: [], edits: [] });
    expect(view.parts.map(({ ready }) => ready)).toEqual([true, false, false, false, false, false]);
    const folder = path.join(STATION, 'drafts', view.folder);
    expect(existsSync(path.join(folder, 'line/manifest.js'))).toBe(false);
    expect(versions().snapshot()).toBe(folder); // the same line is the same folder

    [1, 2, 4].forEach((at) => Object.assign(build.build.steps[at], { status: 'passed', look: { at: 'now' } }));
    const later = lookView(build, editing);
    expect(later.folder).not.toBe(view.folder);
    expect(later.stations.map(({ code }) => code)).toEqual(['ST1', 'ST2', 'ST4']);
    expect(later.parts.filter(({ joined }) => joined).map(({ code }) => code)).toEqual(['ST1', 'ST2']);
    expect(readJson(path.join(STATION, 'drafts', later.folder, 'line/line.json')).stations).toHaveLength(2);
    // One that is being worked on again is not there.
    build.build.steps[2].review = { status: 'running' };
    expect(lookView(build, editing).stations.map(({ code }) => code)).toEqual(['ST1', 'ST4']);
  });

  it('is the finished line, with its versions, once the line has passed', () => {
    const { build } = building(7);
    expect(lookKey(build)).toBe(LINE);
    build.build.twinLine = `${LINE}-edited`;
    expect(lookKey(build)).toBe(`${LINE}-edited`);
    expect(() => new BuildVersions({ id: 'x', build: { kind: 'station' } }, { builds: root })).toThrow('Only a line');
  });
});

describe('the document of a line so far', () => {
  const spec = (layout) => ({ stations: ['a', 'b', 'c', 'd'].map((id) => ({ id })), layout, buffers: [{ from: 'a', to: 'b' }, { from: 'c', to: 'd' }] });
  it('turns its corner only once there is a station behind it, at the place it always had', () => {
    expect(soFar(spec({ template: 'L', gap: 2 }), 2)).toMatchObject({ layout: { template: 'straight', gap: 2 }, buffers: [{ from: 'a', to: 'b' }] });
    expect(soFar(spec({ template: 'L', gap: 2 }), 2).layout).not.toHaveProperty('turnAfter');
    expect(soFar(spec({ template: 'L', gap: 2 }), 3).layout).toEqual({ template: 'L', gap: 2, turnAfter: 1 });
    const whole = spec({ template: 'U', turnAfter: 2 });
    expect(soFar(whole, 4)).toBe(whole);
  });
});

describe('editing a line while it is built, on a saved run', () => {
  it('changes a product part for every station, checks them, and leaves the saved line alone', async () => {
    const { build, versions, editing, edit } = building(3);
    const before = readFileSync(path.join(STATION, 'generated', LINE, 'product/index.js'), 'utf8');
    const job = await edit({ parts: [part('FrontWheel'), part('RearWheel')] }, 'make them yellow');
    expect(job).toMatchObject({ status: 'ready', checkedOn: ['ST1', 'ST2'], untouched: [] });
    editing.keep(`build:${build.id}`, job.n);
    const paint = await edit(part('PaintedFrame'), 'paint it blue');
    expect(paint).toMatchObject({ status: 'ready', also: expect.arrayContaining(['FrameFork']) });
    editing.keep(`build:${build.id}`, paint.n);

    // The next station that is finished is shown with both.
    Object.assign(build.build.steps[3], { status: 'passed', look: { at: 'now' } });
    const folder = path.join(STATION, 'drafts', lookView(build, editing).folder);
    expect(existsSync(path.join(folder, 'st3/manifest.js'))).toBe(true);
    expect(readFileSync(path.join(folder, 'product/parts.js'), 'utf8')).toContain('0x2f6fb0');
    expect(readFileSync(path.join(folder, 'product/index.js'), 'utf8')).toContain('"FrontWheel"');
    expect(readJson(path.join(folder, 'line/line-spec.json')).product.looks.join()).toMatch(/yellow.*blue/s);
    expect(readFileSync(path.join(STATION, 'generated', LINE, 'product/index.js'), 'utf8')).toBe(before);
    editing.undo(`build:${build.id}`);
    expect(versions().chain()).toHaveLength(1);
  }, 60_000);

  it('changes one station, says where a movement goes, and stops once the line is being joined', async () => {
    const { build, editing, edit } = building(3);
    const machine = editing.view(`build:${build.id}`).stations[0].spec.equipment[0];
    const target = { station: 'st1', path: [{ name: machine.id, index: 0 }], name: machine.name };
    expect(await edit(target, 'paint it orange')).toMatchObject({ status: 'ready' });
    expect(await edit(target, 'make it faster')).toMatchObject({ status: 'refused', message: expect.stringContaining('belongs in Line Edits') });
    expect(() => editing.edit(`build:${build.id}`, { station: 'st3', path: [], request: 'red' })).toThrow('No part');
    build.build.steps.at(-1).status = 'running';
    expect(() => editing.edit(`build:${build.id}`, { ...target, request: 'red' })).toThrow('being joined');
  }, 60_000);
});

describe('editing a line while it is built, live', () => {
  const live = (done) => {
    const station = path.join(root, 'station');
    cpSync(path.join(STATION, 'generated', LINE), path.join(station, 'generated', LINE), { recursive: true });
    return { station, ...building(done, { runsOn: 'subscription', station }) };
  };
  const RED = { 'product/parts.js': null };

  it('writes a kept edit into the line and the documents the next stations are built from, and takes it back', () => {
    const { station, build, versions } = live(2);
    const file = path.join(station, 'generated', LINE, 'product/parts.js');
    const before = readFileSync(file, 'utf8');
    const spec = structuredClone(build.spec.current);
    spec.product.looks.push('Blue.');
    const files = { ...RED, 'product/parts.js': before.replace('0xd4141c', '0x2f6fb0') };
    const entry = versions().propose({ files, specs: { 'line/line-spec.json': `${JSON.stringify(spec, null, 2)}\n` }, request: 'blue' });
    versions().keep(entry.n);
    expect(readFileSync(file, 'utf8')).toContain('0x2f6fb0');
    expect(build.spec.current.product.looks.at(-1)).toBe('Blue.');
    versions().undo();
    expect(readFileSync(file, 'utf8')).toBe(before);
    expect(build.spec.current.product.looks.at(-1)).not.toBe('Blue.');
  });

  it('never writes over what a builder or a fixer changed since', () => {
    const { station, versions } = live(2);
    const file = path.join(station, 'generated', LINE, 'product/parts.js');
    const before = readFileSync(file, 'utf8');
    const propose = () => versions().propose({ files: { 'product/parts.js': before.replace('0xd4141c', '0x2f6fb0') }, request: 'blue' });
    const first = propose();
    writeFileSync(file, `${before}// mended\n`);
    expect(() => versions().keep(first.n)).toThrow('changed this since');
    writeFileSync(file, before);
    versions().keep(first.n);
    writeFileSync(file, `${readFileSync(file, 'utf8')}// mended\n`);
    expect(() => versions().undo()).toThrow('worked on this part since');
  });

  it('puts a movement on the station\'s list for the fixer', async () => {
    const { build, editing, edit, told } = live(3);
    const machine = editing.view(`build:${build.id}`).stations[0].spec.equipment[0];
    const job = await edit({ station: 'st1', path: [{ name: machine.id, index: 0 }], name: machine.name }, 'make it wait less');
    expect(job).toMatchObject({ status: 'refused', passedOn: 'ST1', message: expect.stringContaining('list of problems') });
    expect(told).toEqual([{ step: build.build.steps[1].key, do: 'add', text: `${machine.name}: make it wait less` }]);
  });
});
