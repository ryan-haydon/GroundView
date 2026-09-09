import { test } from 'node:test';
import assert from 'node:assert/strict';
import { permitCutoffDate, sortByIssueDateDesc } from './nearbyPermits.js';
import type { NearbyPermit } from '../types.js';

test('permitCutoffDate: subtracts whole years, keeping month/day', () => {
  assert.equal(permitCutoffDate(new Date('2026-09-09T12:00:00Z'), 2), '2024-09-09');
});

test('permitCutoffDate: handles a leap-day "now" falling back to Feb 28', () => {
  assert.equal(permitCutoffDate(new Date('2024-02-29T00:00:00Z'), 1), '2023-03-01');
});

function permit(permitNumber: string, issueDate: string): NearbyPermit {
  return {
    permitNumber,
    issueDate,
    address: '123 Main Street, Vancouver, BC',
    typeOfWork: 'New Building',
    projectValue: 1,
    description: '',
    lat: 49.28,
    lng: -123.12,
  };
}

test('sortByIssueDateDesc: most recent first, regardless of input order', () => {
  const permits = [permit('A', '2024-01-15'), permit('B', '2025-06-01'), permit('C', '2024-11-30')];
  assert.deepEqual(
    sortByIssueDateDesc(permits).map((p) => p.permitNumber),
    ['B', 'C', 'A'],
  );
});

test('sortByIssueDateDesc: does not mutate the input array (the selection order from the API call)', () => {
  const permits = [permit('A', '2024-01-15'), permit('B', '2025-06-01')];
  sortByIssueDateDesc(permits);
  assert.deepEqual(
    permits.map((p) => p.permitNumber),
    ['A', 'B'],
  );
});
