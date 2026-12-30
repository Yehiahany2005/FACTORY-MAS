// Verification harness: opens stations through the test address (src/verify/TestAddress.js) in
// a headless Chromium, takes screenshots at chosen moments and views, runs the automatic checks
// (src/verify/StationChecks.js) and writes a report per station. A station with a spec
// (a spec.json whose meta.id is the station id) is also checked against it: the spec is
// validated and its code acceptance criteria judged on the running station (src/verify/SpecChecks.js).
// The station's code is also held to the import rules of generated code (src/station/importRules.js,
// the same check as npm run check:imports): a station that imports what it may not fails.
// A line (a manifest whose read-out has a Line State, kit/Line.js) gets a station's triangle budget
// for each of its stations, and must finish its whole run within --run seconds (the lineRun check):
// a line still running then has a station waiting or holding for ever (step 1.4 of the line builder).
// Before the browser opens, the line runs once without drawing (scripts/check-line.mjs, seconds): an
// error in the middle of the run, or a product that jumps from one station to the next, is a problem.
//
//   npm run verify -- <station-id> [more ids] [options]
//
//   --t 5,20           simulated seconds to take screenshots at (default 5,20)
//   --cam iso,front    views: iso front back left right top focus:<object name> (default iso,front)
//   --run 60           simulated seconds to keep checking (at least the last --t; default 60)
//   --env studio       studio | hall (the Factory Hall is slower to draw)
//   --size 1280x720    screenshot size
//   --ui               keep the header and side panel in the screenshots
//   --url <address>    use a dev server that is already running (default: start one)
//   --out verify-out   where screenshots and report.json go (one folder per station)
//   --no-cap           don't limit memory and CPU (Linux only; see below)
//   --no-spec          skip the spec checks
//   --review           also take the screenshots the spec's reviewer criteria ask for (views ×
//                      moments; ST2 asks for 22, several minutes in software rendering). A moment
//                      and view two criteria both ask for is shot once.
//   --review-criteria <file>   more reviewer criteria ({ acceptance: [...] } or a list), shot
//                      after the spec's; for a whole line, which has no spec.json, the only ones
//                      (agent/line-builder/line-review.mjs writes them)
//   --review-views <n> at most n views per moment for each criterion (its close-ups first, then
//                      its other views in order: a line's reviews use 2, to save rendering time)
//                      A close-up is taken from a side that really sees the object; when none does,
//                      what stands in front is left out and the picture says so (ClearView.js).
//                      The measurements (agent/review/check-contact.mjs) run while the browser opens:
//                      they say when each picture is taken (src/verify/Moments.js), and their
//                      findings go into the report as `contact`. Beside the criteria's pictures
//                      there are small ones of the movements (`movements`), and close-ups of what
//                      was measured close to a fault (`suspicions`). What hides the view is faded in
//                      a second, X-ray picture beside the normal one
//   --only-shots <file>  only pictures of these: { shots: [{ id, time, focus, near, size, angles, skip }],
//                      claims: [{ id, time, names }] }, and what the scene says about the claims' names
//                      (agent/review/problems.mjs writes it, for a second look at each problem);
//                      with --contact, the contact check as well
//   --serve <folder>   after the pictures, keep the browser open and take more on request, so that a
//                      second look needn't start everything again: <folder>/<n>/ask.json (as
//                      --only-shots) is answered in <folder>/<n>/: the pictures, then report.json.
//                      Ends with <folder>/stop, or after 10 minutes without a request
//   --gpu              draw with the graphics card (OpenGL through ANGLE) instead of in software;
//                      falls back to software when there is none. The report's `renderer` says
//                      which one drew. Off by default (software gives the same pictures anywhere);
//                      TWINGEN_VERIFY_GPU=1 turns it on (the sandbox sets it when it has a GPU).
//
// Each station gets its own fresh browser, one after another: opening many scenes in one browser
// has crashed the laptop. On Linux the whole run is limited to 4 GB of memory and 4 cores at low
// priority (systemd-run), so a runaway scene is stopped instead of the machine. Drawing is done
// in software unless --gpu: expect several seconds per screenshot, and much longer for the factory.
//
// Exit code 0 when every station passed its checks, 1 when one didn't, 2 on a usage error.
// Needs Playwright's Chromium: npx playwright install chromium (or CHROMIUM_PATH=…).

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, renameSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { checkFolders } from './check-imports.mjs';
import { lineRunCheck } from '../src/verify/StationChecks.js';
import { picturePlan } from '../src/verify/Moments.js';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CAP = { memory: '4G', cpu: '400%' };
// Software rendering: a close view of a detailed product can take a minute on a busy or capped
// machine (the agent's sandbox), past Playwright's 30 s default.
const SCREENSHOT_TIMEOUT = 120_000;
// How long the contact check may take beside the pictures.
const CONTACT_MINUTES = 5;
// A kept-open browser ends by itself after this long without a request.
const SERVE_MINUTES = 10;
// The movements' pictures: small, since they only show where the product is.
const SMALL = { width: 640, height: 360 };
// How long the page may take to open (seconds). The agent server gives a long line more.
const OPEN_SECONDS = Number(process.env.VERIFY_OPEN_SECONDS) || 300;

