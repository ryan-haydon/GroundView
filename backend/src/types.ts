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

export type FireDangerClass = 'Low' | 'Moderate' | 'High' | 'Very High' | 'Extreme';

// Same available/unavailable shape as FloodResult, for a different reason:
// this is a DAILY, weather-driven value (CWFIS overwrites it every day), not
// a static hazard classification. `asOf` is required so the UI can never
// show this without a date attached — a "Low" reading is meaningless without
// knowing whether it's from today or is stale.
export type WildfireResult =
  | { available: true; dangerClass: FireDangerClass; asOf: string; source: string }
  | { available: false; reason: string; source: string };

export interface PropertyRiskProfile {
  address: string;
  geocode: GeocodeResult;
  flood: FloodResult;
  wildfire: WildfireResult;
}
