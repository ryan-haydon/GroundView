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

/**
 * The Geolocator's "locate" candidates for a street address are NOT sorted
 * by relevance to the query — verified live with a real, existing address:
 * querying "38054 Third Avenue, Squamish, British Columbia" returned "Third
 * Avenue, Squamish, British Columbia" as the correct candidate, but buried
 * third in the array, behind "Hemlock Avenue, Squamish" (an unrelated
 * street) which the old first-non-intersection-result logic picked instead.
 * Extracts the street name (and locality, if given) from the query and
 * prefers a candidate whose own name matches on both, falling back to a
 * street-only match, then to the previous "first result" behaviour for
 * addresses with no exact match in the data at all.
 */
function extractQueryStreetAndLocality(address: string): { street: string; locality: string | null } {
  const parts = address.split(',').map((p) => p.trim());
  const street = (parts[0] ?? '').replace(/^\d+[a-zA-Z]?\s+/, '').trim().toLowerCase();
  const locality = parts.length > 1 ? parts[1].toLowerCase() : null;
  return { street, locality };
}

function candidateStreetAndLocality(name: string): { street: string; locality: string | null } {
  const parts = name.split(',').map((p) => p.trim());
  return { street: (parts[0] ?? '').toLowerCase(), locality: parts.length > 1 ? parts[1].toLowerCase() : null };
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

  // The API returns candidates unranked for our purposes — see
  // extractQueryStreetAndLocality's comment above. Prefer a street-level
  // "locate" hit over an intersection or a coarse place-name match, since the
  // whole point is resolving to one real parcel, not a neighbourhood centroid;
  // among those, prefer one whose own street name (and locality, if the query
  // gave one) actually matches what was searched for.
  const locateCandidates = results.filter((r) => r.key === 'locate' && r.category !== 'Intersection');
  const { street: queryStreet, locality: queryLocality } = extractQueryStreetAndLocality(address);

  const exactStreetAndLocality = queryStreet
    ? locateCandidates.find((r) => {
        const c = candidateStreetAndLocality(r.name);
        return c.street === queryStreet && (!queryLocality || c.locality === queryLocality);
      })
    : undefined;
  const exactStreetOnly = queryStreet
    ? locateCandidates.find((r) => candidateStreetAndLocality(r.name).street === queryStreet)
    : undefined;

  const best =
    exactStreetAndLocality ??
    exactStreetOnly ??
    locateCandidates[0] ??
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
