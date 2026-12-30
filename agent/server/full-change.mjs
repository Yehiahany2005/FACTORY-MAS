/*
 * A full change of a finished line (docs/planning/Scene and Review Plan.md, part 5c): the product and several
 * stations changed together, by a plan the user approved. A version's draft (versions.mjs) carries it:
 *
 *   draft.full: { plan, request, limitUsd, costUsd, phase ('editing', 'checking', 'reviewing'), doing,
 *     open: [folders whose code may change], made: { revision, files: [names], at } or null,
 *     message, review: { message, findings: [{ station, what }], seen }, why (what a test found wrong),
 *     product: the product is ready for the new stations' builder }
 *
 *   documents   fullDocuments(writer, …): the Spec writer changes every document the plan touches, and is
 *               sent back once for a removed part that a document still names
 *               New stations and what changes around them are one proposal
 *   stations    a plan may need new ones (part 5d): the product first, by the Editor Agent; then the Builder makes
 *               them for it (versions.mjs gives `builder`); then the rest, all of it tested together
 *   code        new FullChange(versions, draft, team).run(): the Editor Agent on its bench
 *               (agent/editor/line-bench.mjs) until the check passes, then the Visual reviewer, whose
 *               findings go back once. The whole change is made, or the version gets none of it
 *   money       both together never start a call beyond draft.full.limitUsd; Claude Code itself ends a call
 *               that reaches what is left
 *
 * What was made is kept beside the draft's other work (versions/v<n>/full/), so "Try again" goes on from it.
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createClaudeCliEngine } from '../clarifier/engine-claude-cli.mjs';
import { BENCH, serveBench } from '../editor/bench-server.mjs';
import { runSceneCheck } from '../editor/check-run.mjs';
import { claudeEnv, findClaude } from '../editor/claude-command.mjs';
import { LineBench, lookOnly } from '../editor/line-bench.mjs';
import { CHANGE_SCHEMA, CHANGE_SYSTEM, REVIEW_SCHEMA, REVIEW_SYSTEM, changeMessage, planText, productMessage, repairMessage, reviewMessage } from '../editor/line-prompt.mjs';
import { findPictures } from '../editor/pictures.mjs';
import { mentions, wordsOf } from '../editor/words.mjs';
import { stationFolder } from '../line-builder/line-files.mjs';
import { affects } from '../sim/changes.mjs';

export const LIMIT_USD = 3;
export const LIMITS = Object.freeze([0.5, 15]);
const ROUNDS = 5; // answers of the Editor Agent, repairs included
const LEAST_USD = 0.15; // no call is started with less than this left
const BUILDER_USD = 1.5; // what a station costs its builder at the least (agent/pilot/runs)
const TIMEOUT_MS = 45 * 60_000;
const MAX_LINES = 160;
const PLACES = new Set(['front', 'rear', 'near', 'far', 'left', 'right', 'top', 'bottom', 'upper', 'lower', 'inner', 'outer']);
const now = () => new Date().toISOString();
const money = (value) => `$${value.toFixed(2)}`;

class Ended extends Error {}

/** The limit the user gave, held to what makes sense. */
export function readLimit(value) {
  if (value === undefined || value === null || value === '') return LIMIT_USD;
  const limit = Number(value);
  if (!Number.isFinite(limit) || limit < LIMITS[0] || limit > LIMITS[1]) throw new Error(`Give a limit from $${LIMITS[0]} to $${LIMITS[1]}.`);
  return Math.round(limit * 100) / 100;
}

/** The two agents of a full change, on the user's own Claude Code, and what they work with. */
export const TEAM = Object.freeze({
  editor: (choice) => engine(choice, CHANGE_SYSTEM, CHANGE_SCHEMA),
  reviewer: (choice) => engine(choice, REVIEW_SYSTEM, REVIEW_SCHEMA),
  check: runSceneCheck,
  pictures: findPictures,
});

function engine(choice, system, schema) {
  const command = findClaude();
  if (!command) throw new Error('Claude Code was not found on this computer. Install it and sign in (run claude once), or set TWINGEN_CLAUDE to where it is.');
  return createClaudeCliEngine({
    model: choice.model, effort: choice.effort, system, schema, timeoutMs: TIMEOUT_MS, cwd: mkdtempSync(path.join(os.tmpdir(), 'twingen-change-')), command,
    // The bench's tools are listed from the start, and a test of the whole line takes a minute or more.
    env: { ...claudeEnv(), ENABLE_TOOL_SEARCH: 'false', MCP_TOOL_TIMEOUT: '600000', MAX_MCP_OUTPUT_TOKENS: '60000' },
  });
}

