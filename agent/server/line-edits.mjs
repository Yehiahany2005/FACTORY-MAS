/*
 * Line Edits (docs/planning/Scene and Review Plan.md, part 5): one conversation about the finished line. A
 * request is sorted first (agent/editor/line-plan.mjs). A look is made at once by the quick edit; anything
 * bigger becomes a plan, and nothing is started, spent or written before the user's yes. After the yes
 * the version is made in one go: documents (the user approves what the writer wrote), the stations it needs,
 * the test and a shift beside the line it came from (versions.mjs). Then it is kept or thrown away.
 *
 * build.lineEdits: { turn, log }
 *   turn   { request, parts: [name], at, status, message, plan, find, options, costUsd } or null. status:
 *            'reading'  the Editor Agent reads the request
 *            'visual'   the page asks for the look edit now, of the chosen parts or of `find`
 *            'asks' · 'refused' · 'failed' · 'stopped'   with a message
 *            'plan'     waits for a yes or a no
 *            'making'   the version is being made (build.versions.draft says how far)
 *            'approve'  the documents wait for the user
 *            'made'     tested, waits to be kept
 *   log    the last turns that ended: [{ request, answer, kind, at }]
 *
 * A change of the product and of stations together is a full change (full-change.mjs): the same way, with a
 * limit on what it may cost.
 *
 *   new LineEdits(pipeline, build, { choice, engine, noUnsavedLooks, team })
 *     ask({ request, parts, bigger, find })   bigger: the look edit found that it is more than a look
 *     yes({ limitUsd }) · no() · approve(accept) · correct(words) · again({ limitUsd }) · keep(reason) · discard() · stop()
 *   settleLineEdits(build, why)      a turn the server stopped in the middle of
 */
import path from 'node:path';
import { readLine, readTargets } from '../editor/context.mjs';
import { planMessage, planner, readPlan, sortByRules } from '../editor/line-plan.mjs';
import { GENERATED, loadLine } from '../sim/params.mjs';
import { activeVersion } from './active-version.mjs';
import { readLimit, stopFull } from './full-change.mjs';
import { Versions } from './versions.mjs';

const LONGEST = 2000;
const KEPT_TURNS = 12;
const TRIES = 2;
const now = () => new Date().toISOString();
/** Builds whose request is read or made now → what stops it. */
const running = new Map();

export function settleLineEdits(build, why) {
  const turn = build.lineEdits?.turn;
  if (turn && ['reading', 'making'].includes(turn.status)) Object.assign(turn, { status: 'failed', message: why });
}

export class LineEdits {
  constructor(pipeline, build, { choice, engine = planner, noUnsavedLooks = null, team }) {
    Object.assign(this, { pipeline, build, choice, engine, noUnsavedLooks, team });
  }

  get record() {
    this.build.lineEdits ??= { turn: null, log: [] };
    return this.build.lineEdits;
  }

  get turn() {
    return this.build.lineEdits?.turn ?? null;
  }

  versions() {
    return new Versions(this.pipeline, this.build, { team: this.team });
  }

  set(more) {
    Object.assign(this.turn, more);
    this.pipeline.publish(this.build);
  }

  /** The turn goes into the conversation's past. */
  close(kind, answer) {
    const { record } = this;
    if (!record.turn) return;
    record.log = [...record.log, { request: record.turn.request, parts: record.turn.parts, answer, kind, at: now() }].slice(-KEPT_TURNS);
    record.turn = null;
  }

  /**
   * A change handed over from the simulation. The request before it makes room, so that the agent speaks of this
   * one: a version that was made or failed has a change more now, and has to be made again. A change that can't be
   * taken leaves the conversation as it was.
   */
  given(edit) {
    const { turn } = this;
    let taken;
    try {
      taken = edit();
    } catch (error) {
      // Handed over twice: it is in the version that is being made, and the conversation goes on there.
      if (error.already && this.build.versions?.draft?.steps.length) return undefined;
      throw error;
    }
    if (turn && turn === this.turn && !['reading', 'making', 'approve'].includes(turn.status)) {
      this.close(turn.status === 'visual' ? 'visual' : 'none', turn.plan && turn.status === 'plan' ? `Plan not used: ${turn.plan.title}` : turn.message);
    }
    return taken;
  }

  // ---- The request --------------------------------------------------------------------------------------

