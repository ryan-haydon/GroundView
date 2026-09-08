import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extractQueryStreetAndLocality, pickBestGeolocatorCandidate, type RawGeolocatorResult } from './geocode.js';

test('extractQueryStreetAndLocality: strips a leading civic number and unit letter', () => {
  assert.deepEqual(extractQueryStreetAndLocality('38054 Third Avenue, Squamish, British Columbia'), {
    street: 'third avenue',
    locality: 'squamish',
  });
});

test('extractQueryStreetAndLocality: no locality given', () => {
  assert.deepEqual(extractQueryStreetAndLocality('123 Main Street'), { street: 'main street', locality: null });
});

function locateResult(name: string, overrides: Partial<RawGeolocatorResult> = {}): RawGeolocatorResult {
  return {
    key: 'locate',
    name,
    province: 'British Columbia',
    category: 'Street',
    lat: 0,
    lng: 0,
    bbox: null,
    tag: ['INTERPOLATED_CENTROID'],
    ...overrides,
  };
}

test('pickBestGeolocatorCandidate: prefers the candidate matching the query street, even when buried in the array', () => {
  // The real bug, confirmed live: querying "38054 Third Avenue, Squamish,
  // British Columbia" returned the correct "Third Avenue" candidate third
  // in the array, behind an unrelated "Hemlock Avenue" — the old
  // first-result logic picked the wrong one. This response deliberately
  // reproduces that exact ordering.
  const results: RawGeolocatorResult[] = [
    locateResult('Hemlock Avenue, Squamish, British Columbia'),
    locateResult('Some Other Street, Squamish, British Columbia'),
    locateResult('Third Avenue, Squamish, British Columbia'),
  ];
  const best = pickBestGeolocatorCandidate(results, '38054 Third Avenue, Squamish, British Columbia');
  assert.equal(best.name, 'Third Avenue, Squamish, British Columbia');
});

test('pickBestGeolocatorCandidate: a naive "first result" pick would have gotten this wrong (regression guard)', () => {
  const results: RawGeolocatorResult[] = [
    locateResult('Hemlock Avenue, Squamish, British Columbia'),
    locateResult('Third Avenue, Squamish, British Columbia'),
  ];
  assert.equal(results[0].name, 'Hemlock Avenue, Squamish, British Columbia'); // the old, wrong pick
  assert.equal(
    pickBestGeolocatorCandidate(results, '38054 Third Avenue, Squamish, British Columbia').name,
    'Third Avenue, Squamish, British Columbia',
  );
});

test('pickBestGeolocatorCandidate: Intersection-category results are never picked over a real street match', () => {
  const results: RawGeolocatorResult[] = [
    locateResult('Third Avenue & Hemlock Avenue, Squamish, British Columbia', { category: 'Intersection' }),
    locateResult('Third Avenue, Squamish, British Columbia'),
  ];
  const best = pickBestGeolocatorCandidate(results, '38054 Third Avenue, Squamish, British Columbia');
  assert.equal(best.category, 'Street');
});

test('pickBestGeolocatorCandidate: falls back to the first locate result when nothing matches the query street', () => {
  const results: RawGeolocatorResult[] = [
    locateResult('Some Street, Nowhere, British Columbia'),
    locateResult('Another Street, Nowhere, British Columbia'),
  ];
  const best = pickBestGeolocatorCandidate(results, '999 Nonexistent Road, Nowhere, British Columbia');
  assert.equal(best.name, 'Some Street, Nowhere, British Columbia');
});

test('pickBestGeolocatorCandidate: falls back to the first result of any kind when there are no locate candidates', () => {
  const results: RawGeolocatorResult[] = [
    { key: 'geonames', name: 'Nowhere, British Columbia', province: 'British Columbia', category: 'City', lat: 0, lng: 0, bbox: null, tag: [] },
  ];
  const best = pickBestGeolocatorCandidate(results, '999 Nonexistent Road, Nowhere, British Columbia');
  assert.equal(best.name, 'Nowhere, British Columbia');
});
