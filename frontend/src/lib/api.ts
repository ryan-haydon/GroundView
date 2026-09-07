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

// Two real Statistics Canada statistics, not one number covering both angles
// — see backend/src/types.ts for why. severityIndex (national 2006
// baseline = 100) already blends frequency and severity; ratePer100k is the
// plain, unweighted incident rate for when that blend alone isn't enough.
export type CrimeResult =
  | {
      available: true;
      severityIndex: number;
      severityIndexPriorValue: number | null;
      ratePer100k: number;
      ratePer100kPriorValue: number | null;
      year: number;
      geographyName: string;
      isProvincialFallback: boolean;
      source: string;
    }
  | { available: false; reason: string; source: string };

export interface PropertyRiskProfile {
  address: string;
  geocode: GeocodeResult;
  flood: FloodResult;
  fireHistory: FireHistoryResult;
  crime: CrimeResult;
}

export type FirstResponderType = 'POLICE' | 'FIRE' | 'AMBULANCE';

// Shared between the buttons (App.tsx) and their markers/route lines on the
// map (RiskMap.tsx) so a button and "its" line on the map are visibly the
// same colour.
export const FIRST_RESPONDER_COLORS: Record<FirstResponderType, string> = {
  POLICE: '#2563eb',
  FIRE: '#dc2626',
  AMBULANCE: '#d97706',
};

export interface FirstResponderFacility {
  name: string;
  address: string;
  lat: number;
  lng: number;
}

// Fetched on demand per button click, not part of PropertyRiskProfile — see
// backend/src/types.ts for why. "Nearest" is decided by straight-line
// distance; drivingKm/drivingMinutes come from a real routing call to that
// one candidate, not an estimate.
export type FirstResponderResult =
  | {
      available: true;
      facility: FirstResponderFacility;
      straightLineKm: number;
      drivingKm: number;
      drivingMinutes: number;
      routeGeometry: GeoJSONGeometry;
      source: string;
    }
  | { available: false; reason: string; source: string };

export async function fetchPropertyRiskProfile(address: string): Promise<PropertyRiskProfile> {
  const res = await fetch(`/api/property?address=${encodeURIComponent(address)}`);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}) as { error?: string });
    throw new Error(body.error ?? `Request failed with status ${res.status}`);
  }
  return res.json();
}

export async function fetchNearestFirstResponder(
  lat: number,
  lng: number,
  type: FirstResponderType,
): Promise<FirstResponderResult> {
  const res = await fetch(`/api/nearest-responder?lat=${lat}&lng=${lng}&type=${type}`);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}) as { error?: string });
    throw new Error(body.error ?? `Request failed with status ${res.status}`);
  }
  return res.json();
}

export interface AddressSuggestion {
  label: string;
}

// Typeahead only — a different service (Photon) than the authoritative
// geocode above (NRCan). Failures here are non-fatal: an empty array just
// means no dropdown, not an error the user needs to see.
export async function fetchAddressSuggestions(query: string): Promise<AddressSuggestion[]> {
  if (query.trim().length < 3) return [];
  try {
    const res = await fetch(`/api/autocomplete?q=${encodeURIComponent(query)}`);
    if (!res.ok) return [];
    return await res.json();
  } catch {
    return [];
  }
}
