export interface GeoJSONGeometry {
  type: string;
  coordinates: unknown;
}

export interface GeocodeResult {
  query: string;
  matchedName: string;
  lat: number;
  lng: number;
  province: string | null;
  category: string | null;
  source: string;
}

export interface FloodplainFeature {
  floodplainName: string | null;
  featureName: string | null;
  designationDate: string | null;
  geometry: GeoJSONGeometry | null;
}

// See backend/src/types.ts for why this is a two-branch type, not a risk score.
export type FloodResult =
  | { available: true; inFloodplain: true; features: FloodplainFeature[]; source: string }
  | { available: false; reason: string; source: string };

export type FireDangerClass = 'Low' | 'Moderate' | 'High' | 'Very High' | 'Extreme';

// Unlike flood, this is a daily weather-driven value, not a fixed
// classification — `asOf` is always present so it can never be shown
// without a date attached.
export type WildfireResult =
  | { available: true; dangerClass: FireDangerClass; asOf: string; source: string }
  | { available: false; reason: string; source: string };

export type FireRiskTier = 'Low' | 'Moderate' | 'Elevated' | 'High';

// Static historical companion to WildfireResult — frequency/severity from
// the National Fire Database, not today's weather. Always available:true on
// a successful query (fireCount 0 is a real result, not a gap) — see
// backend/src/types.ts for why this differs from FloodResult's semantics.
export type FireHistoryResult =
  | {
      available: true;
      fireCount: number;
      totalHectares: number;
      annualizedHaPerYear: number;
      tier: FireRiskTier;
      recordStartYear: number;
      mostRecentYear: number | null;
      radiusKm: number;
      source: string;
    }
  | { available: false; reason: string; source: string };

export interface PropertyRiskProfile {
  address: string;
  geocode: GeocodeResult;
  flood: FloodResult;
  wildfire: WildfireResult;
  fireHistory: FireHistoryResult;
}

export async function fetchPropertyRiskProfile(address: string): Promise<PropertyRiskProfile> {
  const res = await fetch(`/api/property?address=${encodeURIComponent(address)}`);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}) as { error?: string });
    throw new Error(body.error ?? `Request failed with status ${res.status}`);
  }
  return res.json();
}
