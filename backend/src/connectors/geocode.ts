import type { GeocodeResult } from '../types.js';

const GEOLOCATOR_BASE = 'https://geolocator.api.geo.ca/';

export interface RawGeolocatorResult {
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

// A user's typed abbreviation, normalized to how NRCan's Geolocator spells
// street types out in full in its own candidate names — confirmed live this
// matters, not a defensive guess: geocoding "1200 Alberni St, Vancouver,
// BC" returns "Alberni Street, Vancouver, British Columbia" as a real
// candidate, but a plain-string comparison of "alberni st" against
// "alberni street" never recognized it as a match, so the correct
// candidate — sitting right there in the results — was skipped in favour
// of a wrong "Port Alberni" city-level match that happened to rank first.
const STREET_TYPE_EXPANSIONS: Record<string, string> = {
  ST: 'STREET',
  AVE: 'AVENUE',
  DR: 'DRIVE',
  BLVD: 'BOULEVARD',
  RD: 'ROAD',
  PL: 'PLACE',
  CRES: 'CRESCENT',
  LN: 'LANE',
  CT: 'COURT',
  TERR: 'TERRACE',
  HWY: 'HIGHWAY',
  SQ: 'SQUARE',
};

function normalizeStreetTypeWords(street: string): string {
  return street
    .split(' ')
    .map((word) => STREET_TYPE_EXPANSIONS[word.toUpperCase()] ?? word)
    .join(' ');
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
export function extractQueryStreetAndLocality(address: string): { street: string; locality: string | null } {
  const parts = address.split(',').map((p) => p.trim());
  const street = normalizeStreetTypeWords((parts[0] ?? '').replace(/^\d+[a-zA-Z]?\s+/, '').trim()).toLowerCase();
  const locality = parts.length > 1 ? parts[1].toLowerCase() : null;
  return { street, locality };
}

function candidateStreetAndLocality(name: string): { street: string; locality: string | null } {
  const parts = name.split(',').map((p) => p.trim());
  return {
    street: normalizeStreetTypeWords(parts[0] ?? '').toLowerCase(),
    locality: parts.length > 1 ? parts[1].toLowerCase() : null,
  };
}

/**
 * Extracted from geocodeAddress so the actual fix for the Squamish/Hemlock
 * Avenue bug (see this function's original doc comment, now above) —
 * preferring a candidate whose own street name (and locality, if given)
 * matches the query, over just taking the API's first result — is directly
 * testable against a deliberately-unordered candidate list, without a live
 * call. Never mutates or assumes the input is sorted.
 *
 * `exact: false` is a real, distinct signal from just "which candidate did
 * we pick" — confirmed live that NRCan's own search can return results for
 * a query and still not include a genuine match anywhere in them (Vancouver
 * numbered avenues: querying "West 61st Avenue" gets back 20+ *other*
 * "West Nth Avenue" streets, never 61st itself). `exact: false` is what
 * tells geocodeAddress it's about to hand back a low-confidence guess, so
 * it's worth cross-checking against a second geocoder before trusting it.
 */
export function pickBestGeolocatorCandidate(
  results: RawGeolocatorResult[],
  address: string,
): { candidate: RawGeolocatorResult; exact: boolean } {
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

  const exactMatch = exactStreetAndLocality ?? exactStreetOnly;
  if (exactMatch) return { candidate: exactMatch, exact: true };

  const fallback = locateCandidates[0] ?? results.find((r) => r.key === 'locate') ?? results[0];
  return { candidate: fallback, exact: false };
}

const PHOTON_BASE = 'https://photon.komoot.io/api/';
// Same BC bbox as autocomplete.ts's suggestion service — keeps a fallback
// geocode from resolving to a same-named street outside the province.
const PHOTON_BC_BBOX = '-139.06,48.30,-114.03,60.00';

interface PhotonFeature {
  properties: {
    housenumber?: string;
    street?: string;
    city?: string;
    state?: string;
    countrycode?: string;
    type?: string;
  };
  geometry: { type: string; coordinates: [number, number] };
}

/**
 * Fallback geocode via Photon (the same service autocomplete.ts already
 * uses for typeahead) — tried whenever NRCan's Geolocator can't produce a
 * confident answer: either it exhausted all 3 retries and came back empty
 * (NRCan's ~2-in-5 empty-result rate — see geocodeAddress's comment), or it
 * returned candidates but none was a genuine street match (see
 * pickBestGeolocatorCandidate's `exact` flag). `source` on the returned
 * result always says "Photon" when this path is used, never silently
 * presented as if it came from NRCan — the whole point of tracking source
 * per connector in this app is that a user can tell which service actually
 * answered.
 */
async function queryPhotonFallback(address: string): Promise<GeocodeResult | null> {
  const url = new URL(PHOTON_BASE);
  url.searchParams.set('q', address);
  url.searchParams.set('lang', 'en');
  url.searchParams.set('limit', '5');
  url.searchParams.set('bbox', PHOTON_BC_BBOX);

  let res: Response;
  try {
    res = await fetch(url.toString(), {
      headers: { 'User-Agent': 'GroundView-dev/0.1 (local development build)' },
    });
  } catch {
    return null;
  }
  if (!res.ok) return null;

  const body = (await res.json()) as { features?: PhotonFeature[] };
  const candidates = (body.features ?? []).filter(
    (f) => f.properties.countrycode === 'CA' && f.properties.housenumber && f.properties.street,
  );
  const { street: queryStreet } = extractQueryStreetAndLocality(address);
  const best =
    candidates.find((f) => f.properties.street?.toLowerCase() === queryStreet) ?? candidates[0];
  if (!best) return null;

  const [lng, lat] = best.geometry.coordinates;
  return {
    query: address,
    matchedName: [`${best.properties.housenumber} ${best.properties.street}`, best.properties.city, best.properties.state]
      .filter(Boolean)
      .join(', '),
    lat,
    lng,
    province: best.properties.state ?? null,
    category: best.properties.type === 'house' ? 'House' : (best.properties.type ?? null),
    source: 'Photon (fallback — NRCan Geolocator had no confident match for this address)',
  };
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
 * mitigation, not a fix. If all 3 retries still come back empty, this falls
 * through to queryPhotonFallback below rather than failing the whole
 * lookup — a second live geocoder, not just more retries against the first.
 *
 * A SECOND, DIFFERENT REAL BUG FOUND LIVE, NOT JUST THE ABOVE: NRCan
 * returning *some* candidates doesn't mean it returned a correct one.
 * Confirmed live, reproducibly, not flaky: geocoding "871 West 61st Avenue,
 * Vancouver, BC" returns 22 candidates and every one of them is a
 * *different* numbered avenue ("West 49th", "West 32nd", "West 7th", ...) —
 * "West 61st Avenue" itself never appears anywhere in the response, for
 * this query or for most other "West Nth Avenue" queries tried. NRCan's own
 * search appears to weight the specific ordinal number weakly and returns a
 * fairly arbitrary "West Nth Avenue" grab-bag instead. Photon, tested live
 * against the same address, resolves it exactly: a real house-number-level
 * point (1200 Alberni St's OSM building, in the 61st Avenue case a real
 * semi-detached house). So whenever pickBestGeolocatorCandidate reports
 * `exact: false` — meaning nothing in NRCan's own results actually matched
 * the requested street — this cross-checks with Photon and prefers ITS
 * answer when Photon found one, rather than trusting NRCan's best-available
 * guess. Only falls through to that guess when Photon has nothing either.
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
    const fallback = await queryPhotonFallback(address);
    if (fallback) return fallback;
    if (lastError) throw lastError;
    throw new Error(`No geocoding match for "${address}" after 3 attempts`);
  }

  // The API returns candidates unranked for our purposes — see
  // pickBestGeolocatorCandidate's comment above. Prefer a street-level
  // "locate" hit over an intersection or a coarse place-name match, since the
  // whole point is resolving to one real parcel, not a neighbourhood centroid;
  // among those, prefer one whose own street name (and locality, if the query
  // gave one) actually matches what was searched for.
  const picked = pickBestGeolocatorCandidate(results, address);

  if (!picked.exact) {
    const crossCheck = await queryPhotonFallback(address);
    if (crossCheck) return crossCheck;
  }

  return {
    query: address,
    matchedName: picked.candidate.name,
    lat: picked.candidate.lat,
    lng: picked.candidate.lng,
    province: picked.candidate.province,
    category: picked.candidate.category,
    source: 'NRCan Geolocator API',
  };
}