// ---- Options -----------------------------------------------------------------------------------

function parseOptions(argv) {
  const options = { ids: [], t: [5, 20], cam: ['iso', 'front'], run: 60, env: 'studio', size: [1280, 720], ui: false, url: null, out: 'verify-out', cap: true, spec: true, review: false, reviewCriteria: null, reviewViews: null, onlyShots: null, contact: false, serve: null, gpu: process.env.TWINGEN_VERIFY_GPU === '1' };
  const list = (value) => value.split(',').map((item) => item.trim()).filter(Boolean);
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const value = () => {
      const next = argv[index + 1];
      if (next === undefined) throw new Error(`${arg} needs a value`);
      index += 1;
      return next;
    };
    if (arg === '--t') options.t = list(value()).map(Number);
    else if (arg === '--cam') options.cam = list(value());
    else if (arg === '--run') options.run = Number(value());
    else if (arg === '--env') options.env = value();
    else if (arg === '--size') options.size = value().split('x').map(Number);
    else if (arg === '--ui') options.ui = true;
    else if (arg === '--url') options.url = value().replace(/\/$/, '');
    else if (arg === '--out') options.out = value();
    else if (arg === '--no-cap') options.cap = false;
    else if (arg === '--no-spec') options.spec = false;
    else if (arg === '--review') options.review = true;
    else if (arg === '--review-criteria') options.reviewCriteria = value();
    else if (arg === '--review-views') options.reviewViews = Number(value());
    else if (arg === '--only-shots') options.onlyShots = value();
    else if (arg === '--contact') options.contact = true;
    else if (arg === '--serve') options.serve = value();
    else if (arg === '--gpu') options.gpu = true;
    else if (arg.startsWith('--')) throw new Error(`unknown option ${arg}`);
    else options.ids.push(arg);
  }
  if (!options.ids.length) throw new Error('name at least one station id, e.g. npm run verify -- printer-st2');
  if (options.t.some((t) => !Number.isFinite(t) || t < 0)) throw new Error('--t takes seconds, e.g. --t 0,12.5');
  if (!Number.isFinite(options.run) || options.run < 0) throw new Error('--run takes seconds');
  if (options.reviewViews !== null && !(Number.isInteger(options.reviewViews) && options.reviewViews >= 1)) throw new Error('--review-views takes a whole number, at least 1');
  if (!['studio', 'hall'].includes(options.env)) throw new Error('--env is studio or hall');
  if (options.size.length !== 2 || options.size.some((n) => !Number.isInteger(n) || n < 200)) throw new Error('--size is like 1280x720');
  options.t = [...new Set(options.t)].sort((a, b) => a - b);
  options.run = Math.max(options.run, ...options.t);
  return options;
}

let options;
try {
  options = parseOptions(process.argv.slice(2));
} catch (error) {
  console.error(`verify: ${error.message}`);
  process.exit(2);
}

// ---- Resource cap: run this same script again inside a limited systemd scope -------------------

if (options.cap && process.platform === 'linux' && !process.env.TWINGEN_VERIFY_CAPPED) {
  const available = spawnSync('systemd-run', ['--version'], { stdio: 'ignore' }).status === 0;
  if (available) {
    const capped = spawnSync('systemd-run', [
      '--user', '--scope', '--quiet',
      '-p', `MemoryMax=${CAP.memory}`, '-p', 'MemorySwapMax=0', '-p', `CPUQuota=${CAP.cpu}`,
      'env', 'TWINGEN_VERIFY_CAPPED=1', 'nice', '-n', '19', process.execPath, ...process.argv.slice(1),
    ], { stdio: 'inherit', cwd: process.cwd() });
    if (capped.error || capped.status === null && !capped.signal) {
      console.warn('verify: could not start the capped scope; running without a cap.');
    } else {
      if (capped.signal) console.error(`verify: stopped by ${capped.signal} (over ${CAP.memory} of memory?)`);
      process.exit(capped.status ?? 1);
    }
  } else {
    console.warn('verify: systemd-run not found; running without a memory/CPU cap.');
  }
}

