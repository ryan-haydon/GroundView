import type { CrimeResult } from '../types.js';

export const CMA_BOUNDARY_QUERY_URL =
  'https://geo.statcan.gc.ca/geo_wa/rest/services/2021/Cartographic_boundary_files/MapServer/6/query';
export const WDS_SERIES_INFO_URL = 'https://www150.statcan.gc.ca/t1/wds/rest/getSeriesInfoFromCubePidCoord';
export const WDS_DATA_URL = 'https://www150.statcan.gc.ca/t1/wds/rest/getDataFromVectorsAndLatestNPeriods';

export const CSI_PRODUCT_ID = 35100026; // "Crime severity index and weighted clearance rates..."
export const CSI_STATISTIC_MEMBER = 1; // confirmed via getCubeMetadata: 1 = "Crime severity index" (overall)

const RATE_PRODUCT_ID = 35100177; // "Incident-based crime statistics, by detailed violations..."
const RATE_VIOLATIONS_TOTAL_MEMBER = 1; // "Total, all violations"
const RATE_STATISTIC_MEMBER = 2; // "Rate per 100,000 population" — raw, unweighted

const SOURCE_LABEL = 'Statistics Canada, tables 35-10-0026 and 35-10-0177';

// CMAPUID (from the boundary layer, below) -> Geography memberId. Confirmed
// live that this is NOT the same memberId across StatCan tables even for the
// identical CMA — e.g. Kamloops is memberId 54 in the CSI table but 55 in
// the incident-rate table. Two separate maps, keyed by the same real-world
// CMAPUID so the "which CMAs do we support" list only needs to be edited once.
export const CMA_PUID_TO_CSI_MEMBER: Record<string, number> = {
  '59915': 48, // Kelowna
  '59925': 54, // Kamloops
  '59930': 55, // Chilliwack
  '59932': 39, // Abbotsford-Mission
  '59933': 37, // Vancouver
  '59935': 38, // Victoria
  '59938': 56, // Nanaimo
};
const CMA_PUID_TO_RATE_MEMBER: Record<string, number> = {
  '59915': 48, // Kelowna
  '59925': 55, // Kamloops
  '59930': 56, // Chilliwack
  '59932': 39, // Abbotsford-Mission
  '59933': 37, // Vancouver
  '59935': 38, // Victoria
  '59938': 57, // Nanaimo
};
export const BC_PROVINCIAL_CSI_MEMBER = 36;
const BC_PROVINCIAL_RATE_MEMBER = 36;

interface CmaMatch {
  name: string;
  puid: string;
}

/**
 * Point-in-polygon lookup against StatCan's own CMA boundary MapServer —
 * verified live. This is the piece that makes StatCan tables (normally
 * queried by named geography, not by coordinate) usable from a lat/lng at
 * all: geocode a point, find which Census Metropolitan Area (if any) it
 * falls in, then look up that CMA's statistics.
 */
async function findCmaAtPoint(lat: number, lng: number): Promise<CmaMatch | null> {
  const url = new URL(CMA_BOUNDARY_QUERY_URL);
  url.searchParams.set('geometry', `${lng},${lat}`);
  url.searchParams.set('geometryType', 'esriGeometryPoint');
  url.searchParams.set('inSR', '4326');
  url.searchParams.set('spatialRel', 'esriSpatialRelIntersects');
  url.searchParams.set('outFields', 'CMANAME,CMAPUID');
  url.searchParams.set('f', 'json');

  const res = await fetch(url.toString());
  if (!res.ok) throw new Error(`StatCan CMA boundary service returned ${res.status}`);

  const body = (await res.json()) as {
    features?: Array<{ attributes: { CMANAME: string; CMAPUID: string } }>;
  };
  const feature = body.features?.[0];
  return feature ? { name: feature.attributes.CMANAME, puid: feature.attributes.CMAPUID } : null;
}

export interface SeriesPoint {
  value: number;
  year: number;
  priorValue: number | null;
}

/**
 * Resolves a (productId, ...dimensionMembers) coordinate to a vector, then
 * fetches its latest two points. Two HTTP calls per series, not one — WDS
 * doesn't support "give me the latest value for this coordinate" directly,
 * only "resolve this coordinate to a vector" and "give me data for this
 * vector." `members` is padded to WDS's fixed 10-slot coordinate format.
 */