// ---- What a plan is about -------------------------------------------------------------------------------

const partsOf = ({ stationSpecs }) => new Map(Object.values(stationSpecs).flatMap((spec) => spec.products.flatMap((product) => (product.parts ?? []).map(({ id, name }) => [id, name ?? id]))));
const nounOf = (name) => wordsOf(name).filter((word) => !PLACES.has(word) && !/^\d+$/.test(word)).at(-1);

/** The parts that are gone: [{ id, name, words }], `words` as mentions() reads them. `asked`: the plan's own. */
export function removedParts(before, after, asked = []) {
  const [had, has] = [partsOf(before), partsOf(after)];
  const gone = new Map([...asked.map(({ id, name }) => [id, name]), ...[...had].filter(([id]) => !has.has(id))]);
  const stays = [...had, ...has].filter(([id]) => !gone.has(id)).map(([id, name]) => `${id} ${name}`);
  return [...gone].map(([id, name]) => {
    const noun = nounOf(name);
    const only = noun && !stays.some((other) => mentions(other, [noun]));
    // "Leg 1" of a table that now has one leg: a spare may be called that, so the number proves nothing.
    const counted = !only && !asked.some((one) => one.id === id);
    const words = [...new Set([wordsOf(id).join(' '), wordsOf(name).join(' '), ...(only ? [noun] : [])])];
    return { id, name, words: counted ? words.filter((word) => !/^[a-z]+ \d+$/.test(word)) : words };
  }).filter(({ words }) => words.length);
}

/** The parts that came: [{ id, name, words }]. `asked`: the names the plan gives them. */
export function addedParts(before, after) {
  const had = partsOf(before);
  return [...partsOf(after)].filter(([id]) => !had.has(id)).map(([id, name]) => ({ id, name, words: [...new Set([wordsOf(id).join(' '), wordsOf(name).join(' ')])] }));
}

/** The words of the plan that name parts of the product: such a part must fit from now on, even if it never did. */
export function partWords(plan, docs) {
  const said = planText(plan);
  return [...new Set([...partsOf(docs).values()].map(nounOf).filter((noun) => noun && mentions(said, [noun])))];
}

/** Ids of the stations that a full change opens: those whose documents say another work, and those the plan names. */
export function openStations(plan, before, after) {
  const named = new Set(plan.where.map(({ code }) => code));
  const changed = new Set(affects(before, after).build);
  return after.lineSpec.stations.filter(({ id, code }) => changed.has(id) || named.has(code)).map(({ id }) => id);
}

// ---- The documents --------------------------------------------------------------------------------------

/**
 * The Spec writer's change of every document the plan touches → a proposal, as LineSpecWriter.propose gives it.
 * `correction`: what the user said about the version they were shown.
 */
