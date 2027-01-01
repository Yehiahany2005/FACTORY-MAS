// What the Line Edits conversation shows, worked out from the build (agent/server/line-edits.mjs and
// versions.mjs). Plain functions, no page: the view is line-chat.js.

/** "about $0.80 to $2.70, 6 to 19 minutes", or "free, about 2 minutes". */
export function effort({ cost, minutes }) {
  const [from, to] = minutes;
  const money = (value) => `$${value.toFixed(value < 10 ? 2 : 0)}`;
  const time = `${from === to ? `about ${to}` : `${from} to ${to}`} minutes`;
  return cost.high ? `About ${money(cost.low)} to ${money(cost.high)}, ${time}` : `Free, ${time}`;
}

const PHASES = { files: 'Writing the line from its documents', scene: 'Running the 3D line and comparing it with its documents', model: 'Checking its simulation against the 3D line', compare: 'Running a shift of it and of the line you have' };

/**
 * How far a version being made is: [{ key, name, state ('done', 'now', 'next', 'bad'), text }].
 * `turn`: the request it is made for; `draft`: the version; `run`: the builder's run.
 */
export function progress({ turn, draft, run }) {
  const { full } = draft ?? {};
  const building = !full && (draft?.waiting.length > 0 || Object.keys(draft?.built ?? {}).length > 0);
  const test = draft?.test;
  const documents = turn.status === 'approve' ? ['now', 'Waiting for your approval'] : draft?.steps.length && draft.status !== 'writing' ? ['done', 'Changed'] : ['now', 'The Spec writer is on them'];
  const codes = draft ? draft.stations.filter(({ id }) => draft.waiting.includes(id)).map(({ code }) => code) : [];
  const steps = [{ key: 'documents', name: 'Documents', state: documents[0], text: documents[1] }];
  if (building) {
    const last = run && !run.test ? (run.events ?? []).at(-1) : null;
    steps.push({ key: 'stations', name: 'Stations', state: documents[0] !== 'done' ? 'next' : draft.status === 'building' ? 'now' : codes.length ? 'next' : 'done', text: draft.status === 'building' ? last?.text ?? last?.title ?? `Building ${codes.join(' and ')}` : codes.length ? codes.join(' and ') : 'Built' });
  }
  if (full?.plan?.onlyCode && documents[0] === 'done') steps[0].text = 'They stay as they are';
  // The product and the stations together: the Editor Agent, then the Visual reviewer. New stations are the
  // Builder's, once the product is ready for them.
  const fresh = full?.plan?.stations?.length ?? 0;
  if (fresh) {
    const { made, phase, doing } = full;
    const now = draft.status === 'building' && ['product', 'building'].includes(phase);
    const last = phase === 'building' && run && !run.test ? (run.events ?? []).at(-1) : null;
    const built = made || Object.keys(draft.built ?? {}).length >= fresh;
    steps.push({ key: 'fresh', name: fresh > 1 ? 'New stations' : 'New station', state: now ? 'now' : built ? 'done' : documents[0] === 'done' ? 'now' : 'next', text: now ? (phase === 'product' ? doing ?? 'The Editor Agent makes the product ready for it' : last?.text ?? doing ?? 'The Builder is on it') : built ? 'Built' : 'By the Builder' });
  }
  if (full) {
    const ready = documents[0] === 'done' && (!fresh || steps.at(-1).state === 'done');
    const { made, phase, review } = full;
    const working = ready && draft.status === 'building';
    steps.push({ key: 'change', name: 'Product and stations', state: made ? 'done' : ready ? 'now' : 'next', text: made ? 'Changed and checked' : working && phase !== 'reviewing' ? full.doing ?? 'The Editor Agent is on it' : ready && phase === 'reviewing' ? 'Waiting for the Visual reviewer' : 'By the Editor Agent' });
    steps.push({ key: 'look', name: 'A look at it', state: made ? 'done' : working && phase === 'reviewing' ? 'now' : 'next', text: made ? (review?.seen ? 'The Visual reviewer is content' : 'Not looked at') : phase === 'reviewing' ? full.doing ?? 'The Visual reviewer is looking' : 'By the Visual reviewer' });
    if (!made && phase === 'reviewing') Object.assign(steps.at(-2), { state: 'done', text: 'Changed and checked' });
  }
  const made = steps.every(({ state }) => state === 'done');
  const passed = test?.status === 'passed' && test.revision === draft.revision;
  steps.push({ key: 'test', name: 'Check and compare', state: !made ? 'next' : passed ? 'done' : test?.status === 'failed' ? 'bad' : 'now', text: passed ? 'All checks passed' : test?.status === 'failed' ? test.why : made && test?.status === 'running' ? PHASES[test.phase] ?? 'Starting' : made ? 'Starting' : '3D, documents and simulation' });
  if (['failed', 'stopped'].includes(turn.status)) steps.forEach((step) => { if (step.state === 'now') Object.assign(step, { state: 'bad', text: turn.status === 'stopped' ? 'Stopped here' : 'It ended here' }); });
  return steps;
}