// ---- Dev server --------------------------------------------------------------------------------

function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

async function startDevServer() {
  const port = await freePort();
  const vite = spawn(process.execPath, [path.join(REPO, 'node_modules', 'vite', 'bin', 'vite.js'), '--port', String(port), '--strictPort', '--host', '127.0.0.1'], {
    cwd: REPO,
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: process.platform !== 'win32',
  });
  const stop = () => {
    try {
      if (process.platform === 'win32') vite.kill();
      else process.kill(-vite.pid, 'SIGTERM');
    } catch { /* already gone */ }
  };
  process.on('exit', stop);
  ['SIGINT', 'SIGTERM'].forEach((signal) => process.on(signal, () => process.exit(1)));
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('the dev server did not start within 60 s')), 60_000);
    vite.stdout.on('data', (data) => {
      if (String(data).includes('Local')) {
        clearTimeout(timer);
        resolve();
      }
    });
    vite.on('exit', (code) => reject(new Error(`the dev server exited (${code})`)));
  });
  return { url: `http://127.0.0.1:${port}`, stop };
}

// ---- Browser -----------------------------------------------------------------------------------

// Software WebGL (SwiftShader): works without a GPU and gives the same pictures on any machine.
// With --gpu, the graphics card through ANGLE, in the full Chromium (Playwright's headless shell
// can't use a GPU): OpenGL where there is a display (a desktop; ANGLE's OpenGL back end needs X),
// native Vulkan where there isn't (the sandbox, with Mesa's Vulkan driver). Measured 2026-12-12 on
// Intel Iris Plus: each works only in its own place. SwiftShader stays allowed as the fallback.
const COMMON_ARGS = ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--renderer-process-limit=1', '--disable-extensions'];
const GPU_ARGS = process.env.DISPLAY
  ? ['--use-gl=angle', '--use-angle=gl', '--enable-gpu']
  : ['--use-gl=angle', '--use-angle=vulkan', '--use-vulkan=native', '--enable-features=Vulkan', '--disable-vulkan-surface', '--ozone-platform=headless', '--enable-gpu'];
const BROWSER_ARGS = options.gpu
  ? [...GPU_ARGS, ...COMMON_ARGS]
  : ['--use-gl=angle', '--use-angle=swiftshader', ...COMMON_ARGS];
const CHANNEL = options.gpu ? 'chromium' : undefined;

// Another Chromium already downloaded by some Playwright version, for when this one's is missing.
function cachedChromium() {
  const cache = process.env.PLAYWRIGHT_BROWSERS_PATH || path.join(os.homedir(), '.cache', 'ms-playwright');
  if (!existsSync(cache)) return null;
  const builds = readdirSync(cache).filter((name) => /^chromium-\d+$/.test(name)).sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]));
  for (const build of builds) {
    for (const executable of ['chrome-linux64/chrome', 'chrome-linux/chrome']) {
      const candidate = path.join(cache, build, executable);
      if (existsSync(candidate)) return candidate;
    }
  }
  return null;
}

async function launchBrowser(chromium) {
  if (process.env.CHROMIUM_PATH) return chromium.launch({ executablePath: process.env.CHROMIUM_PATH, args: BROWSER_ARGS });
  try {
    return await chromium.launch({ channel: CHANNEL, args: BROWSER_ARGS });
  } catch (error) {
    const fallback = /executable doesn't exist|install/i.test(error.message) ? cachedChromium() : null;
    if (!fallback) throw new Error(`no Chromium for Playwright. Run: npx playwright install chromium\n${error.message}`, { cause: error });
    return chromium.launch({ executablePath: fallback, args: BROWSER_ARGS });
  }
}

// ---- Specs -------------------------------------------------------------------------------------

/** The spec.json under src/station/ whose meta.id is this station's id: { file, spec } or null. */
function findSpec(id) {
  const stations = path.join(REPO, 'src', 'station');
  for (const file of readdirSync(stations, { recursive: true })) {
    if (path.basename(file) !== 'spec.json') continue;
    try {
      const spec = JSON.parse(readFileSync(path.join(stations, file), 'utf8'));
      if (spec?.meta?.id === id) return { file: path.join('src', 'station', file), spec };
    } catch {
      // An unreadable spec belongs to another station's check (the spec tests catch it).
    }
  }
  return null;
}

/**
 * The folder whose code the import rules cover for this station: the folder of the manifest with
 * this id; for a line's scene (…/<line>/line/manifest.js), the whole line folder, so its stations
 * and product are checked with it. Null when no manifest has the id.
 */
