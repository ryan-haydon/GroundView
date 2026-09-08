import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MUNICIPALITIES, parseCivicAndStreet } from './assessedValue.js';

test('parseCivicAndStreet: plain "STREET" abbreviates to "ST"', () => {
  assert.deepEqual(parseCivicAndStreet('4521 James Street, Vancouver, BC'), {
    civicNumber: '4521',
    streetName: 'JAMES ST',
  });
});

test('parseCivicAndStreet: a leading direction word moves to a trailing letter', () => {
  // Matches Vancouver's own "61ST AVE W" spelling — confirmed live.
  assert.deepEqual(parseCivicAndStreet('871 West 61st Avenue, Vancouver, BC'), {
    civicNumber: '871',
    streetName: '61ST AVE W',
  });
});

test('parseCivicAndStreet: a trailing direction word is left alone (already correct)', () => {
  assert.deepEqual(parseCivicAndStreet('341 King Edward Ave E, Vancouver, BC'), {
    civicNumber: '341',
    streetName: 'KING EDWARD AVE E',
  });
});

test('parseCivicAndStreet: mixed-case input normalizes to upper case', () => {
  assert.deepEqual(parseCivicAndStreet('410 superior street, victoria, bc'), {
    civicNumber: '410',
    streetName: 'SUPERIOR ST',
  });
});

test('parseCivicAndStreet: no leading civic number returns null rather than guessing', () => {
  // A unit-prefixed address ("205-1200 Alberni St") doesn't start with a
  // plain civic number — never parse "205" as if it were the street number.
  assert.equal(parseCivicAndStreet('205-1200 Alberni St, Vancouver, BC'), null);
  assert.equal(parseCivicAndStreet('Alberni St, Vancouver, BC'), null);
});

function municipalityFor(matchedName: string): string | undefined {
  return MUNICIPALITIES.find((m) => m.matches(matchedName))?.name;
}

test('matches the 3 covered municipalities from a real geocoder matchedName', () => {
  assert.equal(municipalityFor('Robson Street, Vancouver, British Columbia'), 'Vancouver');
  assert.equal(municipalityFor('Government Street, Victoria, British Columbia'), 'Victoria');
  assert.equal(municipalityFor('104 Avenue, Surrey, British Columbia'), 'Surrey');
});

test('North and West Vancouver are excluded, not matched as Vancouver', () => {
  assert.equal(municipalityFor('Marine Drive, North Vancouver, British Columbia'), undefined);
  assert.equal(municipalityFor('Marine Drive, West Vancouver, British Columbia'), undefined);
});

test('an address outside all 3 municipalities matches nothing', () => {
  assert.equal(municipalityFor('Kingsway, Burnaby, British Columbia'), undefined);
});