export async function fullDocuments(own, { request, plan, correction = null, code = 'ST99' }) {
  const before = { lineSpec: own.line, stationSpecs: own.specs() };
  const fresh = plan.stations ?? [];
  // New stations come first, in documents of their own; what is around them is then written with them there.
  const writer = fresh.length ? own.scratch() : own;
  const said = [];
  const last = new Map();
  for (const [i, { after, request: does }] of fresh.entries()) {
    const known = new Set(writer.line.stations.map(({ id }) => id));
    const result = await writer.addStation({ after: last.get(after) ?? after, request: `${does}\n\nIt is part of this change of the line, which the user approved. Only the new station is written now; the rest follows:\n${planText(plan)}${correction ? `\n\nThe user adds: ${correction}` : ''}`, code: code.replace(/\d+/, (n) => Number(n) + i) });
    if (result.kind !== 'changes') return result;
    // What is kept of the request is what this station does, not the whole plan around it.
    Object.keys(writer.proposal.requests).forEach((id) => { writer.proposal.requests[id] = does; });
    writer.accept();
    last.set(after, writer.line.stations.find(({ id }) => !known.has(id)).id);
    said.push(result.message);
  }
  const text = [
    request,
    `The user approved this plan for it:\n${planText(plan)}`,
    'Make all documents say it, completely and with the same numbers: the line\'s product, its stages and what stations do; and in each station named above its parts, machines, steps, times, places, texts, checks and assumptions. What the plan doesn\'t name stays. What is taken out is not mentioned any more, also not as removed.',
    correction && `The user read your documents for this and wants it corrected: ${correction}`,
  ].filter(Boolean).join('\n\n');
  const must = writer.line.stations.flatMap(({ id, code }) => {
    const items = plan.where.filter((one) => one.code === code).flatMap((one) => one.items);
    const words = (plan.documents ?? []).filter((one) => one.code === code).map((one) => one.text);
    return items.length || words.length ? [{ id, request: [`Part of a change of the whole line: ${plan.title}.`, items.length ? `In this station: ${items.join('; ')}.` : `This station's own work stays; only what its document says about it changes: ${words.join('; ')}.`, 'What is taken out is not mentioned any more.', correction && `The user adds: ${correction}`].filter(Boolean).join(' ') }] : [];
  });
  const result = await writer.propose(fresh.length ? `${text}\n\nThe new ${fresh.length > 1 ? 'stations are' : 'station is'} in the documents already: only the rest is left to change.` : text, { must });
  if (result.kind !== 'changes') return fresh.length ? together(own, writer, { text, said }) : result;
  // A part the plan brings that no document has: said once more to the station that fits it.
  const missing = lacking(writer.proposal, before, plan);
  if (missing.length) {
    const wants = writer.line.stations.flatMap(({ id, code: sign }) => {
      const names = missing.filter((name) => plan.where.some((one) => one.code === sign && one.items.some((item) => mentions(item, [wordsOf(name).join(' ')]))));
      return names.length ? [{ id, request: `This document must have ${names.join(' and ')} as ${names.length > 1 ? 'parts' : 'a part'} of the product: in the product's parts with where ${names.length > 1 ? 'they start' : 'it starts'} and where on the product ${names.length > 1 ? 'they end' : 'it ends'}, the rack or tray it comes from, and the step that puts it there. Change nothing else.` }] : [];
    });
    if (wants.length) await writer.proposeDocs({ line: writer.proposal.line, stations: writer.proposal.stations, request: text, message: result.message, asked: wants });
    lacking(writer.proposal, before, plan).forEach((name) => writer.proposal.problems.push(`The documents don't have ${name} yet, which this change adds.`));
  }
  const { proposal } = writer;
  const removed = removedParts(before, { lineSpec: proposal.line, stationSpecs: proposal.stations }, plan.removed);
  const still = leftovers(proposal, removed);
  if (!still.length) return fresh.length ? together(own, writer, { text, said }) : { ...result, problems: proposal.problems };
  const asked = still.filter(({ id }) => id !== 'line').map(({ id, name }) => ({ id, request: `${name} is no longer part of the product, but this document still names it. Take out everything about it, here also: its places, steps, texts, checks and assumptions. Change nothing else.` }));
  const again = asked.length ? await writer.proposeDocs({ line: proposal.line, stations: proposal.stations, request: text, message: result.message, asked }) : result;
  if (again.kind !== 'changes') return again;
  leftovers(writer.proposal, removed).forEach(({ code: sign, name }) => writer.proposal.problems.push(`${sign}: it still names ${name}, which is taken out.`));
  return fresh.length ? together(own, writer, { text, said }) : again;
}

/** The names of parts the plan brings that the proposal has nowhere. */
function lacking({ line, stations }, before, plan) {
  const came = addedParts(before, { lineSpec: line, stationSpecs: stations });
  return (plan.added ?? []).filter((name) => !came.some((part) => mentions(`${part.id} ${part.name}`, [wordsOf(name).join(' '), nounOf(name)].filter(Boolean))));
}

/** What was written on the scratch copy, as one proposal of the version's own writer. */
async function together(own, scratch, { text, said }) {
  const problems = scratch.proposal?.problems ?? [];
  const message = [...said, scratch.proposal?.message].filter(Boolean).join('\n\n');
  if (scratch.proposal) scratch.accept();
  const { revision, status } = own.line.meta;
  const plain = (doc) => { const copy = structuredClone(doc); Object.assign(copy.meta, { revision, status }); return copy; };
  const result = await own.proposeDocs({ line: plain(scratch.line), stations: Object.fromEntries(Object.entries(scratch.specs()).map(([id, spec]) => [id, plain(spec)])), request: text, message, requests: scratch.requests });
  if (own.proposal) own.proposal.problems.push(...problems.filter((problem) => !own.proposal.problems.includes(problem)));
  return result;
}