function findStationFolder(id) {
  const stations = path.join(REPO, 'src', 'station');
  const pattern = new RegExp(`\\bid:\\s*['"]${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}['"]`);
  for (const file of readdirSync(stations, { recursive: true })) {
    if (path.basename(file) !== 'manifest.js') continue;
    if (!pattern.test(readFileSync(path.join(stations, file), 'utf8'))) continue;
    const folder = path.dirname(path.join('src', 'station', file));
    return path.basename(folder) === 'line' ? path.dirname(folder) : folder;
  }
  return null;
}

/** A generated line's run without drawing, in a process of its own; null for a station or when it can't run here. */
function runLineOnce(id, limit) {
  const folder = findStationFolder(id);
  const manifest = folder && path.join(folder, 'line', 'manifest.js');
  if (!manifest || !existsSync(path.join(REPO, manifest)) || !readFileSync(path.join(REPO, manifest), 'utf8').includes('ProductionLine')) return null;
  const run = spawnSync(process.execPath, ['--no-warnings', 'scripts/check-line.mjs', manifest, '--limit', String(limit)], { cwd: REPO, encoding: 'utf8', timeout: 180_000 });
  try {
    return JSON.parse(run.stdout.trim().split('\n').at(-1));
  } catch {
    // The browser opens the same line next and shows the same error in its own words.
    console.warn(`  verify: the run without drawing gave no result: ${(run.stderr || run.error?.message || 'no output').trim().split('\n').find((text) => /Error|error/.test(text)) ?? 'unknown'}`);
    return null;
  }
}

/**
 * The contact check in a process of its own, beside the pictures: a promise of its result, of
 * { error }, or of null for a whole line (its stations were each checked) or where the check isn't.
 */
function startContactCheck(id, out) {
  const folder = findStationFolder(id);
  const script = path.join(REPO, 'agent/review/check-contact.mjs');
  if (!folder || !existsSync(script) || !existsSync(path.join(REPO, folder, 'spec.json'))) return Promise.resolve(null);
  const file = path.join(out, 'contact.json');
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ['--no-warnings', script, folder, '--json', file], { cwd: REPO, stdio: ['ignore', 'ignore', 'pipe'], timeout: CONTACT_MINUTES * 60_000 });
    let said = '';
    child.stderr.on('data', (data) => { said += data; });
    child.on('error', (error) => resolve({ error: error.message, findings: [] }));
    child.on('close', (code) => {
      if (code === 0) resolve(JSON.parse(readFileSync(file, 'utf8')));
      else resolve({ error: said.split('\n').find((line) => /Error/.test(line)) ?? `it stopped (${code ?? 'over its time'})`, findings: [] });
    });
  });
}

/** What a line's station draws or paints of the product itself (scripts/check-copies.mjs); null elsewhere. */
function productCopies(id) {
  const folder = findStationFolder(id);
  if (!folder || !/^st\d+$/.test(path.basename(folder)) || !existsSync(path.join(REPO, folder, '../product/index.js'))) return null;
  const run = spawnSync(process.execPath, ['--no-warnings', 'scripts/check-copies.mjs', folder], { cwd: REPO, encoding: 'utf8', timeout: 60_000 });
  try {
    return JSON.parse(run.stdout.trim().split('\n').at(-1));
  } catch {
    return null; // the station doesn't load: the browser says so in its own words
  }
}

// ---- Drawing only what a picture needs ----------------------------------------------------------

/**
 * In the page, before its own code: the page draws without end, and in software one frame takes about
 * a second of every core. Once `__frames.hold()` is called, frames wait until `__frames.draw(n)`.
 */
function holdFrames() {
  const real = window.requestAnimationFrame.bind(window);
  let waiting = [];
  let left = Infinity;
  let asked = false;
  let last = 0;
  const pump = () => {
    if (asked || left <= 0 || !waiting.length) return;
    asked = true;
    real((time) => {
      asked = false;
      left -= 1;
      const now = waiting;
      waiting = [];
      now.forEach(({ call }) => { try { call(time); } catch (error) { window.reportError(error); } });
      pump();
    });
  };
  window.requestAnimationFrame = (call) => { waiting.push({ id: (last += 1), call }); pump(); return last; };
  window.cancelAnimationFrame = (id) => { waiting = waiting.filter((one) => one.id !== id); };
  window.__frames = { hold: () => { left = 0; }, draw: (count) => { left = count; pump(); } };
}

