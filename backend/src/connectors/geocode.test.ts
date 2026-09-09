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

test('extractQueryStreetAndLocality: expands a typed abbreviation to match NRCan\'s own full-word spelling', () => {
  // The real bug, confirmed live: NRCan's own candidate name is "Alberni
  // Street", but a plain-string compare of "alberni st" (as typed) against
  // it never matched.
  assert.deepEqual(extractQueryStreetAndLocality('1200 Alberni St, Vancouver, BC'), {
    street: 'alberni street',
    locality: 'vancouver',
  });
  assert.equal(extractQueryStreetAndLocality('123 Main Ave').street, 'main avenue');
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
  assert.equal(best.candidate.name, 'Third Avenue, Squamish, British Columbia');
  assert.equal(best.exact, true);
});

test('pickBestGeolocatorCandidate: a naive "first result" pick would have gotten this wrong (regression guard)', () => {
  const results: RawGeolocatorResult[] = [
    locateResult('Hemlock Avenue, Squamish, British Columbia'),
    locateResult('Third Avenue, Squamish, British Columbia'),
  ];
  assert.equal(results[0].name, 'Hemlock Avenue, Squamish, British Columbia'); // the old, wrong pick
  assert.equal(
    pickBestGeolocatorCandidate(results, '38054 Third Avenue, Squamish, British Columbia').candidate.name,
    'Third Avenue, Squamish, British Columbia',
  );
});

test('pickBestGeolocatorCandidate: an abbreviated street type still matches NRCan\'s full-word candidate name (the real Port Alberni bug)', () => {
  // Confirmed live: geocoding "1200 Alberni St, Vancouver, BC" returns
  // "Port Alberni, ... (City)" FIRST and "Alberni Street, Vancouver,
  // British Columbia" second — the old plain-string comparison never
  // matched "alberni st" against "alberni street", so the correct
  // candidate (present in the results!) was skipped for the wrong city.
  const results: RawGeolocatorResult[] = [
    locateResult('Port Alberni, Alberni Land District, British Columbia', { category: 'City' }),
    locateResult('Alberni Street, Vancouver, British Columbia'),
  ];
  const best = pickBestGeolocatorCandidate(results, '1200 Alberni St, Vancouver, BC');
  assert.equal(best.candidate.name, 'Alberni Street, Vancouver, British Columbia');
  assert.equal(best.exact, true);
});

test('pickBestGeolocatorCandidate: Intersection-category results are never picked over a real street match', () => {
  const results: RawGeolocatorResult[] = [
    locateResult('Third Avenue & Hemlock Avenue, Squamish, British Columbia', { category: 'Intersection' }),
    locateResult('Third Avenue, Squamish, British Columbia'),
  ];
  const best = pickBestGeolocatorCandidate(results, '38054 Third Avenue, Squamish, British Columbia');
  assert.equal(best.candidate.category, 'Street');
});

test('pickBestGeolocatorCandidate: reports exact:false and falls back to the first locate result when nothing matches the query street', () => {
  // Confirmed live: this is exactly what happens for Vancouver's numbered
  // avenues — NRCan returns candidates, but none of them is the requested
  // street at all, so this ends up here, not in an exact match above.
  const results: RawGeolocatorResult[] = [
    locateResult('West 49th Avenue, Vancouver, British Columbia'),
    locateResult('West 32nd Avenue, Vancouver, British Columbia'),
  ];
  const best = pickBestGeolocatorCandidate(results, '871 West 61st Avenue, Vancouver, BC');
  assert.equal(best.candidate.name, 'West 49th Avenue, Vancouver, British Columbia');
  assert.equal(best.exact, false);
});

test('pickBestGeolocatorCandidate: falls back to the first result of any kind when there are no locate candidates', () => {
  const results: RawGeolocatorResult[] = [
    { key: 'geonames', name: 'Nowhere, British Columbia', province: 'British Columbia', category: 'City', lat: 0, lng: 0, bbox: null, tag: [] },
  ];
  const best = pickBestGeolocatorCandidate(results, '999 Nonexistent Road, Nowhere, British Columbia');
  assert.equal(best.candidate.name, 'Nowhere, British Columbia');
  assert.equal(best.exact, false);
});
