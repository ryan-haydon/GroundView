// Minimal local GeoJSON geometry type — avoids pulling in @types/geojson for
// what's currently a single loosely-typed pass-through field.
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

// Deliberately not a single "risk score." The BC floodplain dataset only
// contains polygons for areas with an actual study on file — there is no
// "confirmed clear" layer for the rest of the province. `available: false`
// means "no study exists here," never "not flood-prone." Collapsing that
// distinction into a risk level would misrepresent what the data actually says.
export type FloodResult =
  | { available: true; inFloodplain: true; features: FloodplainFeature[]; source: string }
  | { available: false; reason: string; source: string };

export type FireRiskTier = 'Low' | 'Moderate' | 'Elevated' | 'High';

// A static, historical wildfire score — daily fire-weather danger (CWFIS)
// was tried and removed: not relevant to the agent/homeowner audience this
// product targets, who care whether an area has historically burned, not
// today's fire-weather forecast. Always `available: true` on a successful
// query, even with fireCount 0: the National Fire Database attempts
// nationwide historical coverage (unlike the flood dataset's studied-areas-
// only design), so "no recorded fires nearby" is itself a real, meaningful
// result — not a coverage gap. `available: false` here means the query
// itself failed, not "no data."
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
  fireHistory: FireHistoryResult;
}