/** Draws the station as it stands now, and nothing more: settled() waits for two frames. */
const drawNow = (page) => page.evaluate(() => {
  const done = window.__station.settled();
  window.__frames.draw(2);
  return done;
});

// ---- One station -------------------------------------------------------------------------------

const seconds = (since) => `${((Date.now() - since) / 1000).toFixed(1)} s`;
const fileTime = (t) => String(t).replace('.', '_');

/** Set when the browser stays open after the report: serves requests until it is stopped. */
let keepOpen = null;

async function verifyStation(chromium, baseUrl, id) {
  const started = Date.now();
  const folder = path.join(options.out, id);
  await mkdir(folder, { recursive: true });
  const [width, height] = options.size;
  // simlog=off: a line is checked on its own timing. Its SimPy run doesn't exist yet, and asking for it is a 404.
  const query = new URLSearchParams({ station: id, t: String(options.t[0]), cam: options.cam[0], env: options.env, seed: '1', simlog: 'off' });
  if (!options.ui) query.set('clean', '1');
  const address = `${baseUrl}/station.html?${query}`;
  const result = { station: id, address, env: options.env, size: `${width}x${height}`, passed: false, screenshots: [], consoleErrors: [] };

  const ahead = runLineOnce(id, options.run);
  if (ahead) console.log(`  ran the line without drawing: ${ahead.finished ? 'finished' : 'not finished'} at ${ahead.seconds} s, ${ahead.problems.length || 'no'} problem${ahead.problems.length === 1 ? '' : 's'}`);

  const contact = options.review || options.contact ? startContactCheck(id, path.resolve(folder)) : null;
  const browser = await launchBrowser(chromium);
  let serving = false;
  try {
    const page = await browser.newPage({ viewport: { width, height } });
    await page.addInitScript(holdFrames);
    page.on('pageerror', (error) => result.consoleErrors.push(error.message));
    page.on('console', (message) => {
      if (message.type() !== 'error') return;
      const text = message.text();
      // The browser doesn't say which file it could not load.
      const from = /^Failed to load resource/.test(text) && message.location().url;
      result.consoleErrors.push(from ? `${text} ${from.replace(baseUrl, '')}` : text);
    });
    result.renderer = await page.evaluate(() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      const info = gl?.getExtension('WEBGL_debug_renderer_info');
      return gl ? gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) : 'no WebGL2';
    });
    console.log(`  drawing with ${result.renderer}`);
    if (options.gpu && /swiftshader/i.test(result.renderer)) console.warn('  verify: no graphics card available; drawing in software.');
    await page.goto(address);
    await page.waitForFunction(() => window.__station && (window.__station.ready || window.__station.error), null, { timeout: OPEN_SECONDS * 1000, polling: 250 }).catch((error) => {
      throw new Error(error.name === 'TimeoutError' ? `the page wasn't ready after ${Math.round(OPEN_SECONDS / 60)} minutes: still loading, or still running ahead to ${options.t[0]} s` : error.message);
    });
    const opened = await page.evaluate(() => ({ error: window.__station.error }));
    if (opened.error) throw new Error(opened.error);
    await page.evaluate(() => window.__frames.hold());
    console.log(`  opened in ${seconds(started)}`);

    for (const t of options.t) {
      await page.evaluate((time) => window.__station.seek(time), t);
      for (const cam of options.cam) {
        const shown = await page.evaluate((view) => window.__station.setView(view), cam);
        if (!shown) {
          result.consoleErrors.push(`view "${cam}" doesn't exist (no such object?)`);
          continue;
        }
        const shotStarted = Date.now();
        await drawNow(page);
        const file = path.join(folder, `t${fileTime(t)}-${cam.replace(/[^\w-]+/g, '-')}.png`);
        await page.screenshot({ path: file, timeout: SCREENSHOT_TIMEOUT });
        result.screenshots.push({ time: t, cam, file });
        console.log(`  t=${t} s ${cam}: ${file} (${seconds(shotStarted)})`);
      }
    }

    await page.evaluate((time) => window.__station.seek(time), options.run);
    const { report, fields } = await page.evaluate(() => ({ report: window.__station.report(), fields: window.__station.fields() }));
    Object.assign(result, report, { fields });
    // A line (its read-out has a Line State) must finish its whole run within the checked time.
    const line = lineRunCheck(fields, options.run);
    if (line) {
      const { problem, ...rest } = line;
      result.line = rest;
      if (problem) result.problems.push(problem);
    }
    if (ahead) {
      result.jumps = ahead.jumps;
      result.problems.push(...ahead.problems);
    }
    const copies = productCopies(id);
    copies?.parts.forEach(({ name, part, stage, time }) => result.problems.push({ check: 'productCopy', message: `"${name}" is the product's "${part}" (stage ${stage}) drawn again: use what product/index.js exports, or a change of the product won't show here`, object: name, time, count: 1 }));
    copies?.colours.forEach(({ file, line: at, colour }) => result.warnings.push({ check: 'productColour', message: `${file}:${at} writes ${colour}, a colour of the product: if it is the product's paint, take it from product/index.js`, time: 0, count: 1 }));
    let specPassed = true;

    const found = options.spec ? findSpec(id) : null;
    // The reviewer criteria: the spec's, then any from --review-criteria (a whole line has only those).
    const extra = options.review && options.reviewCriteria ? reviewCriteriaFrom(options.reviewCriteria) : [];
    if (options.review && (found || extra.length)) {
      const criteria = [...(found?.spec.acceptance ?? []).filter((entry) => entry.checkedBy === 'reviewer'), ...extra];
      // Measured first: the pictures are taken when the station really is where the document says.
      const measured = contact ? await contact : null;
      // The program's own contact criterion is only for where nothing was measured.
      if (measured && !measured.error) criteria.splice(0, criteria.length, ...criteria.filter(({ id }) => id !== 'AC-contact'));
      const plan = found ? picturePlan(found.spec, measured, { criteria }) : { criteria, small: [], suspicions: [] };
      const taken = await reviewShots(page, folder, plan, options.reviewViews);
      Object.assign(result, taken);
    }
    if (options.onlyShots) {
      const { shots = [], claims = [] } = JSON.parse(readFileSync(options.onlyShots, 'utf8'));
      result.facts = await claimFacts(page, claims);
      result.shots = await problemShots(page, folder, shots);
    }
    if (contact) {
      result.contact = await contact;
      if (result.contact) console.log(result.contact.error ? `  contact check: failed, ${result.contact.error}` : `  contact check: ${result.contact.findings.filter((one) => one.confirmed).length} found, in ${result.contact.tookSeconds} s`);
    }
    if (found) {
      const { file, spec } = found;
      const specStarted = Date.now();
      const checked = await page.evaluate((theSpec) => window.__station.acceptance(theSpec), spec);
      result.spec = { file, status: spec.meta.status, revision: spec.meta.revision, ...checked };
      specPassed = checked.validation.valid && checked.results.every((entry) => entry.result !== 'fail');
      console.log(`  spec checks in ${seconds(specStarted)}`);
    }
    const codeFolder = findStationFolder(id);
    result.imports = codeFolder ? checkFolders([codeFolder]) : [];
    result.passed = report.problems.length === 0 && result.consoleErrors.length === 0 && specPassed && result.imports.length === 0;
    serving = options.serve !== null;
    if (serving) keepOpen = () => serve(page, options.serve).finally(() => browser.close());
  } catch (error) {
    result.error = error.message;
  } finally {
    if (!serving) await browser.close();
  }
  result.seconds = Number(((Date.now() - started) / 1000).toFixed(1));
  await writeFile(path.join(folder, 'report.json'), `${JSON.stringify(result, null, 2)}\n`);
  return result;
}