const STILL = /: it still names .*, which is taken out\.$/;
/** What a waiting proposal still names although it is taken out, read again by the rules of today (a server that starts). */
export function lookAgain(proposal, before, plan) {
  const removed = removedParts(before, { lineSpec: proposal.line, stationSpecs: proposal.stations }, plan.removed);
  proposal.problems = [...proposal.problems.filter((problem) => !STILL.test(problem)), ...leftovers(proposal, removed).map(({ code, name }) => `${code}: it still names ${name}, which is taken out.`)];
}

/** The documents that still name a removed part: [{ id, code, name }]. */
function leftovers({ line, stations }, removed) {
  const has = (value, words) => { let found = false; JSON.stringify(value, (key, one) => { if (typeof one === 'string' && mentions(one, words)) found = true; return one; }); return found; };
  return removed.flatMap(({ name, words }) => [
    ...(has(line, words) ? [{ id: 'line', code: 'Line', name }] : []),
    ...line.stations.filter(({ id }) => has(stations[id], words)).map(({ id, code }) => ({ id, code, name })),
  ]);
}

// ---- The code ------------------------------------------------------------------------------------------

/** Builds whose full change is being made → what stops it. */
const running = new Map();
export const stopFull = (id) => running.get(id)?.();

export class FullChange {
  /**
   * `docs`: the approved documents; `before`: those of the line it comes from; `folders`: { from, base, work }.
   * `builder`: { fresh: [ids of new stations still to build], write(files), make(id, budgetUsd) → its cost, or null when it was stopped }.
   */
  constructor({ pipeline, build, draft, docs, before, folders, team = TEAM, builder = null }) {
    Object.assign(this, { pipeline, build, draft, docs, before, folders, team, builder, full: draft.full });
    this.stopped = false;
    this.engines = {};
  }

  get spentUsd() {
    return (this.draft.spec.costUsd ?? 0) + this.full.costUsd;
  }

  say(more) {
    Object.assign(this.full, more);
    this.pipeline.publish(this.build);
  }

  /** One call of an agent, within what is left of the limit; its cost is written down also when it fails. */
  async call(role, what, text, server) {
    const left = this.full.limitUsd - this.spentUsd;
    const choice = this.pipeline.changeConfig(this.build, role);
    if (left < LEAST_USD) throw new Ended(this.limitText());
    const own = this.engines[role] ??= this.team[role === 'partEditor' ? 'editor' : 'reviewer'](choice);
    const pay = (costUsd = 0, ms = 0) => {
      this.full.costUsd += costUsd;
      this.pipeline.ledger(this.build, { role, what: `${what} of version ${this.draft.n}`, model: choice.model, effort: choice.effort, runsOn: choice.runsOn, costUsd, ms });
    };
    try {
      const { output, costUsd, ms } = await own.send(text, { mcp: { name: BENCH, config: server.config }, budgetUsd: Math.round(left * 100) / 100 });
      pay(costUsd, ms);
      return output;
    } catch (error) {
      pay(error.costUsd);
      if (this.stopped) throw new Ended('Stopped.');
      if (error.budget) throw new Ended(this.limitText());
      throw error;
    }
  }

  limitText() {
    return `The limit of ${money(this.full.limitUsd)} is reached and the change isn't finished, so the line you have stays as it is. With a higher limit I go on from here.`;
  }

  /** What an earlier try left, as far as it is still about the same files. */
  earlier(bench) {
    const folder = this.folders.work;
    const files = [...bench.files.keys()].filter((name) => existsSync(path.join(folder, name)));
    files.forEach((name) => bench.files.set(name, readFileSync(path.join(folder, name), 'utf8')));
    return files.length > 0;
  }

  store(bench) {
    const folder = this.folders.work;
    rmSync(folder, { recursive: true, force: true });
    bench.changed.forEach(([name, text]) => {
      mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
      writeFileSync(path.join(folder, name), text);
    });
    return bench.changed.map(([name]) => name);
  }

