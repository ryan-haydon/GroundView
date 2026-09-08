import type { CrimeOverlayFeature, CrimeOverlayProvincial, CrimeOverlayResult } from '../types.js';
import {
  BC_PROVINCIAL_CSI_MEMBER,
  CMA_BOUNDARY_QUERY_URL,
  CMA_PUID_TO_CSI_MEMBER,
  CSI_PRODUCT_ID,
  CSI_STATISTIC_MEMBER,
  fetchSeries,
  fetchSeriesBatch,
} from './crime.js';

const PROVINCE_BOUNDARY_QUERY_URL =
  'https://geo.statcan.gc.ca/geo_wa/rest/services/2021/Cartographic_boundary_files/MapServer/0/query';
const BC_PRUID = '59';

const SOURCE_LABEL = 'Statistics Canada, table 35-10-0026 (Crime Severity Index) + cartographic boundaries';

// This is a province-scale visual overlay, not a precise boundary check —
// server-side generalization (Esri's `maxAllowableOffset`, in the units of
// `outSR`) trades a little shape fidelity for a lot less data. Verified
// live: ungeneralized, the 7 CMA polygons (Vancouver's especially, a sprawl
// of many municipalities) came back at ~1.4MB; at 0.002 degrees (~200m at
// this latitude) it's ~57KB, with no visible loss at the zoom levels this
// overlay is actually viewed at.
const CMA_GENERALIZATION_DEGREES = 0.002;

// BC's own boundary doesn't respond the same way: it's ~28,000 rings
// (mostly tiny coastal islands), and `maxAllowableOffset` only thins
// vertices WITHIN each ring — it can't drop whole rings, so even heavy
// generalization (tested up to 0.1 degrees, ~11km) barely shrank it below
// ~1.8MB. The actual size driver is ring COUNT, not vertex density. Fixed
// by keeping only the largest rings by area (mainland, Vancouver Island,
// Haida Gwaii, etc.) — verified live that the top 30 rings already cover
// 99.4% of BC's total land area at ~7,600 points combined, vs. 28,000+
// rings for the full coastline. This drops thousands of small islands from
// the drawn OUTLINE only; the CSI number shown is province-wide regardless.
const PROVINCE_GENERALIZATION_DEGREES = 0.005;
const PROVINCE_MAX_RINGS = 30;

// CSI only updates ~yearly, so there's no reason to re-hit StatCan (a
// boundary query plus 7 separate WDS series lookups) every time a user
// toggles the overlay on. A single process-lifetime cache is enough for
// this app's scale.
let cache: { data: CrimeOverlayResult; fetchedAt: number } | null = null;
const CACHE_TTL_MS = 60 * 60 * 1000;

interface CmaBoundaryFeature {
  attributes: { CMANAME: string; CMAPUID: string };
  geometry?: { rings: number[][][] };
}

export function ringArea(ring: number[][]): number {
  let area = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    area += ring[i][0] * ring[i + 1][1] - ring[i + 1][0] * ring[i][1];
  }
  return Math.abs(area / 2);
}

// Verified live: the top 30 rings by area already cover 99.4% of BC's land
// area — see PROVINCE_MAX_RINGS's comment above. Extracted from
// fetchProvinceBoundary so the selection itself (sort by real shoelace
// area, not ring order or point count) is testable without a live query.
export function selectLargestRings(rings: number[][][], maxRings: number): number[][][] {
  return rings
    .map((ring) => ({ ring, area: ringArea(ring) }))
    .sort((a, b) => b.area - a.area)
    .slice(0, maxRings)
    .map((r) => r.ring);
}

/**
 * BC's boundary, trimmed to its largest landmasses — see
 * PROVINCE_GENERALIZATION_DEGREES's comment above for why a straightforward
 * generalized fetch doesn't work here the way it did for the CMA polygons.
 */