export async function fetchSeries(productId: number, members: number[]): Promise<SeriesPoint> {
  const coordinate = [...members, ...Array(10 - members.length).fill(0)].join('.');

  const infoRes = await fetch(WDS_SERIES_INFO_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify([{ productId, coordinate }]),
  });
  if (!infoRes.ok) throw new Error(`StatCan WDS series lookup returned ${infoRes.status}`);
  const infoBody = (await infoRes.json()) as Array<{ object?: { vectorId?: number } }>;
  const vectorId = infoBody[0]?.object?.vectorId;
  if (!vectorId) throw new Error(`No series found for product ${productId}, coordinate ${coordinate}`);

  const dataRes = await fetch(WDS_DATA_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify([{ vectorId, latestN: 2 }]),
  });
  if (!dataRes.ok) throw new Error(`StatCan WDS data fetch returned ${dataRes.status}`);
  const dataBody = (await dataRes.json()) as Array<{
    object?: { vectorDataPoint?: Array<{ refPer: string; value: number }> };
  }>;
  const points = dataBody[0]?.object?.vectorDataPoint ?? [];
  const latest = points[points.length - 1];
  if (!latest) throw new Error(`No data points returned for product ${productId}, coordinate ${coordinate}`);
  const prior = points.length > 1 ? points[points.length - 2] : null;

  return {
    value: latest.value,
    year: new Date(latest.refPer).getUTCFullYear(),
    priorValue: prior ? prior.value : null,
  };
}

/**
 * Same two-step resolve-then-fetch as `fetchSeries`, but for many
 * coordinates on the SAME product at once, as two batched WDS calls instead
 * of N pairs of calls. WDS's own request bodies are arrays specifically to
 * support this.
 *
 * TWO REAL BUGS, FOUND AND FIXED building the crime overlay (7 CMAs' CSI
 * values fetched at once):
 *
 * 1. Firing `fetchSeries` for all 7 via `Promise.all` — 7 concurrent bursts
 *    of 2 HTTP calls each — got a `430` from StatCan's WDS every time,
 *    confirmed reproducible. Fixed by batching into one pair of calls.
 * 2. Naively zipping the batched response back to the request BY ARRAY
 *    INDEX silently produced wrong values for every CMA except the one that
 *    happened to already be first — confirmed live: WDS does NOT preserve
 *    request order once enough items are batched. Sending coordinates for
 *    member IDs [48, 54, 55, 39, 37, 38, 56] (in that order) came back
 *    re-sorted as [37, 38, 39, 48, 54, 55, 56] — ascending numeric order,
 *    not request order. A 3-item test done earlier happened to already be
 *    in ascending order, which is why this looked order-preserving until
 *    tested with the real 7-item batch. Fixed by matching each result back
 *    to its request using the `coordinate` / `vectorId` fields WDS echoes
 *    in every response object, never by position.
 */
// Extracted from fetchSeriesBatch so the actual fix for bug #2 (see that
// function's doc comment) — matching each response back to its request by
// the `coordinate` WDS echoes, never by array position — is directly
// testable against a deliberately-reordered response, without a live call.
export function matchVectorIdsToCoordinates(
  coordinates: string[],
  infoBody: Array<{ object?: { coordinate?: string; vectorId?: number } }>,
): number[] {
  const vectorIdByCoordinate = new Map<string, number>();
  for (const entry of infoBody) {
    if (entry.object?.coordinate && entry.object?.vectorId) {
      vectorIdByCoordinate.set(entry.object.coordinate, entry.object.vectorId);
    }
  }
  return coordinates.map((coordinate) => {
    const vectorId = vectorIdByCoordinate.get(coordinate);
    if (!vectorId) throw new Error(`No series found for coordinate ${coordinate}`);
    return vectorId;
  });
}

// Same reasoning as matchVectorIdsToCoordinates above, one step later in the
// pipeline: matches each vectorDataPoint response back to its vectorId, not
// its position in the response array.
export function matchPointsToVectorIds(
  vectorIds: number[],
  dataBody: Array<{ object?: { vectorId?: number; vectorDataPoint?: Array<{ refPer: string; value: number }> } }>,
): SeriesPoint[] {
  const pointsByVectorId = new Map<number, Array<{ refPer: string; value: number }>>();
  for (const entry of dataBody) {
    if (entry.object?.vectorId != null) {
      pointsByVectorId.set(entry.object.vectorId, entry.object.vectorDataPoint ?? []);
    }
  }
  return vectorIds.map((vectorId) => {
    const points = pointsByVectorId.get(vectorId) ?? [];
    const latest = points[points.length - 1];
    if (!latest) throw new Error(`No data points returned for vectorId ${vectorId}`);
    const prior = points.length > 1 ? points[points.length - 2] : null;
    return {
      value: latest.value,
      year: new Date(latest.refPer).getUTCFullYear(),
      priorValue: prior ? prior.value : null,
    };
  });
}

