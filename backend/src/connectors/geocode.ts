import type { GeocodeResult } from '../types.js';

const GEOLOCATOR_BASE = 'https://geolocator.api.geo.ca/';

interface RawGeolocatorResult {
  key: string;
  name: string;
  province: string | null;
  category: string | null;
  lat: number;
  lng: number;
  bbox: [number, number, number, number] | null;
  tag: string[];
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function queryGeolocator(address: string): Promise<RawGeolocatorResult[]> {
  const url = new URL(GEOLOCATOR_BASE);
  url.searchParams.set('q', address);
  url.searchParams.set('lang', 'en');
  // "locate" covers street addresses/intersections; "geonames" is a fallback
  // for place names if the address itself doesn't resolve.
  url.searchParams.set('keys', 'locate,geonames');

  const res = await fetch(url.toString());
  if (!res.ok) {
    throw new Error(`Geolocator API returned ${res.status}`);
  }

  const results = (await res.json()) as RawGeolocatorResult[];
  return Array.isArray(results) ? results : [];
}

/**
 * Geocodes a Canadian address via NRCan's Geolocator API — free, keyless.
 * Verified live: GET https://geolocator.api.geo.ca/?q=<address>&keys=locate,geonames
 * Returns a flat JSON array, not GeoJSON. NRCan is retiring the older
 * geolocation service in favour of this one; this is the current one.
 *
 * OBSERVED IN TESTING, NOT A RARE EDGE CASE: querying the exact same known-
 * good address back to back returned empty results roughly 2 of 5 times,
 * with no error status or rate-limit response — the API just silently
 * returns []. Under sustained rapid-fire requests (as in load testing this
 * connector) it also returned real 5xx errors, not just empty arrays.
 * Retrying up to 3 times with backoff — on *either* failure mode — is a
 * mitigation, not a fix. This is a real reliability gap in a free
 * government service: before this goes near production, evaluate a
 * fallback geocoder (e.g. the BC-scoped alternatives noted in the design
 * brief) rather than trusting retries alone to cover it.
 */
export async function geocodeAddress(address: string): Promise<GeocodeResult> {
  let results: RawGeolocatorResult[] = [];
  let lastError: unknown;
  const delaysMs = [0, 400, 900];

  for (const delay of delaysMs) {
    if (delay > 0) await sleep(delay);
    try {
      results = await queryGeolocator(address);
      lastError = undefined;
      if (results.length > 0) break;
    } catch (err) {
      lastError = err;
    }
  }

  if (results.length === 0) {
    if (lastError) throw lastError;
    throw new Error(`No geocoding match for "${address}" after 3 attempts`);
  }

  // The API returns candidates unranked for our purposes. Prefer a street-level
  // "locate" hit over an intersection or a coarse place-name match, since the
  // whole point is resolving to one real parcel, not a neighbourhood centroid.
  const best =
    results.find((r) => r.key === 'locate' && r.category !== 'Intersection') ??
    results.find((r) => r.key === 'locate') ??
    results[0];

  return {
    query: address,
    matchedName: best.name,
    lat: best.lat,
    lng: best.lng,
    province: best.province,
    category: best.category,
    source: 'NRCan Geolocator API',
  };
}
