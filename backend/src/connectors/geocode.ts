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

/**
 * Geocodes a Canadian address via NRCan's Geolocator API — free, keyless.
 * Verified live: GET https://geolocator.api.geo.ca/?q=<address>&keys=locate,geonames
 * Returns a flat JSON array, not GeoJSON. NRCan is retiring the older
 * geolocation service in favour of this one; this is the current one.
 */
export async function geocodeAddress(address: string): Promise<GeocodeResult> {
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
  if (!Array.isArray(results) || results.length === 0) {
    throw new Error(`No geocoding match for "${address}"`);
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
