import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MOST, bestStage, boxIn, partsOf, spreadOf } from './spread.js';

const LINES = ['bmx-bike-line-sonnet', 'miu-01-line-opus', 'dining-table-line-sonnet', 'toy-car-line-sonnet'];

async function stagesOf(line) {
  const module = await import(`../../../station/generated/${line}/product/index.js`);
  const { product } = JSON.parse(readFileSync(new URL(`../../../station/generated/${line}/line/line-spec.json`, import.meta.url), 'utf8'));
  return { module, product, stages: module.STAGES.map((stage) => { const { root } = module.createProduct({ stage, serial: 1 }); return { stage, root, box: boxIn(root, root) }; }) };
}

describe('the spread of the saved products', () => {
  it.each([['bmx-bike-line-sonnet', 'tested'], ['miu-01-line-opus', 'assembled'], ['dining-table-line-sonnet', 'finished'], ['toy-car-line-sonnet', 'checked']])('%s opens at the stage where it is itself', async (line, stage) => {
    const { stages, product } = await stagesOf(line);
    expect(bestStage(stages, product.size)).toBe(stage);
  });

  it.each(LINES)('%s: clear of each other, close, and nothing changes places, at every stage', async (line) => {
    const { stages } = await stagesOf(line);
    stages.forEach(({ stage, root }) => {
      const parts = partsOf(root);
      if (parts.length < 2) return;
      const moves = spreadOf(parts);
      const boxes = parts.map(({ box }, i) => box.clone().translate(moves[i]));
      const length = (all) => all.reduce((whole, box) => whole.union(box), new THREE.Box3()).getSize(new THREE.Vector3()).length();
      expect(length(boxes) / length(parts.map(({ box }) => box)), `${stage} grows`).toBeLessThanOrEqual(MOST + 0.01);
      parts.forEach((a, i) => parts.forEach((b, j) => {
        if (i === j) return;
        ['x', 'y', 'z'].forEach((axis) => {
          // b was wholly beyond a, and in line with it: it still is.
          const rest = ['x', 'y', 'z'].filter((one) => one !== axis);
          if (b.box.min[axis] >= a.box.max[axis] - 1e-6 && rest.every((one) => a.box.min[one] < b.box.max[one] && b.box.min[one] < a.box.max[one])) {
            expect(boxes[j].min[axis] - boxes[i].max[axis], `${stage}: ${b.name} beyond ${a.name} on ${axis}`).toBeGreaterThan(-1e-6);
          }
        });
      }));
    });
  });

  it('moves a wheel together with its axle', async () => {
    const { stages } = await stagesOf('toy-car-line-sonnet');
    const names = partsOf(stages.at(-1).root).map(({ objects }) => objects.map(({ name }) => name));
    expect(names).toContainEqual(['RearAxle', 'WheelRearNear', 'WheelRearFar']);
  });
});
