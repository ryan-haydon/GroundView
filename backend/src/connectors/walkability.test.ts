import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cacheKey, computeWalkabilityScore, countRealIntersections } from './walkability.js';

test('countRealIntersections: a node shared by 2+ distinct ways counts once', () => {
  const elements = [
    { type: 'way' as const, id: 1, nodes: [100, 101, 102] },
    { type: 'way' as const, id: 2, nodes: [102, 103, 104] }, // shares node 102 with way 1
  ];
  assert.equal(countRealIntersections(elements), 1);
});

test('countRealIntersections: a node appearing in only one way is not an intersection', () => {
  const elements = [{ type: 'way' as const, id: 1, nodes: [100, 101, 102] }];
  assert.equal(countRealIntersections(elements), 0);
});

test('countRealIntersections: a node shared by 3 ways still counts once, not per pair', () => {
  const elements = [
    { type: 'way' as const, id: 1, nodes: [200] },
    { type: 'way' as const, id: 2, nodes: [200] },
    { type: 'way' as const, id: 3, nodes: [200] },
  ];
  assert.equal(countRealIntersections(elements), 1);
});

test('countRealIntersections: a small hand-built grid counts real crossings only', () => {
  // The real overcounting bug (881 vs. 70 in downtown Vancouver) was
  // footways/paths sharing nodes with roads and each other — that's fixed
  // upstream, by restricting the Overpass query itself to ROAD_TYPES, not in
  // this counting algorithm. This just verifies the algorithm: two crossing
  // road segments share exactly the 2 nodes where they actually meet.
  const elements = [
    { type: 'way' as const, id: 1, nodes: [1, 2, 3] },
    { type: 'way' as const, id: 2, nodes: [4, 2, 5] }, // crosses way 1 at node 2
    { type: 'way' as const, id: 3, nodes: [6, 7, 3] }, // crosses way 1 at node 3
  ];
  assert.equal(countRealIntersections(elements), 2);
});

test('computeWalkabilityScore: the downtown Vancouver reference point scores 100', () => {
  // See INTERSECTION_REFERENCE_MAX/AMENITY_REFERENCE_MAX's comment — these
  // ARE the live-verified numbers that anchor "100."
  assert.equal(computeWalkabilityScore(70, 277), 100);
});

test('computeWalkabilityScore: each sub-score caps at 100 independently before averaging', () => {
  assert.equal(computeWalkabilityScore(1000, 0), 50); // intersections maxed, zero amenities
  assert.equal(computeWalkabilityScore(0, 1000), 50); // amenities maxed, zero intersections
  assert.equal(computeWalkabilityScore(1000, 1000), 100);
  assert.equal(computeWalkabilityScore(0, 0), 0);
});

test('computeWalkabilityScore: real BC examples this was calibrated against', () => {
  // See README's walkability section for the live-verified source numbers.
  assert.equal(computeWalkabilityScore(40, 14), 31); // Kelowna
  assert.equal(computeWalkabilityScore(37, 5), 27); // Grand Forks
});

test('cacheKey: rounds to 3 decimal places (~110m grid)', () => {
  assert.equal(cacheKey(49.28271234, -123.12065678), '49.283,-123.121');
});

test('cacheKey: two very close points land in the same cache cell', () => {
  assert.equal(cacheKey(49.2827, -123.1207), cacheKey(49.28269, -123.12071));
});
