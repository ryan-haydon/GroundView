import type { NearbyPermit, NearbyPermitsResult } from '../types.js';

// Same radius as schools.ts's amenity-scale distance and walkability.ts's
// walk-shed — real enough to be locally meaningful without pulling in
// unrelated blocks. Checked live before choosing: 500m/2yr around a quiet
// residential address (871 West 61st Ave) returns 50 permits, and around
// dense downtown Vancouver returns 633 — both real ranges, not overwhelming
// once capped and sorted (see PERMIT_CAP below).
const RADIUS_M = 500;
const WINDOW_YEARS = 2;
// Sorted by projectValue, not truncated by type — a value-based cap surfaces
// what's actually significant (new builds, big additions) without an
// arbitrary category exclusion that could hide a real demolition or infill
// permit sitting just under an arbitrary threshold.
const PERMIT_CAP = 12;

const SOURCE_LABEL = 'City of Vancouver Open Data Portal — "Issued Building Permits" (issued permits, not pending applications)';

/**
 * ISO cutoff date `windowYears` before `now` — pulled out of
 * findNearbyPermits so the window boundary is testable without a live call.
 */
export function permitCutoffDate(now: Date, windowYears: number): string {
  const cutoff = new Date(now);
  cutoff.setUTCFullYear(cutoff.getUTCFullYear() - windowYears);
  return cutoff.toISOString().slice(0, 10);
}

interface RawPermitRecord {
  permitnumber: string;
  issuedate: string;
  typeofwork: string;
  projectvalue: number;
  address: string;
  projectdescription: string | null;
  geo_point_2d: { lon: number; lat: number } | null;
}

/**
 * Vancouver: opendata.vancouver.ca, dataset "issued-building-permits",
 * queried the same way zoning.ts queries "zoning-districts-and-labels" — the
 * v2.1 explore API's `records` endpoint. `distance()` is the same real
 * geospatial predicate zoning.ts's `intersects()` sibling — confirmed live,
 * combinable with a date filter via AND. Sorted `projectvalue desc` and
 * capped server-side (`limit`), so the request itself returns exactly the
 * rows shown — no client-side re-sorting of a larger fetch. `total_count` in
 * the same response is the real, uncapped match count.
 */
async function lookupVancouver(lat: number, lng: number, now: Date): Promise<{ permits: NearbyPermit[]; totalCount: number }> {
  const cutoff = permitCutoffDate(now, WINDOW_YEARS);
  const url = new URL('https://opendata.vancouver.ca/api/explore/v2.1/catalog/datasets/issued-building-permits/records');
  url.searchParams.set('where', `distance(geo_point_2d, geom'POINT(${lng} ${lat})', ${RADIUS_M}m) AND issuedate>=date'${cutoff}'`);
  url.searchParams.set(
    'select',
    'permitnumber,issuedate,typeofwork,projectvalue,address,projectdescription,geo_point_2d',
  );
  url.searchParams.set('order_by', 'projectvalue desc');
  url.searchParams.set('limit', String(PERMIT_CAP));

  const res = await fetch(url.toString());
  if (!res.ok) throw new Error(`Vancouver building permits service returned ${res.status}`);
  const body = (await res.json()) as { total_count: number; results: RawPermitRecord[] };

  const permits: NearbyPermit[] = body.results
    .filter((r) => r.geo_point_2d)
    .map((r) => ({
      permitNumber: r.permitnumber,
      address: r.address,
      typeOfWork: r.typeofwork,
      projectValue: r.projectvalue,
      issueDate: r.issuedate,
      description: r.projectdescription ?? '',
      lat: r.geo_point_2d!.lat,
      lng: r.geo_point_2d!.lon,
    }));

  return { permits, totalCount: body.total_count };
}

// Same substring-exclusion reasoning as zoning.ts's MUNICIPALITIES — North
// and West Vancouver are separate cities, not part of the City of Vancouver.
function isVancouver(matchedName: string): boolean {
  return /vancouver/i.test(matchedName) && !/north vancouver|west vancouver/i.test(matchedName);
}

const OUT_OF_SCOPE_REASON = 'Nearby building permit data is only available for Vancouver so far';

/**
 * Recently issued building permits near a point, scoped to Vancouver only —
 * see NearbyPermitsResult in types.ts for the "issued, not pending" framing
 * and why this is a per-municipality connector, same limitation as zoning.
 */
export async function findNearbyPermits(matchedName: string, lat: number, lng: number): Promise<NearbyPermitsResult> {
  if (!isVancouver(matchedName)) {
    return { available: false, reason: OUT_OF_SCOPE_REASON, source: SOURCE_LABEL };
  }

  try {
    const { permits, totalCount } = await lookupVancouver(lat, lng, new Date());
    return {
      available: true,
      municipality: 'Vancouver',
      permits,
      totalCount,
      radiusM: RADIUS_M,
      windowYears: WINDOW_YEARS,
      source: SOURCE_LABEL,
    };
  } catch (err) {
    return {
      available: false,
      reason: err instanceof Error ? err.message : 'Vancouver building permits service is unavailable',
      source: SOURCE_LABEL,
    };
  }
}
