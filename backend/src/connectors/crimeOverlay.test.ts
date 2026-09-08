import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ringArea, selectLargestRings } from './crimeOverlay.js';

test('ringArea: shoelace formula on known simple shapes', () => {
  assert.equal(ringArea([[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]), 1); // unit square
  assert.equal(ringArea([[0, 0], [3, 0], [3, 2], [0, 2], [0, 0]]), 6); // 3x2 rectangle
  assert.equal(ringArea([[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]), 100); // 10x10 square
});

test('ringArea: winding direction does not matter — area is always positive', () => {
  const clockwise = [[0, 0], [0, 1], [1, 1], [1, 0], [0, 0]];
  const counterClockwise = [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]];
  assert.equal(ringArea(clockwise), 1);
  assert.equal(ringArea(counterClockwise), 1);
});

test('selectLargestRings: keeps only the N largest by real area, not input order or point count', () => {
  const tiny = [[0, 0], [0.1, 0], [0.1, 0.1], [0, 0.1], [0, 0]]; // area 0.01, listed first
  const huge = [[0, 0], [100, 0], [100, 100], [0, 100], [0, 0]]; // area 10000, listed last, fewer points doesn't matter
  const medium = [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]; // area 100

  const result = selectLargestRings([tiny, huge, medium], 2);

  assert.equal(result.length, 2);
  assert.deepEqual(result[0], huge);
  assert.deepEqual(result[1], medium);
});

test('selectLargestRings: maxRings larger than the input just returns everything, sorted', () => {
  const small = [[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]];
  const big = [[0, 0], [5, 0], [5, 5], [0, 5], [0, 0]];
  const result = selectLargestRings([small, big], 30);
  assert.equal(result.length, 2);
  assert.deepEqual(result[0], big);
});