async function fetchProvinceBoundary(): Promise<{ type: 'Polygon'; coordinates: number[][][] }> {
  const url = new URL(PROVINCE_BOUNDARY_QUERY_URL);
  url.searchParams.set('where', `PRUID='${BC_PRUID}'`);
  url.searchParams.set('outFields', 'PRUID');
  url.searchParams.set('outSR', '4326');
  url.searchParams.set('maxAllowableOffset', String(PROVINCE_GENERALIZATION_DEGREES));
  url.searchParams.set('f', 'json');

  const res = await fetch(url.toString());
  if (!res.ok) throw new Error(`StatCan province boundary service returned ${res.status}`);

  const body = (await res.json()) as { features?: Array<{ geometry?: { rings: number[][][] } }> };
  const rings = body.features?.[0]?.geometry?.rings;
  if (!rings || rings.length === 0) throw new Error('No BC boundary returned');

  const largestRings = selectLargestRings(rings, PROVINCE_MAX_RINGS);

  return { type: 'Polygon', coordinates: largestRings };
}

/**
 * All 7 BC CMAs this app has Crime Severity Index data for, as GeoJSON
 * polygons carrying their own CSI value, PLUS a background polygon for the
 * rest of the province shaded with the single province-wide CSI figure —
 * feeds the "Show crime overlay" map toggle. Reuses the same CMA-boundary
 * service and CSI table/member map as the per-property crime connector
 * (crime.ts), just fetching all 7 at once with geometry instead of one at a
 * time via point-in-polygon.
 *
 * The provincial background is fetched independently and allowed to fail on
 * its own — if StatCan's provincial boundary layer has a bad day, the 7 CMA
 * polygons (the more precise, more useful part of this overlay) still come
 * back rather than failing the whole thing for one extra layer.
 */
export async function getCrimeOverlay(): Promise<CrimeOverlayResult> {
  if (cache && Date.now() - cache.fetchedAt < CACHE_TTL_MS) return cache.data;

  try {
    const puids = Object.keys(CMA_PUID_TO_CSI_MEMBER);
    const url = new URL(CMA_BOUNDARY_QUERY_URL);
    url.searchParams.set('where', `CMAPUID IN (${puids.map((p) => `'${p}'`).join(',')})`);
    url.searchParams.set('outFields', 'CMANAME,CMAPUID');
    url.searchParams.set('outSR', '4326');
    url.searchParams.set('maxAllowableOffset', String(CMA_GENERALIZATION_DEGREES));
    url.searchParams.set('f', 'json');

    const res = await fetch(url.toString());
    if (!res.ok) throw new Error(`StatCan CMA boundary service returned ${res.status}`);

    const body = (await res.json()) as { features?: CmaBoundaryFeature[] };
    const boundaryFeatures = (body.features ?? []).filter((f) => f.geometry?.rings?.length);
    if (boundaryFeatures.length === 0) throw new Error('No CMA boundaries returned');

    // Batched into one pair of WDS calls, not one pair per CMA — see
    // fetchSeriesBatch's comment in crime.ts for the concurrent-requests bug
    // this fixes.
    const memberSets = boundaryFeatures.map((f) => [CMA_PUID_TO_CSI_MEMBER[f.attributes.CMAPUID], CSI_STATISTIC_MEMBER]);
    const seriesResults = await fetchSeriesBatch(CSI_PRODUCT_ID, memberSets);
    const csiByPuid = new Map(boundaryFeatures.map((f, i) => [f.attributes.CMAPUID, seriesResults[i]]));

    const features: CrimeOverlayFeature[] = boundaryFeatures.map((f) => {
      const csi = csiByPuid.get(f.attributes.CMAPUID)!;
      return {
        cmaName: f.attributes.CMANAME,
        severityIndex: csi.value,
        year: csi.year,
        // Esri "rings" are structurally the same nesting as GeoJSON Polygon
        // "coordinates" — no reprojection needed since outSR was set to 4326.
        geometry: { type: 'Polygon', coordinates: f.geometry!.rings },
      };
    });

    let provincial: CrimeOverlayProvincial | null = null;
    try {
      const [geometry, csi] = await Promise.all([
        fetchProvinceBoundary(),
        fetchSeries(CSI_PRODUCT_ID, [BC_PROVINCIAL_CSI_MEMBER, CSI_STATISTIC_MEMBER]),
      ]);
      provincial = { severityIndex: csi.value, year: csi.year, geometry };
    } catch {
      // Non-fatal — see this function's doc comment.
    }

    const result: CrimeOverlayResult = { available: true, features, provincial, source: SOURCE_LABEL };
    cache = { data: result, fetchedAt: Date.now() };
    return result;
  } catch (err) {
    return {
      available: false,
      reason: err instanceof Error ? err.message : 'Crime overlay is unavailable',
      source: SOURCE_LABEL,
    };
  }
}
