// The Station viewer (station.html): one built station or production line in 3D, on its own.
//
//   /station.html?station=<id>&t=…&cam=…   the test address (src/verify/TestAddress.js): the
//                                          Station Builder's checks and screenshots, clock held
//   /station.html?scene=<id>               the same station, running (Start / Reset / Speed)
//   /station.html?scene=<id>&simlog=…      a line playing a SimPy run (src/sim/address.js)
//
// It builds the shared 3D view (src/engine/), opens the scene through BuiltInScenes
// (src/station/), and runs the frame loop. Nothing here edits a scene: stations are designed,
// built and simulated in the Station Builder (agent.html, src/station-builder/).
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

import '../sim/address.js'; // reads ?simlog= before a line opens
import { SceneManager } from '../engine/scene/SceneManager.js';
import { CameraNavigation } from '../engine/scene/CameraNavigation.js';
import { CameraManager } from '../engine/scene/CameraManager.js';
import { LightingManager } from '../engine/scene/LightingManager.js';
import { RendererManager } from '../engine/scene/RendererManager.js';
import { DigitalTwinViewManager } from '../engine/scene/DigitalTwinViewManager.js';
import { EnvironmentManager } from '../engine/scene/EnvironmentManager.js';
import { fitEnvironment } from '../engine/scene/fitEnvironment.js';
import { ModelTemplates } from '../engine/models/ModelTemplates.js';
import { BuiltInScenes } from '../station/BuiltInScenes.js';
import { DrawBatcher } from '../sim/DrawBatcher.js';
import { builtInPlace, getBuiltInScene } from '../station/registry.js';
import { readTestAddress, seedRandom, StationProbe } from '../verify/TestAddress.js';
import { badge, lockup } from '../brand/mark.js';
import '../brand/brand.css';
import './viewer.css';

const $ = (selector) => document.querySelector(selector);

// The test address is read first and seeded, so every noise texture comes out the same.
const testAddress = readTestAddress(window.location.search);
if (testAddress?.seed != null) seedRandom(testAddress.seed);
const sceneId = testAddress?.station ?? new URLSearchParams(window.location.search).get('scene');

$('[data-brand]').append(lockup());

// ---- Status line over the view ----------------------------------------------------------------

const statusElement = $('[data-status]');
let statusTimer = 0;
function showStatus(message, kind = 'info') {
  clearTimeout(statusTimer);
  statusElement.hidden = !message;
  statusElement.textContent = message || '';
  statusElement.classList.toggle('is-error', kind === 'error');
  if (message) statusTimer = setTimeout(() => { statusElement.hidden = true; }, kind === 'error' ? 9000 : 4000);
}

// ---- The 3D view ------------------------------------------------------------------------------

const container = $('[data-viewport]');
const sceneManager = new SceneManager();
const cameraManager = new CameraManager(container);
const rendererManager = new RendererManager(container);
const controls = new OrbitControls(cameraManager.camera, rendererManager.renderer.domElement);
let lastRoot = null;
const navigation = new CameraNavigation({ camera: cameraManager.camera, controls, domElement: rendererManager.renderer.domElement, pickables: () => (lastRoot ? [lastRoot] : []) });

const lightingGroup = new LightingManager().createLights();
sceneManager.add(lightingGroup);

const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(200, 200),
  new THREE.MeshStandardMaterial({ color: 0x777b7e, roughness: 0.82, metalness: 0.05 }),
);
floor.rotation.x = -Math.PI / 2;
floor.position.y = -0.005;
floor.receiveShadow = true;
sceneManager.add(floor);

const viewManager = new DigitalTwinViewManager({
  scene: sceneManager.scene,
  robot: null,
  floor,
  lightingGroup,
  toggleButton: $('[data-view-toggle]'),
  modeElement: $('[data-view-mode]'),
});

const environment = new EnvironmentManager({
  scene: sceneManager.scene,
  renderer: rendererManager.renderer,
  camera: cameraManager.camera,
  controls,
  floor,
  studioLights: lightingGroup,
  viewManager,
  toggleButton: $('[data-environment-toggle]'),
  modeElement: $('[data-environment-mode]'),
  onChange: () => { if (lastRoot) fitTo(lastRoot); },
});
const lightGroups = [lightingGroup, viewManager.digitalLights, environment.lights];

/** Floor, fog, grid and lights sized to the scene; shadows fitted to it so they stay crisp. */
function fitTo(root) {
  lastRoot = root;
  fitEnvironment({ model: root, scene: sceneManager.scene, floor, grid: viewManager.grid, lightGroups });
  environment.fit(root);
  const radius = new THREE.Box3().setFromObject(root).getBoundingSphere(new THREE.Sphere()).radius;
  lightGroups.forEach((group) => group.traverse((light) => {
    if (!light.isDirectionalLight || !light.castShadow) return;
    const camera = light.shadow.camera;
    camera.left = -radius;
    camera.right = radius;
    camera.top = radius;
    camera.bottom = -radius;
    camera.updateProjectionMatrix();
    light.shadow.normalBias = 0.02;
  }));
}