/** The reviewer criteria in a --review-criteria file: { acceptance: [...] } or a plain list. */
function reviewCriteriaFrom(file) {
  const data = JSON.parse(readFileSync(file, 'utf8'));
  return (Array.isArray(data) ? data : data.acceptance ?? []).filter((entry) => entry.checkedBy === 'reviewer');
}

/** Draws what is shown now into `file`; with something in the way, an X-ray picture beside it. */
async function draw(page, file, view) {
  const shoot = async (to) => {
    await drawNow(page);
    await page.screenshot({ path: to, timeout: SCREENSHOT_TIMEOUT });
  };
  await shoot(file);
  if (!view?.hidden?.length || !(await page.evaluate(() => window.__station.xray()))) return {};
  const xray = file.replace(/\.png$/, '-xray.png');
  await shoot(xray);
  return { xray };
}

/**
 * The pictures of a review, in one go through the station's time: each criterion's views at each of
 * its moments (at most `maxViews` views a moment when given), the movements' small ones, and
 * close-ups of what was measured close to a fault: { review, movements, suspicions }. A moment and view two of them ask for is shot once.
 */
async function reviewShots(page, folder, { criteria, small, suspicions }, maxViews = null) {
  const [width, height] = options.size;
  const taken = new Map();
  const entries = criteria.map(({ id, text }) => ({ id, text, screenshots: [], panel: [] }));
  const jobs = [];
  criteria.forEach((criterion, n) => {
    // With a cap, the close-ups (focus:) come first: they show most.
    const views = maxViews ? [...criterion.views.filter((cam) => cam.startsWith('focus:')), ...criterion.views.filter((cam) => !cam.startsWith('focus:'))].slice(0, maxViews) : criterion.views;
    criterion.times.forEach((t) => jobs.push({ t, small: false, run: async () => {
      const entry = entries[n];
      // What the station's own side panel shows at that moment (state, step, counters), for the
      // visual reviewer (agent/review/), which sees only pictures and the spec.
      entry.panel.push({ time: t, fields: await page.evaluate(() => window.__station.fields()) });
      for (const cam of views) {
        const key = `${t}|${cam}`;
        if (taken.has(key)) { entry.screenshots.push({ ...taken.get(key) }); continue; }
        const view = await page.evaluate((name) => window.__station.clearView(name), cam);
        if (!view) { entry.screenshots.push({ time: t, cam, missing: `view "${cam}" doesn't exist (no such object?)` }); continue; }
        const file = path.join(folder, `review-${criterion.id}-t${fileTime(t)}-${cam.replace(/[^\w-]+/g, '-')}.png`);
        const shot = { time: t, cam, file, ...viewNote(cam, view), ...(await draw(page, file, view)) };
        entry.screenshots.push(shot);
        taken.set(key, shot);
        console.log(`  review ${criterion.id} t=${t} s ${cam}: ${file}${shot.xray ? ' (and an X-ray)' : ''}`);
      }
    } }));
  });
  const closeUp = (list, one, name, more) => ({ t: one.time, small: list === movements, run: async () => {
    const cam = `focus:${one.focus}`;
    const view = await page.evaluate(([focus, wanted]) => window.__station.clearView(focus, wanted), [cam, more]);
    if (!view) return;
    const file = path.join(folder, `${name}-${one.id}.png`);
    list.push({ ...one, cam, file, ...viewNote(cam, view), ...(await draw(page, file, view)) });
  } });
  const movements = [];
  const close = [];
  small.forEach((one) => jobs.push(closeUp(movements, one, 'move', { near: one.near, pad: 0.6 })));
  suspicions.forEach((one) => jobs.push(closeUp(close, one, 'close', {})));
  let isSmall = false;
  // The station's clock only runs forwards: going back would play it again from the start.
  for (const job of jobs.sort((a, b) => a.t - b.t || Number(a.small) - Number(b.small))) {
    if (job.small !== isSmall) { isSmall = job.small; await page.setViewportSize(isSmall ? SMALL : { width, height }); }
    await page.evaluate((time) => window.__station.seek(time), job.t);
    await job.run();
  }
  if (isSmall) await page.setViewportSize({ width, height });
  if (movements.length) console.log(`  ${movements.length} small pictures of the movements`);
  return { review: entries, movements, suspicions: close };
}

