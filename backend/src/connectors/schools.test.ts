import { test } from 'node:test';
import assert from 'node:assert/strict';
import { haversineKm, levelFor, parseCsvLine } from './schools.js';

test('levelFor: primary only is Elementary', () => {
  assert.equal(levelFor('1', '0', '0'), 'Elementary');
});

test('levelFor: secondary via either ISCED2 or ISCED3 is Secondary', () => {
  assert.equal(levelFor('0', '1', '0'), 'Secondary');
  assert.equal(levelFor('0', '0', '1'), 'Secondary');
});

test('levelFor: both primary and secondary is Elementary & Secondary', () => {
  assert.equal(levelFor('1', '1', '0'), 'Elementary & Secondary');
  assert.equal(levelFor('1', '0', '1'), 'Elementary & Secondary');
});

test('levelFor: none set is Unknown, not guessed', () => {
  assert.equal(levelFor('0', '0', '0'), 'Unknown');
});

test('haversineKm: zero distance from a point to itself', () => {
  assert.equal(haversineKm(49.28, -123.12, 49.28, -123.12), 0);
});

test('parseCsvLine: splits plain comma-separated fields', () => {
  assert.deepEqual(parseCsvLine('Public School,835 View St,Victoria'), ['Public School', '835 View St', 'Victoria']);
});

test('parseCsvLine: handles a quoted field with an embedded comma', () => {
  assert.deepEqual(parseCsvLine('"380 Kings Rd W North Vancouver BC V7N 2L9",Public School'), [
    '380 Kings Rd W North Vancouver BC V7N 2L9',
    'Public School',
  ]);
});

test('parseCsvLine: handles a doubled quote inside a quoted field', () => {
  assert.deepEqual(parseCsvLine('"O""Brien School",Public School'), ['O"Brien School', 'Public School']);
});