  /** Quick when plain rules can tell; else a job, in which the Editor Agent reads it. */
  ask({ request, parts = [], bigger = false, find = null } = {}) {
    const { build, pipeline, choice } = this;
    const words = String(request ?? '').trim();
    if (!words) throw new Error('Say what should change.');
    if (words.length > LONGEST) throw new Error(`Keep the request under ${LONGEST} characters.`);
    const versions = this.versions();
    versions.ready();
    if (build.versions.draft?.spec.proposal) throw new Error('Approve or reject the documents shown first.');
    const active = activeVersion(build);
    const read = readLine(path.join(GENERATED, active.twinLine));
    const chosen = parts.length ? readTargets({ parts }, read, { mixed: true }) : [];
    // A change on top of one that is being made is planned on that one's documents.
    const { lineSpec, stationSpecs } = build.versions.draft ? versions.documents() : loadLine(path.join(GENERATED, active.line));
    const docs = { lineSpec, stationSpecs };
    const free = choice.runsOn === 'mock';
    const last = this.turn;
    const before = last && ['plan', 'asks'].includes(last.status) ? { request: last.request, answer: last.message, plan: last.plan && { title: last.plan.title, where: last.plan.where } } : null;
    if (last) this.close(last.status === 'visual' ? 'visual' : 'none', last.plan ? `Plan: ${last.plan.title}` : last.message ?? (last.status === 'visual' ? 'Nothing changed.' : null));
    this.record.turn = { request: words, parts: chosen.map(({ name }) => name), at: now(), status: 'reading', message: null, plan: null, find: null, options: [], costUsd: 0 };
    if (find) { this.set({ status: 'visual', find }); return undefined; }
    // "No, both of them" is about the plan before it: only a model can read that.
    const answer = (bigger || before) && !free ? null : sortByRules({ request: words, parts: bigger ? [] : chosen, docs, read, free });
    if (answer) { this.answer(answer); return undefined; }

    return pipeline.job(build, 'partEditor', 'The Editor Agent is reading your request', async () => {
      const engine = this.engine(choice);
      let stopped = false;
      running.set(build.id, () => { stopped = true; engine.stop?.(); });
      try {
        let message = planMessage({ request: words, parts: chosen, docs, read, before });
        for (let attempt = 1; ; attempt += 1) {
          const { output, costUsd = 0, ms = 0 } = await engine.send(message);
          this.turn.costUsd += costUsd;
          pipeline.ledger(build, { role: 'partEditor', what: 'read a request in Line Edits', model: choice.model, effort: choice.effort, runsOn: choice.runsOn, costUsd, ms });
          if (stopped) break;
          try {
            this.answer(readPlan(output, { docs, read, parts: chosen, free, request: words }));
            return;
          } catch (error) {
            if (attempt === TRIES) throw error;
            message = `That reply can't be used: ${error.message} Send the whole reply again, corrected.`;
          }
        }
      } catch (error) {
        if (!stopped) this.set({ status: 'failed', message: error.message });
      } finally {
        running.delete(build.id);
      }
      if (stopped) this.set({ status: 'stopped', message: 'Stopped. Nothing was changed.' });
    });
  }

  answer({ kind, message = null, plan = null, find = null, options = [] }) {
    this.set({ status: { visual: 'visual', found: 'visual', asks: 'asks', refused: 'refused', plan: 'plan' }[kind], message, plan, find, options });
  }

  no() {
    if (!['plan', 'asks'].includes(this.turn?.status)) throw new Error('There is no plan waiting.');
    this.close('none', this.turn.plan ? `Plan not used: ${this.turn.plan.title}` : this.turn.message);
    this.pipeline.publish(this.build);
  }

  // ---- After the yes --------------------------------------------------------------------------------------

  yes({ limitUsd } = {}) {
    const { turn } = this;
    if (turn?.status !== 'plan') throw new Error('There is no plan waiting.');
    const { plan } = turn;
    if (!plan.ready) throw new Error(plan.why);
    const full = ['line', 'steps'].includes(plan.way);
    const limit = full ? readLimit(limitUsd) : null;
    if (full && this.build.versions?.draft) throw new Error(`Keep version ${this.build.versions.draft.n} or throw it away first: a change of this size starts from a line that is finished.`);
    // Looks that were kept have to be saved on Compare first: the version is made from the line that is saved.
    this.noUnsavedLooks?.();
    this.set({ status: 'making' });
    return this.go(async () => {
      const versions = this.versions();
      if (full) await versions.fullChange(plan, { request: turn.request, limitUsd: limit });
      else if (plan.changes) await versions.edit({ changes: plan.changes });
      else await versions.words(plan.request);
    });
  }

