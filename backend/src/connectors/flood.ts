import type { FloodResult, FloodplainFeature } from '../types.js';

const FLOOD_WFS_BASE =
  'https://openmaps.gov.bc.ca/geo/pub/WHSE_BASEMAPPING.CWB_FLOODPLAINS_BC_AREA_SVW/ows';
const TYPE_NAME = 'pub:WHSE_BASEMAPPING.CWB_FLOODPLAINS_BC_AREA_SVW';
const SOURCE_LABEL = '"Mapped Floodplains in BC" — BC Data Catalogue / BC Geographic Warehouse';

// ~150m buffer around the point, longitude-corrected for latitude so the box
// stays roughly square instead of stretching near the poles (irrelevant at BC's
// latitude, but cheap to do correctly).
const BUFFER_DEG_LAT = 0.0014;

function bufferedBbox(lat: number, lng: number): [number, number, number, number] {
  const bufferLng = BUFFER_DEG_LAT / Math.cos((lat * Math.PI) / 180);
  return [lng - bufferLng, lat - BUFFER_DEG_LAT, lng + bufferLng, lat + BUFFER_DEG_LAT];
}

/**
 * Checks whether a point falls inside a designated BC floodplain study area.
 *
 * Verified live against openmaps.gov.bc.ca. Valid propertyName values were
 * confirmed via the service's own error response:
 *   FLOODPLAINS_BC_AREA_ID, FEATURE_CODE, FEATURE_NAME, DRAWING_NO, FILE_NO,
 *   DESIGNATION_DATE, FLOODPLAIN_NAME, FEATURE_AREA_SQM, FEATURE_LENGTH_M,
 *   GEOMETRY, OBJECTID, SE_ANNO_CAD_DATA
 *
 * IMPORTANT: this dataset only contains polygons for the ~130 areas where a
 * floodplain study exists province-wide — there is no "confirmed clear" layer
 * covering the rest of BC. An empty bbox query means "no study on file," not
 * "not flood-prone." Do not collapse that into a risk score — see FloodResult
 * in types.ts and the flood disclaimer shown in the UI.
 */
export async function checkFloodplain(lat: number, lng: number): Promise<FloodResult> {
  const [minLng, minLat, maxLng, maxLat] = bufferedBbox(lat, lng);

  const url = new URL(FLOOD_WFS_BASE);
  url.searchParams.set('service', 'WFS');
  url.searchParams.set('version', '2.0.0');
  url.searchParams.set('request', 'GetFeature');
  url.searchParams.set('typeName', TYPE_NAME);
  url.searchParams.set('outputFormat', 'json');
  url.searchParams.set('srsName', 'EPSG:4326');
  url.searchParams.set('bbox', `${minLng},${minLat},${maxLng},${maxLat},EPSG:4326`);
  url.searchParams.set('propertyName', 'FEATURE_NAME,FLOODPLAIN_NAME,DESIGNATION_DATE,GEOMETRY');

  let res: Response;
  try {
    res = await fetch(url.toString());
  } catch (err) {
    // Network failure is still "we don't know," not "not flooded."
    return { available: false, reason: 'BC floodplain service is unreachable', source: SOURCE_LABEL };
  }

  if (!res.ok) {
    return {
      available: false,
      reason: `BC floodplain service returned ${res.status}`,
      source: SOURCE_LABEL,
    };
  }

  const body = (await res.json()) as {
    features: Array<{ geometry: unknown; properties: Record<string, unknown> }>;
  };

  if (!body.features || body.features.length === 0) {
    return {
      available: false,
      reason: 'No floodplain study on file for this location',
      source: SOURCE_LABEL,
    };
  }

  const features: FloodplainFeature[] = body.features.map((f) => ({
    floodplainName: (f.properties?.FLOODPLAIN_NAME as string) ?? null,
    featureName: (f.properties?.FEATURE_NAME as string) ?? null,
    designationDate: (f.properties?.DESIGNATION_DATE as string) ?? null,
    geometry: (f.geometry as FloodplainFeature['geometry']) ?? null,
  }));

  return { available: true, inFloodplain: true, features, source: SOURCE_LABEL };
}
