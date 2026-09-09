import { test } from 'node:test';
import assert from 'node:assert/strict';
import { permitCutoffDate } from './nearbyPermits.js';

test('permitCutoffDate: subtracts whole years, keeping month/day', () => {
  assert.equal(permitCutoffDate(new Date('2026-09-09T12:00:00Z'), 2), '2024-09-09');
});

test('permitCutoffDate: handles a leap-day "now" falling back to Feb 28', () => {
  assert.equal(permitCutoffDate(new Date('2024-02-29T00:00:00Z'), 1), '2023-03-01');
});
