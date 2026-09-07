import type { CrimeOverlayFeature, CrimeOverlayResult } from '../types.js';
import { CMA_BOUNDARY_QUERY_URL, CMA_PUID_TO_CSI_MEMBER, CSI_PRODUCT_ID, CSI_STATISTIC_MEMBER, fetchSeriesBatch } from './crime.js';

const SOURCE_LABEL = 'Statistics Canada, table 35-10-0026 (Crime Severity Index) + CMA cartographic boundaries';

// This is a province-scale visual overlay, not a precise boundary check —
// server-side generalization (Esri's `maxAllowableOffset`, in the units of
// `outSR`) trades a little shape fidelity for a lot less data. Verified
// live: ungeneralized, the 7 CMA polygons (Vancouver's especially, a sprawl
// of many municipalities) came back at ~1.4MB; at 0.002 degrees (~200m at
// this latitude) it's ~57KB, with no visible loss at the zoom levels this
// overlay is actually viewed at.
const GENERALIZATION_DEGREES = 0.002;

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

/**
 * All 7 BC CMAs this app has Crime Severity Index data for, as GeoJSON
 * polygons carrying their own CSI value — feeds the "Show crime overlay"
 * map toggle. Reuses the same CMA-boundary service and CSI table/member map
 * as the per-property crime connector (crime.ts), just fetching all 7 at
 * once with geometry instead of one at a time via point-in-polygon.
 */
export async function getCrimeOverlay(): Promise<CrimeOverlayResult> {
  if (cache && Date.now() - cache.fetchedAt < CACHE_TTL_MS) return cache.data;

  try {
    const puids = Object.keys(CMA_PUID_TO_CSI_MEMBER);
    const url = new URL(CMA_BOUNDARY_QUERY_URL);
    url.searchParams.set('where', `CMAPUID IN (${puids.map((p) => `'${p}'`).join(',')})`);
    url.searchParams.set('outFields', 'CMANAME,CMAPUID');
    url.searchParams.set('outSR', '4326');
    url.searchParams.set('maxAllowableOffset', String(GENERALIZATION_DEGREES));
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

    const result: CrimeOverlayResult = { available: true, features, source: SOURCE_LABEL };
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
