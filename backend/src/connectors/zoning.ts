import type { ZoningResult } from '../types.js';

interface ZoningLookup {
  zoneCode: string;
  zoneDescription: string | null;
}

interface Municipality {
  name: string;
  // Matched against the geocoder's own matchedName (e.g. "Robson Street,
  // Vancouver, British Columbia"), not the raw user-typed address — NRCan's
  // Geolocator consistently normalizes to "Street, City, Province", so this
  // is more reliable than pattern-matching whatever the user actually typed.
  matches: (matchedName: string) => boolean;
  lookup: (lat: number, lng: number) => Promise<ZoningLookup | null>;
  // Where this connector's data actually comes from — shown as the citation
  // for an `available: true` result, distinct from the generic combined
  // label used when an address falls outside all 6 municipalities.
  sourceLabel: string;
}

/**
 * Vancouver: opendata.vancouver.ca, dataset "zoning-districts-and-labels",
 * queried via the v2.1 explore API's `intersects()` spatial predicate — a
 * REAL point-in-polygon test, not the older v1 API's `geofilter.distance`
 * (tested first; that's a "within N metres of the polygon" match, the same
 * class of false-positive risk near a boundary that the flood connector's
 * bbox bug had — the newer API's `intersects` avoids it). Verified live:
 * returns real classification text ("Residential Inclusive", "Comprehensive
 * Development"), not just a bare code.
 */
async function lookupVancouver(lat: number, lng: number): Promise<ZoningLookup | null> {
  const url = new URL('https://opendata.vancouver.ca/api/explore/v2.1/catalog/datasets/zoning-districts-and-labels/records');
  url.searchParams.set('where', `intersects(geom, geom'POINT(${lng} ${lat})')`);
  url.searchParams.set('select', 'zoning_district,zoning_classification');
  url.searchParams.set('limit', '1');

  const res = await fetch(url.toString());
  if (!res.ok) throw new Error(`Vancouver zoning service returned ${res.status}`);
  const body = (await res.json()) as {
    results?: Array<{ zoning_district: string | null; zoning_classification: string | null }>;
  };
  const r = body.results?.[0];
  if (!r?.zoning_district) return null;
  return { zoneCode: r.zoning_district, zoneDescription: r.zoning_classification };
}

/** Surrey: self-hosted ArcGIS Server, Public/Planning MapServer, layer 18 ("Zoning Boundaries"). */
async function lookupSurrey(lat: number, lng: number): Promise<ZoningLookup | null> {
  const url = new URL('https://gisservices.surrey.ca/arcgis/rest/services/Public/Planning/MapServer/18/query');
  url.searchParams.set('geometry', `${lng},${lat}`);
  url.searchParams.set('geometryType', 'esriGeometryPoint');
  url.searchParams.set('inSR', '4326');
  url.searchParams.set('spatialRel', 'esriSpatialRelIntersects');
  url.searchParams.set('outFields', 'ZONING_TEXT,ZONING');
  url.searchParams.set('returnGeometry', 'false');
  url.searchParams.set('f', 'json');

  const res = await fetch(url.toString());
  if (!res.ok) throw new Error(`Surrey zoning service returned ${res.status}`);
  const body = (await res.json()) as {
    features?: Array<{ attributes: { ZONING_TEXT: string | null; ZONING: string | null } }>;
  };
  const f = body.features?.[0]?.attributes;
  if (!f?.ZONING_TEXT) return null;
  return { zoneCode: f.ZONING_TEXT, zoneDescription: f.ZONING };
}

/** Burnaby: self-hosted ArcGIS Server, BurnabyMap/BBY_PUBLIC_TOC MapServer, layer 42 ("Zoning"). */
async function lookupBurnaby(lat: number, lng: number): Promise<ZoningLookup | null> {
  const url = new URL('https://gis.burnaby.ca/arcgis/rest/services/BurnabyMap/BBY_PUBLIC_TOC/MapServer/42/query');
  url.searchParams.set('geometry', `${lng},${lat}`);
  url.searchParams.set('geometryType', 'esriGeometryPoint');
  url.searchParams.set('inSR', '4326');
  url.searchParams.set('spatialRel', 'esriSpatialRelIntersects');
  url.searchParams.set('outFields', 'ZONECODE');
  url.searchParams.set('returnGeometry', 'false');
  url.searchParams.set('f', 'json');

  const res = await fetch(url.toString());
  if (!res.ok) throw new Error(`Burnaby zoning service returned ${res.status}`);
  const body = (await res.json()) as { features?: Array<{ attributes: { ZONECODE: string | null } }> };
  const code = body.features?.[0]?.attributes.ZONECODE;
  if (!code) return null;
  return { zoneCode: code, zoneDescription: null };
}

