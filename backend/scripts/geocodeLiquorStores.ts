// ONE-TIME data-generation script, not part of the served app — regenerates
// backend/data/bc-liquor-stores.csv. Not run automatically by anything; run
// by hand only when BC republishes the source dataset with real changes.
//
// USAGE: download the current CSV from
// https://catalogue.data.gov.bc.ca/dataset/bc-liquor-store-locations (the
// "BC_Liquor_Store_Locations_<month><year>" resource) to
// backend/scripts/raw-liquor-stores.csv, then from backend/: `npx tsx
// scripts/geocodeLiquorStores.ts`. Writes backend/data/bc-liquor-stores.csv.
//
// WHY THIS SCRIPT EXISTS AT ALL: the published dataset is a plain CSV with
// NO coordinates or geometry — confirmed live: only STORE #, STORE NAME,
// ADDRESS, CITY, POSTAL CODE, PHONE NUMBER. Checked for a companion WFS/
// geospatial layer the way childcare had one on the same
// openmaps.gov.bc.ca host — none exists for this dataset (checked the full
// WFS capabilities listing). So each address is geocoded here, once, via
// this app's own NRCan+Photon geocoder, and the result is bundled (same
// "bundle it, no live call" pattern as bc-schools.csv), not queried live
// per request.
import { readFileSync, writeFileSync } from 'node:fs';
import { geocodeAddress } from '../src/connectors/geocode.js';

const RAW_PATH = 'scripts/raw-liquor-stores.csv';
const OUTPUT_PATH = 'data/bc-liquor-stores.csv';

// Confirmed live, store by store: neither NRCan nor Photon can resolve this
// one address ("#30-10051 Hwy 97, Winfield, BC" — a highway-route address,
// not a standard civic number) to a real point in the right place. NRCan's
// only candidate is "Winfield Lake, Saskatchewan" (the town name alone
// matching an unrelated gazetteer entry — the same class of bug
// stripMailingPrefix fixes for "Box"/"Unit", but this one has no mailing
// prefix to strip, just an ambiguous town name); Photon's real, correctly-
// located candidate for this stretch of highway has no housenumber field,
// so this app's own Photon-fallback filter (which requires one, same as
// every other geocode in this app) correctly declines it rather than
// guessing. Rather than ship a store plotted in the wrong province,
// excluded here, explicitly, with the real reason on record — not silently
// dropped by a coordinate that merely looked plausible.
const KNOWN_UNRESOLVABLE = new Set(['166']);

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// A real RFC4180 record splitter — the raw source has genuine quoted fields
// containing literal embedded newlines (confirmed live: store #38 "Marpole"'s
// ADDRESS field is `"\n1525 W. 70th Ave"`), which a naive `split(/\r?\n/)`
// (schools.ts's loadSchools uses this, safely, only because bc-schools.csv
// happens not to have this edge case) breaks into two garbage half-rows.
// This walks the text once, tracking quote state, and only splits on a
// newline that's outside quotes.
function splitCsvRecords(raw: string): string[] {
  const records: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '"') inQuotes = !inQuotes;
    if ((ch === '\n' || ch === '\r') && !inQuotes) {
      if (ch === '\r' && raw[i + 1] === '\n') i++;
      if (current.trim().length > 0) records.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim().length > 0) records.push(current);
  return records;
}

function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      fields.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  fields.push(cur);
  // A field that came from a quoted, embedded-newline record (see
  // splitCsvRecords) still has its literal newline(s) in it at this point —
  // collapsed to a single space and trimmed, on every field, not just
  // whichever one happened to contain the break.
  return fields.map((f) => f.replace(/\s*[\r\n]+\s*/g, ' ').trim());
}

