import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tierFor } from './seismic.js';

test('tierFor: boundaries are inclusive on the low side, per TIER_THRESHOLDS', () => {
  assert.equal(tierFor(0), 'Low');
  assert.equal(tierFor(0.15), 'Low');
  assert.equal(tierFor(0.151), 'Moderate');
  assert.equal(tierFor(0.35), 'Moderate');
  assert.equal(tierFor(0.351), 'Elevated');
  assert.equal(tierFor(0.65), 'Elevated');
  assert.equal(tierFor(0.651), 'High');
});

test('tierFor: real BC PGA values this connector was calibrated against (Site Class C, 2%/50yr)', () => {
  // See seismic.ts's TIER_THRESHOLDS comment for the live-verified source values.
  assert.equal(tierFor(0.064), 'Low'); // Prince George
  assert.equal(tierFor(0.088), 'Low'); // Cranbrook
  assert.equal(tierFor(0.323), 'Moderate'); // Chilliwack
  assert.equal(tierFor(0.469), 'Elevated'); // Vancouver
  assert.equal(tierFor(0.572), 'Elevated'); // Nanaimo
  assert.equal(tierFor(0.812), 'High'); // Victoria
  assert.equal(tierFor(0.761), 'High'); // Tofino
});
