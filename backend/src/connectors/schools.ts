import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import type { NearbySchool, SchoolsResult } from '../types.js';

const DATA_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../data/bc-schools.csv');
const SOURCE_LABEL = 'Statistics Canada — Open Database of Educational Facilities (ODEF v2.1)';

// ~5 minute walk to a bit of a drive — chosen the same way walkability.ts
// chose 400m: real enough to be locally meaningful, without turning every
// dense-downtown search into dozens of pins. Straight-line, not a catchment
// boundary — see SchoolsResult in types.ts for why there's no catchment
// data to use instead.
const RADIUS_KM = 3;

// K-12-relevant Facility_Type values in the source data. Checked live,
// row by row, before deciding what to exclude: `StrongStart BC` (330 BC
// rows) is an early-years drop-in program for parents/caregivers, not a
// school; `University`, `Junior College`, and `Technical and Vocational`
// are post-secondary; `Private Institution` turned out, on inspection, to
// be adult vocational/trade schools ("Academy of Learning", "Academy of
// Excellence Hair Design") — real facilities, just not what a family
// searching a property means by "nearby schools." `Standard School` (2 BC
// rows total) is included alongside `Public School` — spot-checked live,
// both are real K-12 public schools; the different label reads like a
// data-entry inconsistency in the source, not a distinct facility type.
const SCHOOL_TYPES = new Set(['Public School', 'Standard School', 'Independent School']);

interface SchoolRecord {
  name: string;
  type: 'Public' | 'Independent';
  level: string;
  address: string;
  lat: number;
  lng: number;
}

// Same hand-rolled RFC4180 parser as firstResponders.ts, for the same
// reason — this parses one static bundled file once at startup, not
// general CSV input, and this file's addresses have embedded commas.
export function parseCsvLine(line: string): string[] {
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
  return fields;
}

// ISCED1/2/3 are the source dataset's own primary/lower-secondary/upper-
// secondary flags ('1' = offered, '0'/other = not) — used here only to
// derive a plain-language grade level, not reproduced as raw codes.
export function levelFor(isced1: string, isced2: string, isced3: string): string {
  const primary = isced1 === '1';
  const secondary = isced2 === '1' || isced3 === '1';
  if (primary && secondary) return 'Elementary & Secondary';
  if (primary) return 'Elementary';
  if (secondary) return 'Secondary';
  return 'Unknown';
}

function loadSchools(): SchoolRecord[] {
  const raw = readFileSync(DATA_PATH, 'utf-8').replace(/^﻿/, '');
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const header = parseCsvLine(lines[0]);
  const nameIdx = header.indexOf('Facility_Name');
  const typeIdx = header.indexOf('Facility_Type');
  const addrIdx = header.indexOf('Full_Addr');
  const latIdx = header.indexOf('Latitude');
  const lngIdx = header.indexOf('Longitude');
  const isced1Idx = header.indexOf('ISCED1');
  const isced2Idx = header.indexOf('ISCED2');
  const isced3Idx = header.indexOf('ISCED3');

  const records: SchoolRecord[] = [];
  for (let i = 1; i < lines.length; i++) {
    const fields = parseCsvLine(lines[i]);
    const facilityType = fields[typeIdx];
    if (!SCHOOL_TYPES.has(facilityType)) continue;

    const lat = Number(fields[latIdx]);
    const lng = Number(fields[lngIdx]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

    records.push({
      name: fields[nameIdx],
      type: facilityType === 'Independent School' ? 'Independent' : 'Public',
      level: levelFor(fields[isced1Idx], fields[isced2Idx], fields[isced3Idx]),
      address: fields[addrIdx],
      lat,
      lng,
    });
  }
  return records;
}

// Parsed once at module load, same pattern as firstResponders.ts's
// FACILITIES — static reference data (StatCan's ODEF, filtered to BC and
// to K-12-relevant types above), not worth re-reading per request.
const SCHOOLS = loadSchools();

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/**
 * Real public and independent K-12 schools within RADIUS_KM of a point —
 * see SchoolsResult in types.ts for why this is points-on-a-map, not
 * catchment boundaries or a ranking. Pure local computation against the
 * bundled dataset (no network call), so this is fast enough to sit in the
 * main /api/property fan-out alongside flood/fire/seismic/crime/zoning.
 */
export function findNearbySchools(lat: number, lng: number): SchoolsResult {
  const schools: NearbySchool[] = SCHOOLS.map((s) => ({
    name: s.name,
    type: s.type,
    level: s.level,
    address: s.address,
    lat: s.lat,
    lng: s.lng,
    distanceKm: Math.round(haversineKm(lat, lng, s.lat, s.lng) * 10) / 10,
  }))
    .filter((s) => s.distanceKm <= RADIUS_KM)
    .sort((a, b) => a.distanceKm - b.distanceKm);

  return { available: true, schools, radiusKm: RADIUS_KM, source: SOURCE_LABEL };
}
