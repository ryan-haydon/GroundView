import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeVacancyStatus } from './childcare.js';

test('decodeVacancyStatus: "Y" is Available', () => {
  assert.equal(decodeVacancyStatus('Y'), 'Available');
});

test('decodeVacancyStatus: "N" is None reported, not "no vacancy" folded into Unknown', () => {
  assert.equal(decodeVacancyStatus('N'), 'None reported');
});

test('decodeVacancyStatus: a real third state ("Unknown") is preserved, not collapsed into Y or N', () => {
  assert.equal(decodeVacancyStatus('Unknown'), 'Unknown');
});

test('decodeVacancyStatus: null (never reported) also reads as Unknown, not a guess at Y or N', () => {
  assert.equal(decodeVacancyStatus(null), 'Unknown');
});

test('decodeVacancyStatus: an unrecognized raw value falls back to Unknown rather than throwing', () => {
  assert.equal(decodeVacancyStatus('something-new-the-source-added'), 'Unknown');
});
