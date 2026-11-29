import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeVacancyStatus, formatPhone, tidyAddress } from './childcare.js';

test('formatPhone: bare 10 digits (the source\'s real format) get dashes', () => {
  assert.equal(formatPhone('7782370035'), '778-237-0035');
});

test('formatPhone: already-formatted numbers and a leading 1 normalize to the same thing', () => {
  assert.equal(formatPhone('604-263-3421'), '604-263-3421');
  assert.equal(formatPhone('1-604-263-3421'), '604-263-3421');
});

test('formatPhone: anything that is not a clean 10-digit number is left as-is, not guessed at', () => {
  assert.equal(formatPhone('263-3421'), '263-3421');
  assert.equal(formatPhone(null), null);
});

test('tidyAddress: ALL CAPS source address is word-cased and the postal code re-spaced (real example)', () => {
  assert.equal(tidyAddress('3236 13TH AVE W, VANCOUVER, V6K2V5'), '3236 13th Ave W, Vancouver, V6K 2V5');
});

test('tidyAddress: an already well-formatted address (with an ordinal like 73Rd) comes out clean', () => {
  assert.equal(tidyAddress('290-1200 73Rd Ave W, Vancouver, V6P 6G5'), '290-1200 73rd Ave W, Vancouver, V6P 6G5');
});

test('tidyAddress: missing address becomes an empty string', () => {
  assert.equal(tidyAddress(null), '');
});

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
