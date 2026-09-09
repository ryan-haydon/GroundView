import type { NearbyPermit, NearbyPermitsResult } from '../types.js';

// Same radius as schools.ts's amenity-scale distance and walkability.ts's
// walk-shed — real enough to be locally meaningful without pulling in
// unrelated blocks. Checked live before choosing: 500m/2yr around a quiet
// residential address (871 West 61st Ave) returns 50 permits, and around
// dense downtown Vancouver returns 633 — both real ranges, not overwhelming
// once capped and sorted (see PERMIT_CAP below).
const RADIUS_M = 500;
const WINDOW_YEARS = 2;
// Which 12 make the cut is decided by projectValue, not typeofwork — a
// value-based cap surfaces what's actually significant (new builds, big
// additions) without an arbitrary category exclusion that could hide a real
// demolition or infill permit sitting just under an arbitrary threshold.
// The list is then displayed most-recent-first (see sortByIssueDateDesc) —
// selection and display order are deliberately different criteria.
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

// Most recent first — per explicit request, the "Recent building permits"
// list reads top-to-bottom by how new each permit is, not by how large it
// is (that's still what decides WHICH 12 make the cut in the first place;
// see lookupVancouver's `order_by=projectvalue desc` request). `issueDate`
// is a plain `YYYY-MM-DD` string straight from the source, so a lexical
// compare sorts it correctly with no Date parsing needed. Pulled out as its
// own function so this ordering is testable without a live call.
export function sortByIssueDateDesc(permits: NearbyPermit[]): NearbyPermit[] {
  return [...permits].sort((a, b) => (a.issueDate < b.issueDate ? 1 : a.issueDate > b.issueDate ? -1 : 0));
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
 * combinable with a date filter via AND. Which 12 make the cut is decided
 * server-side by `order_by=projectvalue desc` (see PERMIT_CAP) — that
 * request also caps the row count, so no larger fetch happens client-side.
 * Those 12 are then re-sorted by `sortByIssueDateDesc` before being
 * returned, so the list itself reads most-recent-first — selection and
 * display order are deliberately different criteria. `total_count` in the
 * same response is the real, uncapped match count.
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

  return { permits: sortByIssueDateDesc(permits), totalCount: body.total_count };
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
