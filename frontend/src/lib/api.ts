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

export type SeismicRiskTier = 'Low' | 'Moderate' | 'Elevated' | 'High';

// Peak ground acceleration (g) from NRCan's live NBCC 2020 Seismic Hazard
// Tool — see backend/src/types.ts for why this is always available:true on
// a successful query, and backend/src/connectors/seismic.ts for the
// Site Class C / 2%-in-50-years choice and the tier calibration.
export type SeismicResult =
  | { available: true; pga: number; siteClass: string; probabilityLabel: string; tier: SeismicRiskTier; source: string }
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

// Scoped to 6 municipalities' own open-data GIS services — each city runs
// its own zoning bylaw and its own GIS system, so there's no single
// province-wide zoning source the way there is for flood or crime.
// `zoneDescription` is only ever a real descriptive classification the
// source itself returns (Vancouver and Surrey do; the other 4 only expose a
// bare code) — never guessed against a hand-built code table.
export type ZoningResult =
  | { available: true; municipality: string; zoneCode: string; zoneDescription: string | null; source: string }
  | { available: false; reason: string; source: string };

// BC Assessment's own assessed value, via the City of Vancouver's open data
// portal — Vancouver only, and only for single-family/non-strata
// properties. See backend/src/types.ts and connectors/assessedValue.ts for
// why: a street address alone doesn't identify which unit's assessment to
// show for a strata (condo) building (1200 Alberni St alone has 152
// separately-assessed units, verified live), so strata addresses always
// come back available:false rather than showing one arbitrary unit's value.
export type AssessedValueResult =
  | {
      available: true;
      totalValue: number;
      landValue: number;
      improvementValue: number;
      assessmentYear: string;
      yearBuilt: string | null;
      source: string;
    }
  | { available: false; reason: string; source: string };

// Our own index computed from OpenStreetMap — deliberately not the Walk
// Score product (see backend/src/connectors/walkability.ts). Higher is more
// walkable. NOT part of PropertyRiskProfile — fetched separately (see
// fetchWalkability below) since Overpass is meaningfully slower/flakier
// than this app's other sources and shouldn't gate the whole page.
export type WalkabilityResult =
  | { available: true; score: number; intersectionCount: number; amenityCount: number; radiusM: number; source: string }
  | { available: false; reason: string; source: string };

export interface NearbySchool {
  name: string;
  type: 'Public' | 'Independent';
  level: string;
  address: string;
  lat: number;
  lng: number;
  distanceKm: number;
}

// Schools within a fixed radius of the point, not catchment boundaries and
// not a ranking — see backend/src/types.ts and connectors/schools.ts for
// why both were investigated and dropped (no province-wide BC catchment
// dataset exists; the one well-known ranking, Fraser Institute, is
// copyrighted with an explicit no-reproduction clause). Always
// available:true — pure local lookup against bundled data, no external
// call, so an empty list for a rural address is a real result, not a gap.
export type SchoolsResult =
  | { available: true; schools: NearbySchool[]; radiusKm: number; source: string }
  | { available: false; reason: string; source: string };

// Shared between the schools toggle button (in RiskMap.tsx for Agent/
// Underwriter, or App.tsx's Homeowner-only "Nearby Amenities" box) and the
// map's own circle-layer dots, so the button and "its" dots on the map are
// visibly the same colour — same reasoning as FIRST_RESPONDER_COLORS below.
export const SCHOOLS_COLOR = '#7C3AED';

// See backend/src/types.ts's ChildcareVacancyStatus for why this is a real
// 3-state decode of the source's own VACANCY_IND, not a boolean.
export type ChildcareVacancyStatus = 'Available' | 'None reported' | 'Unknown';

export interface NearbyChildcareCentre {
  name: string;
  serviceType: string;
  address: string;
  phone: string | null;
  website: string | null;
  vacancyStatus: ChildcareVacancyStatus;
  ccfriAuthorized: boolean;
  lat: number;
  lng: number;
}

// Real, ministry-maintained licensed child care locations near a point — see
// backend/src/types.ts for why this is NOT part of PropertyRiskProfile
// (checked live: the source WFS service takes 2-3 seconds per query, too
// slow to gate every address search on) and connectors/childcare.ts for the
// radius (same 3km as SchoolsResult, per explicit request).
export type ChildcareResult =
  | { available: true; centres: NearbyChildcareCentre[]; radiusKm: number; source: string }
  | { available: false; reason: string; source: string };

// Distinct from SCHOOLS_COLOR and every other marker/layer colour in this
// app (see RiskMap.tsx's comment on the permit pin colour for the full
// list) — shared between the childcare toggle button and its map dots, same
// reasoning as SCHOOLS_COLOR.
export const CHILDCARE_COLOR = '#DB2777';

export interface NearbyLiquorStore {
  storeNumber: string;
  name: string;
  address: string;
  city: string;
  postalCode: string;
  phone: string | null;
  lat: number;
  lng: number;
  distanceKm: number;
}

// BC Liquor Store Locations — see backend/src/types.ts for why this is
// bundled/free data (SchoolsResult's shape), NOT a separate on-demand
// endpoint (ChildcareResult's shape): the published dataset has no
// coordinates at all and no companion live geospatial layer either, so all
// 201 addresses were geocoded once, offline, and committed as
// backend/data/bc-liquor-stores.csv. Part of PropertyRiskProfile like
// schools; the Homeowner "Nearby Amenities" toggle only controls whether
// it's drawn on the map, same as showSchools.
export type LiquorStoresResult =
  | { available: true; stores: NearbyLiquorStore[]; radiusKm: number; source: string }
  | { available: false; reason: string; source: string };