/** A change the Editor Agent makes in the product and in stations: it costs, so it has a limit. */
export const hasLimit = (plan) => Boolean(plan?.ready) && ['line', 'steps'].includes(plan.way);

/** The limit to begin with: $3, and more when a new station has to be built. */
export const limitFor = (plan) => (plan.stations?.length ? Math.min(15, Math.max(3, Math.ceil(plan.cost.high))) : 3);

/** A limit as typed ("$4,5") as a number, or null when it is none (0.5 to 15 dollars, as the server holds it). */
export function limitOf(text) {
  const value = Number(String(text).replace(/[$\s]/g, '').replace(',', '.'));
  return Number.isFinite(value) && value >= 0.5 && value <= 15 ? Math.round(value * 100) / 100 : null;
}

/** What a version made by a full change cost so far, in dollars. */
export const spentOn = (draft) => (draft?.full ? (draft.full.documentsUsd ?? 0) + draft.full.costUsd : 0);

/** What the conversation is at: the server's turn, or a version somebody began with the forms. */
export function turnOf(build) {
  const turn = build.lineEdits?.turn ?? null;
  const draft = build.versions?.draft ?? null;
  // A look is the quick edit's own story; it has nothing to say here.
  const tested = draft?.test?.status === 'passed' && draft.test.revision === draft.revision;
  // Made once, then changed again (from the simulation, or undone in Versions): it waits to be made again.
  const changed = turn?.status === 'made' && draft && !tested;
  if (turn && turn.status !== 'visual' && !changed) {
    // Thrown away or kept, a moment before its answer comes.
    if (!draft && ['made', 'approve'].includes(turn.status)) return { turn: null, draft: null };
    return { turn, draft };
  }
  if (!draft?.steps.length) return { turn: null, draft: null };
  const status = draft.status !== 'editing' ? 'making' : draft.proposal ? 'approve' : tested ? 'made' : draft.test?.status === 'failed' ? 'failed' : 'begun';
  return { turn: { status, request: null, parts: [], plan: null, options: [], message: draft.test?.status === 'failed' ? draft.test.why : draft.error }, draft };
}

/** Why nothing can be asked now, or null. */
export function closedBy({ turn }, busy) {
  if (turn?.status === 'approve') return 'Approve or reject the documents first.';
  if (turn?.status === 'made') return 'Compare and save this version, or throw it away first.';
  if (['reading', 'making'].includes(turn?.status)) return 'I am at work on this. You can stop it.';
  return busy ? `${busy.label}: wait for it to finish.` : null;
}

const PACKED = /carton|box|pallet|film|tape|wrap|cover|crate|bag/i;
/** The station (its folder) that shows a product, or a part of it, best: the last one before it is packed. */
export function showsBest(stations, id) {
  const ids = ({ spec }) => spec.products.flatMap((product) => [product.id, ...(product.parts ?? []).map((part) => part.id)]);
  const having = stations.filter((station) => ids(station).includes(id));
  return (having.findLast((station) => !ids(station).some((name) => PACKED.test(name))) ?? having.at(-1))?.folder ?? null;
}

/** The words of a request with the station they are about ("In ST2: …"), unless they name a place or the product themselves. */
export function inStation(request, code, stations) {
  if (/\bst\s?-?\d+\b/i.test(request) || /\b(line|product|every|each|all) ?(station|stations)?\b/i.test(request)) return request;
  const words = (text) => String(text ?? '').toLowerCase().split(/[^a-z]+/).filter((word) => word.length > 2).map((word) => word.replace(/s$/, ''));
  const said = new Set(words(request));
  const own = stations.flatMap(({ spec }) => spec.products.flatMap((product) => [product.name, ...(product.parts ?? []).map((part) => part.name)]));
  return own.some((name) => said.has(words(name).at(-1))) ? request : `In ${code}: ${request}`;
}