// ---- Header switches: each segment presses the hidden toggle its manager listens to ----------

function setupSwitch(name, label, button) {
  const options = [...document.querySelectorAll(`[data-switch="${name}"] [data-option]`)];
  const sync = () => options.forEach((option) => option.setAttribute('aria-pressed', String(option.dataset.option === label.textContent.trim())));
  options.forEach((option) => option.addEventListener('click', () => { if (option.getAttribute('aria-pressed') !== 'true') button.click(); }));
  new MutationObserver(sync).observe(label, { childList: true, characterData: true, subtree: true });
  sync();
}
setupSwitch('view', $('[data-view-mode]'), $('[data-view-toggle]'));
setupSwitch('environment', $('[data-environment-mode]'), $('[data-environment-toggle]'));

// ---- The scene --------------------------------------------------------------------------------

const templates = new ModelTemplates({ onStatus: (message) => showStatus(message) });
const builtIn = new BuiltInScenes({
  context: { scene: sceneManager.scene, renderer: rendererManager.renderer, cameraManager, controls, container, floor },
  templates,
  ui: {
    card: $('[data-run-card]'),
    title: $('[data-run-title]'),
    description: $('[data-run-description]'),
    start: $('[data-run-start]'),
    reset: $('[data-run-reset]'),
    speed: $('[data-run-speed]'),
    debugRow: $('[data-run-debug-row]'),
    debug: $('[data-run-debug]'),
    status: $('[data-run-status]'),
  },
  onShown: (root) => {
    // The Holo tint follows the running scene: new products and swapped materials included.
    viewManager.replaceRobot(root, { force: true });
    fitTo(root);
    drawTogether(root);
  },
  onError: (message) => showStatus(message, 'error'),
});

// A line has some 2,000 parts: drawn one by one they slow the view down (DrawBatcher.js). The checks'
// screenshots (a test address) are drawn plainly.
let batcher = null;
function drawTogether(root) {
  batcher?.dispose();
  batcher = null;
  if (testAddress) return;
  const line = builtIn.active?.runtime?.line;
  const groups = line ? [...line.stations.map((station) => station.root), ...line.belts.flatMap((belt) => (belt.conveyor ? [belt.conveyor.root] : []))] : [root];
  batcher = new DrawBatcher({ scene: sceneManager.scene, root, groups });
}

function showEmpty(message) {
  document.body.classList.add('sv-is-empty');
  $('[data-empty]').hidden = false;
  $('[data-empty-mark]').replaceChildren(badge({ label: 'Factory MAS' }));
  if (message) $('[data-empty] p').textContent = message;
}

async function startUp() {
  const entry = sceneId ? getBuiltInScene(sceneId) : null;
  if (entry) {
    $('[data-scene-name]').textContent = entry.name;
    const place = builtInPlace(entry.id);
    $('[data-run-type]').textContent = place?.kind === 'line' ? `Production line · ${place.line.stations.length} stations`
      : place?.kind === 'station' ? `Station of the ${place.line.name}` : (entry.type || 'Station');
    document.title = `${entry.name} · Station viewer · Factory MAS`;
  }
  if (testAddress) {
    const probe = new StationProbe({ address: testAddress, builtIn, cameraManager, controls, environment });
    await probe.start(() => builtIn.open(testAddress.station));
    return;
  }
  if (!sceneId) return showEmpty();
  if (!entry) return showEmpty(`There is no station "${sceneId}" yet. If the crew just built it, reload the page.`);
  await builtIn.open(sceneId);
  return undefined;
}

void startUp();

// ---- Frame loop -------------------------------------------------------------------------------

window.addEventListener('resize', () => {
  cameraManager.updateAspectRatio();
  rendererManager.resize(container);
});

rendererManager.renderer.shadowMap.autoUpdate = Boolean(testAddress);
let frame = 0;
const timer = new THREE.Timer();
timer.connect(document); // pauses with the page, so a hidden tab doesn't come back with one huge step

function render(timestamp = 0) {
  timer.update(timestamp);
  const deltaTime = Math.min(timer.getDelta(), 0.1);
  builtIn.update(deltaTime);
  viewManager.update(deltaTime);
  navigation.update(deltaTime);
  controls.update();
  environment.update();
  // Shadows every other picture: a robot's arm needs no more.
  frame += 1;
  if (!testAddress) rendererManager.renderer.shadowMap.needsUpdate = frame % 2 === 0;
  batcher?.begin();
  rendererManager.renderer.render(sceneManager.scene, cameraManager.camera);
  batcher?.end();
  requestAnimationFrame(render);
}
render();