// Distinct from every other marker/layer colour in this app — see
// CHILDCARE_COLOR above for the full list this avoids. Originally indigo
// (#4F46E5), which was changed after a full-resolution screenshot showed it
// was nearly indistinguishable from the schools' purple (#7C3AED) when both
// layers were on at once; the other amenity layers are cool hues, so a warm
// one separates cleanly.
export const LIQUOR_STORE_COLOR = '#EA580C';

export interface NearbyPermit {
  permitNumber: string;
  address: string;
  typeOfWork: string;
  projectValue: number;
  issueDate: string;
  description: string;
  lat: number;
  lng: number;
}

// Issued building permits, not pending/rezoning applications — see
// backend/src/types.ts for why (checked live: Vancouver's open-data catalog
// has no dataset of pending applications) and connectors/nearbyPermits.ts
// for the radius/window/cap this is built from. `permits` is capped by
// project value, then sorted most-recent-first by `issueDate` for display —
// selection and display order are deliberately different criteria.
// `totalCount` is the real, uncapped match count. Vancouver only so far —
// same per-municipality limitation as ZoningResult.
export type NearbyPermitsResult =
  | {
      available: true;
      municipality: string;
      permits: NearbyPermit[];
      totalCount: number;
      radiusM: number;
      windowYears: number;
      source: string;
    }
  | { available: false; reason: string; source: string };

export interface PropertyRiskProfile {
  address: string;
  geocode: GeocodeResult;
  flood: FloodResult;
  fireHistory: FireHistoryResult;
  seismic: SeismicResult;
  crime: CrimeResult;
  zoning: ZoningResult;
  assessedValue: AssessedValueResult;
  schools: SchoolsResult;
  nearbyPermits: NearbyPermitsResult;
  liquorStores: LiquorStoresResult;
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

// Backs the "click a shaded floodplain area for details" map interaction —
// same FloodResult shape as the property lookup, just for an arbitrary
// clicked point instead of a geocoded address. The backend strips geometry
// from this response since the popup only shows name/date/source.
export async function fetchFloodplainAt(lat: number, lng: number): Promise<FloodResult> {
  const res = await fetch(`/api/floodplain-at?lat=${lat}&lng=${lng}`);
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

// Fetched separately from fetchPropertyRiskProfile, right after it resolves
// — not awaited before showing the rest of the property panel, since
// Overpass can take 15-30+ seconds on a bad day (see
// backend/src/connectors/walkability.ts).
export async function fetchWalkability(lat: number, lng: number): Promise<WalkabilityResult> {
  const res = await fetch(`/api/walkability?lat=${lat}&lng=${lng}`);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}) as { error?: string });
    throw new Error(body.error ?? `Request failed with status ${res.status}`);
  }
  return res.json();
}

// Fetched lazily, only on the first "Show Nearby Childcare" click — same
// reasoning as fetchWalkability (a slow shared service, here confirmed live
// at 2-3 seconds per query, shouldn't run on every address search whether or
// not the user ever looks at it).
export async function fetchNearbyChildcare(lat: number, lng: number): Promise<ChildcareResult> {
  const res = await fetch(`/api/childcare?lat=${lat}&lng=${lng}`);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}) as { error?: string });
    throw new Error(body.error ?? `Request failed with status ${res.status}`);
  }
  return res.json();
}

// One polygon per BC CMA this app has crime data for, independent of any
// address lookup — feeds the map's "Show crime overlay" toggle.
export interface CrimeOverlayFeature {
  cmaName: string;
  severityIndex: number;
  year: number;
  geometry: GeoJSONGeometry;
}

// The rest of BC, shaded with the single province-wide CSI figure — a
// coarse fallback applied uniformly outside the 7 CMAs, not a locally
// measured number. Always shown as visually and textually distinct from the
// 7 CMA polygons — see backend/src/types.ts's CrimeOverlayProvincial.
export interface CrimeOverlayProvincial {
  severityIndex: number;
  year: number;
  geometry: GeoJSONGeometry;
}

export type CrimeOverlayResult =
  | { available: true; features: CrimeOverlayFeature[]; provincial: CrimeOverlayProvincial | null; source: string }
  | { available: false; reason: string; source: string };

// Same 85/115/160 breakpoints as the property Crime Risk Score badge's
// colour scale (App.tsx's crimeSeverityStyle) — kept in sync by hand since
// one is Tailwind classes sized for a small text pill and this is map fill
// colours at a very different scale; there's no single value to share.
export const CRIME_OVERLAY_THRESHOLDS = { moderate: 85, elevated: 115, high: 160 };
export const CRIME_OVERLAY_COLORS = {
  low: '#9ca3af', // neutral-400
  moderate: '#facc15', // yellow-400
  elevated: '#fb923c', // orange-400
  high: '#ef4444', // red-500
};

// The 7 CMAs use a MapLibre `step` expression (one value per feature); the
// provincial background is a single polygon with one value for the whole
// shape, so it needs its own colour picked in JS rather than a data-driven
// map expression.
export function crimeOverlayColorFor(value: number): string {
  if (value < CRIME_OVERLAY_THRESHOLDS.moderate) return CRIME_OVERLAY_COLORS.low;
  if (value < CRIME_OVERLAY_THRESHOLDS.elevated) return CRIME_OVERLAY_COLORS.moderate;
  if (value < CRIME_OVERLAY_THRESHOLDS.high) return CRIME_OVERLAY_COLORS.elevated;
  return CRIME_OVERLAY_COLORS.high;
}

export async function fetchCrimeOverlay(): Promise<CrimeOverlayResult> {
  const res = await fetch('/api/crime-overlay');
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
