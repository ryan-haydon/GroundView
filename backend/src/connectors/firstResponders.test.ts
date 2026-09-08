import { test } from 'node:test';
import assert from 'node:assert/strict';
import { haversineKm, parseCsvLine } from './firstResponders.js';

test('parseCsvLine: handles a quoted address field with embedded commas (real example from the dataset)', () => {
  const line = '1070,N,Cfb Esquimalt Fire Rescue,,"1350 Esquimalt Rd, Esquimalt, BC",48.4299916,-123.42104';
  assert.deepEqual(parseCsvLine(line), [
    '1070',
    'N',
    'Cfb Esquimalt Fire Rescue',
    '',
    '1350 Esquimalt Rd, Esquimalt, BC',
    '48.4299916',
    '-123.42104',
  ]);
});

test('parseCsvLine: an unquoted line splits on plain commas', () => {
  assert.deepEqual(parseCsvLine('a,b,c'), ['a', 'b', 'c']);
});

test('haversineKm: zero distance from a point to itself', () => {
  assert.equal(haversineKm(48.43, -123.42, 48.43, -123.42), 0);
});

test('haversineKm: a known short real-world distance is in a plausible range', () => {
  // CFB Esquimalt Fire Rescue to downtown Victoria — a few km, not zero and
  // not province-scale.
  const km = haversineKm(48.4299916, -123.42104, 48.4284, -123.3656);
  assert.ok(km > 3 && km < 8, `expected ~3-8km, got ${km}`);
});
