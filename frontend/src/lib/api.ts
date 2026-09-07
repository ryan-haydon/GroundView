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

export interface PropertyRiskProfile {
  address: string;
  geocode: GeocodeResult;
  flood: FloodResult;
  wildfire: WildfireResult;
}

export async function fetchPropertyRiskProfile(address: string): Promise<PropertyRiskProfile> {
  const res = await fetch(`/api/property?address=${encodeURIComponent(address)}`);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}) as { error?: string });
    throw new Error(body.error ?? `Request failed with status ${res.status}`);
  }
  return res.json();
}
