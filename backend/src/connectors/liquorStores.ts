import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import type { LiquorStoresResult, NearbyLiquorStore } from '../types.js';
import { parseCsvLine } from './schools.js';

const DATA_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../data/bc-liquor-stores.csv');
const SOURCE_LABEL = 'BC Liquor Distribution Branch — "BC Liquor Store Locations" (BC Data Catalogue), geocoded';

// Same radius as schools.ts/childcare.ts's RADIUS_KM — kept consistent
// across all three "Nearby Amenities" toggles, per explicit request.
const RADIUS_KM = 3;

interface LiquorStoreRecord {
  storeNumber: string;
  name: string;
  address: string;
  city: string;
  postalCode: string;
  phone: string | null;
  lat: number;
  lng: number;
}

function loadLiquorStores(): LiquorStoreRecord[] {
  const raw = readFileSync(DATA_PATH, 'utf-8').replace(/^﻿/, '');
  const lines = raw.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const header = parseCsvLine(lines[0]);
  const storeNumIdx = header.indexOf('STORE #');
  const nameIdx = header.indexOf('STORE NAME');
  const addrIdx = header.indexOf('ADDRESS');
  const cityIdx = header.indexOf('CITY');
  const postalIdx = header.indexOf('POSTAL CODE');
  const phoneIdx = header.indexOf('PHONE NUMBER');
  const latIdx = header.indexOf('LATITUDE');
  const lngIdx = header.indexOf('LONGITUDE');

  const records: LiquorStoreRecord[] = [];
  for (let i = 1; i < lines.length; i++) {
    const fields = parseCsvLine(lines[i]);
    const lat = Number(fields[latIdx]);
    const lng = Number(fields[lngIdx]);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;

    records.push({
      storeNumber: fields[storeNumIdx],
      name: fields[nameIdx],
      address: fields[addrIdx],
      city: fields[cityIdx],
      postalCode: fields[postalIdx],
      phone: fields[phoneIdx] || null,
      lat,
      lng,
    });
  }
  return records;
}

// Parsed once at module load, same pattern as schools.ts's SCHOOLS.
const LIQUOR_STORES = loadLiquorStores();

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
 * Real BC Liquor Store locations within RADIUS_KM of a point — see
 * LiquorStoresResult in types.ts for why this is bundled, geocoded-once
 * static data, not a live per-request call. Pure local computation (no
 * network call), so this is fast enough to sit in the main /api/property
 * fan-out alongside schools and nearbyPermits.
 */
export function findNearbyLiquorStores(lat: number, lng: number): LiquorStoresResult {
  const stores: NearbyLiquorStore[] = LIQUOR_STORES.map((s) => ({
    storeNumber: s.storeNumber,
    name: s.name,
    address: s.address,
    city: s.city,
    postalCode: s.postalCode,
    phone: s.phone,
    lat: s.lat,
    lng: s.lng,
    distanceKm: Math.round(haversineKm(lat, lng, s.lat, s.lng) * 10) / 10,
  }))
    .filter((s) => s.distanceKm <= RADIUS_KM)
    .sort((a, b) => a.distanceKm - b.distanceKm);

  return { available: true, stores, radiusKm: RADIUS_KM, source: SOURCE_LABEL };
}
