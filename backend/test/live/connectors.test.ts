// OPT-IN LIVE SMOKE TESTS — hit real, free, external government/StatCan
// APIs. Not run by `npm test` and not part of any CI trigger in this repo
// on purpose: this app's whole method is verifying behavior against real
// live services, and a CI suite that hits Overpass/StatCan/etc. on every
// push is exactly the kind of shared-service load this app avoids
// elsewhere (see walkability.ts, OSRM in firstResponders.ts, etc.). Run
// manually with `npm run test:live` — occasionally, when touching one of
// these connectors, not as a gate.
//
// Deliberately a HANDFUL, not full coverage: one smoke check per connector
// that's fast/reliable enough to be worth it. Walkability (Overpass) is
// left out — its own public mirrors are known-flaky (see walkability.ts's
// own comments), so a live test against it would fail on the shared
// service's bad days, not on this app's code, which is exactly the kind of
// noisy, non-actionable test failure worth avoiding.
//
// These assert real numbers are in a PLAUSIBLE range, not exact values —
// StatCan/BC Assessment update their underlying data over time, and an
// exact-match assertion here would break on a legitimate data refresh, not
// a code bug.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { geocodeAddress } from '../../src/connectors/geocode.js';
import { checkSeismic } from '../../src/connectors/seismic.js';
import { checkCrimeSeverity } from '../../src/connectors/crime.js';
import { checkZoning } from '../../src/connectors/zoning.js';
import { checkAssessedValue } from '../../src/connectors/assessedValue.js';
import { findNearbyPermits } from '../../src/connectors/nearbyPermits.js';
import { findNearbyChildcare } from '../../src/connectors/childcare.js';

const TIMEOUT_MS = 20000;

test(
  'geocodeAddress: a real, known Vancouver address resolves to a plausible location',
  { timeout: TIMEOUT_MS },
  async () => {
    const result = await geocodeAddress('800 Robson St, Vancouver, BC');
    assert.equal(result.province, 'British Columbia');
    assert.ok(result.lat > 49 && result.lat < 49.5, `lat ${result.lat} outside plausible Vancouver range`);
    assert.ok(result.lng > -123.3 && result.lng < -122.9, `lng ${result.lng} outside plausible Vancouver range`);
  },
);

test('checkSeismic: a real Vancouver point returns a plausible PGA and tier', { timeout: TIMEOUT_MS }, async () => {
  const result = await checkSeismic(49.2827, -123.1207);
  assert.equal(result.available, true);
  if (result.available) {
    // Verified live at 0.469g when this connector was built — real seismic
    // hazard models change slowly, so a wide band guards against a real
    // model update without being a no-op assertion.
    assert.ok(result.pga > 0.2 && result.pga < 0.8, `expected a plausible Vancouver PGA, got ${result.pga}`);
    assert.equal(result.siteClass, 'C');
  }
});

test(
  'checkCrimeSeverity: a real Vancouver point resolves to the Vancouver CMA with a real CSI',
  { timeout: TIMEOUT_MS },
  async () => {
    const result = await checkCrimeSeverity(49.2827, -123.1207);
    assert.equal(result.available, true);
    if (result.available) {
      assert.equal(result.geographyName, 'Vancouver');
      assert.equal(result.isProvincialFallback, false);
      assert.ok(result.severityIndex > 0);
    }
  },
);

test('checkZoning: a real Vancouver point returns a real zone code', { timeout: TIMEOUT_MS }, async () => {
  const result = await checkZoning('Robson Street, Vancouver, British Columbia', 49.2827, -123.1207);
  assert.equal(result.available, true);
  if (result.available) {
    assert.equal(result.municipality, 'Vancouver');
    assert.ok(result.zoneCode.length > 0);
  }
});

test(
  'checkAssessedValue: a real Vancouver single-family address returns a plausible value',
  { timeout: TIMEOUT_MS },
  async () => {
    const result = await checkAssessedValue(
      '871 West 61st Avenue, Vancouver, BC',
      'West 61st Avenue, Vancouver, British Columbia',
    );
    assert.equal(result.available, true);
    if (result.available) {
      // Any real single-family assessed value in Vancouver is well above
      // this — a wide floor, not an exact-match, since assessments change
      // year to year.
      assert.ok(result.totalValue > 100000, `expected a plausible assessed value, got ${result.totalValue}`);
    }
  },
);

test(
  'findNearbyPermits: a real Vancouver point returns permits sorted most-recent-first, within the declared cap',
  { timeout: TIMEOUT_MS },
  async () => {
    const result = await findNearbyPermits('Robson Street, Vancouver, British Columbia', 49.2827, -123.1207);
    assert.equal(result.available, true);
    if (result.available) {
      assert.equal(result.municipality, 'Vancouver');
      assert.ok(result.permits.length <= 12, `expected the permit list capped at 12, got ${result.permits.length}`);
      assert.ok(result.totalCount >= result.permits.length);
      for (let i = 1; i < result.permits.length; i++) {
        assert.ok(
          result.permits[i - 1].issueDate >= result.permits[i].issueDate,
          'expected permits sorted by issueDate descending (most recent first)',
        );
      }
    }
  },
);

test(
  'findNearbyChildcare: a real Vancouver point returns real licensed child care centres nearby',
  { timeout: TIMEOUT_MS },
  async () => {
    const result = await findNearbyChildcare(49.2827, -123.1207);
    assert.equal(result.available, true);
    if (result.available) {
      assert.ok(result.centres.length > 0, 'expected at least one licensed child care centre near downtown Vancouver');
      for (const centre of result.centres) {
        assert.ok(centre.name.length > 0);
        assert.ok(['Available', 'None reported', 'Unknown'].includes(centre.vacancyStatus));
        assert.ok(Number.isFinite(centre.lat) && Number.isFinite(centre.lng));
      }
    }
  },
);