/**
 * Richmond: the exact service backing the city's own public "Richmond
 * Interactive Map" (RIM) tool — RIM/Public_RIM_PlanningServices MapServer,
 * layer 62 ("Zoning Lines"). Unlike the other 5 cities, this ArcGIS Server
 * sits behind Richmond's own reverse proxy (`/DotNet/proxy.ashx?<full
 * target URL>` — the target URL is passed as a literal, unencoded
 * querystring, not a normal query parameter) and REQUIRES a same-origin
 * Referer header — confirmed live: without it the proxy returns a 403
 * "Current proxy configuration settings do not allow requests which do not
 * include a referer header." This isn't bypassing real access control: it's
 * the exact public, unauthenticated endpoint RIM itself calls for every
 * visitor's zoning lookup, just called directly instead of through their UI.
 */
async function lookupRichmond(lat: number, lng: number): Promise<ZoningLookup | null> {
  const targetParams = new URLSearchParams({
    geometry: `${lng},${lat}`,
    geometryType: 'esriGeometryPoint',
    inSR: '4326',
    spatialRel: 'esriSpatialRelIntersects',
    outFields: 'ZONING_CODE',
    returnGeometry: 'false',
    f: 'json',
  });
  const targetUrl =
    `https://maps.richmond.ca/internal/rest/services/RIM/Public_RIM_PlanningServices/MapServer/62/query?${targetParams.toString()}`;

  const res = await fetch(`https://maps.richmond.ca/DotNet/proxy.ashx?${targetUrl}`, {
    headers: { Referer: 'https://maps.richmond.ca/rim/' },
  });
  if (!res.ok) throw new Error(`Richmond zoning service returned ${res.status}`);
  const body = (await res.json()) as { features?: Array<{ attributes: { ZONING_CODE: string | null } }> };
  const code = body.features?.[0]?.attributes.ZONING_CODE;
  if (!code) return null;
  return { zoneCode: code, zoneDescription: null };
}

/** Coquitlam: self-hosted ArcGIS Server, DynamicServices/Planning MapServer, layer 1 ("Zoning"). */
async function lookupCoquitlam(lat: number, lng: number): Promise<ZoningLookup | null> {
  const url = new URL('https://geodata.coquitlam.ca/arcgis/rest/services/DynamicServices/Planning/MapServer/1/query');
  url.searchParams.set('geometry', `${lng},${lat}`);
  url.searchParams.set('geometryType', 'esriGeometryPoint');
  url.searchParams.set('inSR', '4326');
  url.searchParams.set('spatialRel', 'esriSpatialRelIntersects');
  url.searchParams.set('outFields', 'ZONING');
  url.searchParams.set('returnGeometry', 'false');
  url.searchParams.set('f', 'json');

  const res = await fetch(url.toString());
  if (!res.ok) throw new Error(`Coquitlam zoning service returned ${res.status}`);
  const body = (await res.json()) as { features?: Array<{ attributes: { ZONING: string | null } }> };
  const code = body.features?.[0]?.attributes.ZONING;
  if (!code) return null;
  return { zoneCode: code, zoneDescription: null };
}

/** Abbotsford: ArcGIS Online hosted feature layer (not self-hosted like the others). */
async function lookupAbbotsford(lat: number, lng: number): Promise<ZoningLookup | null> {
  const url = new URL(
    'https://services8.arcgis.com/ZYlQy38aWlfDG1Qh/arcgis/rest/services/Development_Layers_External_Feature/FeatureServer/45/query',
  );
  url.searchParams.set('geometry', `${lng},${lat}`);
  url.searchParams.set('geometryType', 'esriGeometryPoint');
  url.searchParams.set('inSR', '4326');
  url.searchParams.set('spatialRel', 'esriSpatialRelIntersects');
  url.searchParams.set('outFields', 'ZONING');
  url.searchParams.set('returnGeometry', 'false');
  url.searchParams.set('f', 'json');

  const res = await fetch(url.toString());
  if (!res.ok) throw new Error(`Abbotsford zoning service returned ${res.status}`);
  const body = (await res.json()) as { features?: Array<{ attributes: { ZONING: string | null } }> };
  const code = body.features?.[0]?.attributes.ZONING;
  if (!code) return null;
  return { zoneCode: code, zoneDescription: null };
}