export async function fetchSeriesBatch(productId: number, memberSets: number[][]): Promise<SeriesPoint[]> {
  const coordinates = memberSets.map((members) => [...members, ...Array(10 - members.length).fill(0)].join('.'));

  const infoRes = await fetch(WDS_SERIES_INFO_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(coordinates.map((coordinate) => ({ productId, coordinate }))),
  });
  if (!infoRes.ok) throw new Error(`StatCan WDS series lookup returned ${infoRes.status}`);
  const infoBody = (await infoRes.json()) as Array<{ object?: { coordinate?: string; vectorId?: number } }>;
  const vectorIds = matchVectorIdsToCoordinates(coordinates, infoBody);

  const dataRes = await fetch(WDS_DATA_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(vectorIds.map((vectorId) => ({ vectorId, latestN: 2 }))),
  });
  if (!dataRes.ok) throw new Error(`StatCan WDS data fetch returned ${dataRes.status}`);
  const dataBody = (await dataRes.json()) as Array<{
    object?: { vectorId?: number; vectorDataPoint?: Array<{ refPer: string; value: number }> };
  }>;

  return matchPointsToVectorIds(vectorIds, dataBody);
}

/**
 * Crime data for a point: find its Census Metropolitan Area (if any), then
 * fetch two REAL, separate StatCan statistics for that geography — not one
 * number pretending to cover both angles:
 *
 *  - Crime Severity Index (table 35-10-0026): despite the name, this is
 *    already "a weighted volume measure of crime" per StatCan's own
 *    methodology docs — count of each offence type × a severity weight,
 *    summed and per-capita normalized. It is NOT severity-only; more
 *    incidents of a given type does raise it. But it blends volume and
 *    severity into one number, so two very different situations (lots of
 *    minor crime vs. a few severe incidents) can land on the same value.
 *  - Incident rate (table 35-10-0177, "Total, all violations", rate per
 *    100,000 population): the plain, UNWEIGHTED frequency figure, for
 *    exactly the cases where the blended CSI number alone isn't enough.
 *
 * Falls back to the BC provincial figures for the ~most of the province
 * that isn't in one of the 7 CMAs these tables name — a real number either
 * way, so `available: false` is reserved for actual query failures, not
 * sparse coverage (see CrimeResult in types.ts). Both series are fetched
 * together and the whole result fails if either does, rather than showing
 * one number with the other silently missing.
 */
export async function checkCrimeSeverity(lat: number, lng: number): Promise<CrimeResult> {
  try {
    const cma = await findCmaAtPoint(lat, lng);

    const csiMemberId = cma ? CMA_PUID_TO_CSI_MEMBER[cma.puid] : undefined;
    const rateMemberId = cma ? CMA_PUID_TO_RATE_MEMBER[cma.puid] : undefined;
    const isProvincialFallback = !csiMemberId || !rateMemberId;
    const geographyName = !isProvincialFallback && cma ? cma.name : 'British Columbia';

    const [csi, rate] = await Promise.all([
      fetchSeries(CSI_PRODUCT_ID, [csiMemberId ?? BC_PROVINCIAL_CSI_MEMBER, CSI_STATISTIC_MEMBER]),
      fetchSeries(RATE_PRODUCT_ID, [
        rateMemberId ?? BC_PROVINCIAL_RATE_MEMBER,
        RATE_VIOLATIONS_TOTAL_MEMBER,
        RATE_STATISTIC_MEMBER,
      ]),
    ]);

    return {
      available: true,
      severityIndex: csi.value,
      severityIndexPriorValue: csi.priorValue,
      ratePer100k: rate.value,
      ratePer100kPriorValue: rate.priorValue,
      year: csi.year,
      geographyName,
      isProvincialFallback,
      source: SOURCE_LABEL,
    };
  } catch (err) {
    return {
      available: false,
      reason: err instanceof Error ? err.message : 'Crime data is unavailable',
      source: SOURCE_LABEL,
    };
  }
}
