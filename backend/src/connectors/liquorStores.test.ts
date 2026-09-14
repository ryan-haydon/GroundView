import { test } from 'node:test';
import assert from 'node:assert/strict';
import { haversineKm } from './liquorStores.js';

test('haversineKm: zero distance from a point to itself', () => {
  assert.equal(haversineKm(49.28, -123.12, 49.28, -123.12), 0);
});

test('haversineKm: Vancouver to Victoria is a real, known distance', () => {
  const km = haversineKm(49.2827, -123.1207, 48.4284, -123.3656);
  assert.ok(km > 90 && km < 100, `expected roughly 95km straight-line, got ${km}`);
});
