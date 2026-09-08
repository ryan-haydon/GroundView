import { test } from 'node:test';
import assert from 'node:assert/strict';
import { haversineKm, tierFor } from './fireHistory.js';

test('tierFor: boundaries are inclusive on the low side, per TIER_THRESHOLDS', () => {
  assert.equal(tierFor(0), 'Low');
  assert.equal(tierFor(5), 'Low');
  assert.equal(tierFor(5.01), 'Moderate');
  assert.equal(tierFor(50), 'Moderate');
  assert.equal(tierFor(50.01), 'Elevated');
  assert.equal(tierFor(300), 'Elevated');
  assert.equal(tierFor(300.01), 'High');
  assert.equal(tierFor(10000), 'High');
});

test('tierFor: real BC examples this connector was calibrated against', () => {
  // See fireHistory.ts's TIER_THRESHOLDS comment — Coquitlam ~3.75 ha/yr,
  // Kamloops ~129 ha/yr, Kelowna/West Kelowna ~825-900 ha/yr.
  assert.equal(tierFor(3.75), 'Low');
  assert.equal(tierFor(129), 'Elevated');
  assert.equal(tierFor(860), 'High');
});

test('haversineKm: zero distance from a point to itself', () => {
  assert.equal(haversineKm(49.28, -123.12, 49.28, -123.12), 0);
});

test('haversineKm: Vancouver to Victoria is a real, known distance', () => {
  // Straight-line, not driving — roughly 90km for these two downtown points.
  const km = haversineKm(49.2827, -123.1207, 48.4284, -123.3656);
  assert.ok(km > 85 && km < 100, `expected ~85-100km, got ${km}`);
});