/** What a close-up's note says: the side it was taken from, how much is seen (without and with the X-ray), what is in the way. */
const viewNote = (cam, { from, share, seen, hidden }) => (cam.startsWith('focus:') ? { from, share: hidden.length ? seen : share, hidden } : {});

/** Answers requests for more pictures with the browser that is open already: see --serve. */
async function serve(page, folder) {
  await mkdir(folder, { recursive: true });
  const ended = new Set();
  let idle = Date.now();
  await writeFile(path.join(folder, 'open'), '');
  while (!existsSync(path.join(folder, 'stop')) && Date.now() - idle < SERVE_MINUTES * 60_000) {
    const next = readdirSync(folder, { withFileTypes: true }).find((entry) => entry.isDirectory() && !ended.has(entry.name) && existsSync(path.join(folder, entry.name, 'ask.json')));
    if (!next) { await new Promise((resolve) => { setTimeout(resolve, 200); }); continue; }
    const out = path.join(folder, next.name);
    const answer = { passed: true };
    try {
      const { shots = [], claims = [] } = JSON.parse(readFileSync(path.join(out, 'ask.json'), 'utf8'));
      answer.facts = await claimFacts(page, claims);
      answer.shots = await problemShots(page, out, shots);
    } catch (error) { answer.error = error.message; }
    // Whole before anybody reads it.
    await writeFile(path.join(out, 'report.json.part'), `${JSON.stringify(answer, null, 2)}\n`);
    renameSync(path.join(out, 'report.json.part'), path.join(out, 'report.json'));
    ended.add(next.name);
    idle = Date.now();
    if (answer.error) break;
  }
}