  /** The files kept from an earlier part of the work, by name. */
  stored() {
    const { work } = this.folders;
    if (!existsSync(work)) return {};
    return Object.fromEntries(readdirSync(work, { recursive: true }).map((name) => String(name).split(path.sep).join('/')).filter((name) => /\.(js|md)$/.test(name)).map((name) => [name, readFileSync(path.join(work, name), 'utf8')]));
  }

  /** The new stations: the product as they will meet it, then each by the Builder. */
  async buildFresh() {
    const { build, docs, before, full, team, folders, builder } = this;
    const { plan, request } = full;
    if (plan.way === 'line' && !full.product) {
      this.say({ phase: 'product', doing: null });
      const children = new Set();
      const bench = new LineBench({
        from: folders.from, base: folders.base, docs, open: ['product'], productOnly: true, removed: removedParts(before, docs, plan.removed), added: addedParts(before, docs),
        check: team.check, onDoing: (doing) => this.say({ doing }), onStart: (started) => { children.add(started); started.on?.('close', () => children.delete(started)); },
      });
      running.set(build.id, () => { this.stopped = true; bench.closed = true; children.forEach((child) => child.kill()); Object.values(this.engines).forEach((one) => one.stop?.()); });
      const server = await serveBench(bench);
      try {
        this.earlier(bench);
        let text = productMessage({ request, plan, documents: this.documents, product: [...bench.files].map(([name, source]) => ({ name, text: source })), stages: docs.lineSpec.product.stages });
        for (let round = 1; ; round += 1) {
          const answer = await this.call('partEditor', round > 1 ? 'a repair of the product' : 'the product', text, server);
          if (answer.kind !== 'done') throw new Ended(`${answer.message} The line you have stays as it is.`);
          this.say({ doing: 'Testing the product' });
          const { problems } = await bench.verdict();
          if (this.stopped) throw new Ended('Stopped.');
          if (!problems.length) break;
          if (round >= ROUNDS) throw new Ended(`The product could not be finished without a fault, so the line you have stays as it is. The last check said: ${problems[0]}`);
          text = repairMessage(problems);
        }
        this.store(bench);
        full.product = true;
      } finally {
        if (!full.product && bench.changed.length) this.store(bench);
        server.close();
        bench.clear();
      }
    }
    const codes = new Map(docs.lineSpec.stations.map(({ id, code }) => [id, code]));
    for (const id of builder.fresh) {
      running.set(build.id, () => { this.stopped = true; });
      this.say({ phase: 'building', doing: `Building ${codes.get(id)}` });
      const left = this.full.limitUsd - this.spentUsd;
      if (!builder.free(id) && left < BUILDER_USD) throw new Ended(`${money(Math.max(0, left))} is left of the limit, and a new station costs about ${money(BUILDER_USD)} at the least. The line you have stays as it is. With a higher limit I go on from here.`);
      builder.write(this.stored());
      const made = await builder.make(id, Math.round(left * 100) / 100);
      if (made.limit) throw new Ended(this.limitText());
      if (!made.ok || this.stopped) throw new Ended(`The build of ${codes.get(id)} was stopped.`);
    }
    // The bench starts from the line before with the new stations in it; what was changed so far lies on top.
    builder.write({});
  }