// Each `matches` excludes real, separate neighbouring municipalities whose
// names contain the target city's name as a substring — North/West
// Vancouver are their own cities with their own zoning bylaws, not part of
// the City of Vancouver, and Port Coquitlam is separate from Coquitlam.
// Querying the wrong city's service for one of these would be silently
// wrong, not just imprecise — worth excluding explicitly rather than
// trusting an empty result to mask the mismatch.
// Exported so the matches() predicates — where the North/West Vancouver and
// Port Coquitlam exclusions live — can be tested directly against real
// geocoder matchedName strings, without needing a live spatial query.
export const MUNICIPALITIES: Municipality[] = [
  {
    name: 'Vancouver',
    matches: (n) => /vancouver/i.test(n) && !/north vancouver|west vancouver/i.test(n),
    lookup: lookupVancouver,
    sourceLabel: 'City of Vancouver Open Data Portal — "Zoning districts and labels"',
  },
  {
    name: 'Surrey',
    matches: (n) => /surrey/i.test(n),
    lookup: lookupSurrey,
    sourceLabel: 'City of Surrey GIS Open Data — "Zoning Boundaries"',
  },
  {
    name: 'Burnaby',
    matches: (n) => /burnaby/i.test(n),
    lookup: lookupBurnaby,
    sourceLabel: 'City of Burnaby Open Data — "Zoning"',
  },
  {
    name: 'Richmond',
    matches: (n) => /richmond/i.test(n),
    lookup: lookupRichmond,
    sourceLabel: 'City of Richmond Interactive Map (RIM) — Planning Services',
  },
  {
    name: 'Coquitlam',
    matches: (n) => /coquitlam/i.test(n) && !/port coquitlam/i.test(n),
    lookup: lookupCoquitlam,
    sourceLabel: 'City of Coquitlam Open Data Portal — "Zoning"',
  },
  {
    name: 'Abbotsford',
    matches: (n) => /abbotsford/i.test(n),
    lookup: lookupAbbotsford,
    sourceLabel: 'City of Abbotsford Open Data Hub — "Zoning"',
  },
];

const OUT_OF_SCOPE_SOURCE_LABEL =
  'Municipal open-data GIS services (Vancouver, Surrey, Burnaby, Richmond, Coquitlam, Abbotsford)';

/**
 * Zoning for a point, scoped to 6 BC municipalities that each run their own
 * zoning bylaw and their own GIS system — see the ZoningResult comment in
 * types.ts for why this can't be a single province-wide connector the way
 * flood/fire/crime are. Which municipality to query is decided from the
 * geocoder's own matchedName (already normalized to "Street, City,
 * Province"), not attempted against all 6 services — an address outside
 * all 6 returns `available: false` immediately, no external calls made.
 */
export async function checkZoning(matchedName: string, lat: number, lng: number): Promise<ZoningResult> {
  const municipality = MUNICIPALITIES.find((m) => m.matches(matchedName));
  if (!municipality) {
    return {
      available: false,
      reason: 'Zoning data is only available for Vancouver, Surrey, Burnaby, Richmond, Coquitlam, and Abbotsford',
      source: OUT_OF_SCOPE_SOURCE_LABEL,
    };
  }

  try {
    const result = await municipality.lookup(lat, lng);
    if (!result) {
      return {
        available: false,
        reason: `No zoning polygon found for this location in ${municipality.name}`,
        source: municipality.sourceLabel,
      };
    }
    return {
      available: true,
      municipality: municipality.name,
      zoneCode: result.zoneCode,
      zoneDescription: result.zoneDescription,
      source: municipality.sourceLabel,
    };
  } catch (err) {
    return {
      available: false,
      reason: err instanceof Error ? err.message : `${municipality.name}'s zoning service is unavailable`,
      source: municipality.sourceLabel,
    };
  }
}
