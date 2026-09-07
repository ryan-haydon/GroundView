import type { FloodResult, FloodplainFeature } from '../types.js';

const FLOOD_WFS_BASE =
  'https://openmaps.gov.bc.ca/geo/pub/WHSE_BASEMAPPING.CWB_FLOODPLAINS_BC_AREA_SVW/ows';
const TYPE_NAME = 'pub:WHSE_BASEMAPPING.CWB_FLOODPLAINS_BC_AREA_SVW';
const SOURCE_LABEL = '"Mapped Floodplains in BC" — BC Data Catalogue / BC Geographic Warehouse';

// ~500m buffer around the point, longitude-corrected for latitude so the box
// stays roughly square instead of stretching near the poles (irrelevant at BC's
// latitude, but cheap to do correctly).
//
// This is wider than a "does this exact parcel touch a floodplain" check
// would ideally use — 500m exists specifically to compensate for a real
// geocoding-precision gap, not to be generous about matching. NRCan's
// Geolocator sometimes resolves a full street address to a STREET CENTROID
// rather than the actual house point (confirmed live: "1531 Central Avenue,
// Grand Forks, BC" geocodes to a point ~1.3km from Photon's exact
// house-level match for the same address, category "Street" not a precise
// interpolation). At the original 150m buffer, that gap made a real,
// confirmed floodplain match invisible. Tested empirically at 150/300/500m
// before picking this — 500m is what it took to close that specific gap
// without reintroducing false positives at any of the confirmed non-matches
// (Penticton, Coquitlam). It's a compensation for a known geocoder
// limitation, not a rigorous fix — a very long street's centroid could
// still be much further than 500m from a specific house.
const BUFFER_DEG_LAT = 0.0045;

function bufferPolygonWkt(lat: number, lng: number): string {
  const bufferLng = BUFFER_DEG_LAT / Math.cos((lat * Math.PI) / 180);
  const minLng = lng - bufferLng;
  const maxLng = lng + bufferLng;
  const minLat = lat - BUFFER_DEG_LAT;
  const maxLat = lat + BUFFER_DEG_LAT;
  return `POLYGON((${minLng} ${minLat}, ${maxLng} ${minLat}, ${maxLng} ${maxLat}, ${minLng} ${maxLat}, ${minLng} ${minLat}))`;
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
 * REAL BUG, FOUND AND FIXED: this originally filtered with a plain WFS
 * `bbox` parameter, which matches on the FEATURE'S bounding box overlapping
 * the query box — not on whether the feature's actual shape does. Several of
 * these floodplain polygons are long, thin, river-following shapes (one
 * "Okanagan River" polygon has a 57km x 13km bounding box), so a query point
 * many km from the actual river could still "match" on bbox alone. Caught
 * live: 101 Main Street, Penticton reported `available: true`, but the
 * matched polygon's shape doesn't come anywhere near it — confirmed by
 * testing true geometric intersection at that exact point, which returns
 * zero features. Fixed by filtering with `INTERSECTS(GEOMETRY, <buffer
 * polygon>)` via CQL instead of `bbox` — real polygon-vs-polygon
 * intersection, not bounding-box overlap.
 *
 * IMPORTANT: this dataset only contains polygons for the ~130 areas where a
 * floodplain study exists province-wide — there is no "confirmed clear" layer
 * covering the rest of BC. An empty result means "no study on file," not
 * "not flood-prone." Do not collapse that into a risk score — see FloodResult
 * in types.ts and the flood disclaimer shown in the UI.
 */
export async function checkFloodplain(lat: number, lng: number): Promise<FloodResult> {
  const bufferWkt = bufferPolygonWkt(lat, lng);

  const url = new URL(FLOOD_WFS_BASE);
  url.searchParams.set('service', 'WFS');
  url.searchParams.set('version', '2.0.0');
  url.searchParams.set('request', 'GetFeature');
  url.searchParams.set('typeName', TYPE_NAME);
  url.searchParams.set('outputFormat', 'json');
  url.searchParams.set('srsName', 'EPSG:4326');
  url.searchParams.set('cql_filter', `INTERSECTS(GEOMETRY,SRID=4326;${bufferWkt})`);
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