/** What the scene says about the things each claim names, at the claim's moment. */
async function claimFacts(page, claims) {
  const facts = [];
  for (const { id, time, names } of [...claims].sort((a, b) => a.time - b.time)) {
    await page.evaluate((at) => window.__station.seek(at), time);
    facts.push({ id, time, things: await page.evaluate((list) => window.__station.facts(list), names) });
  }
  return facts;
}

/** Close-ups of named problems, each from `angles` different sides; the whole station when there is nothing of that name. */
async function problemShots(page, folder, wanted) {
  const shots = [];
  for (const one of [...wanted].sort((a, b) => a.time - b.time)) {
    await page.evaluate((time) => window.__station.seek(time), one.time);
    const used = [...(one.skip ?? [])];
    for (let angle = 0; angle < (one.angles ?? 2); angle += 1) {
      const cam = `focus:${one.focus}`;
      let view = one.focus && await page.evaluate(([focus, more]) => window.__station.clearView(focus, more), [cam, { near: one.near ?? null, size: one.size ?? null, skip: used }]);
      const whole = !view;
      if (whole) {
        const from = ['iso', 'front', 'back', 'top'].find((name) => !used.includes(name));
        if (!from || !(await page.evaluate((name) => window.__station.setView(name), from))) break;
        view = { from, share: 1, hidden: [] };
      }
      used.push(view.from.replace(/, closer$/, ''));
      const file = path.join(folder, `look-${one.id}-${angle + 1}.png`);
      const extra = await draw(page, file, view);
      shots.push({ id: one.id, time: one.time, cam: whole ? view.from : cam, file, ...view, share: view.hidden.length ? view.seen : view.share, ...extra, ...(whole && one.focus ? { note: `nothing named "${one.focus}" is to be seen then` } : {}) });
      console.log(`  look ${one.id} t=${one.time} s from ${view.from}: ${file}`);
    }
  }
  return shots.sort((a, b) => wanted.findIndex(({ id }) => id === a.id) - wanted.findIndex(({ id }) => id === b.id));
}

function printSpec(spec) {
  const { validation, results } = spec;
  if (!validation.valid) {
    console.log(`    ✗ spec ${spec.file} is invalid:`);
    validation.errors.forEach((error) => console.log(`        ${error.path || '/'}: ${error.message}`));
    return;
  }
  const count = (kind) => results.filter((entry) => entry.result === kind).length;
  console.log(`    spec ${spec.file} (${spec.status}, revision ${spec.revision}): ${count('pass')} passed, ${count('fail')} failed, ${count('notChecked')} for the reviewer`);
  validation.warnings.forEach((warning) => console.log(`    ! spec ${warning.path || '/'}: ${warning.message}`));
  results.filter((entry) => entry.result === 'fail').forEach((entry) => console.log(`    ✗ ${entry.id}: ${entry.text} → ${entry.detail}`));
}

function printResult(result) {
  if (result.error) {
    console.log(`✗ ${result.station}: could not be checked: ${result.error}`);
    return;
  }
  const mark = result.passed ? '✓' : '✗';
  console.log(`${mark} ${result.station}: ${result.passed ? 'passed' : 'FAILED'} · ${result.time} s simulated · ${result.triangles.toLocaleString('en')} triangles, ${result.meshes} meshes · ${result.steps.length} different steps · ${result.seconds} s`);
  result.problems.forEach((problem) => console.log(`    ✗ ${problem.check}: ${problem.object ? `${problem.object}: ` : ''}${problem.message} (at ${problem.time} s${problem.count > 1 ? `, seen ${problem.count}×` : ''})`));
  result.consoleErrors.forEach((message) => console.log(`    ✗ console: ${message}`));
  result.warnings.forEach((warning) => console.log(`    ! ${warning.check}: ${warning.message} (at ${warning.time} s)`));
  (result.imports ?? []).forEach(({ file, problem }) => console.log(`    ✗ imports: ${file} ${problem}`));
  if (result.spec) printSpec(result.spec);
}

// ---- Run ---------------------------------------------------------------------------------------

let chromium;
try {
  ({ chromium } = await import('playwright'));
} catch {
  console.error('verify: Playwright is missing. Run: npm install');
  process.exit(2);
}

const server = options.url ? { url: options.url, stop: () => {} } : await startDevServer();
const results = [];
for (const id of options.ids) {
  console.log(`${id} (${options.env}, ${options.size.join('x')})`);
  const result = await verifyStation(chromium, server.url, id);
  printResult(result);
  results.push(result);
}
console.log(`Reports and screenshots: ${path.resolve(options.out)}`);
await keepOpen?.();
server.stop();
process.exit(results.every((result) => result.passed) ? 0 : 1);
