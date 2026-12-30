// Pictures of what the build has made so far, for the Build step: the product at each of its stages, a
// finished station and the joined line, drawn once each from the very files the 3D view shows. They are made
// one after another between the frames of the page; one that can't be made resolves to null.
//
//   stagePicture(address, stage)      a stage of the product
//   placePicture(address, place)      'st2' or 'line', at a moment when something is going on
// `address`: where the line's files are served from ('/src/station/generated/<line>').
import * as THREE from 'three';
import { Portraits } from '../look/portraits.js';

const IDLE_MS = 8000; // then the renderers are given back
const STEP = 1 / 30;
const PIECE_MS = 10;
const RUN_TO = { station: 14, line: 90 }; // seconds of the line's own time

const kept = new Map();
let studios = null;
let working = 0;
let idle = 0;

function studio(kind) {
  studios ??= {
    stage: new Portraits(),
    place: new Portraits({ width: 1240, height: 660, from: new THREE.Vector3(0.62, 0.5, 1).normalize() }),
    // From its end, so that a long line doesn't become a thread.
    line: new Portraits({ width: 1900, height: 900, from: new THREE.Vector3(1, 0.5, 0.72).normalize() }),
  };
  return studios[kind];
}

function once(key, make) {
  if (kept.has(key)) return kept.get(key);
  clearTimeout(idle);
  working += 1;
  const picture = make().catch(() => null).finally(() => {
    working -= 1;
    if (working) return;
    idle = setTimeout(() => { Object.values(studios ?? {}).forEach((one) => one.dispose()); studios = null; }, IDLE_MS);
  });
  // One that failed may be there the next time.
  picture.then((url) => { if (!url) kept.delete(key); });
  kept.set(key, picture);
  return picture;
}

export const stagePicture = (address, stage) => once(`${address}/product/${stage}`, async () => {
  const { createProduct } = await import(/* @vite-ignore */ `${address}/product/index.js`);
  return studio('stage').of(() => [createProduct({ stage, serial: 1 }).root]);
});

/** Stations are run one at a time: each is a whole scene. */
let before = Promise.resolve();

export const placePicture = (address, place) => once(`${address}/${place}`, () => {
  const picture = before.then(async () => {
    const { default: manifest } = await import(/* @vite-ignore */ `${address}/${place}/manifest.js`);
    const runtime = await manifest.create({ scene: new THREE.Scene(), renderer: null, cameraManager: null, controls: null });
    try {
      await runtime.show();
      runtime.reset();
      runtime.setSpeed(1);
      runtime.start();
      let since = performance.now();
      for (let time = 0; time < RUN_TO[place === 'line' ? 'line' : 'station']; time += STEP) {
        runtime.update(STEP);
        if (performance.now() - since < PIECE_MS) continue;
        await new Promise((resolve) => { setTimeout(resolve); });
        since = performance.now();
      }
      return await studio(place === 'line' ? 'line' : 'place').of(() => [runtime.root], { own: true });
    } finally {
      runtime.hide?.();
      runtime.root?.traverse((object) => object.geometry?.dispose());
    }
  });
  before = picture.catch(() => null);
  return picture;
});
