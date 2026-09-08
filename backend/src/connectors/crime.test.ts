import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchPointsToVectorIds, matchVectorIdsToCoordinates } from './crime.js';

test('matchVectorIdsToCoordinates: matches by coordinate string, not response array position', () => {
  // Confirmed live building this: WDS does NOT preserve request order once
  // enough items are batched — sending member IDs [48, 54, 55] came back
  // re-sorted. This response is deliberately in a different order than the
  // request to guard against that regressing.
  const coordinates = ['48.1.0.0.0.0.0.0.0.0', '54.1.0.0.0.0.0.0.0.0', '55.1.0.0.0.0.0.0.0.0'];
  const infoBody = [
    { object: { coordinate: '55.1.0.0.0.0.0.0.0.0', vectorId: 3003 } },
    { object: { coordinate: '48.1.0.0.0.0.0.0.0.0', vectorId: 1001 } },
    { object: { coordinate: '54.1.0.0.0.0.0.0.0.0', vectorId: 2002 } },
  ];
  assert.deepEqual(matchVectorIdsToCoordinates(coordinates, infoBody), [1001, 2002, 3003]);
});

test('matchVectorIdsToCoordinates: a naive index-based zip would silently get this wrong (regression guard)', () => {
  const coordinates = ['A', 'B', 'C'];
  const infoBody = [
    { object: { coordinate: 'C', vectorId: 30 } },
    { object: { coordinate: 'A', vectorId: 10 } },
    { object: { coordinate: 'B', vectorId: 20 } },
  ];
  const naiveIndexBased = infoBody.map((e) => e.object!.vectorId);
  assert.deepEqual(naiveIndexBased, [30, 10, 20]); // this was the actual bug, confirmed live
  assert.deepEqual(matchVectorIdsToCoordinates(coordinates, infoBody), [10, 20, 30]); // fixed
});

test('matchVectorIdsToCoordinates: throws rather than silently omitting a missing coordinate', () => {
  assert.throws(() => matchVectorIdsToCoordinates(['A', 'B'], [{ object: { coordinate: 'A', vectorId: 1 } }]));
});

test('matchPointsToVectorIds: matches by vectorId, not response array position', () => {
  const vectorIds = [1001, 2002, 3003];
  const dataBody = [
    { object: { vectorId: 3003, vectorDataPoint: [{ refPer: '2025-01-01', value: 99 }] } },
    { object: { vectorId: 1001, vectorDataPoint: [{ refPer: '2025-01-01', value: 11 }] } },
    { object: { vectorId: 2002, vectorDataPoint: [{ refPer: '2025-01-01', value: 22 }] } },
  ];
  const result = matchPointsToVectorIds(vectorIds, dataBody);
  assert.deepEqual(result.map((r) => r.value), [11, 22, 99]);
});

test('matchPointsToVectorIds: takes the latest point as value/year and the one before it as priorValue', () => {
  const dataBody = [
    {
      object: {
        vectorId: 1,
        vectorDataPoint: [
          { refPer: '2024-01-01', value: 80 },
          { refPer: '2025-01-01', value: 85 },
        ],
      },
    },
  ];
  const [point] = matchPointsToVectorIds([1], dataBody);
  assert.equal(point.value, 85);
  assert.equal(point.priorValue, 80);
  assert.equal(point.year, 2025);
});

test('matchPointsToVectorIds: a single data point has no prior value', () => {
  const dataBody = [{ object: { vectorId: 1, vectorDataPoint: [{ refPer: '2025-01-01', value: 85 }] } }];
  const [point] = matchPointsToVectorIds([1], dataBody);
  assert.equal(point.priorValue, null);
});

test('matchPointsToVectorIds: throws rather than silently omitting a vectorId with no data points', () => {
  assert.throws(() => matchPointsToVectorIds([1], [{ object: { vectorId: 1, vectorDataPoint: [] } }]));
});
