import type { WildfireResult, FireDangerClass } from '../types.js';

const WILDFIRE_WFS_BASE = 'https://cwfis.cfs.nrcan.gc.ca/geoserver/public/wfs';
const TYPE_NAME = 'public:fdr_current_shp';
const SOURCE_LABEL = 'Canadian Wildland Fire Information System (CWFIS) — daily Fire Danger Rating';

// Confirmed via the layer's own GetLegendGraphic response — do not assume
// 0 means "no data." It means Low.
const DANGER_CLASSES: readonly FireDangerClass[] = ['Low', 'Moderate', 'High', 'Very High', 'Extreme'];

const BUFFER_DEG_LAT = 0.0014;

function bufferedBbox(lat: number, lng: number): [number, number, number, number] {
  const bufferLng = BUFFER_DEG_LAT / Math.cos((lat * Math.PI) / 180);
  return [lng - bufferLng, lat - BUFFER_DEG_LAT, lng + bufferLng, lat + BUFFER_DEG_LAT];
}

/**
 * Looks up today's Canadian Forest Fire Danger Rating class for a point.
 *
 * Verified live against cwfis.cfs.nrcan.gc.ca's GeoServer (public:fdr_current_shp).
 * Confirmed via the service's own error response that `the_geom` and `GRIDCODE`
 * are the only two fields on this layer — there is no date field. The layer
 * is overwritten daily, so the WFS response's own `timeStamp` (query time) is
 * the closest thing to an "as of" this connector can report.
 *
 * IMPORTANT: unlike the flood connector, this is a DAILY, weather-driven
 * value, not a static structural hazard classification. A "Low" reading in
 * September says nothing about wildfire risk in August during a drought.
 * Never present this as a fixed property attribute the way flood/zoning are
 * — it needs a visible as-of date, and should eventually be paired with a
 * static wildfire-hazard-potential layer (not yet sourced) before a
 * homeowner or agent should treat it as reliable on its own.
 */
export async function checkFireDanger(lat: number, lng: number): Promise<WildfireResult> {
  const [minLng, minLat, maxLng, maxLat] = bufferedBbox(lat, lng);

  const url = new URL(WILDFIRE_WFS_BASE);
  url.searchParams.set('service', 'WFS');
  url.searchParams.set('version', '2.0.0');
  url.searchParams.set('request', 'GetFeature');
  url.searchParams.set('typeName', TYPE_NAME);
  url.searchParams.set('outputFormat', 'json');
  url.searchParams.set('srsName', 'EPSG:4326');
  url.searchParams.set('bbox', `${minLng},${minLat},${maxLng},${maxLat},EPSG:4326`);
  url.searchParams.set('propertyName', 'GRIDCODE');

  let res: Response;
  try {
    res = await fetch(url.toString());
  } catch {
    return { available: false, reason: 'CWFIS fire danger service is unreachable', source: SOURCE_LABEL };
  }

  if (!res.ok) {
    return {
      available: false,
      reason: `CWFIS fire danger service returned ${res.status}`,
      source: SOURCE_LABEL,
    };
  }

  const body = (await res.json()) as {
    features: Array<{ properties: { GRIDCODE: number } }>;
    timeStamp?: string;
  };

  if (!body.features || body.features.length === 0) {
    return {
      available: false,
      reason: 'No fire danger rating on file for this location',
      source: SOURCE_LABEL,
    };
  }

  const gridCode = body.features[0].properties.GRIDCODE;
  const dangerClass = DANGER_CLASSES[gridCode];

  if (!dangerClass) {
    return {
      available: false,
      reason: `CWFIS returned an unrecognized danger class code (${gridCode})`,
      source: SOURCE_LABEL,
    };
  }

  return {
    available: true,
    dangerClass,
    asOf: body.timeStamp ?? new Date().toISOString(),
    source: SOURCE_LABEL,
  };
}