// REAL BUG, FOUND LIVE, TWICE: NRCan's Geolocator matches ordinary English
// words in a mailing-address prefix against real, unrelated Canadian
// gazetteer entries that happen to share the word. First found with "PO Box
// 368 125 - 3rd St" matching "Box Lake, Kootenay Land District, BC" at
// (50.216667, -117.71667) — confirmed NOT a fluke, 16 of 201 stores (every
// one starting with "PO Box") landed on that exact coordinate. Then found
// AGAIN, a different trigger word, after fixing the first: "Unit 103 - 3433
// North Rd., Burnaby, BC" matched "Unit Lake, Nunavut" at (65.9, -111.0) —
// confirmed live by querying the raw API and inspecting the full candidate
// list, where the correct "North Road, Burnaby, British Columbia" candidate
// genuinely was present, just not ranked first (NRCan's candidates are not
// sorted by relevance — the same non-ordering this app's own geocode.ts
// already documents extensively). Neither a PO box number nor a unit/suite
// number has any bearing on a building's physical location, so stripping
// both before geocoding isn't a guess — it's removing mailing-address noise
// the geocoder was never going to use correctly, to query only the real
// street portion that follows. Only strips a LEADING "PO Box ###" or "Unit
// ###[letter]" token — never touches a "#123 - " leading unit marker, which
// geocoded fine everywhere it was tried (no English word to collide with).
export function stripMailingPrefix(address: string): string {
  return address
    .replace(/^\s*P\.?O\.?\s*Box\s*\d+[,\s-]*/i, '')
    .replace(/^\s*Unit\s*#?\d+[A-Za-z]?[,\s-]+/i, '')
    .trim();
}

async function main() {
  // REAL BUG, FOUND LIVE: the source file is Windows-1252, not UTF-8 (`file`
  // confirms "ISO-8859 text") — reading it as utf-8 turned real hyphen-like
  // bytes (store #163's phone number and store #166's address) into the
  // Unicode replacement character, corrupting one geocode query outright
  // ("#30<20>10051 Hwy 97" resolved to a wrong match in Saskatchewan).
  // Reading as latin1 preserves each raw byte as its own code point instead
  // of replacing it. First pass only mapped 0x96/0x97 (Windows-1252 en/em
  // dash) — store #166's actual byte turned out to be 0xAD (soft hyphen,
  // confirmed via `od -c`), still unmapped, still corrupting that one query.
  // All three now map to a plain "-", the one character every one of them
  // was clearly standing in for.
  const raw = readFileSync(RAW_PATH, 'latin1')
    .replace(/^ÿþ|^﻿/, '')
    .replace(/[\x96\x97\xad]/g, '-');
  const lines = splitCsvRecords(raw);
  const header = parseCsvLine(lines[0]);
  const storeNumIdx = header.indexOf('STORE #');
  const nameIdx = header.indexOf('STORE NAME');
  const addrIdx = header.indexOf('ADDRESS');
  const cityIdx = header.indexOf('CITY');
  const postalIdx = header.indexOf('POSTAL CODE');
  const phoneIdx = header.indexOf('PHONE NUMBER');

  const outRows: string[] = ['STORE #,STORE NAME,ADDRESS,CITY,POSTAL CODE,PHONE NUMBER,LATITUDE,LONGITUDE,GEOCODE_SOURCE'];
  const failures: string[] = [];

  for (let i = 1; i < lines.length; i++) {
    const fields = parseCsvLine(lines[i]);
    const storeNum = fields[storeNumIdx];
    const name = fields[nameIdx];
    const address = fields[addrIdx];
    const city = fields[cityIdx];
    const postal = fields[postalIdx];
    const phone = fields[phoneIdx];

    if (KNOWN_UNRESOLVABLE.has(storeNum)) {
      console.log(`SKIP ${storeNum} ${name} -> in KNOWN_UNRESOLVABLE, see comment above`);
      continue;
    }

    const cleanedAddress = stripMailingPrefix(address);
    const query = `${cleanedAddress}, ${city}, BC`;
    try {
      const result = await geocodeAddress(query);
      const sourceTag = result.source.startsWith('NRCan') ? 'NRCan' : 'Photon';
      // Display address keeps the real, full original text (PO box
      // included) — only the geocode QUERY was cleaned, never what's shown.
      outRows.push(
        [storeNum, name, address, city, postal, phone, result.lat, result.lng, sourceTag]
          .map((v) => (String(v).includes(',') ? `"${v}"` : v))
          .join(','),
      );
      console.log(`OK  ${storeNum} ${name} -> ${result.lat}, ${result.lng} (${sourceTag}) [query: ${query}]`);
    } catch (err) {
      failures.push(`${storeNum} ${name} (${query}): ${err instanceof Error ? err.message : err}`);
      console.log(`FAIL ${storeNum} ${name} -> ${err instanceof Error ? err.message : err}`);
    }
    await sleep(150);
  }

  writeFileSync(OUTPUT_PATH, outRows.join('\n') + '\n', 'utf-8');
  console.log(`\nDone. ${outRows.length - 1} geocoded, ${failures.length} failures.`);
  if (failures.length > 0) {
    console.log('\nFailures:');
    for (const f of failures) console.log(' -', f);
  }
}

main();
