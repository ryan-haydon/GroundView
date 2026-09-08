import type { FireHistoryResult, FireRiskTier } from '../types.js';

const NFDB_WFS_BASE = 'https://geoserver.cwfif.nrcan.gc.ca/geoserver/ows';
const TYPE_NAME = 'public:NFDB_point';
const SOURCE_LABEL = 'Canadian National Fire Database (CNFDB) — Natural Resources Canada';

// Confirmed live: the dataset's earliest year is 1970 (checked against the
// full extract, not assumed). Used as the denominator for annualized rates.
const RECORD_START_YEAR = 1970;

// How far from the property to count a fire as "nearby." CNFDB points are
// approximate reference locations, not burn perimeters, and the dataset
// itself says coverage varies by era and agency — this is a regional
// exposure radius, not a claim about which parcels actually burned.
// Validated empirically before picking this number: at 25km, Metro
// Vancouver-area addresses (near-zero historical fire activity) and BC
// Interior addresses like Kelowna (12+ recorded fires, tens of thousands of
// hectares) come out clearly differentiated. Documented, not derived from
// any standard — reasonable starting point, not a calibrated model.
const RADIUS_KM = 25;

// Thresholds on hectares burned per year within the radius, since founding.
// Hand-set from the same empirical check above (Coquitlam ~3.75 ha/yr,
// Kamloops ~129 ha/yr, Kelowna/West Kelowna ~825-900 ha/yr) — a reasonable
// starting heuristic, not a validated actuarial model. There's no
// population/exposure data behind this to calibrate against; revisit before
// trusting these boundaries for anything higher-stakes than a v1 demo.
const TIER_THRESHOLDS: Array<{ maxHaPerYear: number; tier: FireRiskTier }> = [
  { maxHaPerYear: 5, tier: 'Low' },
  { maxHaPerYear: 50, tier: 'Moderate' },
  { maxHaPerYear: 300, tier: 'Elevated' },
];

export function tierFor(haPerYear: number): FireRiskTier {
  for (const { maxHaPerYear, tier } of TIER_THRESHOLDS) {
    if (haPerYear <= maxHaPerYear) return tier;
  }
  return 'High';
}

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

interface RawFireFeature {
  properties: {
    latitude: number;
    longitude: number;
    year: number;
    size_ha: number;
  };
}

/**
 * Builds a frequency/severity wildfire history score from the live National
 * Fire Database (the same dataset as the FireHistory.csv extract, but
 * live and more complete: 18,696 records vs. the CSV's 10,000 as of the
 * check that led to using this instead of a bundled file).
 *
 * Verified live against geoserver.cwfif.nrcan.gc.ca. Unlike the flood and
 * fire-danger connectors, this layer exposes plain `latitude`/`longitude`
 * numeric properties directly — no geometry reprojection needed, so this
 * queries with a straightforward CQL bbox filter on those fields.
 *
 * Frequency/severity, in the actuarial sense this product's audience would
 * recognize: fireCount is frequency, totalHectares is severity, and
 * annualizedHaPerYear (hectares burned per year within the radius, since
 * RECORD_START_YEAR) is roughly frequency × severity, normalized so a
 * property near one huge historical fire and one near many small fires
 * covering the same area land in the same tier.
 */
export async function checkFireHistory(lat: number, lng: number): Promise<FireHistoryResult> {
  // Rectangular pre-filter generous enough to cover the RADIUS_KM circle in
  // both axes; exact circular filtering happens after, via haversine.
  const latPad = RADIUS_KM / 111;
  const lonPad = RADIUS_KM / (111 * Math.cos((lat * Math.PI) / 180));

  const url = new URL(NFDB_WFS_BASE);
  url.searchParams.set('service', 'WFS');
  url.searchParams.set('version', '2.0.0');
  url.searchParams.set('request', 'GetFeature');
  url.searchParams.set('typeName', TYPE_NAME);
  url.searchParams.set('outputFormat', 'json');
  url.searchParams.set('propertyName', 'latitude,longitude,year,size_ha');
  url.searchParams.set(
    'cql_filter',
    `latitude BETWEEN ${lat - latPad} AND ${lat + latPad} AND longitude BETWEEN ${lng - lonPad} AND ${lng + lonPad}`
  );

  let res: Response;
  try {
    res = await fetch(url.toString());
  } catch {
    return { available: false, reason: 'National Fire Database service is unreachable', source: SOURCE_LABEL };
  }

  if (!res.ok) {
    return {
      available: false,
      reason: `National Fire Database service returned ${res.status}`,
      source: SOURCE_LABEL,
    };
  }

  const body = (await res.json()) as { features: RawFireFeature[] };
  const candidates = body.features ?? [];

  const nearby = candidates.filter(
    (f) => haversineKm(lat, lng, f.properties.latitude, f.properties.longitude) <= RADIUS_KM
  );

  const totalHectares = nearby.reduce((sum, f) => sum + (f.properties.size_ha || 0), 0);
  const yearsOfRecord = Math.max(1, new Date().getFullYear() - RECORD_START_YEAR);
  const annualizedHaPerYear = totalHectares / yearsOfRecord;
  const mostRecentYear = nearby.length > 0 ? Math.max(...nearby.map((f) => f.properties.year)) : null;

  return {
    available: true,
    fireCount: nearby.length,
    totalHectares: Math.round(totalHectares),
    annualizedHaPerYear: Math.round(annualizedHaPerYear * 10) / 10,
    tier: tierFor(annualizedHaPerYear),
    recordStartYear: RECORD_START_YEAR,
    mostRecentYear,
    radiusKm: RADIUS_KM,
    source: SOURCE_LABEL,
  };
}
