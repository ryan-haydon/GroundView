import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import type { FirstResponderResult, FirstResponderType } from '../types.js';

const DATA_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../data/first-responders.csv');
const OSRM_ROUTE_BASE = 'https://router.project-osrm.org/route/v1/driving';
const SOURCE_LABEL = 'BC First Responders (GeoBC) — driving route via OSRM';

interface FacilityRecord {
  name: string;
  address: string;
  lat: number;
  lng: number;
  respGrp: string;
}

// Minimal RFC4180 line parser — handles quoted fields with embedded commas
// and doubled quotes, both of which appear in this file (e.g. addresses like
// "1350 Esquimalt Rd, Esquimalt, BC"). Hand-rolled rather than a dependency:
// this parses one static 1,054-row file once at startup, not general CSV
// input — a naive comma-split misindexes columns on this exact file.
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

function loadFacilities(): FacilityRecord[] {
  const raw = readFileSync(DATA_PATH, 'utf-8').replace(/^﻿/, '');
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const header = parseCsvLine(lines[0]);
  const nameIdx = header.indexOf('FCLTY_NM');
  const addressIdx = header.indexOf('ADDRESS');
  const latIdx = header.indexOf('LATITUDE');
  const lngIdx = header.indexOf('LONGITUDE');
  const grpIdx = header.indexOf('RESP_GRP');

  const records: FacilityRecord[] = [];
  for (let i = 1; i < lines.length; i++) {
    const fields = parseCsvLine(lines[i]);
    const lat = Number(fields[latIdx]);
    const lng = Number(fields[lngIdx]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    records.push({
      name: fields[nameIdx],
      address: fields[addressIdx],
      lat,
      lng,
      respGrp: fields[grpIdx],
    });
  }
  return records;
}

// Parsed once at module load. Static reference data (BC's "First
// Responders" open dataset — fire halls, police detachments, ambulance
// stations/dispatch/coordination/air-evac, coastguard), not worth
// re-reading per request. `FirstResponderType` maps 1:1 to this file's
// `RESP_GRP` values for the three groups this feature actually surfaces —
// COASTGUARD rows exist in the data too but aren't wired to a button.
const FACILITIES = loadFacilities();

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
 * Finds the nearest BC first-responder facility of one type to a point, then
 * calls OSRM's public routing API for real driving distance/time — not a
 * straight-line estimate. "Nearest" itself is decided by straight-line
 * distance against the full dataset (fast, local, no API cost); the driving
 * route is then fetched only for that one winning candidate, not for every
 * facility in range, since OSRM's public demo instance is a shared free
 * service — same caveat as Photon and the OSM tiles elsewhere in this app:
 * fine for development, needs a self-hosted/paid instance before real
 * traffic.
 *
 * KNOWN SIMPLIFICATION, not a bug: straight-line-nearest and
 * driving-nearest aren't always the same facility (a river, a highway with
 * no nearby crossing, etc. can make the closest-as-the-crow-flies station
 * meaningfully slower to reach). This picks by straight-line and reports
 * driving time to *that* one, rather than computing routes to several
 * candidates to find the fastest — a real gap, documented rather than
 * silently glossed over, kept simple for v1 since it would multiply the
 * number of calls to the shared OSRM instance per button click.
 */
export async function findNearestFirstResponder(
  lat: number,
  lng: number,
  type: FirstResponderType,
): Promise<FirstResponderResult> {
  const candidates = FACILITIES.filter((f) => f.respGrp === type);
  if (candidates.length === 0) {
    return { available: false, reason: `No ${type} facilities found in the dataset`, source: SOURCE_LABEL };
  }

  let nearest = candidates[0];
  let nearestKm = haversineKm(lat, lng, nearest.lat, nearest.lng);
  for (const candidate of candidates.slice(1)) {
    const km = haversineKm(lat, lng, candidate.lat, candidate.lng);
    if (km < nearestKm) {
      nearest = candidate;
      nearestKm = km;
    }
  }

  const routeUrl = `${OSRM_ROUTE_BASE}/${lng},${lat};${nearest.lng},${nearest.lat}?overview=full&geometries=geojson&steps=false`;

  let res: Response;
  try {
    res = await fetch(routeUrl);
  } catch {
    return { available: false, reason: 'Routing service is unreachable', source: SOURCE_LABEL };
  }
  if (!res.ok) {
    return { available: false, reason: `Routing service returned ${res.status}`, source: SOURCE_LABEL };
  }

  const body = (await res.json()) as {
    code: string;
    routes?: Array<{
      distance: number;
      duration: number;
      geometry: { type: string; coordinates: [number, number][] };
    }>;
  };
  const route = body.routes?.[0];
  if (body.code !== 'Ok' || !route) {
    return { available: false, reason: 'No driving route found to the nearest facility', source: SOURCE_LABEL };
  }

  return {
    available: true,
    facility: { name: nearest.name, address: nearest.address, lat: nearest.lat, lng: nearest.lng },
    straightLineKm: nearestKm,
    drivingKm: route.distance / 1000,
    drivingMinutes: route.duration / 60,
    routeGeometry: route.geometry,
    source: SOURCE_LABEL,
  };
}
