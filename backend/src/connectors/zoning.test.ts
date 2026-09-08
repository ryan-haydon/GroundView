import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MUNICIPALITIES } from './zoning.js';

function municipalityFor(matchedName: string): string | undefined {
  return MUNICIPALITIES.find((m) => m.matches(matchedName))?.name;
}

test('matches the 6 covered municipalities from a real geocoder matchedName', () => {
  assert.equal(municipalityFor('Robson Street, Vancouver, British Columbia'), 'Vancouver');
  assert.equal(municipalityFor('104 Avenue, Surrey, British Columbia'), 'Surrey');
  assert.equal(municipalityFor('Kingsway, Burnaby, British Columbia'), 'Burnaby');
  assert.equal(municipalityFor('No 3 Road, Richmond, British Columbia'), 'Richmond');
  assert.equal(municipalityFor('Pinetree Way, Coquitlam, British Columbia'), 'Coquitlam');
  assert.equal(municipalityFor('South Fraser Way, Abbotsford, British Columbia'), 'Abbotsford');
});

test('North and West Vancouver are excluded, not matched as Vancouver — real, separate municipalities', () => {
  assert.equal(municipalityFor('Marine Drive, North Vancouver, British Columbia'), undefined);
  assert.equal(municipalityFor('Marine Drive, West Vancouver, British Columbia'), undefined);
});

test('Port Coquitlam is excluded, not matched as Coquitlam — a real, separate municipality', () => {
  assert.equal(municipalityFor('Shaughnessy Street, Port Coquitlam, British Columbia'), undefined);
});

test('an address outside all 6 municipalities matches nothing', () => {
  assert.equal(municipalityFor('Government Street, Victoria, British Columbia'), undefined);
});