  async run() {
    const { build, draft, docs, before, full, team, folders } = this;
    const { plan, request } = full;
    this.documents = draft.spec.history.slice(1).flatMap(({ lines }) => lines).slice(0, MAX_LINES);
    if (this.builder?.fresh.length) {
      this.say({ made: null, message: null, review: null });
      try {
        await this.buildFresh();
      } catch (error) {
        if (!(error instanceof Ended)) throw error;
        draft.error = error.message;
        return;
      } finally {
        running.delete(build.id);
        Object.assign(full, { phase: null, doing: null });
      }
    }
    const codes = new Map(docs.lineSpec.stations.map(({ id, code }) => [id, code]));
    const stations = openStations(plan, before, docs).map((id) => stationFolder(codes.get(id)));
    const { documents } = this;
    const had = new Set(before.lineSpec.stations.map(({ id }) => id));
    const fresh = docs.lineSpec.stations.filter(({ id }) => !had.has(id)).map(({ code }) => stationFolder(code));
    this.say({ phase: 'editing', doing: null, open: [...(plan.way === 'line' ? ['product'] : []), ...stations], made: null, message: null, review: null });
    const children = new Set();
    const pictures = await team.pictures();
    const bench = new LineBench({
      from: folders.from, base: folders.base, docs, open: full.open, removed: removedParts(before, docs, plan.removed), added: addedParts(before, docs), fresh, about: plan.way === 'line' ? partWords(plan, before) : [],
      check: team.check, pictures, onDoing: (doing) => this.say({ doing }), onStart: (started) => { children.add(started); started.on?.('close', () => children.delete(started)); },
    });
    running.set(build.id, () => {
      this.stopped = true;
      bench.closed = true;
      children.forEach((child) => child.kill());
      Object.values(this.engines).forEach((one) => one.stop?.());
    });
    pictures?.warm?.();
    const own = await serveBench(bench);
    const looking = await serveBench(lookOnly(bench));
    try {
      const again = this.earlier(bench);
      let text = changeMessage({ request, plan, documents, fresh, yours: [...bench.files.keys()], product: [...bench.files].filter(([name]) => name.startsWith('product/')).map(([name, source]) => ({ name, text: source })) });
      if (again) text += `\n\nAn earlier try is on the bench already: go on from it.${full.why ? ` It wasn't right yet: ${full.why}` : ' Test it first.'}`;
      let answer;
      for (let round = 1; ; round += 1) {
        this.say({ phase: 'editing', doing: null });
        answer = await this.call('partEditor', round > 1 ? 'a repair' : 'the change', text, own);
        if (answer.kind !== 'done') throw new Ended(`${answer.message} The line you have stays as it is.`);
        this.say({ phase: 'checking', doing: 'Testing the whole line' });
        const { problems } = await bench.verdict();
        if (this.stopped) throw new Ended('Stopped.');
        if (problems.length) {
          if (round >= ROUNDS) throw new Ended(`The change could not be finished without a fault, so the line you have stays as it is. The last check said: ${problems[0]}`);
          text = repairMessage(problems);
          continue;
        }
        if (full.review) break;
        const review = await this.look(looking, { request, plan, documents, stations: full.open, pictures });
        this.say({ review });
        const must = review.wrong ?? [];
        if (!must.length) break;
        if (round >= ROUNDS) throw new Ended(`The Visual reviewer is not content, so the line you have stays as it is: ${must[0]}`);
        text = repairMessage(must, 'The Visual reviewer looked at it and');
      }
      const files = this.store(bench);
      this.say({ phase: null, doing: null, why: null, message: answer.message, made: { revision: draft.spec.current.meta.revision, files, at: now() } });
    } catch (error) {
      // What was reached is kept for another try; the version itself gets nothing of it.
      if (bench.changed.length) this.store(bench);
      if (!(error instanceof Ended)) throw error;
      draft.error = error.message;
    } finally {
      running.delete(build.id);
      own.close();
      looking.close();
      bench.clear();
      Object.assign(full, { phase: null, doing: null });
    }
  }

  /** The Visual reviewer's look: { message, findings, seen, wrong: [what must be repaired] }. */
  async look(server, { pictures, ...about }) {
    const none = (message) => ({ seen: false, message, findings: [], wrong: [] });
    if (!pictures) return none('Nobody looked at it: there is no browser here to take pictures with.');
    if (this.pipeline.changeConfig(this.build, 'reviewer').runsOn === 'mock' && this.team === TEAM) return none('The Visual reviewer is on saved answers, so it did not look.');
    this.say({ phase: 'reviewing', doing: null });
    try {
      const { message, findings } = await this.call('reviewer', 'a look at the change', reviewMessage(about), server);
      const said = ({ station, what }) => `${station === 'product' ? 'Product' : station.toUpperCase()}: ${what}`;
      return { seen: true, message, findings: findings.map(({ station, what, must }) => ({ station, what, repaired: must })), wrong: findings.filter(({ must }) => must).map(said) };
    } catch (error) {
      // Everything the program can check has passed: a missing look is said, not a reason to throw the work away.
      if (this.stopped || !(error instanceof Ended)) throw error;
      return none('The Visual reviewer did not look: the limit was reached. All automatic checks passed.');
    }
  }
}