  /** One part of the way, then on as far as it goes without the user. */
  async go(first) {
    const { build } = this;
    let stopped = false;
    running.set(build.id, () => { stopped = true; stopFull(build.id); if (build.versionBuild?.status === 'running') this.pipeline.stop(build, 'versionBuild'); });
    const fail = (message) => {
      // Documents that never came leave no version behind.
      const { draft } = build.versions;
      if (draft && !draft.steps.length && !draft.spec.proposal && !build.busy) this.versions().discard();
      this.set({ status: stopped ? 'stopped' : 'failed', message: stopped ? 'Stopped. The line you have is not touched.' : message });
    };
    try {
      build.error = null;
      await first();
      for (;;) {
        const { draft } = build.versions;
        if (stopped || build.error) return fail(build.error);
        if (!draft) return fail('That changes nothing.');
        if (draft.spec.proposal) return this.set({ status: 'approve' });
        if (!draft.steps.length) {
          const { message } = draft.spec.thread.at(-1) ?? {};
          this.versions().discard();
          return this.set({ status: 'refused', message: message ?? 'That changes nothing.' });
        }
        if (draft.error) return fail(draft.error);
        const versions = this.versions();
        if (versions.waiting().length) await versions.buildStations();
        else if (draft.test?.status === 'passed' && draft.test.revision === draft.spec.current.meta.revision) return this.set({ status: 'made' });
        else {
          await versions.test();
          if (draft.test?.status !== 'failed') continue;
          const why = [draft.test.why, ...draft.test.checks.filter(({ ok }) => !ok).map(({ text }) => text)].filter(Boolean).join(' ');
          // The program's last test found what the bench didn't: the Editor Agent gets one more go at it.
          if (!draft.full || draft.full.why) return fail(draft.test.why);
          Object.assign(draft.full, { why, made: null });
          draft.test = null;
        }
      }
    } catch (error) {
      return fail(error.message);
    } finally {
      running.delete(build.id);
    }
  }

  /** The user's answer to the documents. */
  approve(accept) {
    if (this.turn?.status !== 'approve') throw new Error('There are no documents waiting.');
    if (!accept) {
      this.versions().decide(false);
      if (this.build.versions.draft) return this.go(async () => {});
      this.close('none', 'Documents not approved, so nothing was changed.');
      this.pipeline.publish(this.build);
      return undefined;
    }
    this.set({ status: 'making' });
    return this.go(async () => this.versions().decide(true));
  }

  /** The documents are not what was meant: again, with the user's words. */
  correct(words) {
    if (this.turn?.status !== 'approve') throw new Error('There are no documents waiting.');
    const text = String(words ?? '').trim();
    if (!text) throw new Error('Say what should be different.');
    this.set({ status: 'making' });
    return this.go(async () => this.versions().correct(text));
  }

  /** Again from where it stopped. `limitUsd`: a full change may cost more than was said at first. */
  again({ limitUsd } = {}) {
    const { draft } = this.build.versions ?? {};
    if (!draft?.steps.length || !['failed', 'stopped', undefined].includes(this.turn?.status)) throw new Error('There is nothing to go on with.');
    // A version begun with the form has no request of its own.
    this.record.turn ??= { request: draft.steps.map(({ text }) => text).join('; '), parts: [], at: now(), plan: null, find: null, options: [], costUsd: 0 };
    if (draft.full && limitUsd !== undefined) draft.full.limitUsd = readLimit(limitUsd);
    this.set({ status: 'making', message: null });
    return this.go(async () => { this.build.versions.draft.error = null; });
  }

  keep(reason) {
    const { draft } = this.build.versions ?? {};
    this.versions().keep({ reason });
    this.close('kept', `Kept as version ${draft.n}, in use now.`);
    this.pipeline.publish(this.build);
  }

  discard() {
    const { draft } = this.build.versions ?? {};
    if (draft) this.versions().discard();
    this.close('none', 'Thrown away. The line you have was not touched.');
    this.pipeline.publish(this.build);
  }

  stop() {
    running.get(this.build.id)?.();
  }
}
